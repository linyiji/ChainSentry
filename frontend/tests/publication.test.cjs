const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initialSession,
  executeOrder,
  createSessionStore,
} = require("../.test-build/src/lib/product-session");
const {
  quote,
  stressTransition,
} = require("../.test-build/src/app/prototype/model");
const {
  publicationPath,
  deploymentTerms,
  passedShock,
} = require("../.test-build/src/app/prototype/publication");

function configured() {
  const s = structuredClone(initialSession);
  Object.assign(s.draft, {
    amount: "3456.78",
    days: 7,
    slices: 19,
    useYield: true,
    hotSlices: 3,
    softSkipPerHour: 5,
  });
  return s;
}
test("publish routes one frozen configuration to three distinct outcomes", () => {
  const s = configured(),
    q = quote(s),
    record = q.strategy;
  const sim = publicationPath("simulate", record),
    stress = publicationPath("stress", record),
    live = publicationPath("live", record);
  assert.equal(sim.order.amount, 3456.78);
  assert.equal(stress.lab.strategies.length, 1);
  assert.deepEqual(live.terms.draft, s.draft);
  assert.deepEqual(live.terms.sources, s.watchedSources);
  assert.deepEqual(live.terms.signals, s.signals);
  assert.equal(live.terms.corePolicyHash, q.core);
  assert.equal(live.terms.crossChainBundleHash, q.bundle);
  assert.deepEqual(
    JSON.parse(live.terms.compiledRequest),
    JSON.parse(record.compiledRequest),
  );
  s.draft.amount = "9";
  assert.equal(sim.order.strategy.draftSnapshot.amount, "3456.78");
  assert.equal(stress.lab.strategies[0].draftSnapshot.amount, "3456.78");
  assert.equal(live.terms.draft.amount, "3456.78");
  assert.equal(deploymentTerms({ ...record, sourceSnapshot: undefined }), null);
});
test("simulated EOA and Safe approval preserve all original deployment terms", () => {
  for (const owner of ["personal", "treasury"]) {
    const s = configured();
    s.walletRole = owner;
    s.sim.safeBalances.mUSDC = 5000;
    const x = quote(s).strategy,
      order = publicationPath("simulate", x).order;
    if (owner === "treasury") {
      assert.throws(() => executeOrder(s.sim, order), /独立角色/);
      order.approvals = [true, true, false];
    }
    const sim = executeOrder(s.sim, order);
    assert.deepEqual(deploymentTerms(sim.strategies[0]), deploymentTerms(x));
  }
});
test("an isolated successful shock unlocks review without changing portfolio or terms, including after reload", () => {
  const s = configured(),
    q = quote(s),
    before = structuredClone(s.sim);
  s.stressLab = publicationPath("stress", q.strategy).lab;
  s.useStressLab = true;
  const x = s.stressLab.strategies[0];
  assert.equal(passedShock(x), false);
  const next = stressTransition(s, x.id, "local");
  assert.deepEqual(next.sim, before);
  const result = next.stressLab.strategies[0];
  assert.ok(passedShock(result));
  assert.equal(result.status, "PAUSED_RISK");
  assert.deepEqual(deploymentTerms(result), deploymentTerms(q.strategy));
  let saved;
  const storage = { setItem: (_, v) => (saved = v), getItem: () => saved };
  createSessionStore().update(() => next, storage);
  const restored = createSessionStore();
  restored.hydrate(storage);
  assert.deepEqual(
    deploymentTerms(restored.get().stressLab.strategies[0]),
    deploymentTerms(q.strategy),
  );
  assert.equal(
    passedShock({ ...x, guardEvents: [{ stage: "GUARD", tone: "neutral" }] }),
    false,
  );
});

test("workspace publication preserves draft schedule, exact token units and every selected external rule", () => {
  const { executionPlan } = require("../.test-build/src/app/prototype/chain-plan");
  const { builderAddresses: pool } = require("../.test-build/src/lib/product-compiler");
  const s = configured(), terms = deploymentTerms(quote(s).strategy);
  const sources = terms.sources.filter(source => source.enabled && !source.locked);
  const anchors = Object.fromEntries(sources.map(source => [source.id,{
    address: source.sourceContract.toLowerCase(), block:"12",
    ...(source.kind === "DEX_RESERVE_SYNC" ? {reserves:["123","456"]} : {})
  }]));
  const plan = executionPlan(terms,pool,anchors,5);
  assert.equal(plan.compiled.rules.maxTotalSpend,3456780000n);
  assert.equal(plan.compiled.rules.minInterval,7*86400);
  assert.equal(plan.compiled.rules.maxExecutions,19);
  assert.equal(plan.binding.length,sources.length);
  assert.ok(plan.binding.every(x=>x.startAfterBlock===12n));
  assert.notEqual(plan.core,terms.corePolicyHash);
  assert.throws(()=>executionPlan(terms,pool,{},5),/未登记观察源/);
  assert.throws(()=>executionPlan(terms,pool,anchors,3),/软跳过预算/);
  assert.throws(()=>executionPlan({...terms,owner:"treasury"},pool,anchors,5),/Safe/);
});
