import { Localized } from "./locale";
import { AIBadge } from "./PublishPanels";
import { historicalOrder } from "./historical-order";
import { routeLabel } from "./trade-context";
import { useState } from "react";
import { assist, type Performance } from "../../lib/ai-assist";
import { books } from "../../lib/ledger";
import { initialDraft, type Session } from "../../lib/product-session";
import {
  INITIAL_V21_SIGNALS,
  INITIAL_WATCHED_SOURCES,
} from "../../lib/initial-data";
import evidence from "../../frozen/evidence/run-004/summary.json";
import { mine, update, useSession, roleName, quantity } from "./model";
import type { StrategyRecord } from "../../lib/sentinel-types";
type Row = Performance & {
  index: number;
  label: string;
  assets: string;
  route: string;
  budget: string;
  timing: string;
  bucket?: [number, number];
  unit: string;
  guard: string;
  watch: string;
  progress: string;
  result: string;
  draft: Partial<Session["draft"]>;
  record?: StrategyRecord;
};
function rows(s: Session): Row[] {
  if (s.source === "run004")
    return evidence.rounds.map((r, index) => {
      const order = historicalOrder(index);
      const hot = Number(r.hotBeforeRaw) / 1e6,
        redeemed = Number(r.netRedeemedRaw ?? 0) / 1e6,
        total = hot + redeemed;
      return {
        id: r.strategyId,
        assets: "mUSDC → mWETH",
        route:
          (r.branch === "A"
            ? "Unichain Sepolia"
            : r.branch === "B"
              ? "Base 生息池"
              : "Base 本地池") + " → Lasna → Base Sepolia",
        index,
        label: "Run 004 · " + ["撤池硬暂停", "生息撤回", "瞬时复核"][index],
        budget: total + " mUSDC",
        timing:
          "每期 10 mUSDC × " +
          order.draft.slices +
          " · 协议最短间隔 " +
          order.draft.protocolInterval +
          " 秒",
        bucket: [hot, redeemed],
        unit: "mUSDC",
        guard:
          "撤池 " +
          order.draft.drop +
          "% · 滑点 " +
          order.receipt.policy.rules.slippageBps +
          " bps · 软跳过 " +
          order.draft.softSkipPerHour +
          " 次/时",
        watch:
          "已证实路径 · " +
          (r.branch === "A" ? "Unichain" : "Base") +
          " → Lasna → Base",
        progress: r.complete ? "分支验收 1/1" : "分支验收 0/1",
        status: r.state,
        issue: r.complete
          ? undefined
          : "后续回调失败，保护动作与整轮验收需分别核对。",
        result:
          r.branch === "A"
            ? "扣款 0 mUSDC"
            : r.branch === "B"
              ? "净赎回 " + redeemed + " mUSDC"
              : "钱包 nonce " + r.nonce?.join(" → "),
        draft: order.draft,
      };
    });
  if (s.source === "run003")
    return books.map((b, index) => {
      const amount = Number(b.cfg.maxTotalSpend) / 1e6,
        drop = Number(b.cfg.maxReserveDropBps) / 100,
        slices = Number(b.cfg.maxExecutions);
      return {
        id: String(index),
        assets: "mUSDC → mWETH",
        route: index
          ? "Base 本地池 → Lasna → Base Sepolia"
          : "Base 本地池 → Base 本地复核",
        index,
        label: "Run 003 · " + (index ? "巨鲸卖压" : "本地池深复核"),
        budget: amount + " mUSDC",
        timing:
          Number(b.cfg.amountPerExecution) / 1e6 +
          " × " +
          slices +
          " · " +
          b.cfg.minInterval +
          " 秒",
        unit: "mUSDC",
        guard: "撤池 " + drop + "% · 滑点 " + b.cfg.slippageBps + " bps",
        watch: index ? "Lasna 派发已确认" : "撤池日志未转发",
        progress: b.fills + "/" + slices + " 期",
        status: "归档终态 " + b.status,
        result: index
          ? Number(b.protected) / 1e6 + " mUSDC 已隔离"
          : "本期扣款 0",
        draft: {
          amount: String(amount),
          slices,
          drop,
          protocolInterval: Number(b.cfg.minInterval),
          referenceAge: Number(b.cfg.maxReferenceAge),
          failureLimit: Number(b.cfg.maxConsecutiveFailures),
        },
      };
    });
  return mine(s, s.source === "wallet").map((r, index) => ({
    id: String(r.id),
    index,
    record: r,
    assets: r.inSym + " → " + r.outSym,
    route: routeLabel(r.sourceSnapshot ?? INITIAL_WATCHED_SOURCES),
    label:
      r.pair +
      " · " +
      (r.direction === "DISTRIBUTE" ? "出货" : "建仓") +
      " · " +
      roleName(r.owner),
    budget: quantity(r.perExec * r.slicesTotal, r.inSym),
    timing:
      quantity(r.perExec, r.inSym) +
      " × " +
      r.slicesTotal +
      " · " +
      r.intervalHours +
      "h",
    bucket: [r.hotBuffer, r.idleEst],
    unit: r.inSym,
    guard:
      r.signals.join(" / ") +
      " · 软跳过 " +
      (r.draftSnapshot?.softSkipPerHour ?? 3) +
      " 次/时 · " +
      ((r.sourceSnapshot ?? INITIAL_WATCHED_SOURCES).find(
        (x) => x.kind === "PEG_DEVIATION",
      )?.thresholdLabel ?? "锚定阈值未记录") +
      " · 冲击 " +
      (r.maxImpactCapPct ?? "未记录") +
      "%",
    watch:
      r.watchedSourceBadges.length +
      " 项 · " +
      r.watchedSourceBadges.join(" / "),
    progress:
      r.slicesDone + "/" + r.slicesTotal + " 期 · " + r.gasFrictionPct + "%",
    friction: Number(r.gasFrictionPct),
    status: r.status,
    result: r.alertText ?? r.guardEvents[0]?.baseNote ?? "尚无风险事件",
    draft: r.draftSnapshot ?? {
      direction: r.direction,
      poolId: r.poolId ?? initialDraft.poolId,
      amount: String(r.perExec * r.slicesTotal),
      slices: r.slicesTotal,
      days: r.intervalHours / 24,
      hotSlices: r.hotSlices,
      useYield: r.idleCost > 0,
      impactCap: r.maxImpactCapPct ?? 1,
    },
  }));
}
export function Comparison({
  pick,
  proof,
  selected,
  go,
}: {
  selected: string;
  proof: () => void;
  pick: (index: number, id: string) => void;
  go: (view: string) => void;
}) {
  const s = useSession(),
    [full, set] = useState(false);
  if (s.source === "wallet" && !s.walletConnected) return null;
  const list = rows(s),
    insight = assist.analyzePortfolioComparison(list, s.source);
  function clone(row: Row) {
    update((t) => {
      const d = { ...initialDraft, ...row.draft };
      if (s.source === "run004") {
        const h = historicalOrder(row.index);
        return {
          ...t,
          draft: d,
          signals: h.signals,
          watchedSources: h.sources,
        };
      }
      return {
        ...t,
        draft: d,
        walletRole: row.record?.owner ?? t.walletRole,
        signals:
          row.record?.signalSnapshot ??
          INITIAL_V21_SIGNALS.map((x) =>
            x.id === "drop" ? { ...x, val: d.drop } : x,
          ),
        watchedSources:
          row.record?.sourceSnapshot ??
          (s.source === "run003"
            ? INITIAL_WATCHED_SOURCES.map((x) => ({
                ...x,
                enabled: !!x.locked,
              }))
            : INITIAL_WATCHED_SOURCES),
      };
    });
    go("create");
  }
  return (
    <Localized>
      {
        <section className="ws-panel ws-compare">
          <div className="ws-panel-head">
            <h2>多策略参数与表现</h2>
            <button aria-pressed={full} onClick={() => set(!full)}>
              {full ? "精简核心对比" : "全量风控参数对比"}
            </button>
          </div>
          <div className="ws-table-wrap">
            <table>
              <thead>
                <tr>
                  {[
                    "策略",
                    "执行与监控链路",
                    "交易标的",
                    "预算与排期",
                    "热桶 / 生息",
                    "状态与结果",
                    "风控护栏",
                    ...(full ? ["跨链观察", "执行进度 / 成本"] : []),
                    "操作",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button
                        aria-pressed={r.id === selected}
                        onClick={() => pick(r.index, r.id)}
                      >
                        #{r.id} · 查看
                      </button>
                      <small>{r.label}</small>
                    </td>
                    <td>{r.route}</td>
                    <td>{r.assets}</td>
                    <td>
                      {r.budget}
                      <small>{r.timing}</small>
                    </td>
                    <td>
                      {r.bucket ? (
                        <>
                          {r.bucket
                            .map((n) =>
                              n.toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 4,
                              }),
                            )
                            .join(" / ")}{" "}
                          {r.unit}
                          <div className="ws-meter">
                            {r.bucket.map((v, i) => (
                              <i key={i} style={{ flex: v }} />
                            ))}
                          </div>
                        </>
                      ) : (
                        "未归档"
                      )}
                    </td>
                    <td>
                      {r.status}
                      <small>{r.result}</small>
                    </td>
                    <td>{full ? r.guard : r.guard.split(" · ")[0]}</td>
                    {full && (
                      <>
                        <td>{r.watch}</td>
                        <td>{r.progress}</td>
                      </>
                    )}
                    <td>
                      <button onClick={() => clone(r)}>克隆参数建单 →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            <strong>
              <AIBadge /> 多策略对比归因
            </strong>{" "}
            · {insight.text}{" "}
            {insight.id && (
              <button
                onClick={() => {
                  const r = list.find((x) => x.id === insight.id)!;
                  pick(r.index, r.id);
                  if (insight.action === "核对凭证") proof();
                  else go("strategies");
                }}
              >
                {insight.action}
              </button>
            )}
          </small>
          {(s.source === "run004" || s.source === "run003") && (
            <small>
              历史链路克隆至对应模型池，未归档阈值和不支持的排期使用默认值。
            </small>
          )}
        </section>
      }
    </Localized>
  );
}
