import { getAddress, parseUnits, zeroAddress } from "viem";
import {
  calcBuilderEconomics,
  calcTreasuryDistribution,
  buildCorePolicy,
  fundingAssets,
} from "./sentinel-core";
import { INITIAL_V21_SIGNALS } from "./initial-data";
import { compileV2, computePolicyHash } from "../core/domain/policy";
import {
  computeCrossChainBundleHash,
  normalizeWatchedSources,
} from "../core/domain/sentinel";
import { networks } from "./network";
import { pools, verifiedAddress, initialDraft } from "./product-session";
import type { PoolSpec } from "./sentinel-types";
export interface DraftAddresses {
  pair: string;
  cash: string;
  asset: string;
  dex: string;
  yieldPool: string;
  external: string;
  softSource: string;
  vault: string;
}
export const builderAddresses: DraftAddresses = {
  pair: verifiedAddress("pair"),
  cash: verifiedAddress("cash"),
  asset: verifiedAddress("asset"),
  dex: verifiedAddress("dex"),
  yieldPool: verifiedAddress("yieldPool"),
  external: verifiedAddress("RehearsalPool", networks.unichainSepolia.chainId),
  softSource: verifiedAddress("softSource"),
  vault: verifiedAddress("vault"),
};
export const json = (x: unknown) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
export function assemble(
  d: typeof initialDraft,
  g = builderAddresses,
  pool: PoolSpec = pools.find((p) => p.id === d.poolId) ?? pools[0],
) {
  const {
    direction,
    amount,
    slices,
    days,
    useYield,
    gas,
    pair,
    external,
    drop,
    skip,
  } = d;
  const sell = direction === "DISTRIBUTE",
    [token, output] = fundingAssets(pool, direction),
    decimals = sell ? 18 : 6;
  const qty = Number(amount),
    validQty = Number.isFinite(qty) && qty > 0 && qty <= 1e12;
  const econ = calcBuilderEconomics({
    direction,
    inSym: token,
    amount: validQty ? qty : 0,
    slices,
    intervalDays: days,
    yieldRequested: useYield,
    hotSlicesRequested: d.hotSlices,
    gasGwei: gas,
  });
  const impact = calcTreasuryDistribution({
    pool,
    amount: validQty ? qty : 0,
    slices,
    hours: days * 24,
    gasGwei: gas,
    impactCapPct: d.impactCap,
  });
  let compiled: ReturnType<typeof compileV2> | undefined;
  let binding: ReturnType<typeof normalizeWatchedSources> | undefined;
  let draft: Record<string, unknown> | undefined,
    issue = "";
  try {
    if (
      !validQty ||
      slices < 2 ||
      slices > 1000 ||
      !Number.isInteger(slices) ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > 365
    )
      throw Error("请核对投入金额、期数（2–1000）与间隔（1–365 天）。");
    if (
      !/^\d+(?:\.\d+)?$/.test(amount) ||
      !Number.isFinite(gas) ||
      gas < 0 ||
      (useYield &&
        (!Number.isInteger(d.hotSlices) ||
          d.hotSlices < 1 ||
          d.hotSlices >= slices)) ||
      !(drop > 0 && drop <= 100) ||
      !(d.impactCap > 0 && d.impactCap <= 100)
    )
      throw Error("金额精度、热桶期数或阈值无效");
    if ((amount.split(".")[1]?.length ?? 0) > decimals)
      throw Error("金额超过代币精度。");
    const total = parseUnits(amount, decimals);
    if (pool.sym1 !== "mWETH")
      throw Error("此预设只有模型储备，尚无链上代币地址。");
    const base = buildCorePolicy({
      yieldEnabled: useYield,
      direction,
      signals: INITIAL_V21_SIGNALS.map((s) =>
        s.id === "drop"
          ? { ...s, val: drop }
          : s.id === "gas"
            ? { ...s, val: gas }
            : s,
      ),
      amount: qty,
      slices,
      intervalSeconds: days * 86400,
      decimals,
      impactCap: d.impactCap,
      hotSlices: econ.hotSlices,
    });
    const policy = compileV2(
      {
        ...base,
        tokenIn: sell ? g.asset : g.cash,
        tokenOut: sell ? g.cash : g.asset,
        pair: getAddress(pair),
        adapter: g.dex,
        yieldAdapter: useYield ? g.yieldPool : zeroAddress,
        maxCronTriggers: Math.max(base.maxCronTriggers, slices),
        rules: {
          ...base.rules,
          maxTotalSpend: total,
          amountPerExecution: total / BigInt(slices),
        },
      },
      total,
    );
    const policyHash = computePolicyHash(
      policy,
      networks.baseSepolia.chainId,
      getAddress(g.vault),
    );
    const sources = [
      ...(external
        ? [
            {
              originChainId: BigInt(networks.unichainSepolia.chainId),
              sourceContract: getAddress(g.external),
              sourceKind: 0,
              guardAction: 2,
              threshold: BigInt(Math.round(drop * 100)),
            },
          ]
        : []),
      ...(skip
        ? [
            {
              originChainId: BigInt(networks.baseSepolia.chainId),
              sourceContract: getAddress(g.softSource),
              sourceKind: 3,
              guardAction: 1,
              threshold: 1n,
            },
          ]
        : []),
    ];
    const missingAnchor =
      sources.some((x) => x.sourceKind === 0) &&
      (!d.reference0 || !d.reference1 || !d.anchorBlock);
    const missingBase = sources.some((x) => x.sourceKind === 3) && !d.baseBlock;
    const watchedSources =
      missingAnchor || missingBase
        ? undefined
        : normalizeWatchedSources(
            sources.map((x) => ({
              ...x,
              vesting: x.sourceKind === 3,
              reference0: x.sourceKind === 0 ? BigInt(d.reference0) : 0n,
              reference1: x.sourceKind === 0 ? BigInt(d.reference1) : 0n,
              startAfterBlock: BigInt(
                x.sourceKind === 0 ? d.anchorBlock : d.baseBlock,
              ),
            })),
          );
    compiled = policy;
    binding = watchedSources;
    draft = {
      mcp: watchedSources
        ? {
            protocolVersion: "V2.1",
            chainId: networks.baseSepolia.chainId,
            direction,
            route: {
              pair,
              token0: policy.tokenIn,
              token1: policy.tokenOut,
              riskAsset: g.asset,
            },
            vault: g.vault,
            policy,
            depositRaw: total,
            watchedSources,
          }
        : null,
      anchorsPending: missingAnchor || missingBase,
      direction,
      depositRaw: total,
      normalized: policy,
      policyHash,
      crossChainBundleHash: computeCrossChainBundleHash(policyHash, sources),
      externalSources: sources,
      baseMonitoring: {
        softSkip: skip,
        softSource: skip ? g.softSource : null,
        yieldUtilizationBps: useYield ? 9000 : null,
      },
      status: "OFFLINE_DRAFT",
    };
  } catch (e) {
    issue = e instanceof Error ? e.message : "参数无效";
  }
  return { compiled, binding, draft, issue, econ, impact, token, output, qty, sell };
}
