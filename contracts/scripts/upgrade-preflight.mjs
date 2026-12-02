import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const args = process.argv.slice(2);
if (
  args[0] !== "--dry-run" ||
  ![1, 3].includes(args.length) ||
  (args.length === 3 && args[1] !== "--manifest")
)
  throw Error("Usage: --dry-run [--manifest NEW_FILE]");
const local = join(
  homedir(),
  ".foundry",
  "bin",
  process.platform === "win32" ? "forge.exe" : "forge",
);
const log = execFileSync(
  existsSync(local) ? local : "forge",
  ["script", "scripts/UpgradePreflight.s.sol:UpgradePreflight", "--offline"],
  { cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8" },
);
function field(name) {
  const value = log.match(new RegExp(name + "\\s+(0x[0-9a-fA-F]{40}|[0-9]+)"));
  if (!value) throw Error("Missing local observation: " + name);
  return value[1];
}
const manifest = {
  releaseStatus: "LOCAL_DRY_RUN",
  broadcast: false,
  publicEvidence: false,
  creditSource: "mock",
  postSettlementDebtWei: "0",
  postSettlementReserveWei: field("POST_SETTLEMENT_RESERVE_WEI"),
  sentinel: field("LOCAL_SENTINEL"),
  primary: field("LOCAL_PRIMARY"),
  operator: field("LOCAL_OPERATOR"),
  sentinelCallbackGas: Number(field("SENTINEL_CALLBACK_GAS")),
  primaryCallbackGas: Number(field("PRIMARY_CALLBACK_GAS")),
};
const output = JSON.stringify(manifest, null, 2);
if (args[2]) writeFileSync(args[2], output + "\n", { flag: "wx" });
console.log(output);
