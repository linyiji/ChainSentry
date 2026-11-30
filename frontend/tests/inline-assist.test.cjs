const test = require("node:test");
const assert = require("node:assert/strict");
const { assist } = require("../.test-build/src/lib/ai-assist");
const {
  initialSession: s,
  pools,
} = require("../.test-build/src/lib/product-session");
const {
  calcBuilderEconomics,
  calcTreasuryDistribution,
} = require("../.test-build/src/lib/sentinel-core");
test("inline compilation blocks social triggers and applies local guard limits before changing a draft", () => {
  assert.equal(
    assist.compileStrategyIntent("马斯克发推特就加仓", s).blocked,
    true,
  );
  assert.equal(
    assist.compileStrategyIntent("120 USDC 分 12 期，撤池 80% 暂停", s).blocked,
    true,
  );
  const r = assist.compileStrategyIntent(
    "3000 USDC 分 20 期，每2天买入，开启生息",
    s,
  );
  assert.equal(r.patch.draft.days, 2);
  assert.equal(r.patch.draft.useYield, true);
  assert.ok(
    Object.keys(r.explicitFields).length &&
      Object.keys(r.inferredDefaults).length,
  );
});
test("market diagnostics order model impact by ticket size and never recommend a pending execution pool", () => {
  const p = pools[0],
    q = assist.diagnosePoolMarket(p, pools, s.watchedSources);
  assert.ok(
    q.impacts[0].pct < q.impacts[1].pct && q.impacts[1].pct < q.impacts[2].pct,
  );
  assert.equal(q.peerRatio, 145);
  assert.equal(q.recommendation.poolId, p.id);
  assert.equal(
    assist.diagnosePoolMarket({ ...p, mode: "PENDING_INSPECT" }, pools, [])
      .recommendation,
    null,
  );
});
test("audit offers an escrow patch for uneconomic yield and portfolio attribution preserves observed issues", () => {
  const e = calcBuilderEconomics({
    direction: "ACCUMULATE",
    inSym: "mUSDC",
    amount: 120,
    slices: 12,
    intervalDays: 1,
    yieldRequested: true,
    hotSlicesRequested: 2,
    gasGwei: 1,
  });
  const sell = calcTreasuryDistribution({
    pool: pools[0],
    amount: 1,
    slices: 12,
    hours: 24,
    impactCapPct: 1,
  });
  assert.ok(
    assist
      .auditStrategyDraft(s, pools[0], { e, sell })
      .some((note) => note.draft?.useYield === false),
  );
  assert.equal(
    assist.analyzePortfolioComparison(
      [{ id: "3", status: "ACTIVE", issue: "回调失败" }],
      "run004",
    ).action,
    "核对凭证",
  );
});
