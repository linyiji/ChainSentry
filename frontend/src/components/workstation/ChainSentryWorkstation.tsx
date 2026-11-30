"use client";

import { useEffect, useState } from "react";
import {
  pools,
  initialSim,
  simulatedInterception,
} from "../../lib/product-session";
import { useSession, useSimField } from "../product/SessionProvider";
import { SessionLedger } from "../product/SessionLedger";
import {
  formatTokenAmount,
  formatUsd,
  tokenPriceUsd,
} from "../../lib/sentinel-core";
import { StrategyCard } from "./StrategyCard";

export function ChainSentryWorkstation({
  portfolio = false,
}: { portfolio?: boolean } = {}) {
  const { state, update } = useSession();
  const [tab, selectTab] = useState(0);
  const reset = () => {
    update((s) => ({ ...s, sim: { ...initialSim, clockStart: Date.now() } }));
    selectTab(0);
  };
  const [strategies, setStrategies] = useSimField("strategies"),
    [sessionProtection, setSessionProtection] = useSimField("protection"),
    [, setLedger] = useSimField("ledger");
  const [walletBalances, setWalletBalances] = useSimField("walletBalances"),
    [safeBalances, setSafeBalances] = useSimField("safeBalances"),
    [illiquidMode, setIlliquidMode] = useSimField("illiquid"),
    [notifications, setNotifications] = useSimField("notifications"),
    [targetId, setTarget] = useSimField("target");
  const [nowMs, setNowMs] = useState(0),
    start = state.sim.clockStart;
  useEffect(() => {
    if (!start)
      update((s) => ({
        ...s,
        sim: { ...s.sim, clockStart: s.sim.clockStart || Date.now() },
      }));
  }, [start, update]);
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const currentBlock =
    18420950 + (start ? Math.max(0, Math.floor((nowMs - start) / 200)) : 0);
  const notice = notifications[0],
    setNotice = (msg: string) =>
      setNotifications((prev) => [msg, ...prev].slice(0, 50));
  const pushToast = (_tone: string, title: string, body: string) =>
    setNotice(title + " · " + body);
  const findActiveTarget = () =>
    strategies.find((s) => s.id === targetId && s.status === "ACTIVE");
  const appendLedger = (
    strategyTag: string,
    event: string,
    amountDelta: string,
    coord?: string,
  ) => {
    setLedger((prev) => [
      {
        id: `led-${Date.now()}-${Math.random()}`,
        ts: new Date().toISOString().replace("T", " ").slice(0, 16),
        strategyTag,
        event,
        amountDelta,
        coordinate: coord ?? `84532:#${currentBlock}`,
        provenance: "SIMULATED_SESSION",
      },
      ...prev,
    ]);
  };

  const handlePause = (id: number) => {
    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              status: "PAUSED_USER",
              lasnaState: "PAUSED_BY_OWNER",
              alertText:
                "已手动暂停周期执行；如需取回资产，请展开详情点击 Step 1 取消策略。",
            }
          : s,
      ),
    );
    appendLedger(`#${id}`, "Base · PauseStrategy", "status → PAUSED_USER");
    pushToast(
      "amber",
      `策略 #${id} 已手动暂停`,
      "本金安全留存 Base 非托管金库。",
    );
  };

  const handleResume = (id: number) => {
    const target = strategies.find((s) => s.id === id);
    if (!target || !["PAUSED_USER", "PAUSED_RISK"].includes(target.status))
      return;
    if (
      target.status === "PAUSED_RISK" &&
      target.pausedAtMs &&
      Date.now() - target.pausedAtMs < 10000
    ) {
      pushToast(
        "amber",
        "10 秒时间戳冷却未满",
        "请等待 10s 冷却结束后确认盘口恢复再重锚。",
      );
      return;
    }
    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              status: "ACTIVE",
              lasnaState: "CROSS_CHAIN_ACTIVE",
              pausedAtMs: null,
              configVersion: (s.configVersion ?? 1) + 1,
              referenceReserves: s.modelReserves ??
                s.referenceReserves ?? [
                  pools.find((p) => p.pair === s.pair)!.r0,
                  pools.find((p) => p.pair === s.pair)!.r1,
                ],
              alertText: null,
            }
          : s,
      ),
    );
    appendLedger(
      `#${id}`,
      "Base · StrategyResumed (0xe2bff5e6)",
      `resumeStrategy(${id})`,
    );
    pushToast(
      "emerald",
      `策略 #${id} 已重锚恢复`,
      "Reactive Lasna 跨链观察源已重新激活。",
    );
  };

  const handleCancel = (id: number) => {
    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              status: "CANCELLED",
              lasnaState: "UNSUBSCRIBED (精确6参退订)",
              nextExecText: "已终止 · 立即可原路提现",
              alertText:
                "Step 1 已完成取消，现可点击「原路提现」一次性结清资产。",
            }
          : s,
      ),
    );
    appendLedger(`#${id}`, "Base · CancelStrategy", "status → CANCELLED");
    pushToast("amber", `策略 #${id} 已取消`, "已解锁 Step 2 原路提款权限。");
  };

  const handleWithdraw = (id: number) => {
    const target = strategies.find((s) => s.id === id);
    if (!target || target.status !== "CANCELLED") return;
    let cashReturned = target.hotBuffer;
    const outReturned = target.boughtOut;
    let remainingIdleCost = target.idleCost;
    let remainingIdleEst = target.idleEst;

    if (!illiquidMode && target.idleEst > 0) {
      const perfFee = Math.max(0, target.idleEst - target.idleCost) * 0.1;
      cashReturned += target.idleEst - perfFee;
      remainingIdleCost = 0;
      remainingIdleEst = 0;
    }

    (target.owner === "treasury" ? setSafeBalances : setWalletBalances)(
      (prev) => ({
        ...prev,
        [target.inSym]: (prev[target.inSym] ?? 0) + cashReturned,
        [target.outSym]: (prev[target.outSym] ?? 0) + outReturned,
      }),
    );

    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              hotBuffer: 0,
              boughtOut: 0,
              idleCost: remainingIdleCost,
              idleEst: remainingIdleEst,
              alertText:
                illiquidMode && remainingIdleCost > 0
                  ? "热桶与已购资产已原路结清；生息底池模拟枯竭，剩余份额请点击「逃生舱」直领。"
                  : `全部资产已原路退回 ${target.owner === "treasury" ? "Safe 多签金库" : "Owner 钱包"}。`,
            }
          : s,
      ),
    );

    appendLedger(
      `#${id}`,
      "Base · FundsClaimed",
      `+${formatTokenAmount(cashReturned, target.inSym)} ${target.inSym}, +${formatTokenAmount(outReturned, target.outSym)} ${target.outSym}`,
    );
    pushToast(
      "emerald",
      `策略 #${id} 提现完成`,
      `已退回 ${formatTokenAmount(cashReturned, target.inSym)} ${target.inSym} 与 ${formatTokenAmount(outReturned, target.outSym)} ${target.outSym}。`,
    );
  };

  const handleClaimShares = (id: number) => {
    const target = strategies.find((s) => s.id === id);
    if (
      !target ||
      target.status !== "CANCELLED" ||
      !illiquidMode ||
      target.idleCost <= 0
    )
      return;
    const shares = target.idleCost;
    (target.owner === "treasury" ? setSafeBalances : setWalletBalances)(
      (prev) => ({
        ...prev,
        ["shares:" + target.inSym]:
          (prev["shares:" + target.inSym] ?? 0) + shares,
      }),
    );
    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              idleCost: 0,
              idleEst: 0,
              alertText:
                "逃生舱执行完毕：底层 ERC-4626 份额已直接划回发起钱包。",
            }
          : s,
      ),
    );
    appendLedger(
      `#${id}`,
      "Base · RawYieldSharesClaimed",
      `直领 ${shares.toFixed(2)} shares`,
    );
    pushToast(
      "emerald",
      "逃生舱直领完成",
      `已将 ${shares.toFixed(2)} 份 ERC-4626 凭证划回钱包。`,
    );
  };

  const handleTopUp = (id: number) => {
    const target = strategies.find((s) => s.id === id);
    if (!target) return;
    const addAmt = target.direction === "ACCUMULATE" ? 200 : 0.2;
    const balances =
      target.owner === "treasury" ? safeBalances : walletBalances;
    if ((balances[target.inSym] ?? 0) < addAmt) {
      pushToast(
        "amber",
        "可用余额不足",
        `追加需要 ${addAmt} ${target.inSym}。`,
      );
      return;
    }

    (target.owner === "treasury" ? setSafeBalances : setWalletBalances)(
      (p) => ({
        ...p,
        [target.inSym]: (p[target.inSym] ?? 0) - addAmt,
      }),
    );

    const desiredHot =
      target.hotSlices > 0 ? target.hotSlices * target.perExec : Infinity;
    const toHot = Math.min(addAmt, Math.max(0, desiredHot - target.hotBuffer));
    const toIdle = addAmt - toHot;

    setStrategies((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              hotBuffer: s.hotBuffer + toHot,
              idleCost: s.idleCost + toIdle,
              idleEst: s.idleEst + toIdle,
              slicesTotal:
                s.slicesTotal + Math.max(1, Math.floor(addAmt / s.perExec)),
            }
          : s,
      ),
    );
    appendLedger(`#${id}`, "Base · ToppedUp", `+${addAmt} ${target.inSym}`);
    pushToast(
      "emerald",
      `策略 #${id} 追加成功`,
      `已追加 ${addAmt} ${target.inSym}。`,
    );
  };

  // ==================== CROSS-CHAIN & LOCAL DRILLS ====================
  const drillCronTick = () => {
    const s = findActiveTarget();
    if (!s) {
      pushToast(
        "amber",
        "暂无运行中的策略",
        "请先新建策略或恢复熔断中的策略。",
      );
      return;
    }
    if (s.slicesDone >= s.slicesTotal) {
      setNotice("计划期数已用完");
      return;
    }
    let redeemed = "";
    let hot = s.hotBuffer;
    let idleEst = s.idleEst;
    let idleCost = s.idleCost;
    if (!illiquidMode && hot < s.perExec && idleEst > 0) {
      const pull = Math.min(idleEst, Math.max(1, s.hotSlices) * s.perExec);
      const ratio = pull / idleEst;
      const costPortion = idleCost * ratio;
      const fee = Math.max(0, pull - costPortion) * 0.1;
      idleEst -= pull;
      idleCost -= costPortion;
      hot += pull - fee;
      redeemed =
        "净赎回 " +
        (pull - fee).toFixed(4) +
        " " +
        s.inSym +
        " · 绩效费 " +
        fee.toFixed(4);
    }
    if (hot < s.perExec - 1e-9) {
      pushToast("amber", "待执行余额不足一期", "请追加资金或取消提现。");
      return;
    }
    if (redeemed) appendLedger("#" + s.id, "Base · YieldRedeemed", redeemed);
    const outQty =
      (s.perExec * tokenPriceUsd(s.inSym) * 0.999 * 0.997) /
      tokenPriceUsd(s.outSym);

    setStrategies((prev) =>
      prev.map((item) =>
        item.id === s.id
          ? {
              ...item,
              hotBuffer: hot - s.perExec,
              idleEst,
              idleCost,
              spentTotal: item.spentTotal + s.perExec,
              boughtOut: item.boughtOut + outQty,
              slicesDone: item.slicesDone + 1,
              nextExecText: `每 ${item.intervalHours}h 周期推进中`,
            }
          : item,
      ),
    );
    appendLedger(
      `#${s.id}`,
      "Base · DcaExecuted",
      `-${formatTokenAmount(s.perExec, s.inSym)} ${s.inSym} / +${formatTokenAmount(outQty, s.outSym)} ${s.outSym}`,
    );
    pushToast(
      "emerald",
      `策略 #${s.id} 完成第 ${s.slicesDone + 1} 期原子交割`,
      `${s.direction === "ACCUMULATE" ? "购入" : "出货收回"} ${formatTokenAmount(outQty, s.outSym)} ${s.outSym}`,
    );
  };

  const guard = (kind: "local" | "cross_l1" | "skip", whale = false) => {
    const s = findActiveTarget();
    if (!s) return;
    const skip = kind === "skip",
      local = kind === "local";
    const title = skip
      ? "滑点软跳过"
      : local
        ? "本地池深兜底"
        : whale
          ? "巨鲸卖压"
          : "L1 闪崩";
    const origin =
      local || skip
        ? "Base"
        : s.modelGuard
          ? "Unichain Sepolia"
          : "Ethereum Sepolia";
    if (
      (kind === "cross_l1" && s.modelGuard && !s.modelGuard.external) ||
      (!skip && !whale && (local ? 25 : 18) < (s.modelGuard?.drop ?? 15))
    ) {
      setNotice("该冲击未命中本策略配置的护栏，策略保持运行。");
      appendLedger("#" + s.id, title, "未触发当前规则");
      return;
    }
    const relay = local
      ? "中继失活，本地池深复核"
      : skip
        ? "执行前滑点超过上限"
        : "Lasna 捕获信号并派发暂停";
    const effect = skip
      ? "本期跳过，策略继续运行"
      : "策略暂停，未花本金留在金库";
    const evidence = simulatedInterception(s, skip);
    const isolated = evidence.isolatedPrincipalUsd;
    const modelPool = pools.find((p) => p.pair === s.pair);
    const previous =
      s.modelReserves ??
      (modelPool
        ? ([modelPool.r0, modelPool.r1] as [number, number])
        : undefined);
    const modelReserves =
      local && previous
        ? ([previous[0] * 0.75, previous[1] * 0.75] as [number, number])
        : previous;
    setStrategies((prev) =>
      prev.map((item) =>
        item.id !== s.id
          ? item
          : {
              ...item,
              modelReserves,
              status: skip ? "ACTIVE" : "PAUSED_RISK",
              pausedAtMs: skip ? null : Date.now(),
              lasnaState: skip
                ? item.lasnaState
                : local
                  ? "RELAY_DEGRADED"
                  : "RISK_PAUSED",
              alertText: effect,
              guardEvents: [
                {
                  id: crypto.randomUUID(),
                  stage: "GUARD",
                  title,
                  subtitle: "本次扣款 0",
                  tone: skip ? "amber" : "red",
                  originChain: origin,
                  originBlock: "#" + currentBlock,
                  lasnaNote: relay,
                  baseNote: effect,
                  isolatedCapitalUsd: isolated ?? undefined,
                },
                ...item.guardEvents,
              ],
            },
      ),
    );
    setSessionProtection((prev) => [
      {
        id: crypto.randomUUID(),
        ts: new Date().toISOString(),
        strategyLabel: "#" + s.id,
        kind,
        originLabel: title,
        savedExecutionLossUsd: evidence.savedExecutionLossUsd ?? 0,
        isolatedPrincipalUsd: isolated,
        description: relay + " → " + effect + "。本次扣款 0，协议费 0。",
      },
      ...prev,
    ]);
    appendLedger(
      "#" + s.id,
      title,
      "扣款 0 · 费 0",
      origin + " → " + relay + " → Base #" + currentBlock,
    );
    pushToast("amber", title, effect);
  };
  const drillYieldRecall = () => {
    const target = findActiveTarget();
    if (!target || target.idleEst <= 0 || illiquidMode) {
      pushToast(
        "amber",
        "当前无生息桶余额",
        "请先对开启双桶生息的活跃策略进行演练。",
      );
      return;
    }
    const fee = Math.max(0, target.idleEst - target.idleCost) * 0.1;
    const recalled = target.idleEst - fee;

    setStrategies((prev) =>
      prev.map((s) =>
        s.id === target.id
          ? {
              ...s,
              hotBuffer: s.hotBuffer + recalled,
              idleCost: 0,
              idleEst: 0,
              alertText: `90% 防挤兑抢跑撤回：已自动将 ${recalled.toFixed(2)} ${s.inSym} 从 ERC-4626 撤回热缓冲，定投继续运行不中断。`,
              guardEvents: [
                {
                  id: `rec-${Date.now()}`,
                  stage: "GUARD",
                  title: "92% 挤兑抢跑撤回热桶",
                  subtitle: `抢回 ${formatUsd(recalled)}`,
                  tone: "amber",
                  originChain: "Base Sepolia (84532)",
                  originBlock: `#${currentBlock.toLocaleString()}`,
                  lasnaNote:
                    "检测到 ERC-4626 利用率 9200 bps >= 9000 bps 警戒线",
                  baseNote: `自动分页赎回 ${recalled.toFixed(2)} ${s.inSym} 回主金库热桶`,
                  ruleMatched: "utilization >= 9000 bps",
                  isolatedCapitalUsd: recalled,
                },
                ...s.guardEvents,
              ],
            }
          : s,
      ),
    );

    setSessionProtection((prev) => [
      {
        id: `recp-${Date.now()}`,
        ts: new Date().toISOString().slice(11, 16) + " UTC",
        strategyLabel: `#${target.id}`,
        kind: "recall",
        originLabel: "ERC-4626 90% 防挤兑抢跑",
        savedExecutionLossUsd: 0,
        isolatedPrincipalUsd: recalled,
        description: `底池利用率达 92%，自动将 ${formatUsd(recalled)} 抢先撤回 Base 热桶避免流动性锁死。`,
      },
      ...prev,
    ]);
    appendLedger(
      `#${target.id}`,
      "Lasna → Base · YieldRecallApplied",
      `净撤回 +${recalled.toFixed(2)} ${target.inSym} · 绩效费 ${fee.toFixed(2)}`,
    );
    pushToast(
      "amber",
      "90% 防挤兑自动撤回完成",
      `${recalled.toFixed(2)} ${target.inSym} 已安全回到热缓冲。`,
    );
  };

  const last = sessionProtection[0],
    live = findActiveTarget();
  if (tab !== 0) return <SessionLedger tab={tab} select={selectTab} />;
  return (
    <>
      <div className="cp-title">
        <div>
          <small>SIMULATED_SESSION</small>
          <h1>{portfolio ? "模拟金库与策略" : "风险演练沙盒"}</h1>
        </div>
        <button onClick={reset}>重置沙盒</button>
      </div>
      <p className="cp-banner">纯模拟演练沙盒 · 非真实链上资金</p>
      {portfolio && (
        <section className="cp-box">
          <h2>模拟资金总览</h2>
          <p>
            热缓冲估值{" "}
            {formatUsd(
              strategies.reduce(
                (v, s) => v + s.hotBuffer * tokenPriceUsd(s.inSym),
                0,
              ),
            )}{" "}
            · 生息估值{" "}
            {formatUsd(
              strategies.reduce(
                (v, s) => v + s.idleEst * tokenPriceUsd(s.inSym),
                0,
              ),
            )}{" "}
            · 已成交资产估值{" "}
            {formatUsd(
              strategies.reduce(
                (v, s) => v + s.boughtOut * tokenPriceUsd(s.outSym),
                0,
              ),
            )}
          </p>
          <a href="/create">＋ 创建策略</a>
        </section>
      )}
      <div className="cp-box">
        <h2>选择一次市场冲击</h2>
        <label>
          目标策略{" "}
          <select value={targetId} onChange={(e) => setTarget(+e.target.value)}>
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>
                #{s.id} · {s.pair} · {s.status}
              </option>
            ))}
          </select>
        </label>
        <div className="cp-actions">
          <button disabled={!live} onClick={() => guard("cross_l1")}>
            L1 闪崩
          </button>
          <button disabled={!live} onClick={() => guard("cross_l1", true)}>
            巨鲸砸盘
          </button>
          <button
            disabled={!live?.idleEst || illiquidMode}
            onClick={drillYieldRecall}
          >
            ERC-4626 利用率 92%
          </button>
          <button disabled={!live} onClick={() => guard("skip")}>
            滑点软跳过
          </button>
          <button disabled={!live} onClick={() => guard("local")}>
            本地池深兜底
          </button>
          <button disabled={!live} onClick={drillCronTick}>
            推进一期
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
      </div>
      <div className="cp-box">
        <h2>本次冲击对比</h2>
        {last ? (
          <>
            <p>
              {last.originLabel} · {last.description}
            </p>
            <div className="cp-stats">
              <article>
                <small>无护栏成交报价</small>
                <strong>未建模</strong>
              </article>
              <article>
                <small>本次模拟定投扣款</small>
                <strong>$0</strong>
              </article>
              <article>
                <small>
                  {last.kind === "recall" ? "撤回热桶" : "本次隔离本金"}
                </small>
                <strong>{formatUsd(last.isolatedPrincipalUsd ?? 0)}</strong>
              </article>
            </div>
          </>
        ) : (
          <p>触发冲击后，在这里比较同一期资金的两种结果。</p>
        )}
      </div>
      {strategies.map((s) => (
        <StrategyCard
          key={s.id}
          strategy={s}
          currentBlock={currentBlock}
          nowMs={nowMs}
          illiquidMode={illiquidMode}
          safeThresholdLabel="模拟"
          onPause={handlePause}
          onResume={handleResume}
          onCancel={handleCancel}
          onWithdraw={handleWithdraw}
          onClaimShares={handleClaimShares}
          onTopUp={handleTopUp}
          onOpenSecurity={() =>
            setNotice(
              "沙盒自救：先取消策略，再领取资金。模拟底池枯竭时，可领取原始份额。",
            )
          }
        />
      ))}
      <details className="cp-box">
        <summary>沙盒钱包与本次流水</summary>
        <p>底池枯竭仅影响模拟赎回。</p>
        <label>
          <input
            type="checkbox"
            checked={illiquidMode}
            onChange={(e) => setIlliquidMode(e.target.checked)}
          />
          模拟底池枯竭
        </label>
        <p>
          Safe：
          {Object.entries(safeBalances)
            .map(([k, v]) => v + " " + k)
            .join(" · ")}
        </p>
        <p>
          个人钱包：
          {Object.entries(walletBalances)
            .map(([k, v]) => v + " " + k)
            .join(" · ")}
        </p>
        <p>
          保护事件累计隔离（同一本金可重复计入）：
          {formatUsd(
            sessionProtection
              .filter((p) => p.kind === "local" || p.kind === "cross_l1")
              .reduce((v, p) => v + (p.isolatedPrincipalUsd ?? 0), 0),
          )}
        </p>
        {notifications.map((n, i) => (
          <p key={i}>{n}</p>
        ))}
      </details>
      <SessionLedger tab={tab} select={selectTab} />
    </>
  );
}
