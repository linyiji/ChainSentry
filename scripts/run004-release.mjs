// Release metadata must come from the same deployment as the canonical receipts.
import { runId, sameRun } from "./run004-paths.mjs";
import { networks } from "./run004-rpc.mjs";
const B = networks.baseSepolia.chainId,
  L = networks.reactiveLasna.chainId;
export function deploymentRows(cfg, verified) {
  sameRun(cfg, verified);
  if (verified.dataSource !== "ONCHAIN_LIVE")
    throw Error("Live deployment required");
  return [
    ["vault", "vault", B],
    ["router", "router", B],
    ["sentinel", "sentinel", L],
    ["primaryGuardian", "primaryGuardian", L],
  ].map(([role, label, chain]) => {
    const matches = verified.runtime.filter(
      (r) => r.chainId === chain && r.label === label,
    );
    const row = matches[0];
    if (
      matches.length !== 1 ||
      row.address.toLowerCase() !== cfg[role].toLowerCase() ||
      !/^0x[0-9a-f]{64}$/i.test(row.codeHash) ||
      !(row.byteSize > 0) ||
      !row.blockHash ||
      !row.block
    )
      throw Error("Unverified deployment identity: " + role);
    return row;
  });
}
export function assertIdentities(cfg, record) {
  sameRun(cfg, record);
  if (runId(cfg) === "run-004") return;
  for (const k of ["vault", "router", "primaryGuardian", "sentinel"])
    if (!record[k] || record[k].toLowerCase() !== cfg[k].toLowerCase())
      throw Error("Deployment mismatch: " + k);
}
