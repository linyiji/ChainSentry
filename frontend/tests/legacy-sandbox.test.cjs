const test = require("node:test");
const assert = require("node:assert/strict");
const rows = require("../src/app/prototype/legacy-sandbox.json");

test("LegacyGuard sandbox displays actual balances across gas deferral, trading and a full emergency redemption", () => {
  assert.equal(rows.pending.state, "1");
  assert.equal(rows.active.state, "2");
  assert.equal(rows.deferred.hot, rows.active.hot);
  assert.equal(rows.deferred.lastActiveAt, rows.active.lastActiveAt);
  assert.equal(BigInt(rows.active.hot) - BigInt(rows.buy.hot), 10_000_000n);
  assert.equal(BigInt(rows.sell.asset), BigInt(rows.buy.asset) - BigInt(rows.buy.asset) / 2n);
  assert.equal(rows.stop.asset, "0");
  assert.equal(rows.stop.shares, "0");
  assert.equal(rows.stop.state, "3");
});

test("LegacyGuard rehearsal timelines preserve the veto state and pay the exact balance of each token", () => {
  for (const origin of ["active", "buy", "sell", "stop"]) {
    const grace = rows[origin + "-grace"];
    assert.equal(Number(grace.at) - Number(rows[origin].lastActiveAt), 180 * 86400);
    assert.equal(Number(grace.unlockAt) - Number(grace.at), 14 * 86400);
    const veto = rows[origin + "-veto"];
    assert.equal(veto.bCash, "0");
    assert.equal(veto.bAsset, "0");
    assert.equal(veto.state, rows[origin].state);
    const first = rows[origin + "-1"];
    const totalCash = BigInt(first.hot) + BigInt(first.bCash);
    for (let i = 1; i <= 6; i++) {
      const step = rows[origin + "-" + i];
      assert.equal(BigInt(step.bCash), totalCash * BigInt(i) / 6n);
      assert.equal(BigInt(step.bAsset), BigInt(grace.asset) * BigInt(i) / 6n);
      assert.equal(Number(step.at) - Number(grace.unlockAt), (i - 1) * 30 * 86400);
    }
    const final = rows[origin + "-6"];
    assert.deepEqual([final.state, final.hot, final.asset, final.shares], ["6", "0", "0", "0"]);
  }
});
