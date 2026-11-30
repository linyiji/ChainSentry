// Every cost is denominated in the input token's smallest unit before aggregation.
const BPS = 10000n;
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
function natural(...v: bigint[]) {
  if (v.some((n) => n < 0n)) throw RangeError("Negative cost");
}
export interface CostInputs {
  grossRaw: bigint;
  monitoringAndCallbackRaw: bigint;
  estimatedFills: bigint;
  gasPriceWei: bigint;
  gasUnits: bigint;
  replenishGasUnits: bigint;
  replenishEvery: bigint;
  tokenRawPerNative: bigint;
  feeBps: bigint;
  partnerShareBps: bigint;
  dexImpactRaw: bigint;
  maxGasPriceWei: bigint;
  maxExecCostBps: bigint;
}
export function executionEconomics(x: CostInputs) {
  natural(...Object.values(x));
  if (
    !x.grossRaw ||
    !x.estimatedFills ||
    !x.replenishEvery ||
    !x.tokenRawPerNative ||
    x.feeBps > BPS ||
    x.partnerShareBps > BPS ||
    x.maxExecCostBps > BPS
  )
    throw RangeError("Invalid economic assumptions");
  const reactiveRaw = ceil(x.monitoringAndCallbackRaw, x.estimatedFills);
  const gasRaw = ceil(
    (x.gasUnits * x.replenishEvery + x.replenishGasUnits) *
      x.gasPriceWei *
      x.tokenRawPerNative,
    10n ** 18n * x.replenishEvery,
  );
  const feeRaw = (x.grossRaw * x.feeBps) / BPS,
    partnerRaw = (feeRaw * x.partnerShareBps) / BPS;
  const totalRaw = reactiveRaw + gasRaw + feeRaw + x.dexImpactRaw;
  return {
    dataSource: "ESTIMATED" as const,
    reactiveRaw,
    gasRaw,
    protocolRaw: feeRaw - partnerRaw,
    partnerRaw,
    dexImpactRaw: x.dexImpactRaw,
    totalRaw,
    costBps: ceil(totalRaw * BPS, x.grossRaw),
    gasAllowed: x.gasPriceWei <= x.maxGasPriceWei,
    costAllowed: totalRaw * BPS <= x.grossRaw * x.maxExecCostBps,
  };
}
const UNIT = 10n ** 27n,
  YEAR = 31536000n;
function power(base: bigint, n: bigint, cap?: bigint) {
  let value = UNIT;
  while (n) {
    if (n & 1n) value = (value * base) / UNIT;
    if (cap && value > cap) return cap + 1n;
    n >>= 1n;
    if (n) {
      base = (base * base) / UNIT;
      if (cap && base > cap) base = cap + 1n;
    }
  }
  return value;
}
export interface YieldInputs {
  periods: number;
  hotBufferSlices: number;
  orderRaw: bigint;
  intervalSeconds: bigint;
  apyBps: bigint;
  performanceFeeBps: bigint;
  depositGasRaw: bigint;
  redeemGasRaw: bigint;
}
export function yieldBreakEven(x: YieldInputs) {
  const { periods: n, hotBufferSlices: k } = x;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 10000 ||
    !Number.isSafeInteger(k) ||
    k < 0 ||
    !x.orderRaw
  )
    throw RangeError("Invalid schedule");
  natural(
    x.orderRaw,
    x.apyBps,
    x.intervalSeconds,
    x.performanceFeeBps,
    x.depositGasRaw,
    x.redeemGasRaw,
  );
  if (
    x.apyBps > 100000n ||
    x.performanceFeeBps > BPS ||
    BigInt(n - 1) * x.intervalSeconds > 100n * YEAR
  )
    throw RangeError("Forecast horizon or rate outside model");
  // Effective annual yield. First fill at t=0; each following K-slice tranche leaves idle custody at refill.
  const target = UNIT + (UNIT * x.apyBps) / BPS;
  let lo = UNIT,
    hi = target + 1n;
  while (hi - lo > 1n) {
    const mid = (hi + lo) / 2n;
    if (power(mid, YEAR, target) <= target) lo = mid;
    else hi = mid;
  }
  let gainRaw = 0n,
    feeRaw = 0n,
    redemptions = 0n;
  for (let start = k; k > 0 && start < n; start += k) {
    const principal = BigInt(Math.min(k, n - start)) * x.orderRaw;
    const gain =
      (principal * (power(lo, BigInt(start - 1) * x.intervalSeconds) - UNIT)) /
      UNIT;
    gainRaw += gain;
    feeRaw += (gain * x.performanceFeeBps) / BPS;
    redemptions++;
  }
  const gasRaw = redemptions
    ? x.depositGasRaw + redemptions * x.redeemGasRaw
    : 0n;
  const netRaw = gainRaw - feeRaw - gasRaw;
  return {
    dataSource: "ESTIMATED" as const,
    gainRaw,
    feeRaw,
    gasRaw,
    netRaw,
    redemptions,
    yieldToGasBps: gasRaw ? ((gainRaw - feeRaw) * BPS) / gasRaw : null,
    recommendation: netRaw > 0n ? "OPT_IN" : "PURE_ESCROW",
    suggestedYieldAdapter:
      netRaw > 0n ? undefined : "0x0000000000000000000000000000000000000000",
  };
}

export interface FuelTank {
  known: boolean;
  nativeBalance: bigint | null;
  reserves: bigint | null;
  debt: bigint | null;
}
export function evaluateFuelRunway(tank: FuelTank, perCycle: bigint | null) {
  const { known, nativeBalance, reserves, debt } = tank;
  if (
    [nativeBalance, reserves, debt, perCycle].some((x) => x !== null && x < 0n)
  )
    throw Error("Negative fuel input");
  if (known && debt !== null && debt > 0n)
    return { health: "DEBT_STARVED", cycles: 0n };
  if (
    !known ||
    debt === null ||
    nativeBalance === null ||
    reserves === null ||
    !perCycle
  )
    return { health: "UNKNOWN", cycles: null };
  const cycles = (nativeBalance + reserves) / perCycle;
  return { health: cycles < 3n ? "LOW_RUNWAY" : "HEALTHY", cycles };
}
