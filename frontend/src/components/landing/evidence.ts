import { formatUnits } from "viem";
import run from "../../frozen/evidence/run-004/summary.json";
import current from "../../frozen/evidence/current.json";
import inspector from "../../frozen/evidence/run-004/inspector.json";
import { receipt } from "../../lib/archive";
import { networks } from "../../lib/network";
import { DEPLOYED_CONTRACTS } from "../../lib/workstation-deployment";

// Project the frozen receipts on the server. Only the display fields cross the client boundary.
function round(branch: string) {
  const sample = run.rounds.find((r) => r.branch === branch);
  if (!sample) throw new Error("Missing archived scenario " + branch);
  return sample;
}
const drain = round("A"),
  recall = round("B"),
  recovery = round("C");
const utilizationEvent = inspector
  .find((r) => r.branch === "B")
  ?.hops[0].logs.find((log) => log.name === "UtilizationUpdated");
const args = utilizationEvent?.args;
const utilization =
  args && "utilizationBps" in args ? args.utilizationBps : undefined;
const skipped = recovery.events?.find((e) => e.name === "ExternalTickSkipped");
if (
  !drain.hotBeforeRaw ||
  !drain.hotAfterRaw ||
  !drain.reserveDropBps ||
  !drain.spentDeltaRaw ||
  !recall.netRedeemedRaw ||
  utilization == null ||
  !skipped ||
  !recovery.nonce ||
  !recovery.refs
)
  throw new Error("Incomplete archived protection receipts");
const cash = (raw: string) => formatUnits(BigInt(raw), 6);
function hops(r: typeof drain) {
  return r.hops.map(({ block, url, chainId }) => ({
    block,
    url,
    chain:
      chainId === networks.unichainSepolia.chainId
        ? "Unichain"
        : chainId === networks.reactiveLasna.chainId
          ? "Lasna"
          : "Base",
  }));
}
function baseReceipt(name: string) {
  const r = receipt(name);
  return {
    block: String(r.block),
    url: networks.baseSepolia.explorerTxUrl + r.hash,
    chain: "Base",
  };
}
const balances = run.settlement.residualsWei;
export const landingEvidence = {
  finalized004b: current.runId === "run-004b" && DEPLOYED_CONTRACTS.ready
    ? {
        completed: current.branches.reduce((n, b) => n + b.completed, 0),
        attempted: current.branches.reduce((n, b) => n + b.attempted, 0),
      }
    : null,
  drain: {
    seconds: drain.blockSeconds,
    drop: Number(drain.reserveDropBps) / 100,
    spent: cash(drain.spentDeltaRaw),
    before: cash(drain.hotBeforeRaw),
    after: cash(drain.hotAfterRaw),
    id: drain.strategyId,
    hops: hops(drain),
  },
  recall: {
    seconds: recall.blockSeconds,
    amount: cash(recall.netRedeemedRaw),
    utilization: Number(utilization) / 100,
    hops: hops(recall),
    failures: recall.failedTickets,
  },
  recovery: {
    seconds: recovery.blockSeconds,
    nonce: recovery.nonce.join(" → "),
    refs: recovery.refs.join(" → "),
    cycle: skipped.cycle,
    skipUrl: skipped.url,
    hops: hops(recovery),
    failures: recovery.failedTickets,
  },
  fallback: [
    baseReceipt("drain-receipt"),
    baseReceipt("recovery-pause-receipt"),
  ],
  transactions: run.settlement.transactionCount,
  wallets: run.settlement.walletCount,
  maxResidualWei: balances
    .reduce((m, value) => {
      const n = BigInt(value),
        abs = n < 0n ? -n : n;
      return abs > m ? abs : m;
    }, 0n)
    .toString(),
  claimed: run.settlement.claimedMUSDC,
  payers: run.terminal.payers.length,
  settledPayers: run.terminal.payers.filter((p) => p.debt === "0").length,
  cleared: run.terminal.clearedFilters,
  filters: run.terminal.dynamicFilters,
  complete: run.branches.reduce((n, b) => n + b.completed, 0),
  attempted: run.branches.reduce((n, b) => n + b.attempted, 0),
};
export type LandingEvidence = typeof landingEvidence;
