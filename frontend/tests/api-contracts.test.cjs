const { test } = require("node:test");
const assert = require("node:assert/strict");
const compile =
  require("../.test-build/src/app/api/strategy/compile/route").POST;
const form = {
  owner: "0x0000000000000000000000000000000000000011",
  totalBudgetUnits: "100000000",
  sliceAmountUnits: "20000000",
  totalSlices: 5,
  minIntervalSec: 60,
  hotBucketBps: 6000,
  lpDropThresholdBps: 1500,
  utilizationBps: 9200,
  watchedSources: [
    {
      chainId: 1301,
      poolAddress: "0x0000000000000000000000000000000000000022",
      sourceType: "AMM_RESERVE",
    },
  ],
};
function request(body) {
  return new Request("http://localhost/compile", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
test("compact preview maps integer units, whole hot slices and separate source hash", async () => {
  const r = await compile(request(form));
  assert.equal(r.status, 200);
  const { ok, data, error, meta } = await r.json();
  assert.equal(ok, true);
  assert.equal(error, null);
  assert.ok(meta.requestId);
  assert.equal(data.normalizedPolicy.hotBufferSlices, 3);
  assert.equal(data.normalizedPolicy.rules.amountPerExecution, "20000000");
  assert.equal(data.watchedSources[0].threshold, 1500);
  assert.notEqual(data.bundleHash, data.policyCommitment);
  assert.ok(data.warnings.length);
});
test("unrepresentable hot bucket returns a structured 400", async () => {
  const r = await compile(request({ ...form, hotBucketBps: 6001 }));
  assert.equal(r.status, 400);
  const b = await r.json();
  assert.equal(b.error.code, "ERR_INVALID_INPUT");
  assert.equal(b.data, null);
});
test("health retains readable gas and debt when the old operator getter is unavailable", async (t) => {
  const api = require("../.test-build/src/lib/strategy-api");
  const store = require("../.test-build/src/lib/server/coordination-store");
  t.mock.method(store, "coordinationStore", () => new store.InMemoryStore());
  t.mock.method(api, "checkedClient", async () => ({
    getBlockNumber: async () => 42n,
    getCode: async () => "0x6000",
    readContract: async ({ functionName: f }) => {
      if (f === "attachOperator") throw Error();
      if (f === "callbackGas") return 500000n;
      if (f === "debt") return 0n;
      if (f === "reserves") return 2n * 10n ** 18n;
      return form.owner;
    },
  }));
  const r =
    await require("../.test-build/src/app/api/health/onchain/route").GET();
  const { data: h } = await r.json();
  assert.equal(h.signingAllowed, false);
  assert.equal(h.lasnaContracts.primaryGuardian.debtWei, "0");
  assert.equal(h.lasnaContracts.primaryGuardian.attachOperator, null);
  assert.equal(h.chains.reactiveLasna.ok, true);
  assert.ok(
    h.blockingReasons.includes("PRIMARY_CALLBACK_ALLOWANCE_500000_LT_750000"),
  );
});
