import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const target = new URL("../src/app/prototype/legacy-sandbox.json", import.meta.url);
const trace = execFileSync("forge", [
  "test", "--offline", "--match-contract", "LegacyGuardV3Test", "--match-test", "testSandboxSnapshots", "-vv",
], { cwd: fileURLToPath(new URL("../../contracts/", import.meta.url)), encoding: "utf8" });
const fields = ["at", "state", "lastActiveAt", "unlockAt", "walletCash", "hot", "asset", "shares", "bCash", "bAsset", "released"];
const rows = {};
for (const line of trace.split("\n")) {
  const [tag, name, ...values] = line.trim().split(/\s+/);
  if (tag !== "LEGACY") continue;
  assert.ok(!Object.hasOwn(rows, name) && values.length === fields.length && values.every(v => /^\d+$/.test(v)));
  rows[name] = Object.fromEntries(fields.map((key, i) => [key, values[i]]));
}
assert.equal(Object.keys(rows).length, 39);
const json = JSON.stringify(rows, null, 2) + "\n";
if (process.argv.includes("--check")) assert.equal(readFileSync(target, "utf8"), json);
else writeFileSync(target, json);
console.log("Verified 39 LegacyGuard local EVM snapshots.");
