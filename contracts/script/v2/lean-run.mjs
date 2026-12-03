// Unsigned deployment and lifecycle rehearsal. Only RPCs spawned here accept writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../../frontend/package.json", import.meta.url),
);
const {
  createPublicClient,
  http,
  encodeDeployData,
  encodeFunctionData,
  decodeEventLog,
  toHex,
  zeroAddress,
  maxUint256,
} = require("viem");
const read = (path) =>
  JSON.parse(fs.readFileSync(new URL(path, import.meta.url)));
const cfg = read("../../../config/networks.json");
const artifact = (name, file = name) =>
  read("../../out/" + file + ".sol/" + name + ".json");
const children = [],
  transactions = [],
  libraries = {};
const stringify = (x) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
if (process.send && process.argv.includes("--price-exit")) {
  process.once("disconnect", () => { for (const node of children) node.kill(); process.exit(); });
}
async function chain(id, label) {
  const child = spawn(
    "anvil",
    [
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      ...(process.argv.includes("--run004b-rounds") && id===cfg.baseSepolia.chainId ? ["--network","ethereum","--hardfork","prague"]:[]),
      "--chain-id",
      String(id),
      "--base-fee",
      "0",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  children.push(child);
  child.stderr.pipe(process.stderr);
  const endpoint = await new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("exit", () => fail(Error("Anvil exited")));
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d;
      const m = buf.match(/Listening on (127\.0\.0\.1:\d+)/);
      if (m) {
        ok("http://" + m[1]);
        buf = "";
      }
    });
  });
  const client = createPublicClient({
    transport: http(endpoint, { retryCount: 0 }),
    cacheTime: 0,
  });
  const rpc = (method, ...params) => client.request({ method, params });
  assert.equal(await client.getChainId(), id);
  await rpc("anvil_setBlockTimestampInterval", 1);
  const [owner] = await rpc("eth_accounts");
  async function tx(group, step, to, data, from = owner, gas = 15000000n) {
    const hash = await rpc("eth_sendTransaction", {
      from,
      ...(to ? { to } : {}),
      data,
      gas: toHex(gas),
      gasPrice: "0x1",
    });
    const receipt = await client.waitForTransactionReceipt({
      hash,
      pollingInterval: 50,
      timeout: 15000,
    });
    assert.equal(receipt.status, "success", step + " reverted at " + hash);
    transactions.push({
      chain: label,
      group,
      step,
      gas: receipt.gasUsed,
      bytes: (data.length - 2) / 2,
    });
    return receipt;
  }
  function contract(address, abi) {
    return {
      address,
      abi,
      read: (functionName, ...args) =>
        client.readContract({ address, abi, functionName, args }),
      write: (fn, ...args) =>
        tx(
          "owner",
          fn,
          address,
          encodeFunctionData({ abi, functionName: fn, args }),
        ),
    };
  }
  async function deploy(name, args = [], file = name) {
    const a = artifact(name, file);
    let code = a.bytecode.object;
    for (const refs of Object.values(a.bytecode.linkReferences))
      for (const [lib, offsets] of Object.entries(refs)) {
        assert.ok(libraries[lib], "Missing link: " + lib);
        for (const { start, length } of offsets) {
          assert.equal(length, 20);
          const i = 2 + start * 2;
          code =
            code.slice(0, i) + libraries[lib].slice(2) + code.slice(i + 40);
        }
      }
    const r = await tx(
      "deploy",
      name,
      null,
      encodeDeployData({ abi: a.abi, bytecode: code, args }),
    );
    return contract(r.contractAddress, a.abi);
  }
  async function service(addr) {
    await rpc("anvil_impersonateAccount", addr);
    await rpc("anvil_setBalance", addr, toHex(10n ** 18n));
  }
  return { endpoint, client, rpc, tx, contract, deploy, service, owner };
}

async function run() {
  const b = await chain(cfg.baseSepolia.chainId, "base"),
    l = await chain(cfg.reactiveLasna.chainId, "lasna");
  const sys = cfg.reactiveLasna.systemContract,
    proxy = cfg.baseSepolia.callbackProxy;
  const is004b = process.argv.includes("--run004b-rounds");
  const rounds = is004b || process.argv.includes("--run004-rounds");
  const withOps = rounds || process.argv.includes("--sentinel-ops");
  const freeService = process.argv.includes("--free-service");
  await l.rpc(
    "anvil_setCode",
    sys,
    freeService
      ? "0x00"
      : (withOps ? artifact("OperatorSystem") : artifact("MockOmniSystem", "OmniHarness")).deployedBytecode.object,
  );
  await l.service(sys);
  await b.service(proxy);
  const g = await l.deploy("PoolGuardianReactiveV2", [
    cfg.baseSepolia.chainId,
    cfg.reactiveLasna.cronEmitter,
    BigInt(cfg.reactiveLasna.cron100Topic0),
    is004b ? BigInt(cfg.baseSepolia.primaryGuardianCallbackGasLimit) : 1000000n,
  ]);
  for (const [lib, file] of [
    ["ExecutionControlLib", "ExecutionControlLib"],
    ["PolicyStore", "StrategyTypesV2"],
    ["BucketAccounting", "YieldBuckets"],
  ])
    libraries[lib] = (await b.deploy(lib, [], file)).address;
  const shard = withOps ? await l.deploy("CrossChainSentinelReactive",[cfg.baseSepolia.chainId,BigInt(cfg.baseSepolia.defaultCallbackGasLimit)]) : null;
  const reg = withOps ? await b.deploy("SentinelSignalRouter",[proxy,g.address,shard.address,cfg.baseSepolia.chainId])
    : await b.deploy("PoolRiskRegistry",[proxy,g.address]);
  const v = withOps ? await b.deploy("SentinelVault",[reg.address],"SentinelSignalRouter") : await b.deploy("StrategyVaultV2",[reg.address]);
  if(withOps){
    await b.rpc("anvil_setCode",proxy,artifact("OperatorSystem").deployedBytecode.object);
    await shard.write("bindRouter",reg.address,v.address);
  }
  const cash = await b.deploy("MockERC20", ["Lean USD", "mUSDC", 6]),
    asset = await b.deploy("MockERC20", ["Lean ETH", "mWETH", 18]);
  const pair = await b.deploy("TestAMMPair", [cash.address, asset.address]),
    dex = await b.deploy("UniswapV2Adapter", [pair.address]);
  const yieldPool = await b.deploy("MockERC4626YieldVault", [cash.address]);
  await reg.write("bindVault", v.address);
  await v.write("configureDex", dex.address);
  await v.write("configureYield", yieldPool.address, true);
  await g.write("bind", v.address, reg.address);
  await g.write("initCron");
  await g.write("provisionPool",pair.address);
  await g.write("provisionYield",yieldPool.address,true);
  const order = 10n ** 7n,
    capital = 100000n * 10n ** 6n,
    shares = 50n * 10n ** 18n;
  await cash.write("mint", b.owner, capital + 7n * order);
  await asset.write("mint", b.owner, shares);
  await cash.write("approve", pair.address, capital);
  await asset.write("approve", pair.address, shares);
  await pair.write("addLiquidity", capital, shares);
  await cash.write("approve", v.address, 7n * order);
  if (is004b && process.argv.includes("--wallet-publication")) {
    const { rehearsePublication } = await import("../../../frontend/tests/publication-anvil.mjs");
    return rehearsePublication({ chain,base:b, lasna:l, vault:v, router:reg, shard, pair, dex, cash, asset, yieldPool });
  }
  const health = (id) => v.read("getVaultHealthSnapshot", id);
  assert.equal(await v.read("NUM_SLOTS"), 32);
  assert.equal(await g.read("cycle"), 0n);
  const filters = async (kind, address = pair.address) =>
    (await g.read("getSubscriptionFilter", address, kind))[2];
  const events = [];
  let firstStartCap;
  // Deliver only active subscriptions. Coordinates and payloads come from the locally mined receipts.
  async function react(log, chainId, event) {
    const [topic0, topic1 = 0n, topic2 = 0n, topic3 = 0n] =
      log.topics.map(BigInt);
    const record = {
      chainId,
      contractAddress: log.address,
      topic0,
      topic1,
      topic2,
      topic3,
      data: log.data,
      blockNumber: log.blockNumber,
      opCode: 0n,
      blockHash: BigInt(log.blockHash),
      txHash: BigInt(log.transactionHash),
      logIndex: BigInt(log.logIndex),
    };
    const data = encodeFunctionData({
      abi: g.abi,
      functionName: "react",
      args: [record],
    });
    if (firstStartCap === undefined && event === "StrategyControl") {
      // Add the intrinsic transaction cost so the callee receives the full 900k allowance.
      const bytes = Buffer.from(data.slice(2), "hex");
      const intrinsic = bytes.reduce(
        (sum, b) => sum + (b === 0 ? 4 : 16),
        21000,
      );
      if (process.env.LEAN_START_PROBE) {
        const prestate = await l.rpc("debug_traceCall",{from:sys,to:g.address,data},"latest",{tracer:"prestateTracer"});
        const storage = prestate[g.address.toLowerCase()].storage;
        const state = {code:await l.rpc("eth_getCode",g.address,"latest"),state:storage};
        fs.writeFileSync(
          process.env.LEAN_START_PROBE,
          stringify({
            transaction: {
              from: sys,
              to: g.address,
              data,
              gas: toHex(900000 + intrinsic),
            },
            overrides: { [g.address]: state, [sys]: { code: "0x00" } },
          }),
        );
      }
      try {
        await l.rpc(
          "eth_call",
          { from: sys, to: g.address, data, gas: toHex(675000 + intrinsic) },
          "latest",
        );
        firstStartCap = "PASS";
      } catch (err) {
        if (!/out of gas|outofgas/i.test(err.message)) throw err;
        firstStartCap = "OUT_OF_GAS";
      }
      if (!process.argv.includes("--model-only"))
        assert.equal(
          firstStartCap,
          "PASS",
          "first START exceeded delivery cap; stop before cycle 1",
        );
    }
    const rr = await l.tx("react", event, g.address, data, sys);
    for (const entry of rr.logs) {
      let decoded;
      try {
        decoded = decodeEventLog({ abi: g.abi, ...entry });
      } catch {
        continue;
      }
      if (decoded.eventName !== "Dispatch") continue;
      const payload = decoded.args.payload;
      const fixed =
        payload.slice(0, 10) +
        g.address.slice(2).padStart(64, "0") +
        payload.slice(74);
      const receipt = await b.tx(
        "callback",
        event,
        reg.address,
        fixed,
        proxy,
        870000n,
      );
      await deliver(receipt);
    }
  }
  async function deliver(receipt) {
    for (const log of receipt.logs) {
      const c = [v, reg, pair, yieldPool].find(
        (x) => x.address.toLowerCase() === log.address.toLowerCase(),
      );
      if (!c) continue;
      let e;
      try {
        e = decodeEventLog({ abi: c.abi, ...log });
      } catch {
        continue;
      }
      events.push(e.eventName);
      const kind = {
        StrategyControl: 4,
        Sync: 1,
        Swap: 2,
        UtilizationUpdated: 3,
      }[e.eventName];
      if (
        (kind !== undefined && (await filters(kind, c.address))) ||
        (e.eventName === "YieldRecallPage" &&
          (await g.read("recallPasses")) > 0n)
      )
        await react(log, cfg.baseSepolia.chainId, e.eventName);
    }
  }
  const vector = read("../../artifacts-v2/policy-vectors.json").cases.find(
    (c) => c.name === "optIn",
  ).policy;
  if (is004b && process.argv.includes("--price-exit")) {
    const { rehearsePriceExit } = await import("../../../scripts/local-price-exit.mjs");
    return rehearsePriceExit({ b, l, v, reg, shard, pair, dex, cash, asset, yieldPool, vector,
      cfg, sys, proxy, deliver, react, system: l.contract(sys, artifact("OperatorSystem").abi) });
  }
  if(rounds) {
    const origin=await chain(cfg.unichainSepolia.chainId,"origin");
    const {rehearse}=await import("../../../scripts/run004-local.mjs");
    if(is004b) { assert.equal(await g.read("callbackGas"),750000n); assert.equal(await shard.read("callbackGas"),500000n); }
    return rehearse({runId:is004b?"run-004b":"run-004",origin,b,l,g,shard,sys,proxy,reg,v,pair,dex,yieldPool,cash,asset,vector});
  }
  for (const id of [1, 2]) {
    const n = id === 1 ? 4n : 3n;
    const policy = {
      ...vector,
      tokenIn: cash.address,
      tokenOut: asset.address,
      pair: pair.address,
      adapter: dex.address,
      yieldAdapter: id === 1 ? yieldPool.address : zeroAddress,
      hotBufferSlices: id === 1 ? 2 : 0,
      yieldPerformanceFeeBps: id === 1 ? 1000 : 0,
      rules: {
        ...vector.rules,
        amountPerExecution: order,
        maxTotalSpend: order * n,
        maxExecutions: Number(n),
        maxReserveDropBps: id === 1 ? 1500 : 3000,
      },
    };
    await deliver(await v.write("createStrategy", policy, order * n));
    assert.equal(await v.read("nextId"), BigInt(id));
  }
  assert.equal(await g.read("activeCountByPool", pair.address), 2n);
  for (const k of [0, 1, 2, 4]) assert.ok(await filters(k));
  assert.ok(await filters(3, yieldPool.address));
  assert.equal((await health(1n)).hotBufferInRaw, 2n * order);
  assert.ok((await health(1n)).idleShares > 0n);
  await deliver(
    await yieldPool.write("configureLiquidity", maxUint256, 9200, false),
  );
  assert.ok(
    events.includes("YieldRecallApplied") && events.includes("YieldRedeemed"),
  );
  const recalled = await health(1n);
  assert.equal(recalled.idleShares, 0n);
  assert.equal(recalled.hotBufferInRaw, 4n * order);
  assert.equal(recalled.account.status, 1);
  const supply = await pair.read("totalSupply");
  await deliver(await pair.write("removeLiquidity", (supply * 22n) / 100n));
  assert.equal(await reg.read("latestEpoch", pair.address), 1n);
  assert.equal(events.filter((e) => e === "PoolRiskApplied").length, 1);
  for (const cycle of [1n, 2n]) {
    assert.equal(await g.read("cycle"), cycle - 1n, "missed slot: stop");
    await l.rpc("evm_mine");
    const h = await l.client.getBlock();
    await react(
      {
        topics: [cfg.reactiveLasna.cron100Topic0],
        address: cfg.reactiveLasna.cronEmitter,
        data: "0x",
        blockNumber: h.number,
        blockHash: h.hash,
        transactionHash: h.hash,
        logIndex: 0,
      },
      cfg.reactiveLasna.chainId,
      "Cron" + cycle,
    );
    assert.equal(await g.read("cycle"), cycle);
    assert.equal((await health(cycle)).account.cycle, cycle);
  }
  assert.ok(events.includes("DcaExecuted"));
  assert.equal((await health(1n)).account.status, 3);
  assert.equal((await health(1n)).account.spent, 0n);
  const second = await health(2n);
  assert.equal(second.account.spent, order);
  assert.equal(second.account.executions, 1);
  for (const id of [1n, 2n]) {
    await deliver(await v.write("cancelStrategy", id));
    const before = await cash.read("balanceOf", b.owner);
    await deliver(await v.write("withdrawFunds", id));
    assert.equal(
      (await cash.read("balanceOf", b.owner)) - before,
      id === 1n ? 4n * order : 2n * order,
    );
    if (id === 1n) assert.deepEqual((await health(2n)).account, second.account);
  }
  assert.equal(await g.read("activeCountByPool", pair.address), 0n);
  for (const k of [0, 1, 2]) assert.equal(await filters(k), false);
  assert.ok(await filters(4));
  if(withOps){
    const {operate}=await import("../../../scripts/sentinel-ops.mjs");
    const origin=await chain(cfg.ethereumSepolia.chainId,"origin");
    const external=await origin.deploy("RehearsalPool",[],"TriggerL1ShockRehearsal.s");
    const anchor=await origin.client.getBlockNumber();
    await origin.rpc("anvil_mine","0x50");
    await g.write("initCron");
    await g.write("provisionPool",pair.address);
    const policy={...vector,tokenIn:cash.address,tokenOut:asset.address,pair:pair.address,adapter:dex.address,
      yieldAdapter:zeroAddress,hotBufferSlices:0,yieldPerformanceFeeBps:0,rules:{...vector.rules,amountPerExecution:order,maxTotalSpend:order*3n,maxExecutions:3}};
    await cash.write("approve",v.address,order*3n);
    await deliver(await v.write("createStrategy",policy,order*3n));
    const id=await v.read("nextId");
    const sources=[{originChainId:BigInt(cfg.ethereumSepolia.chainId),sourceContract:external.address,sourceKind:0,guardAction:2,
      threshold:2000n,reference0:1000000n,reference1:10n**18n,vesting:false,startAfterBlock:anchor}];
    await reg.write("bindSources",id,sources);
    const conf={router:reg.address,vault:v.address,primaryGuardian:g.address,operator:l.owner,baseFrom:0,lasnaFrom:0,
      allowedSources:{[cfg.ethereumSepolia.chainId]:[external.address]},reserveTargetWei:{base:"10",lasna:"20"},retryAfterSeconds:1};
    const rpc=id=>({[cfg.baseSepolia.chainId]:b,[cfg.ethereumSepolia.chainId]:origin,[cfg.reactiveLasna.chainId]:l})[id].client;
    const submit=async(address,name,args)=>{
      assert.equal(address.toLowerCase(),shard.address.toLowerCase());
      const receipt=await shard.write(name,...args);
      return {mode:"confirmed",name,tx:receipt.transactionHash};
    };
    const ops=cmd=>operate(cmd,conf,rpc,submit);
    await b.rpc("anvil_mine","0x50");
    const attached=await ops("sync-attach");
    assert.equal(attached[0]?.name,"attach",stringify(attached));
    assert.ok((await ops("sync-attach"))[0].alreadyAttached);
    const shock=await external.write("drain");
    const log=shock.logs[0];
    const record={chainId:BigInt(cfg.ethereumSepolia.chainId),contractAddress:external.address,topic0:BigInt(log.topics[0]),
      topic1:0n,topic2:0n,topic3:0n,data:log.data,blockNumber:shock.blockNumber,blockHash:BigInt(shock.blockHash),
      txHash:BigInt(shock.transactionHash),logIndex:BigInt(log.logIndex),opCode:0n};
    await l.tx("react","external Sync",shard.address,encodeFunctionData({abi:shard.abi,functionName:"react",args:[record]}),sys);
    await l.rpc("anvil_mine","0x3");
    const retry=await ops("sync-retry");
    assert.equal(retry[0]?.name,"retry",stringify(retry));
    const payload=await l.contract(sys,artifact("OperatorSystem").abi).read("payload");
    await b.tx("callback","sentinel",reg.address,payload.slice(0,10)+shard.address.slice(2).padStart(64,"0")+payload.slice(74),proxy);
    assert.equal((await health(id)).account.status,3);
    await b.rpc("anvil_mine","0x50");
    assert.deepEqual(await ops("sync-retry"),[]);
    const payers=await ops("check-payers");
    assert.equal(payers.length,3);
    assert.ok(payers.every(p=>p.value===p.target && p.command.includes(p.payer)));
  }
  return {
    dataSource: "SIMULATED",
    freeService,
    firstStartCap,
    transport:
      (withOps ? "three" : "two") + " local Anvil nodes; injected Cron and mock Omni dispatch; excludes provider billing",
    transactions,
  };
}
try {
  console.log(stringify(await run()));
} finally {
  for (const child of children) child.kill();
}
