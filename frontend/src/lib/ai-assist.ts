// Deterministic assistance for the offline workstation. Every patch is applied by the user.
import { fromIntent, type Session, type Source } from "./product-session";
import { INITIAL_WATCHED_SOURCES } from "./initial-data";
import {
  parseAiIntent,
  calcBuilderEconomics,
  calcTreasuryDistribution,
  tokenPriceUsd,
} from "./sentinel-core";
import type { PoolSpec, WatchedSourceSpec } from "./sentinel-types";
type Draft = Session["draft"];
type Inputs = Pick<Session, "draft" | "signals" | "watchedSources">;
type Economics = {
  e: ReturnType<typeof calcBuilderEconomics>;
  sell: ReturnType<typeof calcTreasuryDistribution>;
};
export function compileStrategyIntent(input: string, context: Inputs) {
  const result = parseAiIntent(input);
  if (result.blocked) return result;
  const draft = {
    ...fromIntent(context.draft, result, input),
    hotSlices: result.plan.hotSlices,
  };
  const signals = context.signals.map((rule) =>
    rule.id === "drop" || rule.id === "gas"
      ? {
          ...rule,
          enabled: true,
          val: rule.id === "drop" ? draft.drop : draft.gas,
        }
      : rule,
  );
  const bad = signals.find(
    (rule) => rule.enabled && (rule.val < rule.min || rule.val > rule.max),
  );
  if (bad)
    return {
      blocked: true as const,
      reason:
        bad.name + "可配置范围为 " + bad.min + "–" + bad.max + " " + bad.unit,
    };
  const watchedSources = context.watchedSources.map((x) => ({
    ...x,
    enabled:
      !!x.locked ||
      (x.id === "src-base-yield"
        ? draft.useYield
        : draft.external &&
          !!INITIAL_WATCHED_SOURCES.find((y) => y.id === x.id)?.enabled),
  }));
  return { ...result, patch: { draft, signals, watchedSources } };
}
export type Advice = {
  reason: string;
  action: string;
  draft?: Partial<Draft>;
  enableSource?: string;
};
export function auditStrategyDraft(
  inputs: Inputs,
  pool: PoolSpec,
  economics: Economics,
): Advice[] {
  const { draft, watchedSources } = inputs,
    notes: Advice[] = [];
  if (
    draft.direction === "DISTRIBUTE" &&
    !economics.sell.capSatisfied &&
    economics.sell.recommendedSlices
  )
    notes.push({
      reason: pool.pair + " 的单期冲击超过预算。",
      action: "采用 " + economics.sell.recommendedSlices + " 期",
      draft: { slices: economics.sell.recommendedSlices },
    });
  if (economics.e.yieldSuboptimal)
    notes.push({
      reason: "预计生息扣除赎回成本后偏低。",
      action: "切换纯托管",
      draft: { useYield: false },
    });
  const missing = watchedSources.find(
    (x) =>
      x.id ===
        (pool.sym1 === "ALPHA" ? "src-unichain-shadow" : "src-l1-deep") &&
      !x.enabled,
  );
  if (missing)
    notes.push({
      reason: "关联池未挂载 · " + missing.name,
      action: "补齐观察源",
      enableSource: missing.id,
    });
  return notes;
}
export function diagnosePoolMarket(
  pool: PoolSpec,
  allPools: PoolSpec[],
  watchedSources: WatchedSourceSpec[],
) {
  const depth = (p: PoolSpec) =>
    p.r0 * tokenPriceUsd(p.sym0) + p.r1 * tokenPriceUsd(p.sym1);
  const impacts = [1000, 10000, 50000].map((usd) => ({
    usd,
    pct:
      100 *
      (1 -
        (0.997 * pool.r0) /
          (pool.r0 + (0.997 * usd) / tokenPriceUsd(pool.sym0))),
  }));
  const sameAsset = (p: PoolSpec) =>
    p.sym1.replace(/^mWETH$/, "WETH") === pool.sym1.replace(/^mWETH$/, "WETH");
  const peer = allPools
    .filter((p) => p.chainId !== pool.chainId && sameAsset(p))
    .sort((a, b) => depth(b) - depth(a))[0];
  const executable =
    pool.mode === "DEPLOYABLE"
      ? pool
      : allPools.find((p) => sameAsset(p) && p.mode === "DEPLOYABLE");
  const grade = impacts[1].pct < 1 ? "A+" : impacts[1].pct < 5 ? "B" : "C";
  const sourceId =
    pool.id === "l1-eth-deep"
      ? "src-l1-deep"
      : pool.id === "unichain-shadow"
        ? "src-unichain-shadow"
        : pool.id;
  const rule = watchedSources.find((y) => y.id === sourceId);
  return {
    grade,
    impacts,
    tvl: depth(pool),
    peerRatio: peer ? depth(peer) / depth(pool) : null,
    peer: peer?.pair,
    watch: rule?.enabled,
    recommendation:
      executable && pool.mode !== "PENDING_INSPECT"
        ? {
            poolId: executable.id,
            pair: executable.address,
            slices: grade === "C" ? 24 : 12,
            drop: grade === "C" ? 15 : 20,
          }
        : null,
  };
}
export type Performance = {
  id: string;
  status: string;
  friction?: number;
  issue?: string;
};
export function analyzePortfolioComparison(
  strategies: Performance[],
  source: Source,
) {
  const issue =
    strategies.find((x) => x.issue || x.status === "PAUSED_RISK") ??
    strategies.find((x) => (x.friction ?? 0) > 1);
  if (!issue)
    return {
      text: strategies.length
        ? "当前记录未显示风险暂停或高摩擦。"
        : "当前身份还没有策略。",
      id: null,
      action: null,
    };
  return {
    id: issue.id,
    text:
      "#" +
      issue.id +
      " · " +
      (issue.issue ??
        (issue.status === "PAUSED_RISK"
          ? "风险暂停，先核对触发护栏和资金变化。"
          : "单期摩擦较高，可比较不同拆分期数。")),
    action:
      source === "run004" || source === "run003" ? "核对凭证" : "查看策略",
  };
}
// Consumers depend on this service surface; a future adapter can supply the same result records.
export interface AssistAdapter {
  compileStrategyIntent: typeof compileStrategyIntent;
  auditStrategyDraft: typeof auditStrategyDraft;
  diagnosePoolMarket: typeof diagnosePoolMarket;
  analyzePortfolioComparison: typeof analyzePortfolioComparison;
}
export const assist: AssistAdapter = {
  compileStrategyIntent,
  auditStrategyDraft,
  diagnosePoolMarket,
  analyzePortfolioComparison,
};
