import vectors from "../../frozen/contracts/artifacts-v2/policy-vectors.json";
import { networks } from "../../lib/network";
import { useSyncExternalStore } from "react";
import {
  createSessionStore,
  initialSession,
  pools,
  recordSim,
  sessionEventId,
  STORAGE_KEY,
  type Session,
} from "../../lib/product-session";
import {
  INITIAL_V21_SIGNALS,
  INITIAL_WATCHED_SOURCES,
} from "../../lib/initial-data";
import {
  calcBuilderEconomics,
  calcTreasuryDistribution,
  computeCorePolicyHash,
  buildCorePolicy,
  bundleSource,
  computeCrossChainBundleHash,
  fundingAssets,
  formatTokenAmount,
  tokenPriceUsd,
} from "../../lib/sentinel-core";
import type { StrategyRecord, GuardEvent } from "../../lib/sentinel-types";

export const store = createSessionStore();
let storage: Storage | undefined;
try {
  storage = window.localStorage;
  store.hydrate(storage);
} catch {
  /* in-memory fallback */
}
export const useSession = () =>
  useSyncExternalStore(store.subscribe, store.get, () => initialSession);
export const update = (fn: (s: Session) => Session) =>
  store.update(fn, storage);
export function reset() {
  try {
    storage?.removeItem(STORAGE_KEY);
  } finally {
    store.reset();
  }
}
export const poolList = (s: Session) => [...pools, ...s.customPools];
export const quantity = (n: number, sym: string) =>
  formatTokenAmount(n, sym) + " " + sym;
export const balances = (s: Session) =>
  s.walletRole === "personal" ? s.sim.walletBalances : s.sim.safeBalances;
export const mine = (s: Session, wallet: boolean) =>
  s.sim.strategies.filter((x) => !wallet || x.owner === s.walletRole);
export const target = (s: Session, wallet = false) =>
  mine(s, wallet).find((x) => x.id === s.sim.target) ?? mine(s, wallet)[0];
export const select = (id: number) =>
  update((s) => ({ ...s, sim: { ...s.sim, target: id } }));
export const patchDraft = (patch: Partial<Session["draft"]>) =>
  update((s) => ({ ...s, draft: { ...s.draft, ...patch } }));
export const roleAddress = (r: string) =>
  r === "personal" ? "0x5bF3…D330" : "0xSafe…2of3";
export const roleName = (r: string) =>
  r === "personal" ? "个人 EOA" : "DAO Safe";
export function toggleSource(id: string) {
  update((s) => {
    const rule = s.watchedSources.find((x) => x.id === id);
    if (!rule || rule.locked) return s;
    if (
      !rule.enabled &&
      rule.chainId !== networks.baseSepolia.chainId &&
      s.watchedSources.filter(
        (x) => x.enabled && x.chainId !== networks.baseSepolia.chainId,
      ).length >= 4
    )
      throw Error("已挂载 4 个外部观察源，请先卸载一个。");
    return {
      ...s,
      watchedSources: s.watchedSources.map((x) =>
        x.id === id ? { ...x, enabled: !x.enabled } : x,
      ),
    };
  });
}
export function quote(s: Session) {
  const d = s.draft,
    pool = poolList(s).find((p) => p.id === d.poolId) ?? pools[0];
  const [inSym, outSym] = fundingAssets(pool, d.direction),
    amount = Number(d.amount);
  const buy = d.direction === "ACCUMULATE",
    gas = s.signals.find((x) => x.id === "gas")!.val;
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 1e12 ||
    !Number.isInteger(d.slices) ||
    d.slices < 2 ||
    d.slices > 1000 ||
    !Number.isInteger(d.days) ||
    d.days < 1 ||
    d.days > 3650 ||
    !Number.isInteger(d.softSkipPerHour) ||
    d.softSkipPerHour < 0 ||
    d.softSkipPerHour > 16 ||
    !(d.impactCap >= 0.1 && d.impactCap <= 5) ||
    (buy &&
      d.useYield &&
      (!Number.isInteger(d.hotSlices) ||
        d.hotSlices < 1 ||
        d.hotSlices >= d.slices))
  )
    throw Error("请核对预算、期数（2–1000）、间隔及缓冲期数。");
  if (pool.mode !== "DEPLOYABLE") throw Error("此池仅供观察。");
  const decimals = inSym === "mUSDC" ? 6 : 18;
  if (amount / d.slices < 10 ** -Math.min(decimals, 8))
    throw Error("单期投入小于模型精度。");
  const e = calcBuilderEconomics({
    direction: d.direction,
    inSym,
    amount,
    slices: d.slices,
    intervalDays: d.days,
    yieldRequested: d.useYield,
    hotSlicesRequested: d.hotSlices,
    gasGwei: gas,
  });
  const sell = calcTreasuryDistribution({
    pool,
    amount,
    slices: d.slices,
    hours: d.days * 24,
    impactCapPct: d.impactCap,
    gasGwei: gas,
  });
  const parameters = {
    yieldEnabled: e.yieldOn,
    direction: d.direction,
    signals: s.signals,
    amount,
    slices: d.slices,
    intervalSeconds: d.protocolInterval ?? d.days * 86400,
    decimals,
    hotSlices: e.hotSlices,
    impactCap: d.impactCap,
    maxReferenceAge: d.referenceAge,
    maxConsecutiveFailures: d.failureLimit,
  };
  const core = computeCorePolicyHash(parameters);
  const bundle = computeCrossChainBundleHash(
    core,
    s.watchedSources.filter((x) => !x.locked),
  );
  const strategy: StrategyRecord = {
    id: 0,
    poolId: pool.id,
    draftSnapshot: { ...d },
    owner: s.walletRole,
    pair: pool.pair,
    direction: d.direction,
    inSym,
    outSym,
    status: "ACTIVE",
    lasnaState: "模拟监听已挂载",
    perExec: e.perExec,
    spentTotal: 0,
    slicesDone: 0,
    slicesTotal: d.slices,
    intervalHours: d.days * 24,
    nextExecText: "按期执行",
    hotSlices: e.hotSlices,
    hotBuffer: e.hotAmt,
    idleCost: e.idleAmt,
    idleEst: e.idleAmt,
    boughtOut: 0,
    maxImpactCapPct: d.impactCap,
    signals: s.signals
      .filter((x) => x.enabled)
      .map((x) => x.name + " " + x.val + x.unit),
    watchedSourceBadges: s.watchedSources
      .filter((x) => x.enabled)
      .map((x) => x.name),
    sourceSnapshot: s.watchedSources,
    signalSnapshot: s.signals,
    corePolicyHash: core,
    crossChainBundleHash: bundle,
    savedExecutionLossUsd: 0,
    smallTicket: e.smallTicketWarning,
    gasFrictionPct: e.frictionPct.toFixed(2),
    configVersion: 1,
    referenceReserves: [pool.r0, pool.r1],
    modelReserves: [pool.r0, pool.r1],
    pausedAtMs: null,
    alertText: null,
    guardEvents: [],
    createdBlock: 0,
  };
  const policy = buildCorePolicy(parameters);
  const mcpDraft = {
    name: "guardian_compile_policy",
    arguments: {
      protocolVersion: "V2.1",
      chainId: vectors.chainId,
      vault: vectors.vault,
      depositRaw: policy.rules.maxTotalSpend,
      policy,
      watchedSources: s.watchedSources
        .filter(
          (x) =>
            x.enabled &&
            (x.startAfterBlock !== undefined ||
              x.chainId !== networks.baseSepolia.chainId),
        )
        .map((x) => ({
          ...bundleSource(x),
          reference0: x.reference0 ?? null,
          reference1: x.reference1 ?? null,
          startAfterBlock: x.startAfterBlock ?? null,
          vesting: x.vesting ?? x.kind === "TOKEN_SUPPLY_UNLOCK",
        })),
    },
  };
  strategy.compiledRequest = JSON.stringify(mcpDraft, (_, v) => typeof v === "bigint" ? v.toString() : v);
  return { e, sell, core, bundle, strategy, amount, mcpDraft };
}
export const shocks = [
  {
    id: "mev",
    layer: "L1 · 软跳过",
    name: "夹子滑点偏移",
    reading: "+2.84%",
    signal: "slippage",
    value: 284,
  },
  {
    id: "gas",
    layer: "DEFERRED · 顺延",
    name: "Base Gas 突刺",
    reading: "4.8 Gwei",
    signal: "gas",
    value: 4.8,
  },
  {
    id: "l1",
    layer: "L2 · 跨链暂停",
    name: "ETH L1 主池撤储",
    reading: "−18%",
    signal: "drop",
    value: 18,
  },
  {
    id: "split",
    layer: "L2 · 拆单防御",
    name: "40 块净卖压",
    reading: "2.4 mWETH",
    signal: "split",
    value: 2.4,
  },
  {
    id: "recall",
    layer: "L3 · 撤回热桶",
    name: "生息池挤兑",
    reading: "92%",
    signal: "recall",
    value: 92,
  },
  {
    id: "local",
    layer: "L3 · 本地兜底",
    name: "中继离线时撤池",
    reading: "−25%",
    signal: "drop",
    value: 25,
  },
] as const;
export type Action =
  "execute" | "pause" | "resume" | "settle" | (typeof shocks)[number]["id"];
export function transition(s: Session, id: number, action: Action): Session {
  const base = s.sim.strategies.find((x) => x.id === id);
  if (!base || base.status === "SETTLED") return s;
  let x = { ...base },
    sim = { ...s.sim };
  const pool =
    poolList(s).find(
      (p) => p.id === x.poolId || (!x.poolId && p.pair === x.pair),
    ) ?? pools[0];
  let reserves: [number, number] = [...(x.modelReserves ?? [pool.r0, pool.r1])];
  let event = "",
    delta = "",
    note = "";
  if (action === "resume") {
    if (!x.status.startsWith("PAUSED")) return s;
    x = {
      ...x,
      status: "ACTIVE",
      alertText: null,
      pausedAtMs: null,
      configVersion: (x.configVersion ?? 1) + 1,
      referenceReserves: [...reserves],
      lasnaState: "模拟监听已挂载",
    };
    event = "重锚并恢复运行";
  } else if (action === "settle") {
    const key = x.owner === "personal" ? "walletBalances" : "safeBalances",
      cash = x.hotBuffer + x.idleEst,
      b = sim[key];
    sim[key] = {
      ...b,
      [x.inSym]: (b[x.inSym] ?? 0) + cash,
      [x.outSym]: (b[x.outSym] ?? 0) + x.boughtOut,
    };
    delta = quantity(cash, x.inSym) + " + " + quantity(x.boughtOut, x.outSym);
    event = "原路提现结算";
    x = {
      ...x,
      hotBuffer: 0,
      idleEst: 0,
      idleCost: 0,
      boughtOut: 0,
      status: "SETTLED",
      lasnaState: "已卸载策略规则",
    };
  } else {
    if (x.status !== "ACTIVE") return s;
    if (action === "execute") {
      if (
        x.slicesDone >= x.slicesTotal ||
        x.hotBuffer + x.idleEst + 1e-10 < x.perExec
      )
        return s;
      const redeem = Math.min(x.idleEst, Math.max(0, x.perExec - x.hotBuffer));
      if (redeem) {
        x.idleCost *= 1 - redeem / x.idleEst;
        x.idleEst -= redeem;
        x.hotBuffer += redeem;
      }
      const i = x.direction === "ACCUMULATE" ? 0 : 1,
        j = 1 - i,
        net = x.perExec * 0.999,
        quoted = net * 0.997,
        output = (reserves[j] * quoted) / (reserves[i] + quoted);
      reserves[i] += net;
      reserves[j] -= output;
      x.modelReserves = reserves;
      x.hotBuffer = Math.max(0, x.hotBuffer - x.perExec);
      x.boughtOut += output;
      x.spentTotal += x.perExec;
      x.slicesDone++;
      if (x.slicesDone === x.slicesTotal) {
        x.status = "COMPLETED";
        x.lasnaState = "已卸载策略规则";
      }
      event = "定投交割";
      delta =
        "−" +
        quantity(x.perExec, x.inSym) +
        " → +" +
        quantity(output, x.outSym) +
        (redeem ? " · 自动补水 " + quantity(redeem, x.inSym) : "");
    } else if (action === "pause") {
      x.status = "PAUSED_MANUAL";
      x.pausedAtMs = Date.now();
      x.lasnaState = "已卸载策略规则";
      event = "手动暂停";
    } else {
      const shock = shocks.find((y) => y.id === action)!,
        rules = x.signalSnapshot ?? INITIAL_V21_SIGNALS,
        sources = x.sourceSnapshot ?? INITIAL_WATCHED_SOURCES;
      if (action === "recall" && x.idleCost <= 0) return s;
      const rule = rules.find((y) => y.id === shock.signal)!;
      const deep = sources.find((y) => y.id === "src-l1-deep");
      const hit =
        action === "l1"
          ? !!deep?.enabled && shock.value * 100 >= Number(deep.thresholdRaw)
          : rule.enabled &&
            shock.value >= rule.val &&
            (action !== "recall" ||
              sources.some((y) => y.enabled && y.kind === "YIELD_UTILIZATION"));
      const routed = action !== "local" && (action !== "l1" || !!deep?.enabled);
      if (routed) {
        if (sim.tanks[1].reserve < 0.002)
          throw Error("主水箱储备不足，请先模拟补给。");
        sim.tanks = sim.tanks.map((t, i) =>
          i === 1 ? { ...t, reserve: t.reserve - 0.002 } : t,
        );
      }
      if (action === "local") {
        reserves = [reserves[0] * 0.75, reserves[1] * 0.75];
        x.modelReserves = reserves;
      }
      if (!hit) note = "本次输入未命中已挂载护栏，维持运行";
      else if (action === "recall") {
        const amt = x.idleEst;
        x.hotBuffer += amt;
        x.idleCost = 0;
        x.idleEst = 0;
        note = quantity(amt, x.inSym) + " 从生息桶转入热缓冲 · ACTIVE";
      } else if (action === "mev" || action === "gas")
        note = action === "gas" ? "本期顺延 · ACTIVE" : "本期软跳过 · ACTIVE";
      else {
        x.status = "PAUSED_RISK";
        x.pausedAtMs = Date.now();
        x.alertText = shock.name;
        x.lasnaState =
          action === "local" ? "中继未转发 · 等待确认" : "模拟暂停已确认";
        note =
          "暂停执行 · 隔离本金 " + quantity(x.hotBuffer + x.idleCost, x.inSym);
      }
      event = shock.name + " · " + note;
      delta = "本轮扣款 0 · 协议费 0";
      const stamp: GuardEvent = {
        id: sessionEventId(),
        stage: "GUARD",
        title: shock.name,
        subtitle: shock.reading,
        tone: !hit ? "neutral" : x.status === "PAUSED_RISK" ? "red" : "emerald",
        originChain: action === "l1" ? "Ethereum Sepolia" : "Base Sepolia",
        originBlock: "模拟注入",
        lasnaNote: !routed
          ? "源事件未转发"
          : action === "l1"
            ? "Lasna 模拟派发暂停请求 · 模型 1 秒"
            : "Lasna 模拟观察与调度",
        baseNote: note,
        ruleMatched:
          action === "l1"
            ? deep?.thresholdLabel
            : rule.name + " " + rule.val + rule.unit,
      };
      x.guardEvents = [stamp, ...x.guardEvents];
      if (hit)
        sim.protection = [
          {
            id: stamp.id,
            ts: new Date().toISOString(),
            strategyLabel: "#" + id,
            originLabel: stamp.originChain,
            description: note,
            kind:
              action === "local"
                ? "local"
                : action === "recall"
                  ? "recall"
                  : x.status === "PAUSED_RISK"
                    ? "pause"
                    : "skip",
            savedExecutionLossUsd: 0,
            isolatedPrincipalUsd:
              x.status === "PAUSED_RISK"
                ? (x.hotBuffer + x.idleCost) * tokenPriceUsd(x.inSym)
                : null,
          },
          ...sim.protection,
        ];
    }
  }
  sim.strategies = sim.strategies.map((o) => (o.id === id ? x : o));
  return { ...s, sim: recordSim(sim, "#" + id, event, delta || "资金无变化") };
}
export const act = (id: number, action: Action) =>
  update((s) => transition(s, id, action));

export function stressTransition(s: Session, id: number, action: Action): Session {
  if (!s.stressLab || !s.useStressLab || action === "settle") return s;
  return { ...s, stressLab: transition({...s, sim: s.stressLab}, id, action).sim };
}
