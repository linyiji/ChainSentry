const test = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { Landing } = require("../.test-build/src/components/landing/Landing");
const {
  landingEvidence,
} = require("../.test-build/src/components/landing/evidence");
const raw = require("../src/frozen/evidence/run-004/summary.json");
const archive = require("../src/lib/run.json");
const networks = require("../src/frozen/config/networks.json");
const render = (evidence = landingEvidence) =>
  renderToStaticMarkup(createElement(Landing, { evidence }));

test("homepage takes visitors from the terminal to tool comparison, engine, receipts and MCP", () => {
  const html = render();
  let last = -1;
  for (const id of [
    "workstation",
    "comparison",
    "engine",
    "scenarios",
    "agents",
  ]) {
    const index = html.indexOf('id="' + id + '"');
    assert.ok(index > last);
    last = index;
    assert.ok(html.includes('href="#' + id + '"'));
  }
  assert.match(html, /href="\/terminal"[^>]*>Launch Workstation/);
  assert.doesNotMatch(html, /href="\/prototype/);
  for (const caption of [
    "Strategy tool comparison",
    "Automation architecture comparison",
  ]) {
    assert.ok(html.includes('<table aria-label="' + caption + '"'));
  }
  assert.match(html, /guardian_prepare_transaction/);
});
test("public scenarios link every recorded hop and keep the unforwarded drain separate", () => {
  const html = render()
    .split('<section id="scenarios">')[1]
    .split("</section>")[0];
  for (const round of raw.rounds)
    for (const hop of round.hops) {
      assert.ok(html.includes('href="' + hop.url + '"'));
      assert.ok(html.includes("#" + hop.block));
    }
  for (const key of ["drain-receipt", "recovery-pause-receipt"]) {
    assert.ok(
      html.includes(
        networks.baseSepolia.explorerTxUrl +
          archive.receipts.find((r) => r.file === key).hash,
      ),
    );
  }
  assert.match(html, /never forwarded/);
  assert.match(html, /34 \/ 66 failed/);
  assert.match(html, /limit remains unconfirmed/);
  assert.match(html, /1\/3 full rounds/);
});
test("receipt metrics follow the supplied observation without asserting a live signing state on first render", () => {
  const html = render({
    ...landingEvidence,
    transactions: 987,
    maxResidualWei: "13",
    settledPayers: 1,
  });
  assert.match(html, /987 tx/);
  assert.match(html, /13 wei reconciliation difference/);
  assert.match(html, /1\/3 payers closed/);
  assert.match(html, /Checking deployment/);
  assert.doesNotMatch(html, /Wallet signing available/);
});

test("a qualified release links the new benchmark separately from the archived 1/3", () => {
  const html = render({ ...landingEvidence, finalized004b: { completed: 3, attempted: 3 } });
  assert.match(html, /3\/3 finalized public rounds/);
  assert.match(html, /1\/3 full rounds/);
  assert.match(html, /docs\/run-004b\/BENCHMARK\.md/);
  assert.doesNotMatch(render({ ...landingEvidence, finalized004b: null }), /finalized public rounds/);
});
