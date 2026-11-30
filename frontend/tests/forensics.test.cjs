const test = require("node:test"),
  assert = require("node:assert/strict");
const React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server");
const {
  Locale,
  english,
  Localized,
} = require("../.test-build/src/app/prototype/locale");
const {
  GasEvidence,
  DeploymentMatrix,
  Reconciliation,
  ArchiveLedger,
  Inspector,
  sampleFor,
  Custody,
} = require("../.test-build/src/app/prototype/Forensics");
const {
  resolveDeployment,
} = require("../.test-build/src/lib/workstation-deployment");
const { explorerHref } = require("../.test-build/src/app/prototype/explorer");
const { parseAiIntent } = require("../.test-build/src/lib/sentinel-core");
const summary = require("../src/frozen/evidence/run-004/summary.json"),
  ledger = require("../src/frozen/evidence/run-004/cost-ledger.json");
const render = (lang, component, props) =>
  renderToStaticMarkup(
    React.createElement(
      Locale.Provider,
      { value: lang },
      React.createElement(component, props),
    ),
  );
test("gas rows distinguish a mined outer receipt from four fork measurements", () => {
  const html = render("en", GasEvidence);
  for (const limit of ["500,000", "600,000", "750,000", "900,000"])
    assert.ok(html.includes(limit));
  assert.equal(html.match(/405,761/g).length, 3);
  assert.equal(html.match(/385,999/g).length, 2);
  assert.ok(html.includes("ONCHAIN_LIVE"));
  assert.equal(html.match(/SIMULATED/g).length, 4);
});
test("verified runtime and exact wallet ledger render at their recorded blocks", () => {
  const m = render("en", DeploymentMatrix);
  assert.match(m, /SentinelVault/);
  assert.match(m, /24,534/);
  assert.match(m, />42</);
  const html = render("en", Reconciliation);
  assert.equal(ledger.wallets.length, 4);
  assert.equal(ledger.transactions.length, 155);
  for (const w of ledger.wallets) {
    assert.equal(w.unattributedDeltaWei, "0");
    for (const f of ["openingWei", "closingWei", "closingBlockHash"])
      assert.ok(html.includes(w[f]));
  }
});
test("archive rendering preserves four categories and separates proof from causal inference", () => {
  const html = render("en", ArchiveLedger);
  for (const word of [
    "Ledger &amp; fill",
    "Risk &amp; defense",
    "Lifecycle &amp; state",
    "Engine &amp; cost",
    "proven",
    "inferred",
    "ARCHIVE_RUN003",
  ])
    assert.ok(html.includes(word), word);
});
for (const [branch, value, selector, event] of [
  ["A", "780000", "0x326b8349", "CrossChainGuardTriggered"],
  ["B", "9200", "0xe1a7c3d5", "YieldRedeemed"],
  ["C", "780000", "0x326b8349", "LocalRiskCleared"],
]) {
  test(
    "inspector decodes archived " +
      branch +
      " coordinates and dispatched calldata",
    () => {
      const { s, words, base, payload, gas, target, destination, dispatch } =
        sampleFor(branch);
      assert.equal(words[0], value);
      assert.equal(payload.slice(0, 10), selector);
      assert.equal(base.name, event);
      assert.equal(gas, "500000");
      assert.equal(destination, "84532");
      assert.equal(target.toLowerCase(), summary.router.toLowerCase());
      if (branch === "B") assert.equal(payload, dispatch.args.payload);
      if (branch === "C") assert.deepEqual(s.refs, ["1", "1"]);
      for (const h of s.hops)
        assert.ok(h.logs.some((l) => l.index === h.index));
      assert.ok(
        render("en", Inspector, { initialBranch: branch }).includes(
          explorerHref(s.hops[0].url),
        ),
      );
    },
  );
}
test("both locales preserve technical bytes and distinguish custody now from proposed wallet custody", () => {
  assert.equal(english("资金账单"), "Statements");
  assert.match(render("zh", Custody), /尚未部署/);
  assert.match(render("en", Custody), /not deployed/);
  const show = (lang) =>
    render(lang, Localized, {
      children: React.createElement(
        "button",
        { "aria-label": "下一页" },
        "发布策略",
      ),
    });
  assert.match(show("en"), /Next.*Publish strategy/);
  assert.match(show("zh"), /下一页.*发布策略/);
  const buy = parseAiIntent(
    "Buy with 120 USDC over 12 installments daily, reserve drop 15%",
  );
  assert.equal(buy.plan.slices, 12);
  assert.equal(buy.plan.intervalDays, 1);
  assert.equal(buy.plan.dropPct, 15);
  assert.equal(
    parseAiIntent("Sell 0.12 mWETH over 12 installments weekly").plan.direction,
    "DISTRIBUTE",
  );
  assert.equal(parseAiIntent("Buy when Musk tweets").blocked, true);
});
test("partial public evidence stays locked even with all four matching identities; each identity is required", () => {
  const r = {
    baseSepolia: {
      sentinelVault: summary.vault,
      sentinelSignalRouter: summary.router,
    },
    reactiveLasna: {
      crossChainSentinelReactive: summary.sentinel,
      primaryGuardian: summary.primaryGuardian,
    },
  };
  assert.equal(resolveDeployment(r, summary).ready, false);
  for (const [net, vals] of Object.entries(r))
    for (const field of Object.keys(vals)) {
      const modified = structuredClone(r);
      delete modified[net][field];
      assert.equal(
        resolveDeployment(modified, { ...summary, status: "FINALIZED_LIVE" })
          .ready,
        false,
      );
    }
});
