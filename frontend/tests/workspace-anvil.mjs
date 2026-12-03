import { priceOrders } from "./workspace-price-orders.mjs";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { getAddress } from "viem";
const require = createRequire(import.meta.url);
const {
  executionPlan,
} = require("../.test-build/src/app/prototype/chain-plan");
const { networks } = require("../.test-build/src/lib/network");
const json = (value) =>
  JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v));

export async function serveWorkspace({
  chain,
  base,
  lasna,
  vault,
  router,
  shard,
  pair,
  dex,
  cash,
  asset,
  yieldPool,
  liveOperation,
  checkSentinelAttachment,
}) {
  const origin = new URL(
    process.env.CHAINSENTRY_WORKSPACE_URL || "http://127.0.0.1:3000",
  ).origin;
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    throw Error("Local workspace URL required");
  const token = randomBytes(32).toString("hex");
  const eth = await chain(networks.ethereumSepolia.chainId, "local-ethereum");
  const deploy = (name) => eth.deploy(name, [], "TriggerL1ShockRehearsal.s");
  const pool = await deploy("RehearsalPool"),
    vesting = await deploy("RehearsalVesting");
  const block = String(await eth.client.getBlockNumber());
  const anchors = {
    "src-l1-deep": {
      address: pool.address,
      block,
      reserves: (await pool.read("getReserves")).map(String),
    },
    "src-l1-vesting": { address: vesting.address, block },
    "src-base-yield": {
      address: yieldPool.address,
      block: String(await base.client.getBlockNumber()),
    },
  };
  const execution = Object.fromEntries(
    Object.entries({ cash, asset, pair, dex, yieldPool, vault }).map(
      ([k, v]) => [k, getAddress(v.address)],
    ),
  );
  const account = getAddress(base.owner);
  await cash.write("mint", account, 10n ** 12n);
  await cash.write("approve", vault.address, 0n);
  const sessions = new Map();
  const prices=priceOrders();
  const server = createServer(async (req, res) => {
    if(req.headers.host==="127.0.0.1:"+server.address().port && req.method==="GET" && req.url==="/open"){
      res.writeHead(302,{Location:origin+"/prototype?workspace=create#anvil="+server.address().port+"."+token,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});res.end();return;
    }
    const response = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(json(value));
    };
    if (
      req.headers.host !== "127.0.0.1:" + server.address().port ||
      req.headers.origin !== origin ||
      !["/publication","/price-orders"].includes(req.url)
    )
      return response(403, { error: "Origin mismatch" });
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return response(200, {});
    if (
      req.method !== "POST" ||
      req.headers.authorization !== "Bearer " + token
    )
      return response(403, { error: "Invalid pairing" });
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) throw Error("Request too large");
      }
      const { terms, action, attempt } = JSON.parse(body);
      if (!/^[a-f0-9-]{36}$/.test(attempt))
        throw Error("Invalid publication attempt");
      if(req.url==="/price-orders") {
        const orders=prices.handle(attempt,action);
        const ids=await vault.read("getOwnerStrategies",account);
        const published=await Promise.all(ids.map(async id=>{
          const health=await vault.read("getVaultHealthSnapshot",id);
          const session=[...sessions.values()].find(s=>s.id===String(id));
          return {id:String(id),status:Number(health.account.status),hot:String(health.hotBufferInRaw),stage:session?.stage,hashes:session?.hashes??[]};
        }));
        return response(200,{orders,published});
      }
      const plan = executionPlan(
        terms,
        execution,
        anchors,
        Number(await router.read("maxSoftSkipsPerHour")),
      );
      const key = json([attempt, plan.core, plan.binding]);
      if (!sessions.has(key))
        sessions.set(key, {
          stage: "approve",
          hashes: [],
          id: "",
          busy: false,
        });
      const state = sessions.get(key);
      if (action !== "status" && action === state.stage && !state.busy) {
        state.busy = true;
        try {
          if (action === "check") {
            const inspect = () =>
              checkSentinelAttachment(account, BigInt(state.id), plan.binding);
            if (!(await inspect()).active) {
              const receipt = await shard.write(
                "attach",
                BigInt(state.id),
                1,
                plan.core,
                plan.binding,
              );
              state.hashes.push(receipt.transactionHash);
              await lasna.rpc("anvil_mine", "0x60");
            }
            const check = await inspect();
            if (!check.active) throw Error("Lasna attachment pending");
            state.blocks = [String(check.base), String(check.lasna)];
            state.stage = "confirmed";
          } else {
            const result = await liveOperation(
              account,
              action,
              state.id,
              json(plan.compiled),
              String(plan.compiled.rules.maxTotalSpend),
              json(plan.binding),
            );
            if (result.hash) state.hashes.push(result.hash);
            if (result.id) state.id = result.id;
            state.stage =
              action === "approve"
                ? "create"
                : action === "create"
                  ? plan.binding.length
                    ? "bind"
                    : "baseOnly"
                  : "check";
            if (state.stage === "check") {
              await base.rpc("anvil_mine", "0x60");
              await lasna.rpc("anvil_mine", "0x60");
            }
          }
        } finally {
          state.busy = false;
        }
      }
      response(200, { ...state, account, core: plan.core });
    } catch (e) {
      response(400, { error: e.shortMessage || e.message });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  console.log(
    origin + "/prototype#anvil=" + server.address().port + "." + token,
  );
  await new Promise((resolve) => {
    for (const sig of ["SIGINT", "SIGTERM"])
      process.once(sig, () => server.close(resolve));
  });
  prices.close();
  return { dataSource: "SIMULATED" };
}
