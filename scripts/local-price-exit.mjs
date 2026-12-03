// Local-only controlled pool. The runtime and all signing accounts come from lean-run's child Anvils.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { encodeFunctionData, formatUnits, parseEventLogs } = require("viem");

export async function rehearsePriceExit({
  b,
  l,
  v,
  reg,
  shard,
  pair,
  dex,
  cash,
  asset,
  yieldPool,
  vector,
  cfg,
  sys,
  proxy,
  deliver,
  react,
  system,
}) {
  for (const chain of [b, l])
    assert.equal(new URL(chain.endpoint).hostname, "127.0.0.1");
  const chainId = cfg.baseSepolia.chainId;
  const receipts = {};
  // CLI drives straight through. In the workspace each next operation waits for its own click.
  const checkpoint = async (next, details = {}) => {
    if (!process.send) return;
    const resume = next === "done" ? null : new Promise((resolve) => process.once("message", resolve));
    process.send(JSON.parse(JSON.stringify({next,receipts,...details},(_,v)=>typeof v==="bigint"?String(v):v)));
    if (resume) assert.equal(await resume,next);
  };
  const unit = 10n ** 6n,
    amount = 120n * unit;
  const policy = {
    ...vector,
    tokenIn: cash.address,
    tokenOut: asset.address,
    pair: pair.address,
    adapter: dex.address,
    yieldAdapter: yieldPool.address,
    rules: {
      ...vector.rules,
      amountPerExecution: 10n * unit,
      maxTotalSpend: amount,
      maxExecutions: 12,
      minInterval: 60,
      slippageBps: 600,
    },
  };
  const index = await b.deploy("LocalPriceIndex", [pair.address]);
  const anchor = await pair.read("getReserves");
  await cash.write("mint", b.owner, amount);
  await checkpoint("approve");
  receipts.approve = (
    await cash.write("approve", v.address, amount)
  ).transactionHash;
  await checkpoint("create");
  const created = await v.write("createStrategy", policy, amount);
  receipts.create = created.transactionHash;
  const [
    {
      args: { id, policyHash },
    },
  ] = parseEventLogs({
    abi: v.abi,
    logs: created.logs,
    eventName: "StrategyCreated",
  });
  const state = () => v.read("getVaultHealthSnapshot", id);
  const funded = await state();
  assert.deepEqual([funded.account.r0, funded.account.r1], anchor);
  assert.ok(funded.idleShares > 0n);
  await deliver(created);
  const sources = [
    {
      originChainId: BigInt(chainId),
      sourceContract: index.address,
      sourceKind: 0,
      guardAction: 3,
      threshold: 1000n,
      reference0: 10000n,
      reference1: 10000n,
      vesting: false,
      startAfterBlock: created.blockNumber,
    },
  ];
  await checkpoint("bind",{id,hot:formatUnits(funded.hotBufferInRaw,6),status:"ACTIVE"});
  receipts.bind = (await reg.write("bindSources", id, sources)).transactionHash;
  await checkpoint("attach");
  receipts.attach = (
    await shard.write("attach", id, funded.account.version, policyHash, sources)
  ).transactionHash;
  const topic = await shard.read("topic", sources[0]);
  const refs = () => shard.read("ownedRefs", id, chainId, index.address, topic);
  assert.equal(await refs(), 1n);
  assert.equal(
    await shard.read("attachedCommitment", id),
    await reg.read("commitments", id, funded.account.version),
  );

  const data = (a, fn, args) =>
    encodeFunctionData({ abi: a.abi, functionName: fn, args });
  const relay = async (log) => {
    const [topic0, topic1 = 0n, topic2 = 0n, topic3 = 0n] =
      log.topics.map(BigInt);
    return l.tx(
      "react",
      "price-exit",
      shard.address,
      data(shard, "react", [
        {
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
          logIndex: log.logIndex,
        },
      ]),
      sys,
    );
  };
  const observe = async (label) => {
    const sample = await index.write("sample");
    receipts[label + "Sample"] = sample.transactionHash;
    const reaction = await relay(sample.logs[0]);
    receipts[label + "Reaction"] = reaction.transactionHash;
    return parseEventLogs({
      abi: shard.abi,
      logs: reaction.logs,
      eventName: "Dispatch",
    });
  };
  const trader = (await b.rpc("eth_accounts"))[1];
  async function shock(label, token, quantity) {
    await token.write("mint", trader, quantity);
    await b.tx(
      "shock",
      "allowance",
      token.address,
      data(token, "approve", [pair.address, quantity]),
      trader,
    );
    const latest = await b.client.getBlock();
    const swap = await b.tx(
      "shock",
      label,
      pair.address,
      data(pair, "swapExactTokensForTokens", [
        token.address,
        quantity,
        1n,
        trader,
        latest.timestamp + 300n,
      ]),
      trader,
    );
    receipts[label + "Swap"] = swap.transactionHash;
    await deliver(swap);
    const [x, y] = await pair.read("getReserves");
    return {
      cash: x,
      asset: y,
      price: formatUnits((x * 10n ** 18n) / y, 6),
      relativeBps: (x * anchor[1] * 10000n) / (y * anchor[0]),
    };
  }
  await checkpoint("up",{monitoring:true});
  const up = await shock("up", cash, 2500n * unit);
  assert.ok(up.relativeBps >= 10500n);
  assert.equal((await observe("up")).length, 0);
  assert.equal((await state()).account.executions, 0);
  // Local Cron transport only. The price signal itself must never grant an early fill.
  const now = (await b.client.getBlock()).timestamp;
  const due = (await state()).account.nextTime;
  if (now < due) await b.rpc("evm_setNextBlockTimestamp", Number(due));
  await b.rpc("evm_mine");
  const baseTime = (await b.client.getBlock()).timestamp;
  if ((await l.client.getBlock()).timestamp < baseTime)
    await l.rpc("evm_setNextBlockTimestamp", Number(baseTime));
  await l.rpc("evm_mine");
  const tick = await l.client.getBlock();
  const from = await b.client.getBlockNumber();
  await react(
    {
      topics: [cfg.reactiveLasna.cron100Topic0],
      address: cfg.reactiveLasna.cronEmitter,
      data: "0x",
      blockNumber: tick.number,
      blockHash: tick.hash,
      transactionHash: tick.hash,
      logIndex: 0,
    },
    cfg.reactiveLasna.chainId,
    "Cron1",
  );
  const filled = await state();
  assert.equal(filled.account.executions, 1);
  assert.equal(filled.account.status, 1);
  assert.equal(filled.account.spent, 10n * unit);
  const [fill] = parseEventLogs({
    abi: v.abi,
    eventName: "DcaExecuted",
    logs: await b.client.getLogs({
      address: v.address,
      fromBlock: from + 1n,
      toBlock: "latest",
    }),
  });
  receipts.scheduledFill = fill.transactionHash;
  await checkpoint("down",{upPrice:up.price,spent:formatUnits(filled.account.spent,6),hot:formatUnits(filled.hotBufferInRaw,6),bought:formatUnits(filled.account.bought,18)});
  const down = await shock("down", asset, 42n * 10n ** 17n);
  assert.ok(down.relativeBps <= 9000n);
  const [dispatch] = await observe("down");
  assert.equal(dispatch.args.signal.strategyId, id);
  const payload = await system.read("payload");
  assert.equal(
    (await system.read("sender")).toLowerCase(),
    shard.address.toLowerCase(),
  );
  const call =
    payload.slice(0, 10) +
    shard.address.slice(2).padStart(64, "0") +
    payload.slice(74);
  const pause = await b.tx(
    "callback",
    "recall and pause",
    reg.address,
    call,
    proxy,
    500000n,
  );
  receipts.pauseAndRecall = pause.transactionHash;
  const stopped = await state();
  assert.equal(stopped.account.status, 3);
  assert.equal(stopped.idleShares, 0n);
  assert.equal(stopped.hotBufferInRaw, amount - filled.account.spent);
  assert.equal(stopped.account.spent, filled.account.spent);
  assert.equal(stopped.account.bought, filled.account.bought);
  const [control] = parseEventLogs({
    abi: v.abi,
    eventName: "StrategyControl",
    logs: pause.logs,
  });
  await relay(control);
  assert.equal(await refs(), 0n);
  await checkpoint("done",{downPrice:down.price,hot:formatUnits(stopped.hotBufferInRaw,6),status:"PAUSED_RISK",monitoring:false});
  return {
    dataSource: "SIMULATED",
    strategyId: id,
    anchorPrice: formatUnits((anchor[0] * 10n ** 18n) / anchor[1], 6),
    up,
    down,
    totalMUSDC: 120,
    hotAtCreation: formatUnits(funded.hotBufferInRaw, 6),
    hotBeforeRecall: formatUnits(filled.hotBufferInRaw, 6),
    hotAfterRecall: formatUnits(stopped.hotBufferInRaw, 6),
    retainedMWETH: formatUnits(stopped.account.bought, 18),
    status: "PAUSED_RISK",
    receipts,
  };
}
