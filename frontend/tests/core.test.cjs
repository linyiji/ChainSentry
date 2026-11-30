const test = require("node:test"),
  assert = require("node:assert/strict");
const core = (p) => require("../.test-build/src/core/" + p + ".js");
const { decodeFunctionData, zeroAddress } = require("viem");
const vectors = require("../src/frozen/contracts/artifacts-v2/policy-vectors.json");
const { computePolicyHash, compileV2, compileV1 } = core("domain/policy");
for (const { name, policy, hash } of vectors.cases)
  test("frozen Solidity fingerprint " + name, () => {
    assert.equal(
      computePolicyHash(
        compileV2(policy, 100000000n),
        vectors.chainId,
        vectors.vault,
      ),
      hash,
    );
  });
const { scanPool, amountOut } = core("domain/poolMath");
test("the first 2% post-trade spot sale differs from average execution threshold", () => {
  const x = 1_000_000_000n,
    y = 1_000_000n,
    q = scanPool(x, y),
    hit = (v) => (x - amountOut(v, y, x)) * y * 100n <= 98n * x * (y + v);
  assert.ok(hit(q.postTradeSpot2pct));
  assert.ok(!hit(q.postTradeSpot2pct - 1n));
  assert.ok(q.averageFill2pct > q.postTradeSpot2pct);
});
const { executionEconomics, yieldBreakEven } = core("domain/economics");
test("total friction does not double-count partner fees; exact gas and cost limits", () => {
  const v = {
    grossRaw: 1000000n,
    monitoringAndCallbackRaw: 10n,
    estimatedFills: 2n,
    gasPriceWei: 2n,
    gasUnits: 2n,
    replenishGasUnits: 2n,
    replenishEvery: 2n,
    tokenRawPerNative: 10n ** 18n,
    feeBps: 10n,
    partnerShareBps: 2500n,
    dexImpactRaw: 9n,
    maxGasPriceWei: 2n,
    maxExecCostBps: 11n,
  };
  const c = executionEconomics(v);
  assert.equal(c.totalRaw, 1020n);
  assert.equal(c.partnerRaw, 250n);
  assert.ok(c.gasAllowed && c.costAllowed);
  const bad = executionEconomics({
    ...v,
    maxGasPriceWei: 1n,
    maxExecCostBps: 10n,
  });
  assert.ok(!bad.gasAllowed && !bad.costAllowed);
});
test("staged effective APY vs gas handles both recommendations and zero idle capital", () => {
  const y = {
    periods: 20,
    hotBufferSlices: 2,
    orderRaw: 100n,
    intervalSeconds: 60n,
    apyBps: 500n,
    performanceFeeBps: 1000n,
    depositGasRaw: 1000n,
    redeemGasRaw: 100n,
  };
  assert.equal(yieldBreakEven(y).suggestedYieldAdapter, zeroAddress);
  assert.ok(
    yieldBreakEven({
      ...y,
      orderRaw: 100000000000n,
      intervalSeconds: 86400n * 30n,
    }).netRaw > 0n,
  );
  assert.equal(yieldBreakEven({ ...y, hotBufferSlices: 20 }).gasRaw, 0n);
  const year = yieldBreakEven({
    ...y,
    periods: 3,
    orderRaw: 100000000n,
    intervalSeconds: 31536000n,
  });
  assert.ok(year.gainRaw >= 4999999n && year.gainRaw <= 5000000n);
});
const { observeStrategy, observeChains, canClaim, compilePolicyAndPrepare } =
  core("workflows/index");
const b = { id: "a", version: "1", seq: "5", status: 1 },
  l = {
    id: "a",
    version: "1",
    seq: "5",
    active: true,
    pending: false,
    riskRequestId: "rid",
    dynamicSubscriptions: true,
    credit: "0",
    nativeBalance: "99",
    debt: "0",
  };
test("control lag, pending request and explicit debt override cron flag", () => {
  assert.equal(observeStrategy(b, l).monitoring, "ACTIVE");
  assert.equal(
    observeStrategy(b, { ...l, seq: "4" }).monitoring,
    "SUBSCRIPTION_PENDING",
  );
  assert.equal(
    observeStrategy(b, { ...l, pending: true }).riskRequestId,
    "rid",
  );
  assert.equal(
    observeStrategy(b, { ...l, debt: "1" }).monitoring,
    "MONITORING_DEGRADED",
  );
  assert.equal(
    observeStrategy(b, { ...l, nativeBalance: null }).monitoring,
    "UNKNOWN",
  );
});
test("one or both RPCs timing out preserve the available chain", async () => {
  const fail = async () => {
    throw Error("timeout");
  };
  const a = await observeChains(async () => b, fail);
  assert.equal(a.baseState, 1);
  assert.equal(a.monitoring, "UNKNOWN");
  const c = await observeChains(fail, async () => l);
  assert.equal(c.baseState, "UNKNOWN");
  assert.equal(c.lasnaAvailable, true);
  assert.equal((await observeChains(fail, fail)).lasnaAvailable, false);
});
test("historical reader selects requested bytes32 and unsigned withdrawal keeps that ID", async () => {
  const id = "0x" + "12".repeat(32),
    owner = vectors.vault;
  const names = [];
  const client = {
    getBalance: async () => 0n,
    getChainId: async () => 84532,
    getBlockNumber: async () => 42n,
    getBlock: async () => ({ timestamp: 123n }),
    readContract: async (r) => {
      assert.equal(r.blockNumber, 42n);
      names.push(r.functionName);
      if (r.functionName === "currentId") return "0x" + "ff".repeat(32);
      if (r.functionName === "getStrategy") {
        assert.equal(r.args[0], id);
        return {
          owner,
          status: 6,
          remainingTokenIn: "20",
          claimableTokenOut: "0",
        };
      }
      if (r.functionName === "getReserves") return [2n, 3n];
      return 0n;
    },
  };
  const historic = await core("adapters/baseReader").baseState(
    null,
    id,
    client,
  );
  assert.ok(!names.includes("currentId"));
  assert.ok(canClaim(historic.strategy, owner));
  assert.ok(!canClaim({ ...historic.strategy, remainingTokenIn: "0" }, owner));
  const tx = core("adapters/unsignedCalls").unsignedCall(
    "V1",
    owner,
    "withdrawFunds",
    [id],
  );
  const abi =
    require("../.test-build/src/lib/abis/StrategyVault.js").default;
  assert.deepEqual(decodeFunctionData({ abi, data: tx.data }).args, [id]);
});
test("deduplicate and order within chain; missing coordinates do not become logs", () => {
  const { byChain, pathA, morningBrief } = core("domain/ledger");
  const a = {
      chainId: 84532,
      hash: "0x" + "ab".repeat(32),
      block: 999,
      index: 2,
    },
    early = { ...a, index: 0 };
  const r = byChain([
    a,
    { ...a, chainId: 5318007, block: 50 },
    early,
    a,
    { ...early, index: -1 },
  ]);
  assert.deepEqual(r.chains.get(84532), [early, a]);
  assert.equal(r.chains.get(5318007).length, 1);
  assert.equal(r.incomplete, 1);
  assert.deepEqual(morningBrief("s", [], 0n, "A").evidence, pathA);
  assert.match(pathA.inferred[1], /possible/);
});
test("V2 unsigned calls and independent health buckets", () => {
  const { vaultSnapshot } = core("adapters/v2"),
    { unsignedCall } = core("adapters/unsignedCalls");
  const p = compileV2(vectors.cases[1].policy, 10000n),
    to = vectors.vault;
  for (const [action, args, value] of [
    ["createStrategy", [p, 10000n], 3n],
    ["approve", [to, 10n], 0n],
    ["topUpStrategy", [1n, 2n], 0n],
    ...[
      "pauseStrategy",
      "resumeStrategy",
      "cancelStrategy",
      "withdrawFunds",
      "claimRawYieldShares",
    ].map((a) => [a, [7n], 0n]),
  ]) {
    const tx = unsignedCall("V2.1", to, action, args, value);
    assert.equal(tx.value, value);
    assert.equal(tx.chainId, 84532);
    assert.ok(tx.data.startsWith("0x"));
  }
  const s = vaultSnapshot({
    hotBufferInRaw: 22n,
    idlePrincipalCostRaw: 40n,
    estimatedIdleAssetsRaw: 45n,
    claimableInRaw: 0n,
    estimateKnown: false,
    callbackTank: { known: false, debt: 0n, reserves: 0n },
    chain: 84532n,
    atBlock: 5n,
    atTime: 6n,
  });
  assert.equal(s.claimableInRaw, 0n);
  assert.equal(s.estimatedIdleAssetsRaw, null);
  assert.equal(s.callbackTank.debt, null);
});
test("V1 rule compiler validates deployed cron limit", () => {
  const { preset } = require("../.test-build/src/lib/ruleSchema.js");
  const form = preset(0, {
    reserve0: "1000000000",
    reserve1: "1000000000000000000",
  });
  assert.throws(() => compileV1(form, 1n), /maxCron/);
  assert.ok(
    compilePolicyAndPrepare(
      { version: "V1", form, maxCronTriggers: 2n },
      vectors.vault,
    ).transaction.data,
  );
});
test("V2 structural event decoding follows the registered topic and named fields", () => {
  const { encodeEventTopics, encodeAbiParameters } = require("viem");
  const abi = require("../src/frozen/contracts/artifacts-v2/PoolRiskRegistry.abi.json");
  const name = "YieldRecallPage",
    f = abi.find((e) => e.name === name),
    adapter = vectors.vault;
  const topics = encodeEventTopics({
    abi,
    eventName: name,
    args: { adapter, page: 2n },
  });
  const data = encodeAbiParameters(
    f.inputs.filter((i) => !i.indexed),
    [3n, 5n],
  );
  const decoded = core("adapters/v2").decodeV2Log("PoolRiskRegistry", {
    topics,
    data,
  });
  assert.equal(decoded.args.page, 2n);
  assert.equal(decoded.args.strategiesWithShares, 5n);
  assert.throws(
    () => core("adapters/v2").decodeV2Log("StrategyVaultV2", { topics, data }),
    /Unknown event/,
  );
});
test("path A classification agrees with the archived sequencing-stage finding", () => {
  const raw = require("../src/frozen/evidence/runs/run-003-full-mvp/drain-reactive-trace.json");
  const { pathA } = core("domain/ledger");
  assert.ok(
    raw.findings.some(
      (f) => f.verdict === pathA.sequencingVerdict && f.confidence === "proven",
    ),
  );
  assert.ok(
    raw.findings.some(
      (f) => f.stage === "reaction" && f.confidence === "cannot_prove",
    ),
  );
});

test("Base history spans a multi-minute strategy and pages without gaps at 200ms cadence", async () => {
  const { readHistoryPage } = core("adapters/historyWindow");
  const chunks = [];
  const readLogs = async (from, to) => {
    chunks.push([from, to]);
    return [1000n, 1510n, 1720n].filter((n) => n >= from && n <= to);
  };
  const readTime = async (n) => 1700000000n + n / 5n;
  const page = await readHistoryPage(1800n, readLogs, readTime);
  assert.deepEqual(page.logs, [1000n, 1510n, 1720n]);
  assert.equal(page.fromTimestamp, await readTime(301n));
  assert.equal(page.toTimestamp, await readTime(1800n));
  assert.ok(
    chunks.every(
      ([from, to], i) =>
        to - from < 190n && (!i || from === chunks[i - 1][1] + 1n),
    ),
  );
  const older = await readHistoryPage(page.fromBlock - 1n, readLogs, readTime);
  assert.equal(older.fromBlock, 0n);
  assert.equal(older.toBlock + 1n, page.fromBlock);
});

test("directions follow immutable pair ordering and matching yield underlying", () => {
  const { directionalPolicy } = core("domain/policy");
  const p = compileV2(vectors.cases[1].policy, 2000000000n);
  const route = {
    pair: p.pair,
    token0: p.tokenIn,
    token1: p.tokenOut,
    riskAsset: p.tokenOut,
  };
  assert.equal(
    directionalPolicy(p, "ACCUMULATE", route).yieldAdapter,
    p.yieldAdapter,
  );
  assert.throws(() => directionalPolicy(p, "DISTRIBUTE", route));
  const sell = { ...p, tokenIn: p.tokenOut, tokenOut: p.tokenIn };
  const reversed = { ...route, token0: sell.tokenIn, token1: sell.tokenOut };
  assert.equal(
    directionalPolicy(sell, "DISTRIBUTE", reversed).yieldAdapter,
    zeroAddress,
  );
});

test("reanchor requires risk pause, 10 seconds, both floors and safe selling pressure", () => {
  const { reanchorProposal } = core("workflows/index");
  const m = {
    pausedAt: 10n,
    nowTimestamp: 20n,
    reserve0: 101n,
    reserve1: 101n,
    floor0: 100n,
    floor1: 100n,
    netSell: 4n,
    maxNetSell: 5n,
  };
  for (const [s, change] of [
    [2, {}],
    [3, { nowTimestamp: 19n }],
    [3, { reserve0: 100n }],
    [3, { reserve1: 99n }],
    [3, { netSell: 5n }],
  ]) {
    assert.equal(
      reanchorProposal(7n, vectors.vault, s, { ...m, ...change }).proposal,
      null,
    );
  }
  const r = reanchorProposal(7n, vectors.vault, 3, m);
  assert.equal(r.autoReanchorReady, true);
  assert.equal(
    r.proposal.data,
    "0xe2bff5e6" + (7).toString(16).padStart(64, "0"),
  );
});
test("fuel estimates isolate native units, evidence gaps and existing debt", () => {
  const { evaluateFuelRunway: f } = core("domain/economics");
  const t = { known: true, nativeBalance: 9n, reserves: 2n, debt: 0n };
  assert.deepEqual(f(t, 3n), { health: "HEALTHY", cycles: 3n });
  assert.equal(f(t, 5n).health, "LOW_RUNWAY");
  assert.equal(f({ ...t, debt: 1n }, 5n).health, "DEBT_STARVED");
  assert.equal(f({ ...t, nativeBalance: null }, 1n).health, "UNKNOWN");
  assert.equal(f({ ...t, known: false }, 1n).cycles, null);
});
test("external fuel deposits select the provider chain and version-specific payer", () => {
  const { prepareFuelDeposit } = core("adapters/unsignedCalls");
  const {
    networks,
    vault,
    guardian,
  } = require("../.test-build/src/lib/network.js");
  const dep = {
    registry: vectors.vault,
    guardian: vectors.cases[0].policy.adapter,
  };
  for (const v of ["V1", "V2.1"])
    for (const side of ["base", "lasna"]) {
      const tx = prepareFuelDeposit(v, side, 11n, dep);
      assert.equal(tx.chainId, side === "base" ? 84532 : 5318007);
      assert.equal(
        tx.to,
        side === "base"
          ? networks.baseSepolia.callbackProxy
          : networks.reactiveLasna.systemContract,
      );
      const payer =
        v === "V1"
          ? side === "base"
            ? vault
            : guardian
          : side === "base"
            ? dep.registry
            : dep.guardian;
      assert.equal(tx.data.slice(-40), payer.slice(2).toLowerCase());
      assert.equal(tx.value, 11n);
      assert.equal(
        tx.data.slice(0, 10),
        require("viem").toFunctionSelector("depositTo(address)"),
      );
    }
});
