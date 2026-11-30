import { readFileSync, appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { chains, viem, client } from "./run004-rpc.mjs";
export const [U, B, L] = chains.map(([n]) => n.chainId);
export const artifact = (name, file = name) =>
  JSON.parse(
    readFileSync(
      new URL(`../contracts/out/${file}.sol/${name}.json`, import.meta.url),
    ),
  );
export const ABI = {
  vault: artifact("SentinelVault", "SentinelSignalRouter").abi,
  router: artifact("SentinelSignalRouter").abi,
  guardian: artifact("PoolGuardianReactiveV2").abi,
  shard: artifact("CrossChainSentinelReactive").abi,
  pool: artifact("RehearsalPool", "TriggerL1ShockRehearsal.s").abi,
  vesting: artifact("RehearsalVesting", "TriggerL1ShockRehearsal.s").abi,
  yield: artifact("MockERC4626YieldVault").abi,
  token: artifact("MockERC20").abi,
};
export const eq = (x, y) => String(x).toLowerCase() === String(y).toLowerCase();
export async function until(fn, ms = 120000, interval = 500) {
  const end = Date.now() + ms;
  do {
    const result = await fn();
    if (result) return result;
    await sleep(interval);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + fn.name);
}
export async function operator(cfg, stageForJournal) {
  const sim = cfg.dataSource === "SIMULATED";
  const isReplay=cfg.runId==="run-004b";
  if(!sim && isReplay && (!stageForJournal || cfg.dataSource!=="ONCHAIN_LIVE"))throw Error("explicit 004B live operator stage required");
  if (!sim && process.env.RUN004_LIVE_SIGNOFF !== (isReplay?"RUN_004B":"STEP_3B"))
    throw Error("public signing requires Step 3B sign-off");
  const clients = {},
    urls = {};
  for (const entry of chains) {
    const [net] = entry;
    const id = net.chainId,
      url = process.env[cfg.rpcEnv[id]];
    if (!url || (sim && new URL(url).hostname !== "127.0.0.1"))
      throw Error("RPC configuration mismatch");
    const c = sim
      ? viem.createPublicClient({ transport: viem.http(url), cacheTime: 0 })
      : client(entry, cfg.rpcEnv[id]);
    if (
      (await c.getChainId()) !== id ||
      (sim && !/anvil/i.test(await c.request({ method: "web3_clientVersion" })))
    )
      throw Error("unexpected RPC identity");
    clients[id] = c;
    urls[id] = url;
  }
  const read = (id, address, abi, functionName, args = [], blockNumber) =>
    clients[id].readContract({ address, abi, functionName, args, blockNumber });
  if (
    !eq(await read(B, cfg.router, ABI.router, "vault"), cfg.vault) ||
    !eq(await read(L, cfg.primaryGuardian, ABI.guardian, "vault"), cfg.vault)
  )
    throw Error("invalid deployment wiring");
  async function bridge(path, body) {
    if (!sim) return;
    if (new URL(cfg.bridge).hostname !== "127.0.0.1")
      throw Error("invalid local bridge");
    const r = await fetch(cfg.bridge + path, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!r.ok) throw Error(await r.text());
  }
  async function send(
    id,
    to,
    abi,
    fn,
    args = [],
    account = cfg.operator,
    value = 0n,
  ) {
    const data = fn
      ? viem.encodeFunctionData({ abi, functionName: fn, args })
      : "0x";
    let hash;
    if (sim)
      hash = await clients[id].request({
        method: "eth_sendTransaction",
        params: [
          {
            from: account,
            to,
            data,
            value: viem.toHex(value),
            gas: "0x989680",
            gasPrice: "0x1",
          },
        ],
      });
    else {
      const keystore = cfg.accounts?.[account.toLowerCase()];
      if (!keystore)
        throw Error("missing Foundry keystore alias for " + account);
      const r = spawnSync(
        "cast",
        [
          "send",
          to,
          data,
          "--value",
          String(value),
          "--from",
          account,
          "--account",
          keystore,
          "--rpc-url",
          urls[id],
          "--chain",
          String(id),
          "--json",
        ],
        { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" },
      );
      if (r.status !== 0) throw Error("cast send failed");
      hash = JSON.parse(r.stdout).transactionHash;
    }
    if(!sim && isReplay){
      const row={runId:cfg.runId,dataSource:"ONCHAIN_LIVE",chainId:id,txHash:hash,stage:stageForJournal(),vault:cfg.vault,router:cfg.router,primaryGuardian:cfg.primaryGuardian,sentinel:cfg.sentinel};
      appendFileSync(new URL("../evidence/run-004b/operator-receipts.jsonl",import.meta.url),JSON.stringify(row)+"\n");
    }
    const receipt = await clients[id].waitForTransactionReceipt({
      hash,
      pollingInterval: 100,
    });
    if (receipt.status !== "success") throw Error("reverted " + hash);
    await bridge("/receipt", { id, hash });
    return receipt;
  }
  return {
    sim,
    clients,
    send,
    read,
    bridge,
    health: (r) =>
      read(B, cfg.vault, ABI.vault, "getVaultHealthSnapshot", [BigInt(r.id)]),
  };
}
export async function controlled(op, id, address, name, file = name) {
  const code = await op.clients[id].getCode({ address }),
    expected = artifact(name, file).deployedBytecode;
  // Solidity embeds immutables (e.g. ERC4626 asset) into runtime code.
  const mask = (s) => {
    const buf = Buffer.from(s.slice(2), "hex");
    for (const entries of Object.values(expected.immutableReferences ?? {}))
      for (const { start, length } of entries)
        buf.fill(0, start, start + length);
    return buf;
  };
  if (!code || !mask(code).equals(mask(expected.object)))
    throw Error("unexpected controlled fixture runtime: " + name);
}
