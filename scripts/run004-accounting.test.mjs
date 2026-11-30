import test from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "./run004-accounting.mjs";
const wallet = {
  chainId: 1,
  address: "one",
  nonce: 2,
  balanceWei: "100",
  blockNumber: 1,
};
const sent = {
  chainId: 1,
  nonce: 2,
  sender: "one",
  to: "two",
  status: 1,
  valueWei: 15n,
  nativeFeeWei: 2n,
};
test("receipt reconciliation charges reverted gas and excludes reverted value", () => {
  const end = { ...wallet, nonce: 4, balanceWei: "80", blockNumber: 5 };
  const rows = reconcile(
    [wallet],
    [end],
    [sent, { ...sent, nonce: 3, status: 0, nativeFeeWei: 3n }],
  );
  assert.equal(rows[0].unattributedDeltaWei, 0n);
  assert.equal(rows[0].transactionFeesWei, 5n);
  assert.equal(rows[0].outgoingValueWei, 15n);
});
test("an incomplete nonce interval fails closed, and missing incoming credit remains unexplained", () => {
  const end = { ...wallet, nonce: 3, balanceWei: "84", blockNumber: 5 };
  assert.throws(() => reconcile([wallet], [end], []), /nonce/);
  assert.equal(reconcile([wallet], [end], [sent])[0].unattributedDeltaWei, 1n);
});
