import { Localized, useCopy } from "./locale";
import { MonitorPicker, SignalInput, PegInput } from "./TradeControls";
import { routeLabel, actionNames } from "./trade-context";
import { networks } from "../../lib/network";
import { InlinePlan } from "./InlinePlan";
import { AIBadge, AgentInfrastructure, PublishPanel } from "./PublishPanels";
import type { DeploymentTerms } from "./publication";
import type { StrategyRecord } from "../../lib/sentinel-types";
import { assist } from "../../lib/ai-assist";
import { INITIAL_WATCHED_SOURCES } from "../../lib/initial-data";
import { useState } from "react";

import { fundingAssets, formatUsd } from "../../lib/sentinel-core";
import {
  balances,
  poolList,
  patchDraft,
  quote,
  quantity,
  roleName,
  toggleSource,
  update,
  useSession,
} from "./model";

export function Hash({ label, value }: { label: string; value?: string }) {
  const [result, set] = useState("");
  if (!value) return <Localized>{<p>{label} · 未归档</p>}</Localized>;
  return (
    <Localized>
      {
        <div className="ws-hash">
          <small>{label}</small>
          <code>{value}</code>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                set("已复制");
              } catch {
                set("请选中哈希复制");
              }
            }}
          >
            {result || "复制"}
          </button>
        </div>
      }
    </Localized>
  );
}
export function Sources({ readonly = false }: { readonly?: boolean }) {
  const s = useSession(),
    [error, set] = useState("");
  return (
    <Localized>
      {
        <section className="ws-panel">
          <div className="ws-panel-head">
            <h2>{readonly ? "六条观察规则模板" : "跨链观察矩阵"}</h2>
            <small>{readonly ? "配置参考" : "草案 · 外部最多 4 项"}</small>
          </div>
          {(readonly ? INITIAL_WATCHED_SOURCES : s.watchedSources).map((x) => (
            <div className="ws-rule" key={x.id}>
              <div>
                <strong>{x.name}</strong>
                <small>
                  {x.chainBadge} · {x.thresholdLabel} · {actionNames[x.action]}
                </small>
                <details>
                  <summary>技术明细</summary>
                  <p>{x.causalSummary}</p>
                  <code>
                    {x.sourceContract} · {x.kind} · {x.action}
                  </code>
                </details>
              </div>
              {readonly ? null : (
                <button
                  aria-pressed={x.enabled}
                  disabled={x.locked}
                  onClick={() => {
                    try {
                      toggleSource(x.id);
                      set("");
                    } catch (e) {
                      set(String(e));
                    }
                  }}
                >
                  {x.locked ? "本地常驻" : x.enabled ? "已挂载" : "挂载"}
                </button>
              )}
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
        </section>
      }
    </Localized>
  );
}
export function Builder({
  go,
  wallet,
  review,
}: {
  go: (v: string) => void;
  wallet: () => void;
  review: (t: DeploymentTerms) => void;
}) {
  const t = useCopy();
  const s = useSession(),
    d = s.draft,
    [note, set] = useState(""),
    [published, publish] = useState<StrategyRecord | null>(null);
  const pool = poolList(s).find((x) => x.id === d.poolId) ?? poolList(s)[0],
    buy = d.direction === "ACCUMULATE",
    [sym, out] = fundingAssets(pool, d.direction),
    available = balances(s)[sym] ?? 0;
  let q: ReturnType<typeof quote> | undefined,
    invalid = "";
  try {
    q = quote(s);
  } catch (e) {
    invalid = e instanceof Error ? e.message : String(e);
  }
  if (published)
    return (
      <Localized>
        {
          <PublishPanel
            strategy={published}
            back={() => publish(null)}
            go={go}
            wallet={wallet}
            review={review}
          />
        }
      </Localized>
    );
  const stop =
    invalid || (q && !buy && !q.sell.capSatisfied ? "单期冲击超过上限" : "");
  const field = (
    key: "slices" | "days" | "hotSlices" | "impactCap" | "softSkipPerHour",
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={d[key]}
        onChange={(e) =>
          patchDraft({
            [key]: Number(e.target.value),
            ...(key === "days" ? { protocolInterval: null } : {}),
          })
        }
      />
    </label>
  );
  return (
    <Localized>
      {
        <div className="ws-build-layout">
          <div className="ws-stack">
            <section className="ws-panel ws-form">
              <InlinePlan />
              <h2>执行链路与交易标的</h2>
              <small>执行与资金托管 · Base Sepolia</small>
              <MonitorPicker />
              <div className="ws-tabs">
                {(["ACCUMULATE", "DISTRIBUTE"] as const).map((v, i) => (
                  <button
                    key={v}
                    aria-pressed={d.direction === v}
                    onClick={() =>
                      patchDraft({ direction: v, amount: i ? "0.12" : "120" })
                    }
                  >
                    {i ? "国库出货" : "分批建仓"}
                  </button>
                ))}
              </div>
              <div className="ws-tabs">
                {(["personal", "treasury"] as const).map((r) => (
                  <button
                    key={r}
                    aria-pressed={s.walletRole === r}
                    onClick={() => update((t) => ({ ...t, walletRole: r }))}
                  >
                    {roleName(r)}
                  </button>
                ))}
              </div>
              <small>
                {s.walletConnected ? "模拟钱包已连接" : "模拟钱包未连接"} · 可用{" "}
                {quantity(available, sym)}
              </small>
              <label>
                执行流动性池
                <select
                  value={pool.id}
                  onChange={(e) => {
                    const p = poolList(s).find((x) => x.id === e.target.value)!;
                    patchDraft({ poolId: p.id, pair: p.address });
                  }}
                >
                  {poolList(s)
                    .filter((x) => x.mode === "DEPLOYABLE")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.pair}
                      </option>
                    ))}
                </select>
              </label>
              <div className="ws-trade-pair">
                <b>
                  {sym} → {out}
                </b>
                <small>
                  {buy && d.useYield
                    ? "闲置本金进入 Base ERC-4626 " + sym + " 生息库"
                    : "执行资产留在 Base 金库"}
                </small>
              </div>
            </section>
            <section className="ws-panel ws-form">
              <h2>资金分配与执行节奏</h2>
              <label>
                投入总量（{sym}）
                <input
                  type="number"
                  value={d.amount}
                  onChange={(e) => patchDraft({ amount: e.target.value })}
                />
              </label>
              <div className="ws-tabs">
                {[0.25, 0.5, 1].map((f) => (
                  <button
                    key={f}
                    onClick={() =>
                      patchDraft({ amount: String(available * f) })
                    }
                  >
                    {f === 1 ? "MAX" : f * 100 + "%"}
                  </button>
                ))}
              </div>
              <div className="ws-fields">
                {field("slices", "执行期数", 2, 1000)}
                {field("days", "间隔天数", 1, 3650)}
                {d.protocolInterval !== null && (
                  <small>
                    模型以天排期；克隆的协议最短间隔为 {d.protocolInterval}{" "}
                    秒。修改天数会同步更新协议间隔。
                  </small>
                )}
              </div>

              {buy ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={d.useYield}
                      onChange={(e) =>
                        patchDraft({
                          useYield: e.target.checked,
                          hotSlices: d.hotSlices || 1,
                        })
                      }
                    />
                    闲置本金生息 · 模型年化 6.5%
                  </label>
                  {d.useYield &&
                    field("hotSlices", "热缓冲保留期数", 1, d.slices - 1)}
                </>
              ) : (
                field("impactCap", "单期最大冲击（%）", 0.1, 5, 0.1)
              )}
              {s.signals
                .filter((x) => x.id === "slippage" || x.id === "gas")
                .map((x) => (
                  <SignalInput key={x.id} rule={x} />
                ))}
            </section>
            <section className="ws-panel ws-form">
              <h2>跨链与本地风控护栏</h2>
              {s.signals
                .filter((x) => x.id !== "gas" && x.id !== "slippage")
                .map((x) => (
                  <SignalInput key={x.id} rule={x} />
                ))}
              <PegInput />
              {field("softSkipPerHour", "外部告警软跳过上限（次/时）", 0, 16)}
              <small>
                按滚动一小时配置，范围 0–16 次。Base 成交前的滑点检查独立生效。
              </small>
              <details>
                <summary>逐项选择观察规则</summary>
                <Sources />
              </details>
            </section>
            {q && (
              <section className="ws-panel">
                <details>
                  <summary>技术明细 / 链上指纹</summary>
                  <Hash label="核心策略指纹" value={q.core} />
                  <Hash label="跨链规则指纹" value={q.bundle} />
                  <p>
                    模拟草案参数 · 软跳过预算为路由参数，独立于核心策略指纹。MCP
                    载荷使用冻结模型域，空值表示待采集的参考值与区块。
                  </p>
                  <pre>
                    {JSON.stringify(
                      {
                        executionChainId: networks.baseSepolia.chainId,
                        executionPool: pool.address,
                        assetIn: sym,
                        assetOut: out,
                        draft: d,
                        signals: s.signals,
                        watchedSources: s.watchedSources,
                        estimatedCosts: q.e,
                        mcpRequestDraft: q.mcpDraft,
                      },
                      (_, v) => (typeof v === "bigint" ? v.toString() : v),
                      2,
                    )}
                  </pre>
                </details>
              </section>
            )}
            {q && (
              <div className="ws-adjustments">
                <h3>
                  <AIBadge /> 护栏参数调优
                </h3>
                <small>与 MCP 编译引擎同源 · 零私钥</small>
                {assist.auditStrategyDraft(s, pool, q).map((item) => (
                  <div className="ws-rule" key={item.action}>
                    <small>{item.reason}</small>
                    <button
                      onClick={() => {
                        try {
                          if (item.draft) patchDraft(item.draft);
                          if (item.enableSource)
                            toggleSource(item.enableSource);
                        } catch (e) {
                          set(String(e));
                        }
                      }}
                    >
                      {item.action}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <AgentInfrastructure />
          </div>
          <aside className="ws-panel ws-decision" aria-label="下单摘要">
            <small>模拟订单 · Base Sepolia</small>
            <h2>
              {sym} → {out}
            </h2>
            <p>{routeLabel(s.watchedSources)}</p>
            {q && (
              <>
                <div className="ws-order-line">
                  <span>每期投入</span>
                  <b>{quantity(q.e.perExec, sym)}</b>
                </div>
                <div className="ws-order-line">
                  <span>执行节奏</span>
                  <b>
                    {t(
                      `${d.slices} 期 · 每 ${d.days} 天`,
                      `${d.slices} installments · ${d.days === 1 ? "daily" : `every ${d.days} days`}`,
                    )}
                  </b>
                </div>
                {buy ? (
                  <p>
                    {d.useYield
                      ? "热桶 " +
                        quantity(q.e.hotAmt, sym) +
                        " · 生息 " +
                        quantity(q.e.idleAmt, sym) +
                        "。预计净生息 " +
                        formatUsd(q.e.netYieldUsd) +
                        (q.e.yieldSuboptimal ? "，建议纯托管。" : "。")
                      : "纯托管 · 全期预计费用 " +
                        formatUsd(q.e.estTotalCostUsd)}
                  </p>
                ) : (
                  <p>
                    一次卖出预计净得 {formatUsd(q.sell.oneShotNetUsd)}，分批净得{" "}
                    {formatUsd(q.sell.slicedNetUsd)}。差额{" "}
                    {formatUsd(q.sell.netAdvantageUsd)}。
                  </p>
                )}
                <small>
                  {s.signals.filter((x) => x.enabled).length} 项本地护栏 ·{" "}
                  {s.watchedSources.filter((x) => x.enabled).length} 条观察规则
                </small>
              </>
            )}
            <p>{stop || "发布草案后，可选择沙盒测试或 Base Sepolia 上链检核。"}</p>
            <button
              className="ws-primary"
              disabled={!q || !!stop}
              onClick={() => {
                if (q) {
                  publish(structuredClone(q.strategy));
                  window.scrollTo(0, 0);
                }
              }}
            >
              发布策略
            </button>
            {s.sim.proposal && (
              <button onClick={() => publish(s.sim.proposal!.strategy)}>
                查看待签 Safe 提案
              </button>
            )}
            <p role="status">{note}</p>
          </aside>
        </div>
      }
    </Localized>
  );
}
export function Stats({ rows }: { rows: [string, string][] }) {
  return (
    <Localized>
      {
        <div className="ws-lifecycle">
          {rows.map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
      }
    </Localized>
  );
}
