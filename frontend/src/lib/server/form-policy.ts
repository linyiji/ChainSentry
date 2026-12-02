import { getAddress, isAddress, zeroAddress } from "viem";
import vectors from "../../frozen/contracts/artifacts-v2/policy-vectors.json";
import { networks } from "../network";
import { compileDraft } from "../strategy-api";
import { computeCrossChainBundleHash } from "../../core/domain/sentinel";
import type { CompileRequest, StrategyForm } from "../api-contracts";
function bounds(v: number, low: number, high: number) {
  return Number.isSafeInteger(v) && v >= low && v <= high;
}
function formDraft(f: StrategyForm) {
  if (
    !isAddress(f.owner) ||
    getAddress(f.owner) === zeroAddress ||
    ![f.totalBudgetUnits, f.sliceAmountUnits].every(
      (v) => typeof v === "string" && /^[1-9][0-9]{0,77}$/.test(v),
    ) ||
    !bounds(f.totalSlices, 1, 100) ||
    !bounds(f.minIntervalSec, 1, 0xffffffff) ||
    !bounds(f.hotBucketBps, 0, 10000) ||
    !bounds(f.lpDropThresholdBps, 100, 9000) ||
    !bounds(f.utilizationBps, 5000, 9900) ||
    !Array.isArray(f.watchedSources) ||
    f.watchedSources.length > 4
  )
    throw Error("Invalid strategy form");
  const total = BigInt(f.totalBudgetUnits),
    slice = BigInt(f.sliceAmountUnits);
  if (slice * BigInt(f.totalSlices) > total)
    throw Error("Insufficient budget for requested installments");
  const hot = total * BigInt(f.hotBucketBps),
    unit = slice * 10000n;
  if (hot % unit !== 0n)
    throw Error("Hot bucket must be representable by whole slices");
  const template = vectors.cases.find(
    (c) => c.name === (f.hotBucketBps === 10000 ? "escrow" : "optIn"),
  )!.policy;
  const normalized = compileDraft({
    chainId: vectors.chainId,
    vault: vectors.vault,
    depositRaw: f.totalBudgetUnits,
    policy: {
      ...template,
      hotBufferSlices: Number(hot / unit),
      maxCronTriggers: Math.max(template.maxCronTriggers, f.totalSlices),
      rules: {
        ...template.rules,
        maxTotalSpend: f.totalBudgetUnits,
        amountPerExecution: f.sliceAmountUnits,
        maxExecutions: f.totalSlices,
        minInterval: f.minIntervalSec,
        maxReserveDropBps: f.lpDropThresholdBps,
      },
    },
  });
  const seen = new Set<string>();
  const sources = f.watchedSources.map((s) => {
    if (
      !["AMM_RESERVE", "YIELD_UTILIZATION"].includes(s.sourceType) ||
      !Object.values(networks).some(
        (n) => "liveOrigin" in n && n.liveOrigin && n.chainId === s.chainId,
      )
    )
      throw Error("Unsupported source");
    const poolAddress = getAddress(s.poolAddress),
      key = [s.chainId, poolAddress, s.sourceType].join(":");
    if (poolAddress === zeroAddress || seen.has(key))
      throw Error("Invalid source");
    seen.add(key);
    const depth = s.sourceType === "AMM_RESERVE";
    return {
      ...s,
      poolAddress,
      threshold: depth ? f.lpDropThresholdBps : f.utilizationBps,
      sourceKind: depth ? 0 : 4,
      guardAction: depth ? 2 : 3,
    };
  });
  const bundleHash = computeCrossChainBundleHash(
    normalized.policyHash,
    sources.map((s) => ({
      originChainId: BigInt(s.chainId),
      sourceContract: s.poolAddress,
      threshold: BigInt(s.threshold),
      guardAction: s.guardAction,
      sourceKind: s.sourceKind,
    })),
  );
  return {
    ...normalized,
    watchedSources: sources,
    bundleHash,
    warnings: [
      "Model-domain preview. Resolve the execution route, source baselines and deployed vault before signing.",
    ],
  };
}
export function compileRequest(input: CompileRequest) {
  return "policy" in input
    ? {
        ...compileDraft(input),
        warnings: [],
        watchedSources: undefined,
        bundleHash: undefined,
      }
    : formDraft(input);
}
