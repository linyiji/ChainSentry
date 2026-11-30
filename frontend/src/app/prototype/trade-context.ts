import { networks } from "../../lib/network";
import type { WatchedSourceSpec } from "../../lib/sentinel-types";
export const watchGroups = [
  "Unichain Sepolia",
  "Ethereum L1",
  "Base 本地池",
  "Base 生息池",
] as const;
export function watchGroup(rule: WatchedSourceSpec) {
  if (rule.chainId === networks.unichainSepolia.chainId) return watchGroups[0];
  if (rule.chainId === networks.ethereumSepolia.chainId) return watchGroups[1];
  return rule.kind === "YIELD_UTILIZATION" ? watchGroups[3] : watchGroups[2];
}
export function routeLabel(rules: WatchedSourceSpec[]) {
  const active = watchGroups.filter((g) =>
    rules.some((x) => x.enabled && watchGroup(x) === g),
  );
  return (active.join(" + ") || "无观察源") + " → Base Sepolia";
}
export function readableAmount(value: number, unit: string, precision = 6) {
  if (value > 0 && value < 10 ** -precision)
    return "<" + (10 ** -precision).toFixed(precision) + " " + unit;
  return (
    value.toLocaleString("en-US", { maximumFractionDigits: precision }) +
    " " +
    unit
  );
}
export const actionNames = {
  L1_SOFT_SKIP: "跳过本期",
  L2_PAUSE_VAULT: "暂停策略",
  L3_PAUSE_AND_RECALL: "请求撤回并复核",
};
export const compactDescription = (text: string) =>
  text.replace(/(?<![\w.])-?\d+\.\d{7,}/g, (v) =>
    readableAmount(Number(v), "").trim(),
  );
