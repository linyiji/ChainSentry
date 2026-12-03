import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  capture,
  assess,
  receipts,
  render,
  slowControl,
  summary,
} from "./run004-benchmark.mjs";
import { signalKey } from "./sentinel-ops.mjs";
import { viem, chains } from "./run004-rpc.mjs";
import { inspect } from "./run004-preflight.mjs";

const [U, B, L] = chains.map(([n]) => n.chainId);
const addr = (i) => viem.padHex(viem.toHex(i), { size: 20 }),
  hash = (i) => viem.padHex(viem.toHex(i), { size: 32 });
const cfg = {
  router: addr(1),
  sentinel: addr(2),
  primaryGuardian: addr(3),
  vault: addr(4),
  timeoutMs: 1,
  pollMs: 1,
};
const r = {
  label: "hard",
  branch: "A",
  id: "1",
  version: 1,
  source: addr(5),
  netInputRaw: "5000",
  tokenInIndex: 0,
};
const sig = {
  strategyId: 1n,
  version: 1,
  bundle: hash(1),
  source: {
    originChainId: BigInt(U),
    sourceContract: r.source,
    sourceKind: 0,
    guardAction: 2,
  },
  originBlock: 11n,
  originTx: 1n,
  originIndex: 0n,
  observedValue: 2200n,
};
const key = signalKey(cfg.router, sig);
const evt = (chain, address, name, args, tx, block, index = 0) => ({
  chain,
  address,
  name,
  args,
  tx: hash(tx),
  block: String(block),
  index,
  url: "https://example.test/" + tx,
  seenMs: block * 100,
  timestamp: block,
  blockHash: hash(block),
});
const meta = {
  strategyId: 1n,
  configVersion: 1,
  controlSeq: 2n,
  riskEpoch: 0n,
  cycleId: 1n,
  reasonCode: 17,
  grossRaw: 0n,
  netRaw: 0n,
  feeRaw: 0n,
  assetOutRaw: 0n,
};
const hard = [
  evt(U, r.source, "Sync", { reserve0: 78000n, reserve1: 780000n }, 1, 11),
  evt(
    L,
    cfg.sentinel,
    "Dispatch",
    { signal: sig, payloadHash: hash(50) },
    2,
    12,
  ),
  evt(
    B,
    cfg.vault,
    "StrategyControl",
    {
      id: 1n,
      pair: addr(6),
      control: {
        version: 1,
        seq: 2n,
        status: 3,
        baseline0: 1n,
        baseline1: 1n,
        yieldAdapter: addr(0),
        eventBudget: 5,
        cronBudget: 4,
      },
      meta,
    },
    3,
    13,
  ),
  evt(
    B,
    cfg.router,
    "SignalCoordinate",
    { key, originTx: 1n, originIndex: 0n, version: 1 },
    3,
    13,
    1,
  ),
  evt(
    B,
    cfg.router,
    "CrossChainGuardTriggered",
    {
      strategyId: 1n,
      originChainId: BigInt(U),
      sourceContract: r.source,
      originBlockNumber: 11n,
      sourceKind: 0,
      guardAction: 2,
      observedValue: 2200n,
      crossChainBundleHash: hash(14),
    },
    3,
    13,
    2,
  ),
];
const artifact = (file, name = file) =>
  JSON.parse(
    readFileSync(
      new URL(`../contracts/out/${file}.sol/${name}.json`, import.meta.url),
    ),
  ).abi;
const eventAbi = [
  ...artifact("TriggerL1ShockRehearsal.s", "RehearsalPool"),
  ...artifact("CrossChainSentinelReactive"),
  ...artifact("SentinelSignalRouter", "SentinelVault"),
  ...artifact("SentinelSignalRouter"),
];
function raw(e) {
  const item = eventAbi.find((i) => i.type === "event" && i.name === e.name);
  const data = item.inputs.filter((i) => !i.indexed);
  return {
    address: e.address,
    data: viem.encodeAbiParameters(
      data,
      data.map((i) => e.args[i.name]),
    ),
    topics: viem.encodeEventTopics({
      abi: [item],
      eventName: e.name,
      args: e.args,
    }),
    blockHash: e.blockHash,
    blockNumber: BigInt(e.block),
    logIndex: e.index,
    transactionHash: e.tx,
    removed: false,
  };
}

test("receipt backfill preserves block time and leaves unobserved latency empty", () => {
  const blockOnly = hard.map(e => ({ ...e, seenMs: null }));
  const outcome = assess(cfg, r, blockOnly);
  assert.equal(outcome.complete, true);
  assert.equal(outcome.chainDeltaSeconds, 2);
  assert.equal(outcome.observedDeltaMs, null);
  assert.deepEqual(summary([{ ...r, ...outcome }]).A.observerMs, [null, null, null]);
  assert.equal(slowControl([100n, 200n], [78n, 156n], 10n, null).guardObservedBeforeModeledSlice, false);
});

test("armed capture decodes wire logs, verifies receipts and reports a modeled slow quote", async () => {
  const wire = hard.map(raw);
  const clients = chains.map(([n]) => {
    let head = 10n;
    return {
      getBlockNumber: async () => {
        const old = head;
        head = 14n;
        return old;
      },
      getLogs: async () => wire.filter((_, i) => hard[i].chain === n.chainId),
      getBlock: async ({ blockNumber }) => ({
        hash: hash(blockNumber),
        timestamp: blockNumber,
      }),
      getTransactionReceipt: async ({ hash: tx }) => ({
        status: "success",
        blockHash: hard.find((e) => e.tx === tx).blockHash,
      }),
      readContract: async ({ functionName, blockNumber }) =>
        functionName === "getReserves"
          ? [100000n, 1000000n]
          : {
              account: {
                status: blockNumber === 10n ? 1 : 3,
                version: 1,
                seq: 2n,
                spent: 0n,
              },
              hotBufferInRaw: 100n,
            },
    };
  });
  const row = { ...r, complete: false, events: [] };
  await capture(cfg, r, clients, row, () => {});
  await receipts(row, clients);
  assert.equal(row.complete, true);
  assert.equal(row.receipts.length, 3);
  assert.equal(row.chainDeltaSeconds, 2);
  assert.ok(row.control.outputShortfallRaw > 0n);
  assert.match(render([row]), /Simulated 8 s/);
});
test("mismatched coordinates and missing Base pause cannot count as a three-hop success", () => {
  for (const i of [0, 1, 2, 3, 4])
    assert.equal(
      assess(
        cfg,
        r,
        hard.filter((_, n) => n !== i),
      ).complete,
      false,
    );
  const fallback = {
    ...hard[2],
    args: { ...hard[2].args, meta: { ...meta, reasonCode: 1 } },
  };
  assert.equal(assess(cfg, r, [hard[0], fallback]).fallback, fallback.url);
  const retry = evt(
    L,
    cfg.sentinel,
    "RetryRequested",
    { payloadHash: hash(50) },
    7,
    13,
  );
  assert.deepEqual(assess(cfg, r, [...hard, retry]).retries, [retry.url]);
});
test("utilization branch requires keyed recall, actual net redemption and later same-version fill", () => {
  const recall = { ...r, branch: "B" },
    o = evt(B, r.source, "UtilizationUpdated", { utilizationBps: 9200 }, 4, 30);
  const events = [
    o,
    evt(
      L,
      cfg.primaryGuardian,
      "SourceObserved",
      {
        chainId: BigInt(B),
        emitter: r.source,
        sourceBlock: 30n,
        transactionHash: o.tx,
        blockHash: o.blockHash,
        logIndex: 0n,
        key,
      },
      5,
      31,
    ),
    evt(
      L,
      cfg.primaryGuardian,
      "YieldRecallRequested",
      { adapter: r.source, key },
      5,
      31,
      1,
    ),
    evt(L, cfg.primaryGuardian, "Dispatch", { key }, 5, 31, 2),
    evt(
      B,
      cfg.router,
      "YieldRecallApplied",
      { adapter: r.source, messageId: key },
      6,
      32,
    ),
    evt(
      B,
      cfg.vault,
      "YieldRedeemed",
      { adapter: r.source, id: 1n, assets: 198n, fee: 3n },
      6,
      32,
      1,
    ),
    evt(
      B,
      cfg.vault,
      "DcaExecuted",
      { meta: { ...meta, grossRaw: 5n } },
      7,
      33,
    ),
  ];
  assert.equal(assess(cfg, recall, events).netRedeemedRaw, "195");
  assert.equal(assess(cfg, recall, events.slice(0, -1)).complete, false);
});
test("recovered local coordinate needs subsequent attributable soft skip and budget exhaustion", () => {
  const local = { ...sig, source: { ...sig.source, originChainId: BigInt(B) } };
  const soft = (i) => ({
    ...local,
    originTx: BigInt(i),
    source: { ...local.source, guardAction: 1 },
  });
  const events = [
    { ...hard[0], chain: B },
    evt(L, cfg.sentinel, "Dispatch", { signal: local }, 2, 12),
    evt(
      B,
      cfg.router,
      "LocalRiskCleared",
      { id: 1n, key: signalKey(cfg.router, local) },
      3,
      13,
    ),
  ];
  for (const i of [20, 30])
    events.push(
      evt(L, cfg.sentinel, "Dispatch", { signal: soft(i) }, i, i),
      evt(
        B,
        cfg.router,
        "SignalCoordinate",
        { key: signalKey(cfg.router, soft(i)) },
        i + 1,
        i + 1,
      ),
      evt(
        B,
        cfg.router,
        i === 20 ? "ExternalTickSkipped" : "SoftSkipBudgetReached",
        { id: 1n, version: 1, cycle: BigInt(i) },
        i + 2,
        i + 2,
      ),
    );
  assert.equal(assess(cfg, { ...r, branch: "C" }, events).complete, true);
  assert.equal(
    assess(cfg, { ...r, branch: "C" }, events.slice(0, -1)).complete,
    false,
  );
});
test("stats retain failures and signed clock skew; slow scenario uses integer AMM rounding", () => {
  const g = summary([
    { branch: "A", complete: false },
    {
      branch: "A",
      complete: true,
      chainDeltaSeconds: -1,
      observedDeltaMs: 1500,
    },
  ]).A;
  assert.equal(g.completionRate, 0.5);
  assert.deepEqual(g.blockSeconds, [-1, -1, -1]);
  const c = slowControl([10000, 10000], [7800, 7800], 1000, 3500);
  assert.equal(c.cleanOutRaw, 906n);
  assert.equal(c.guardObservedBeforeModeledSlice, false);
});
test("preflight fails independently for missing finalized data and an underfunded account", async () => {
  const rpc = {
    getChainId: async () => U,
    getBlock: async ({ blockTag }) => {
      if (blockTag === "finalized") throw Error("unsupported");
      return { number: 2000n, hash: hash(1), timestamp: 1n };
    },
    getCode: async () => "0x01",
    readContract: async () => 0n,
    getBalance: async () => 4n,
  };
  const result = await inspect(chains[0], [addr(1)], rpc);
  assert.equal(result.ready, false);
  assert.equal(result.finalized, null);
  assert.equal(result.wallets[0].shortfallWei, viem.parseEther("0.02") - 4n);
});
