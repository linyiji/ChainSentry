import {
  INITIAL_POOLS,
  INITIAL_STRATEGIES,
  INITIAL_V21_SIGNALS,
  INITIAL_WATCHED_SOURCES,
} from "./initial-data";
import { parseAiIntent, tokenPriceUsd } from "./sentinel-core";
import type {
  PoolSpec,
  StrategyRecord,
  ProtectionRecord,
  LedgerEntry,
  StrategyDirection,
} from "./sentinel-types";
import verified from "../frozen/evidence/run-004/verified-deployment.json";
import { networks } from "./network";

export const STORAGE_KEY = "chainsentry.product.session.v1";
export const sourceValues = ["run004", "wallet", "sim", "run003"] as const;
export type Source = (typeof sourceValues)[number];
export function sourceValue(v: string | null): Source {
  if (v === "archive") return "run003";
  return sourceValues.find((x) => x === v) ?? "run004";
}
export const verifiedAddress = (
  label: string,
  chain = networks.baseSepolia.chainId,
) =>
  verified.runtime.find((x) => x.label === label && x.chainId === chain)!
    .address;
export const pools = INITIAL_POOLS.map((p, i) =>
  i === 0
    ? {
        ...p,
        id: "run004-pair",
        address: verifiedAddress("pair"),
        chainLabel: "Base Sepolia · Run 004",
        badgeLabel: "受控执行池",
      }
    : p,
);
export const examples = [
  "120 USDC 分 12 期，每天买一次，撤池 15% 暂停",
  "卖出 0.12 mWETH 分 12 期，每周一次",
  "3000 USDC 分 20 期，每2天买入，开启生息",
  "马斯克发推特就加仓，跌 10% 自动割肉",
];
export type Plan = Extract<
  ReturnType<typeof parseAiIntent>,
  { blocked: false }
>;
export const initialDraft = {
  direction: "ACCUMULATE" as StrategyDirection,
  amount: "120",
  slices: 12,
  days: 1,
  drop: 20,
  gas: 1,
  hotSlices: 2,
  impactCap: 1,
  softSkipPerHour: 3,
  protocolInterval:null as number|null, referenceAge:86400, failureLimit:2,
  useYield: false,
  external: true,
  skip: true,
  intent: "",
  parsed: "",
  poolId: pools[0].id,
  pair: pools[0].address,
  reference0: "",
  reference1: "",
  anchorBlock: "",
  baseBlock: "",
};
export const fromIntent = (
  d: typeof initialDraft,
  result: Plan,
  input: string,
) => ({
  ...d,
  ...(result.plan.direction === "DISTRIBUTE" || /m?WETH|ETH/i.test(input)
    ? { poolId: pools[0].id, pair: pools[0].address }
    : {}),
  hotSlices:
    result.plan.hotSlices || Math.min(d.hotSlices, result.plan.slices - 1),
  direction: result.plan.direction,
  amount: result.plan.amountText,
  slices: result.plan.slices,
  days: result.plan.intervalDays,
  protocolInterval: null,
  drop: result.plan.dropPct,
  gas: result.plan.gasGwei,
  useYield: result.plan.yieldOn,
  external: result.plan.enableCrossChainL1,
  intent: input,
  parsed: input,
});
export type SimOrder = {
  strategy: StrategyRecord;
  amount: number;
  approvals: boolean[];
};
export const initialSim = {
  strategies: INITIAL_STRATEGIES,
  walletBalances: { mUSDC: 12450, mWETH: 4.2, ALPHA: 3 } as Record<
    string,
    number
  >,
  safeBalances: { mWETH: 25, ALPHA: 12, mUSDC: 0 } as Record<string, number>,
  protection: [] as ProtectionRecord[],
  ledger: [] as LedgerEntry[],
  illiquid: false,
  notifications: [] as string[],
  proposal: null as SimOrder | null,
  disclosure: "",
  tanks: [
    { reserve: 0.005, debt: 0 },
    { reserve: 0.1, debt: 0 },
    { reserve: 0, debt: 0.0098909 },
  ],
  target: 2,
  clockStart: 0,
};
export const initialSession = {
  source: "run004" as Source,
  draft: initialDraft,
  sim: initialSim,
  stressLab: null as typeof initialSim | null,
  useStressLab: false,
  walletConnected: false,
  walletRole: "personal" as StrategyRecord["owner"],
  signals: INITIAL_V21_SIGNALS,
  watchedSources: INITIAL_WATCHED_SOURCES,
  poolWatch: {} as Record<string, boolean>,
  customPools: [] as PoolSpec[],
};
export type Session = typeof initialSession;
export function createSessionStore() {
  let state = initialSession,
    hydrated = false;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());
  return {
    get: () => state,
    reset() {
      state = initialSession;
      notify();
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    hydrate(storage: Pick<Storage, "getItem">) {
      if (hydrated) return;
      hydrated = true;
      try {
        const raw = storage.getItem(STORAGE_KEY);
        if (raw) {
          const v = JSON.parse(raw, (k, v) =>
            k === "thresholdRaw" ? BigInt(v) : v,
          );
          if (
            v.version === 1 &&
            v.state?.draft &&
            Array.isArray(v.state.sim?.strategies)
          ) {
            state = {
              ...initialSession,
              ...v.state,
              source: sourceValue(v.state.source),
              draft: { ...initialDraft, ...v.state.draft },
              sim: { ...initialSim, ...v.state.sim },
            };
            notify();
          }
        }
      } catch {
        /* session may be unavailable */
      }
    },
    update(fn: (s: Session) => Session, storage?: Pick<Storage, "setItem">) {
      state = fn(state);
      try {
        storage?.setItem(
          STORAGE_KEY,
          JSON.stringify({ version: 1, state }, (_, v) =>
            typeof v === "bigint" ? v.toString() : v,
          ),
        );
      } catch {
        /* keep in-memory session */
      }
      notify();
    },
  };
}
// Some embedded file viewers provide Web Crypto without randomUUID.
export function sessionEventId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export function recordSim(
  sim: Session["sim"],
  tag: string,
  event: string,
  amountDelta: string,
) {
  return {
    ...sim,
    notifications: [event, ...sim.notifications].slice(0, 50),
    ledger: [
      {
        id: sessionEventId(),
        ts: new Date().toISOString(),
        strategyTag: tag,
        event,
        amountDelta,
        coordinate: "浏览器会话",
        provenance: "SIMULATED_SESSION" as const,
      },
      ...sim.ledger,
    ],
  };
}
export function executeOrder(sim: Session["sim"], order: SimOrder) {
  const strategy = order.strategy,
    dao = strategy.owner === "treasury",
    key = dao ? "safeBalances" : "walletBalances";
  if (dao && order.approvals.filter(Boolean).length < 2)
    throw Error("需要两位独立角色确认");
  if (
    !Number.isFinite(order.amount) ||
    order.amount <= 0 ||
    (sim[key][strategy.inSym] ?? 0) < order.amount
  )
    throw Error("模拟资金不足");
  const id = Math.max(0, ...sim.strategies.map((s) => s.id)) + 1;
  const disclosure = dao
    ? `模拟 Safe 2/3 已批准 · 策略 #${id} · ${order.amount} ${strategy.inSym} 分 ${strategy.slicesTotal} 期 · 每 ${strategy.intervalHours} 小时 · 单期冲击上限 ${strategy.maxImpactCapPct}% · ${strategy.crossChainBundleHash ?? "模型池 · 链上哈希待核验"}`
    : sim.disclosure;
  return recordSim(
    {
      ...sim,
      [key]: {
        ...sim[key],
        [strategy.inSym]: sim[key][strategy.inSym] - order.amount,
      },
      strategies: [
        { ...strategy, id, disclosure: dao ? disclosure : undefined },
        ...sim.strategies,
      ],
      target: id,
      proposal: dao ? null : sim.proposal,
      disclosure,
    },
    "#" + id,
    dao ? "Safe 2/3 执行" : "创建模拟策略",
    order.amount + " " + strategy.inSym,
  );
}

export function simulatedInterception(
  s: Pick<StrategyRecord, "hotBuffer" | "idleCost" | "inSym">,
  skip: boolean,
) {
  return {
    spent: 0,
    fee: 0,
    savedExecutionLossUsd: null,
    isolatedPrincipalUsd: skip
      ? null
      : (s.hotBuffer + s.idleCost) * tokenPriceUsd(s.inSym),
  };
}
