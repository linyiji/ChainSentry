import { parseUnits, type Address } from "viem";
import vectors from "../frozen/contracts/artifacts-v2/policy-vectors.json";
import { computePolicyHash } from "../core/domain/policy";
import { computeCrossChainBundleHash as sharedBundle } from "../core/domain/sentinel";
import type {
  PoolSpec,
  StrategyDirection,
  V21SignalSpec,
  WatchedSourceSpec,
} from "./sentinel-types";

// Sealed V2.1 golden policyHash vectors (preserved 1:1 with Foundry suite)
export const V21_OPT_IN_POLICY_HASH =
  "0xb1e6b0064685de32f7d8f0c49b77021e9c540cf734cba9ef18f26e38ed38c83c" as const;
export const V21_ESCROW_POLICY_HASH =
  "0xfa23c9f934d14829b86dc0849dbb28e6fd0074e8b3243952479f80b33a4b43f9" as const;

export const TOKEN_PRICES_USD: Record<string, number> = {
  mUSDC: 1,
  USDC: 1,
  mWETH: 1000,
  WETH: 1000,
  ALPHA: 2000,
  cbBTC: 93000,
  AERO: 1.2,
};

const SOURCE_KIND_ENUM: Record<WatchedSourceSpec["kind"], number> = {
  DEX_RESERVE_SYNC: 0,
  DEX_WHALE_SWAP: 1,
  PEG_DEVIATION: 2,
  TOKEN_SUPPLY_UNLOCK: 3,
  YIELD_UTILIZATION: 4,
};

const GUARD_ACTION_ENUM: Record<WatchedSourceSpec["action"], number> = {
  L1_SOFT_SKIP: 1,
  L2_PAUSE_VAULT: 2,
  L3_PAUSE_AND_RECALL: 3,
};

export function tokenPriceUsd(sym: string): number {
  return TOKEN_PRICES_USD[sym] ?? 1;
}

export function isStableSym(sym: string): boolean {
  return /USDC/i.test(sym);
}

export function formatTokenAmount(val: number, sym: string): string {
  const n = Number(val) || 0;
  return isStableSym(sym)
    ? n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 6,
      });
}

export function formatUsd(val: number): string {
  const n = Number(val) || 0;
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/** Simulation drafts use the frozen vector domain. Live proposals use the actual chain and Vault. */
export function buildCorePolicy(params: {
  yieldEnabled: boolean;
  direction: StrategyDirection;
  signals: V21SignalSpec[];
  amount: number;
  slices: number;
  intervalSeconds: number;
  decimals: number;
  hotSlices: number;
  impactCap?: number;
  maxReferenceAge?:number;maxConsecutiveFailures?:number;
}) {
  const template = vectors.cases.find(
    (c) => c.name === (params.yieldEnabled ? "optIn" : "escrow"),
  )!.policy;
  const raw = parseUnits(
    Math.max(0, params.amount || 0).toFixed(Math.min(8, params.decimals)),
    params.decimals,
  );
  const slices = Math.max(1, Math.trunc(params.slices) || 1);
  const setting = (id: string, defaultValue: number) =>
    params.signals.find((s) => s.id === id && s.enabled)?.val ?? defaultValue;
  const sell = params.direction === "DISTRIBUTE";
  return {
    ...template,
    tokenIn: sell ? template.tokenOut : template.tokenIn,
    tokenOut: sell ? template.tokenIn : template.tokenOut,
    hotBufferSlices: params.hotSlices,
    maxPoolImpactBps: Math.round((params.impactCap ?? 1) * 100),
    maxGasPriceWei: BigInt(Math.round(setting("gas", 1) * 1e9)),
    maxNetSellRaw: parseUnits(String(setting("split", 2)), 18),
    rules: {
      ...template.rules,
      maxReferenceAge:params.maxReferenceAge??template.rules.maxReferenceAge,
      maxConsecutiveFailures:params.maxConsecutiveFailures??template.rules.maxConsecutiveFailures,
      maxTotalSpend: raw,
      amountPerExecution: raw / BigInt(slices),
      maxExecutions: slices,
      minInterval: Math.max(0, Math.trunc(params.intervalSeconds) || 0),
      maxReserveDropBps: Math.round(setting("drop", 20) * 100),
      maxWhaleSellAmount: parseUnits(String(setting("whale", 1)), 18),
      slippageBps: Math.round(setting("slippage", 100)),
    },
  };
}
export function computeCorePolicyHash(
  params: Parameters<typeof buildCorePolicy>[0],
) {
  return computePolicyHash(
    buildCorePolicy(params),
    vectors.chainId,
    vectors.vault as Address,
  );
}
export function bundleSource(s:WatchedSourceSpec){return {
 originChainId:BigInt(s.chainId),sourceContract:s.sourceContract,sourceKind:SOURCE_KIND_ENUM[s.kind],threshold:s.thresholdRaw,guardAction:GUARD_ACTION_ENUM[s.action]
};}
/**
 * Computes two-tier deterministic crossChainBundleHash (1:1 compatible with SentinelSignalRouter.sol).
 * Degrades cleanly to corePolicyHash when no external cross-chain sources are attached.
 */
export function computeCrossChainBundleHash(
  corePolicyHash: `0x${string}`,
  watchedSources: WatchedSourceSpec[],
): `0x${string}` {
  return sharedBundle(
    corePolicyHash,
    watchedSources
      .filter((s) => s.enabled)
      .map(bundleSource),
  );
}

/**
 * Constant-product AMM distribution calculator for B2B Treasury Mode.
 */
export function calcTreasuryDistribution(params: {
  pool: PoolSpec;
  amount: number;
  slices: number;
  hours: number;
  impactCapPct: number;
  gasGwei?: number;
}) {
  const { pool } = params;
  const amount = Math.max(0, params.amount);
  const slices = Math.max(1, Math.floor(params.slices || 1));
  const hours = Math.max(1, params.hours || 6);
  const impactCapPct = Math.max(0.1, params.impactCapPct || 1.0);

  const spot = pool.r0 / pool.r1;
  const swapOut = (qty: number) => {
    if (qty <= 0) return 0;
    const xin = qty * 0.997;
    return (xin * pool.r0) / (pool.r1 + xin);
  };
  const impactPct = (qty: number) => {
    if (qty <= 0) return 0;
    const eff = swapOut(qty) / qty;
    return ((eff - spot) / spot) * 100;
  };

  const oneShotOutUsd = swapOut(amount);
  const oneShotImpactPct = impactPct(amount);
  const perSliceQty = amount / slices;
  const perSliceOutUsd = swapOut(perSliceQty);
  const perSliceImpactPct = impactPct(perSliceQty);

  const gasPerOrder = 220000 * (params.gasGwei ?? 1) * 1e-9 * 3000 + 0.04;
  const execGasUsd = slices * gasPerOrder;
  // The vault takes 10 bps from input. Value its effect using the same pool quote.
  const protocolFeeUsd =
    (perSliceOutUsd - swapOut(perSliceQty * 0.999)) * slices;
  const slicedNetUsd = swapOut(perSliceQty * 0.999) * slices - execGasUsd;
  const oneShotNetUsd = swapOut(amount * 0.999) - gasPerOrder;
  const netAdvantageUsd = slicedNetUsd - oneShotNetUsd;

  let recommendedSlices: number | null = slices;
  if (amount > 0 && Math.abs(perSliceImpactPct) > impactCapPct) {
    recommendedSlices = null;
    for (let n = slices; n <= 1000; n++) {
      if (Math.abs(impactPct(amount / n)) <= impactCapPct) {
        recommendedSlices = n;
        break;
      }
    }
  }

  return {
    spot,
    oneShotOutUsd,
    oneShotNetUsd,
    oneShotImpactPct,
    perSliceQty,
    perSliceOutUsd,
    perSliceImpactPct,
    execGasUsd,
    protocolFeeUsd,
    slicedNetUsd,
    netAdvantageUsd,
    recommendedSlices,
    capSatisfied: Math.abs(perSliceImpactPct) <= impactCapPct,
    totalDays: (slices * hours) / 24,
  };
}

/**
 * Builder full-cycle economics & non-blocking small-ticket gas marker.
 */
export function calcBuilderEconomics(params: {
  direction: StrategyDirection;
  inSym: string;
  amount: number;
  slices: number;
  intervalDays: number;
  yieldRequested: boolean;
  hotSlicesRequested: number;
  gasGwei: number;
}) {
  const isBuy = params.direction === "ACCUMULATE";
  const amount = Math.max(0, params.amount);
  const slices = Math.max(2, Math.floor(params.slices || 10));
  const days = Math.max(1, params.intervalDays || 7);
  const yieldOn = params.yieldRequested && isBuy;
  const hotSlices = yieldOn
    ? Math.min(slices - 1, Math.max(1, params.hotSlicesRequested))
    : 0;

  const perExec = amount / slices;
  const hotAmt = yieldOn ? Math.min(amount, hotSlices * perExec) : amount;
  const idleAmt = yieldOn ? Math.max(0, amount - hotAmt) : 0;

  const budgetUsd = amount * tokenPriceUsd(params.inSym);
  const perUsd = perExec * tokenPriceUsd(params.inSym);
  const execGasPerSliceUsd = 220000 * params.gasGwei * 1e-9 * 3000 + 0.04;

  const avgWaitDays = ((slices - hotSlices + 1) / 2) * days;
  const grossYieldUsd = yieldOn ? idleAmt * 0.065 * (avgWaitDays / 365) : 0;
  const redeemCount = yieldOn
    ? Math.ceil((slices - hotSlices) / Math.max(1, hotSlices))
    : 0;
  const yieldOpsGasUsd = yieldOn
    ? (180000 + redeemCount * 210000) * params.gasGwei * 1e-9 * 3000 +
      0.18 * redeemCount
    : 0;
  const netYieldUsd = grossYieldUsd * 0.9 - yieldOpsGasUsd;

  const frictionBps =
    perUsd > 0 ? ((perUsd * 0.004 + execGasPerSliceUsd) / perUsd) * 10000 : 0;
  const totalProtocolFeeUsd = budgetUsd * 0.001;
  const totalDexFeeUsd = budgetUsd * 0.003;
  const totalExecGasUsd = slices * execGasPerSliceUsd;
  const estTotalCostUsd =
    totalProtocolFeeUsd + totalDexFeeUsd + totalExecGasUsd;
  const netDeltaUsd = (yieldOn ? netYieldUsd : 0) - estTotalCostUsd;
  const costRatioPct = budgetUsd > 0 ? (estTotalCostUsd / budgetUsd) * 100 : 0;

  const yieldSuboptimal =
    yieldOn && (netYieldUsd <= 0.5 || netYieldUsd < yieldOpsGasUsd * 2);
  const smallTicketWarning =
    budgetUsd > 0 && (budgetUsd < 500 || frictionBps > 100);

  return {
    isBuy,
    yieldOn,
    hotSlices,
    perExec,
    hotAmt,
    idleAmt,
    budgetUsd,
    perUsd,
    grossYieldUsd,
    performanceFeeUsd: grossYieldUsd * 0.1,
    yieldOpsGasUsd,
    totalDexFeeUsd,
    totalExecGasUsd,
    totalProtocolFeeUsd,
    netYieldUsd,
    frictionPct: frictionBps / 100,
    estTotalCostUsd,
    netDeltaUsd,
    costRatioPct,
    yieldSuboptimal,
    smallTicketWarning,
  };
}

/**
 * Deterministic white-box AI intent parser (blocks stop-loss liquidation & off-chain social triggers).
 */
export function parseAiIntent(input: string) {
  const txt = input.trim();
  if (
    /割肉|卖掉已买|自动卖.*已|止损清仓|跌.{0,14}(?:卖出|清仓|抛售)|stop.?loss|sell.{0,15}(?:on a drop|if it drops)/i.test(
      txt,
    ) ||
    /推特|twitter|tweets?|musk|马斯克|新闻|喊单|kol|社交媒体|天气|自动清仓|自动止损/i.test(
      txt,
    )
  ) {
    return {
      blocked: true as const,
      reason:
        "白盒规则防火墙已拦截：ChainSentry 仅订阅链上确定性事件（DEX 储备、跨链主池、代币锁仓合约、借贷利用率），拒绝接入链下推特喊单，且买币熔断只隔离未花本金、绝不代客割肉已购资产。",
    };
  }

  const amounts = [
    ...txt.matchAll(
      /([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(m?USDC|USD(?![A-Z])|U\b|美元|美金|m?WETH|ETH)(?![A-Z])/gi,
    ),
  ];
  if (amounts.length > 1 || /\d\s*(BTC|USDT|ALPHA|AERO)\b/i.test(txt))
    return {
      blocked: true as const,
      reason:
        "请提供单一投入金额和受支持币种；其他币种可在池库选择后手动建单。",
    };
  const match = amounts[0],
    explicitAmount = match?.[1].replaceAll(",", "").replace(/^\+/, "");
  const count = txt.match(/(?:分\s*)?([-+]?\d+(?:\.\d+)?)\s*(?:期|installments?\b)/i);
  const interval = txt.match(/(?:每\s*)?(\d+(?:\.\d+)?)\s*(天|周|days?\b|weeks?\b)/i);
  const daily = /每天|每日|\bdaily\b/i.test(txt),
    weekly = /每周|每星期|\bweekly\b/i.test(txt);
  const threshold = txt.match(
    /(?:撤池|撤储|储备下降|池深下降|reserve drop)\s*(?:阈值|达|超过|达到)?\s*[-−]?\s*(\d+(?:\.\d+)?)\s*%/,
  );
  const isSell = /止盈|离场|卖出|出货|分批卖|\bsell\b/i.test(txt);
  const assetQuantity = Boolean(match && /ETH/i.test(match[2]));
  if (
    (assetQuantity && !isSell) ||
    (isSell && match && !assetQuantity && !/等值/.test(txt))
  )
    return {
      blocked: true as const,
      reason: "请明确卖出币的数量或注明 USDC 等值预算。",
    };
  const rawUsd = match
    ? Number(explicitAmount) * (assetQuantity ? tokenPriceUsd("mWETH") : 1)
    : 3000;
  const gasInput = txt.match(/(\d+(?:\.\d+)?)\s*gwei/i);
  const small = rawUsd < 500 || /试水|省\s*gas/.test(txt);
  const amountText =
    match && (!isSell || assetQuantity)
      ? explicitAmount!
      : String(isSell ? rawUsd / tokenPriceUsd("mWETH") : rawUsd);
  const slices = count ? Number(count[1]) : small ? 6 : 20;
  const intervalDays = interval
    ? Number(interval[1]) * (/周|week/i.test(interval[2]) ? 7 : 1)
    : weekly
      ? 7
      : daily
        ? 1
        : small
          ? 2
          : 7;
  const dropPct = threshold
    ? Number(threshold[1])
    : /稳健|保守/.test(txt)
      ? 15
      : 20;
  if (
    !txt ||
    Number(amountText) <= 0 ||
    !Number.isFinite(Number(amountText)) ||
    !Number.isInteger(slices) ||
    slices < 2 ||
    slices > 1000 ||
    !Number.isInteger(intervalDays) ||
    intervalDays < 1 ||
    intervalDays > 365 ||
    dropPct <= 0 ||
    dropPct > 100
  )
    return {
      blocked: true as const,
      reason: "金额、期数、间隔或撤池阈值超出可配置范围。",
    };
  const explicitFields: Record<string, string> = {},
    inferredDefaults: Record<string, string> = {};
  const describe = (key: string, raw: string | undefined, value: string) =>
    ((raw ? explicitFields : inferredDefaults)[key] = raw ?? value);
  describe("金额", match?.[0], amountText);
  describe("期数", count?.[0], String(slices));
  describe(
    "间隔",
    interval?.[0] ?? (daily ? "每天" : weekly ? "每周" : undefined),
    intervalDays + " 天",
  );
  describe("撤池", threshold?.[0], dropPct + "%");
  const direction: StrategyDirection = isSell ? "DISTRIBUTE" : "ACCUMULATE";
  const yieldOn =
    !isSell &&
    !/关闭生息|纯托管|不开生息|escrow only|disable yield/i.test(txt) &&
    (/开启生息|启用生息|enable yield/i.test(txt) || !small);
  const enableCrossChainL1 =
    !/(?:关闭|不开|禁用)跨链/.test(txt) &&
    (/跨链|主网|解锁|脱锚|l1/i.test(txt) || !small);
  describe("方向", txt.match(/出货|卖出|买入|买|卖|建仓|\bbuy\b|\bsell\b/i)?.[0], direction);
  describe(
    "生息",
    txt.match(/开启生息|启用生息|关闭生息|纯托管|不开生息|enable yield|disable yield|escrow only/i)?.[0],
    yieldOn ? "启用" : "关闭",
  );
  describe(
    "跨链观察",
    txt.match(/跨链|主网|解锁|脱锚|l1/i)?.[0],
    enableCrossChainL1 ? "启用" : "关闭",
  );
  const gasGwei = gasInput ? Number(gasInput[1]) : small ? 0.5 : 1;
  describe("Gas 上限", gasInput?.[0], gasGwei + " Gwei");
  return {
    blocked: false as const,
    explicitFields,
    inferredDefaults,
    plan: {
      poolId: "run004-pair",
      direction,
      amount: Number(amountText),
      amountText,
      slices,
      intervalDays,
      yieldOn,
      hotSlices: yieldOn ? Math.min(2, slices - 1) : 0,
      dropPct,
      gasGwei,
      enableCrossChainL1,
    },
    summary: `${amountText} ${isSell ? "mWETH" : "mUSDC"} · ${slices} 期 · 每 ${intervalDays} 天 · 撤池 ${dropPct}% 暂停`,
  };
}

export function poolGate(pool: PoolSpec) {
  if (pool.mode === "PENDING_INSPECT")
    return "尚未完成链上池检查，当前仅可观察。";
  if (pool.mode === "READ_ONLY") return "只读观察池，不能作为 Base 执行池。";
  return null;
}
export function fundingAssets(pool: PoolSpec, direction: StrategyDirection) {
  return direction === "DISTRIBUTE"
    ? [pool.sym1, pool.sym0]
    : [pool.sym0, pool.sym1];
}

export function debitFunding(
  balances: Record<string, number>,
  symbol: string,
  amount: number,
) {
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    (balances[symbol] ?? 0) < amount
  )
    throw Error("投入代币余额不足");
  return { ...balances, [symbol]: balances[symbol] - amount };
}
