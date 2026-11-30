import inputs from "./run004-inputs.json";
import {
  INITIAL_WATCHED_SOURCES,
  INITIAL_V21_SIGNALS,
} from "../../lib/initial-data";
import { initialDraft } from "../../lib/product-session";
import { networks } from "../../lib/network";
import type { WatchedSourceSpec } from "../../lib/sentinel-types";
const kinds = [
  "DEX_RESERVE_SYNC",
  "DEX_WHALE_SWAP",
  "PEG_DEVIATION",
  "TOKEN_SUPPLY_UNLOCK",
  "YIELD_UTILIZATION",
] as const;
const actions = [
  "L1_SOFT_SKIP",
  "L2_PAUSE_VAULT",
  "L3_PAUSE_AND_RECALL",
] as const;
export function historicalOrder(index: number) {
  const o = inputs[index],
    p = o.policy,
    r = p.rules,
    cap = Number(p.maxPoolImpactBps) / 100;
  const draft = {
    ...initialDraft,
    amount: String(Number(o.amount) / 1e6),
    slices: r.maxExecutions,
    hotSlices: p.hotBufferSlices,
    useYield: p.hotBufferSlices > 0,
    drop: r.maxReserveDropBps / 100,
    gas: Number(p.maxGasPriceWei) / 1e9,
    impactCap: cap,
    softSkipPerHour: o.softSkipPerHour,
    protocolInterval: r.minInterval,
    referenceAge: r.maxReferenceAge,
    failureLimit: r.maxConsecutiveFailures,
  };
  const vals = {
    drop: draft.drop,
    gas: draft.gas,
    whale: Number(r.maxWhaleSellAmount) / 1e18,
    split: Number(p.maxNetSellRaw) / 1e18,
    slippage: r.slippageBps,
  };
  const signals = INITIAL_V21_SIGNALS.map((x) => ({
    ...x,
    val: x.id === "recall" ? x.val : vals[x.id],
  }));
  const bindings: WatchedSourceSpec[] = o.sources.map((x, i) => {
    const base = Number(x.originChainId) === networks.baseSepolia.chainId;
    const pct = [0, 2, 4].includes(x.sourceKind),
      thresholdRaw = BigInt(x.threshold);
    return {
      id: x.sourceKind === 4 ? "src-base-yield" : "bound-" + o.id + "-" + i,
      name: !base
        ? "Unichain 撤池观察"
        : x.sourceKind === 4
          ? "Base 生息池利用率"
          : x.vesting
            ? "Base 解锁观察"
            : "Base 瞬时偏离观察",
      chainId: Number(x.originChainId),
      chainBadge: base ? "Base Sepolia" : "Unichain Sepolia",
      chainClass: base ? "base" : "unichain",
      sourceContract: x.sourceContract as `0x${string}`,
      kind: kinds[x.sourceKind],
      action: actions[x.guardAction - 1],
      thresholdLabel: pct
        ? Number(thresholdRaw) / 100 + "%"
        : x.threshold + " 原始单位",
      thresholdRaw,
      reference0: x.reference0,
      reference1: x.reference1,
      startAfterBlock: x.startAfterBlock,
      vesting: x.vesting,
      enabled: true,
      causalSummary: "沿用历史绑定阈值与保护动作。",
    };
  });
  const sources = [
    ...INITIAL_WATCHED_SOURCES.filter(
      (x) => !bindings.some((y) => y.id === x.id),
    ).map((x) => ({
      ...x,
      enabled: !!x.locked,
      ...(x.locked ? { sourceContract: p.pair as `0x${string}` } : {}),
    })),
    ...bindings,
  ];
  return { draft, signals, sources, receipt: o };
}
