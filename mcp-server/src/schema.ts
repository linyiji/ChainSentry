import { z } from "zod";
import { isAddress, type Address } from "viem";
export const addr = z.custom<Address>(
  (v) => typeof v === "string" && isAddress(v),
);
export const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .transform((v) => addr.parse(v));
export const digits = z.string().regex(/^(0|[1-9]\d{0,77})$/);
export const uint = digits.transform(BigInt);
export const idV1 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
export const version = z.enum(["V1", "V2.1"]);
export const path = z.enum(["RUN003_PATH_A", "RUN003_PATH_B"]);
export const cost = z.strictObject({
  grossRaw: uint,
  monitoringAndCallbackRaw: uint,
  estimatedFills: uint,
  gasPriceWei: uint,
  gasUnits: uint,
  replenishGasUnits: uint,
  replenishEvery: uint,
  tokenRawPerNative: uint,
  feeBps: uint,
  partnerShareBps: uint,
  dexImpactRaw: uint,
  maxGasPriceWei: uint,
  maxExecCostBps: uint,
});
export const forecast = z.strictObject({
  periods: z.int().min(1).max(10000),
  hotBufferSlices: z.int().nonnegative(),
  orderRaw: uint,
  intervalSeconds: uint,
  apyBps: uint,
  performanceFeeBps: uint,
  depositGasRaw: uint,
  redeemGasRaw: uint,
});
export const coordinate = z.strictObject({
  chainId: z.int().positive(),
  blockNumber: digits.nullable(),
  timestamp: digits.nullable(),
});
export const snapshot = z.strictObject({
  reserve0: uint,
  reserve1: uint,
  decimals: z.int().min(0).max(255),
  coordinate,
});
export const claim = z.strictObject({
  strategyId: z.string(),
  vault: address,
  owner: address,
  status: z.int().min(0).max(6),
  remainingTokenIn: digits,
  claimableTokenOut: digits,
  idleShares: digits.optional(),
});
export const monitor = z.strictObject({
  id: digits,
  version: digits,
  seq: digits,
  pending: z.boolean(),
  riskRequestId: z.string(),
  active: z.boolean(),
  dynamicSubscriptions: z.boolean(),
  debt: digits.nullable(),
  credit: digits.nullable(),
  nativeBalance: digits.nullable(),
  coordinate,
});
const spec = z.strictObject({
  name: z.string(),
  chainId: digits,
  target: address,
  topic0: digits,
  topic1: digits,
  topic2: digits,
  topic3: digits,
});
export const simulated = z.strictObject({
  base: z
    .strictObject({
      id: digits,
      version: digits,
      seq: digits,
      status: z.int().min(0).max(6),
      debt: digits.nullable(),
      credit: digits.nullable(),
      nativeBalance: digits.nullable().optional(),
      hotBufferInRaw: digits,
      idleShares: digits,
      idlePrincipalCostRaw: digits,
      estimatedIdleAssetsRaw: digits.nullable(),
      estimateKnown: z.boolean(),
      claimableInRaw: digits,
      claimableOutRaw: digits,
      coordinate,
    })
    .nullable(),
  lasna: monitor.nullable(),
  filterSpecs: z.array(spec).max(8).optional(),
});
export const ruleForm = z.strictObject({
  amountPerExecution: z.string(),
  maxTotalSpend: z.string(),
  maxExecutions: z.string(),
  minInterval: z.string(),
  minReserve0Floor: z.string(),
  minReserve1Floor: z.string(),
  maxReserveDropBps: z.string(),
  slippageBps: z.string(),
  maxReferenceAge: z.string(),
  maxConsecutiveFailures: z.string(),
  maxWhaleSellAmount: z.string(),
  maxWhaleBuyAmount: z.string(),
  pauseOnWhaleBuy: z.boolean(),
  maxMonitoredEvents: z.string(),
});
const small = z.int().nonnegative(),
  raw = z.union([digits, small]);
export const policy = z.strictObject({
  rules: z.strictObject({
    ...Object.fromEntries(
      Object.keys(ruleForm.shape)
        .filter((k) => k !== "pauseOnWhaleBuy")
        .map((k) => [k, raw]),
    ),
    pauseOnWhaleBuy: z.boolean(),
  }),
  tokenIn: address,
  tokenOut: address,
  rollingWindowBlocks: raw,
  maxPoolImpactBps: raw,
  effectiveFeeBps: raw,
  limitsVersion: raw,
  pair: address,
  adapter: address,
  yieldAdapter: address,
  hotBufferSlices: raw,
  yieldPerformanceFeeBps: raw,
  maxNetSellRaw: raw,
  maxGasPriceWei: raw,
  maxCronTriggers: raw,
  partnerId: idV1,
  partnerShareBps: raw,
});
export function need<T>(v: T | undefined, field: string): T {
  if (v === undefined) throw Error("Required: " + field);
  return v;
}
export function json(value: unknown) {
  return JSON.stringify(value, (_, v) =>
    typeof v === "bigint" ? v.toString() : v,
  );
}
export type Source =
  | "ARCHIVE_RUN003"
  | "ONCHAIN_LIVE"
  | "ESTIMATED"
  | "SIMULATED";
export function envelope(
  dataSource: Source,
  protocolVersion: "V1" | "V2.1",
  observations: unknown[],
  payload: object,
) {
  return {
    dataSource,
    protocolVersion,
    observedAt: new Date().toISOString(),
    observations,
    ...payload,
  };
}
