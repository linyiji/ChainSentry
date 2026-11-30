import { parseUnits } from "viem";
import { executionEconomics, yieldBreakEven } from "../domain/economics";
function decimal(value: string, places: number) {
  if (!new RegExp("^\\d+(?:\\.\\d{1," + places + "})?$").test(value))
    throw RangeError();
  return parseUnits(value, places);
}
export function modelSchedule(
  form: Record<string, string>,
  distribute: boolean,
) {
  const places = distribute ? 18 : 6;
  const integer = (key: string) => {
    if (!/^\d+$/.test(form[key])) throw RangeError();
    return BigInt(form[key]);
  };
  const gasPriceWei = decimal(form.gas, 9),
    tokenRawPerNative = decimal(form.native, places);
  const budget = decimal(form.budget, places),
    k = integer("slices"),
    n = integer("periods");
  if (n < 1n || n > 10000n || k > n) throw RangeError("Invalid period count");
  const grossRaw = budget / n;
  const optIn = !distribute && k > 0n && k < n;
  const gasCost = (units: bigint) =>
    (units * gasPriceWei * tokenRawPerNative + 10n ** 18n - 1n) / 10n ** 18n;
  const cost = executionEconomics({
    grossRaw,
    gasPriceWei,
    tokenRawPerNative,
    feeBps: 10n,
    partnerShareBps: 0n,
    dexImpactRaw: decimal(form.impact, places),
    gasUnits: integer("units"),
    replenishGasUnits: optIn ? integer("refill") : 0n,
    replenishEvery: optIn ? k : 1n,
    monitoringAndCallbackRaw: decimal(form.reactive, places),
    estimatedFills: n,
    maxGasPriceWei: decimal(form.ceiling, 9),
    maxExecCostBps: integer("limit"),
  });
  const forecast = yieldBreakEven({
    periods: Number(n),
    hotBufferSlices: optIn ? Number(k) : 0,
    orderRaw: grossRaw,
    intervalSeconds: integer("days") * 86400n,
    apyBps: decimal(form.apy, 2),
    performanceFeeBps: decimal(form.fee, 2),
    depositGasRaw: gasCost(integer("deposit")),
    redeemGasRaw: gasCost(integer("refill")),
  });
  const layerBps = [
    cost.reactiveRaw,
    cost.gasRaw,
    cost.protocolRaw,
    cost.dexImpactRaw,
  ].map((v) => (v * 10000n + grossRaw - 1n) / grossRaw);
  return {
    cost,
    forecast,
    layerBps,
    hotRaw: optIn ? k * grossRaw : budget,
    remainderRaw: budget % n,
  };
}
