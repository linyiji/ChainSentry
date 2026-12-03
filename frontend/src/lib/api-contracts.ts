import type { Address, Hex } from "viem";
import type { Policy } from "../core/domain/policy";
export type Wire<T> = T extends bigint
  ? string
  : T extends object
    ? { [K in keyof T]: Wire<T[K]> }
    : T;
export const errorStatus = {
  ERR_SIGNING_LOCKED: 409,
  ERR_PRIMARY_ALLOWANCE_TOO_LOW: 503,
  ERR_OPERATOR_MISMATCH: 503,
  ERR_RSC_DEBT_UNPAID: 503,
  ERR_RECEIPT_NOT_FINALIZED: 409,
  ERR_CONTRACT_MISMATCH: 400,
  ERR_COMMITMENT_MISMATCH: 422,
  ERR_LOCK_BUSY: 423,
  ERR_RATE_LIMITED: 429,
  ERR_RATE_LIMITER_UNAVAILABLE: 503,
  ERR_INVALID_INPUT: 400,
  ERR_NOT_FOUND: 404,
  ERR_RPC_UNAVAILABLE: 503,
  ERR_TRANSACTION_REVERTED: 422,
} as const;
export type ErrorCode = keyof typeof errorStatus;
export type ApiError = {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
  details?: Record<string, unknown>;
};
export type ApiResponse<T> = (
  | { ok: true; data: T; error: null }
  | { ok: false; data: null; error: ApiError }
) & { meta: { requestId: string; timestamp: string } };
export enum StrategyLifecycleStage {
  DRAFT_VERIFIED = "DRAFT_VERIFIED",
  APPROVED = "APPROVED",
  CREATED_UNBOUND = "CREATED_UNBOUND",
  SOURCES_BOUND_PENDING_LASNA = "SOURCES_BOUND_PENDING_LASNA",
  CROSS_CHAIN_ARMED = "CROSS_CHAIN_ARMED",
  PAUSED_RISK = "PAUSED_RISK",
}
export type PolicyDomainInput = {
  policy: Wire<Policy>;
  depositRaw: string;
  vault: Address;
  chainId: number;
};
export type FormSource = {
  chainId: number;
  poolAddress: Address;
  sourceType: "AMM_RESERVE" | "YIELD_UTILIZATION";
};
export type StrategyForm = {
  owner: Address;
  totalBudgetUnits: string;
  sliceAmountUnits: string;
  totalSlices: number;
  minIntervalSec: number;
  hotBucketBps: number;
  lpDropThresholdBps: number;
  utilizationBps: number;
  watchedSources: FormSource[];
};
export type CompileRequest = PolicyDomainInput | StrategyForm;
export type CompiledSource = FormSource & {
  threshold: number;
  sourceKind: number;
  guardAction: number;
};
export type CompileResult = {
  normalizedPolicy: Wire<Policy>;
  watchedSources?: CompiledSource[];
  bundleHash?: Hex;
  policyVersion: number;
  policyCommitment: Hex;
  warnings: string[];
  depositRaw: string;
  vault: Address;
  chainId: number;
};
export type PrepareRequest = {
  owner: Address;
  normalizedPolicy: Wire<Policy>;
  policyCommitment: Hex;
  depositRaw?: string;
};
export type Transaction = {
  to: Address;
  chainId: number;
  value: string;
  data: Hex;
  description: string;
};
export interface PrepareResult {
  tokenBalanceUnits: string;
  currentAllowanceUnits: string;
  needsApproval: boolean;
  approveTx: Transaction | null;
  createStrategyTx: Transaction;
  bindSourcesTxTemplate: { to: Address; functionName: "bindSources" };
  transaction: Transaction;
  estimatedGas: string;
  blockNumber: string;
  policyCommitment: Hex;
}
export type BindRequest = {
  owner: Address;
  strategyId: string;
  policyVersion: number;
  policyCommitment: Hex;
  createTxHash: Hex;
  bindSourcesTxHash: Hex;
};
export type BindResult = {
  stage: StrategyLifecycleStage;
  bindingStatus: "CONFIRMED" | "ALREADY_ARMED" | "IN_PROGRESS";
  idempotentHit: boolean;
  strategyId: string;
  policyVersion: number;
  baseVerification: {
    vaultAddress: Address;
    confirmations: number;
    verifiedPolicyCommitment: Hex;
  };
  lasnaExecution: {
    sentinelTxHash: Hex | null;
    primaryTxHash: null;
    reactscanUrls: string[];
    operator: Address;
  };
};
export type FaucetRequest = { recipient: Address };
export type FaucetResult = {
  txHash: Hex;
  amountUnits: string;
  symbol: "mUSDC";
  nextAvailableAt: string;
};
export type StatusRequest = { id: string; owner?: Address; bindHash?: Hex };
export type StatusResult = {
  id: string;
  stage: StrategyLifecycleStage | null;
  vault: Address;
  router: Address;
  shard: Address;
  blockNumber: string;
  health: {
    account: {
      owner: Address;
      status: number;
      version: number;
      spent: string;
      bought: string;
      executions: number;
    };
    hotBufferInRaw: string;
    idlePrincipalCostRaw: string;
    claimableInRaw: string;
    claimableOutRaw: string;
  };
  reserves: Array<{
    chainId: number;
    address: Address;
    reserves: [string, string] | null;
    changeBps?: [string, string] | null;
  }>;
  lasna: {
    height: string;
    version: number;
    attached: Hex;
    matched: boolean;
  } | null;
  commitment: Hex;
  transactions: Hex[];
};
export type ChainName = "baseSepolia" | "reactiveLasna" | "unichainSepolia";
export type ChainHealth = {
  chainId: number;
  ok: boolean;
  blockNumber: string | null;
  latencyMs: number;
  contracts: {
    role: string;
    address: Address;
    codeHash: Hex | null;
    callbackGas?: string;
    links: { match: boolean }[];
  }[];
};
export type LasnaHealth = {
  address: Address;
  callbackGasLimit: number | null;
  expectedCallbackGasLimit: number;
  attachOperator: Address | null;
  operatorMatchesEnv: boolean;
  debtWei: string | null;
  reserveWei: string | null;
  healthy: boolean;
};
export type HealthResult = {
  releaseStatus: string;
  signingAllowed: boolean;
  blockingReasons: string[];
  coordinationStore: {
    driver: "memory" | "upstash" | "unavailable";
    productionReady: boolean;
    available: boolean;
  };
  chains: Record<ChainName, ChainHealth>;
  lasnaContracts: {
    primaryGuardian: LasnaHealth;
    crossChainSentinel: LasnaHealth;
  };
};
export type LiveStrategy = {
  id: string;
  owner: Address;
  status: string;
  version: number;
  executions: number;
  hotBufferInRaw: string;
  idleShares: string;
  claimableOutRaw: string;
  pair: Address;
  tokenIn: Address;
  tokenOut: Address;
  commitment: Hex;
  lasnaArmed: boolean | null;
  observedBlock: string;
};
export type LiveStrategies = {
  dataSource: "ONCHAIN_LIVE";
  vault: Address;
  router: Address;
  shard: Address;
  observedBlock: string;
  observedTimestamp: number;
  lasnaObservedBlock: string | null;
  nextId: string;
  strategies: LiveStrategy[];
};
export interface CoreApi {
  "/api/strategies/live": { request: void; response: LiveStrategies };
  "/api/health/onchain": { request: void; response: HealthResult };
  "/api/strategy/compile": { request: CompileRequest; response: CompileResult };
  "/api/strategy/prepare": { request: PrepareRequest; response: PrepareResult };
  "/api/sentinel/bind-lasna": { request: BindRequest; response: BindResult };
  "/api/strategy/[id]/status": {
    request: StatusRequest;
    response: StatusResult;
  };
  "/api/faucet": { request: FaucetRequest; response: FaucetResult };
}
