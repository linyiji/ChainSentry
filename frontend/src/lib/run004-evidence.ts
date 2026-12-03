import snapshot from "../frozen/evidence/run-004/summary.json";

interface BranchStats {
  branch: string;
  attempted: number;
  completed: number;
  blockSeconds: (number | null)[];
  observerMs: (number | null)[];
}
export interface RunEvidence {
  runId?: string;
  status: "PENDING" | "PARTIAL_LIVE" | "FINALIZED_LIVE";
  dataSource?: string;
  sentinel?: string;
  replay?: { dataSource: string; txHash: string; rows: { gasLimit: number; gasUsed: number; callbackFailure: boolean; dcaExecuted: boolean }[] };
  terminal?: {
    payers: { payer: string; chainId: number; debt: string; blockNumber: string }[];
    dynamicFilters: number; clearedFilters: number; controlActive?: boolean; filterBlock: string;
  };
  settlement?: {
    transactionCount?: number; walletCount: number; reconciledWallets: number; claimedMUSDC?: string;
    chains: { chainId: number; currency: string; deployFeeWei: string; netServiceWei: string; closingBlock?: number | string }[];
  };
  accounting?: string[];
  vault?: string;
  router?: string;
  primaryGuardian?: string;
  branches?: BranchStats[];
  rounds: { label: string; branch: string; complete: boolean; blockSeconds: number | null; observerMs: number | null;
    strategyId?: string; beforeState?: string; hotBeforeRaw?: string; hotAfterRaw?: string; reserveDropBps?: string;
    state?: string; spentDeltaRaw?: string; netRedeemedRaw?: string;
    sameVersionFillObserved?: boolean; softSkipBudgetReached?: boolean;
    failedTickets?: { cycle: number; txHash: string; block: number; gasUsed: number; url: string }[];
    events?: { name: string; cycle?: string; url: string }[]; nonce?: (number | null)[]; refs?: (string | null)[]; hops: { chainId: number; url: string }[] }[];
}
export const run004: RunEvidence = { ...snapshot, status: snapshot.status === "PARTIAL_LIVE" || snapshot.status === "FINALIZED_LIVE" ? snapshot.status : "PENDING" };
