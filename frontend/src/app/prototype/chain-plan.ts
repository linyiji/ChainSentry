import { getAddress, parseUnits, zeroAddress, type Address } from "viem";
import { compileV2, computePolicyHash } from "../../core/domain/policy";
import {
  normalizeWatchedSources,
  type WatchedSourceSpec,
} from "../../core/domain/sentinel";
import { networks } from "../../lib/network";
import { bundleSource } from "../../lib/sentinel-core";
import type { DeploymentTerms } from "./publication";

export type ExecutionPool = {
  pair: Address;
  cash: Address;
  asset: Address;
  dex: Address;
  yieldPool: Address;
  vault: Address;
};
export type SourceAnchor = {
  address: Address;
  block: string;
  reserves?: readonly [string, string];
};
export function executionPlan(
  terms: DeploymentTerms,
  pool: ExecutionPool,
  anchors: Record<string, SourceAnchor>,
  softSkipLimit: number,
) {
  if (
    terms.draft.poolId !== "run004-pair" ||
    terms.input !== "mUSDC" ||
    terms.output !== "mWETH"
  )
    throw Error("该池或交易方向没有对应的已部署执行池。");
  if (terms.owner !== "personal")
    throw Error("此发布通道需要个人钱包；Safe 建单需使用多签执行器。");
  if (!terms.compiledRequest) throw Error("缺少发布草案");
  const { policy: model } = JSON.parse(terms.compiledRequest).arguments;
  const deposit = parseUnits(terms.draft.amount, 6);
  if (terms.draft.amount.split(".")[1]?.length > 6)
    throw Error("投入金额超过代币精度");
  const policy = compileV2(
    {
      ...model,
      pair: pool.pair,
      tokenIn: pool.cash,
      tokenOut: pool.asset,
      adapter: pool.dex,
      yieldAdapter:
        model.yieldAdapter === zeroAddress ? zeroAddress : pool.yieldPool,
      rules: {
        ...model.rules,
        maxTotalSpend: deposit,
        amountPerExecution: deposit / BigInt(terms.draft.slices),
      },
    },
    deposit,
  );
  if (terms.draft.softSkipPerHour !== softSkipLimit)
    throw Error("配置的软跳过预算与部署路由不一致。");
  const sources: WatchedSourceSpec[] = terms.sources
    .filter((s) => s.enabled && !s.locked)
    .map((s) => {
      const anchor = anchors[s.id];
      if (!anchor) throw Error("当前部署未登记观察源：" + s.name);
      return {
        ...bundleSource({ ...s, thresholdRaw: BigInt(s.thresholdRaw) }),
        sourceContract: getAddress(anchor.address),
        startAfterBlock: BigInt(anchor.block),
        reference0: BigInt(anchor.reserves?.[0] ?? 0),
        reference1: BigInt(anchor.reserves?.[1] ?? 0),
        vesting: s.vesting ?? s.kind === "TOKEN_SUPPLY_UNLOCK",
      };
    });
  return {
    compiled: policy,
    binding: normalizeWatchedSources(sources),
    core: computePolicyHash(policy, networks.baseSepolia.chainId, pool.vault),
  };
}
