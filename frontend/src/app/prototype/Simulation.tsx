import { Localized, promptText } from "./locale";
import {
  publicationPath,
  deploymentTerms,
  passedShock,
  type DeploymentTerms,
} from "./publication";
import { routeLabel } from "./trade-context";
import { Sign } from "./Sign";
import { assist } from "../../lib/ai-assist";
import { useState } from "react";
import {
  INITIAL_NOTIFICATIONS,
  INITIAL_WATCHED_SOURCES,
  INITIAL_V21_SIGNALS,
} from "../../lib/initial-data";
import { formatUsd, tokenPriceUsd } from "../../lib/sentinel-core";
import type { StrategyRecord } from "../../lib/sentinel-types";
import { Stats, Hash } from "./Builder";
import {
  useSession,
  act,
  quote,
  stressTransition,
  shocks,
  update,
  select,
  quantity,
  mine,
  reset,
  roleName,
} from "./model";
export function Events({
  x,
  all = true,
}: {
  x: StrategyRecord;
  all?: boolean;
}) {
  const events = all ? x.guardEvents : x.guardEvents.slice(0, 1);
  return (
    <Localized>
      {
        <section className="ws-panel ws-stage">
          <small>模拟回执 · #{x.id}</small>
          <h2>保护时间轴</h2>
          {events.length ? (
            events.map((e) => (
              <article key={e.id}>
                <h3>
                  {e.title} <small>{e.subtitle}</small>
                </h3>
                <ol>
                  {[
                    e.originChain + " · " + e.originBlock,
                    e.lasnaNote,
                    e.baseNote,
                  ].map((v, i) => (
                    <li key={i}>
                      <i>{i + 1}</i>
                      <span>{v}</span>
                    </li>
                  ))}
                </ol>
              </article>
            ))
          ) : (
            <p>
              尚无风险回执。当前挂载{" "}
              {x.watchedSourceBadges.join("、") || "本地护栏"}。
            </p>
          )}
        </section>
      }
    </Localized>
  );
}
export function SimProof({ x }: { x?: StrategyRecord }) {
  return (
    <Localized>
      {x ? (
        <>
          <h3>模拟策略 #{x.id} · 创建时快照</h3>
          <Hash label="Core policy" value={x.corePolicyHash} />
          <Hash label="Cross-chain bundle" value={x.crossChainBundleHash} />
          <p>
            {(x.signalSnapshot ?? INITIAL_V21_SIGNALS)
              .filter((y) => y.enabled)
              .map((y) => y.name + " " + y.val + y.unit)
              .join(" · ")}
          </p>
          <p>
            {(x.sourceSnapshot ?? INITIAL_WATCHED_SOURCES)
              .filter((y) => y.enabled)
              .map((y) => y.name)
              .join(" · ")}
          </p>
        </>
      ) : (
        <p>此账户尚无策略。</p>
      )}
    </Localized>
  );
}
export function Simulation({
  view,
  wallet,
  go,
  proof,
  comparison,
  connect,
  review,
}: {
  comparison?: React.ReactNode;
  view: string;
  wallet: boolean;
  go: (v: string) => void;
  proof: () => void;
  connect: () => void;
  review: (t: DeploymentTerms) => void;
}) {
  const session = useSession();
  const lab =
    view === "drill" && session.useStressLab ? session.stressLab : null;
  const s = lab ? { ...session, sim: lab } : session;
  const [filter, setFilter] = useState("全部"),
    [msg, setMsg] = useState(""),
    [pending, setPending] = useState<{
      id: number;
      action: Parameters<typeof act>[1];
      label: string;
    } | null>(null);
  const drill = view === "drill",
    overview = view === "overview",
    records = mine(s, wallet);
  if (wallet && !s.walletConnected)
    return (
      <Localized>
        {
          <section className="ws-panel">
            <h2>查看账户持仓</h2>
            <p>选择个人或国库模拟账户后，可查看对应的持仓与账单。</p>
            <button onClick={connect}>连接模拟钱包</button>
          </section>
        }
      </Localized>
    );
  const visible = records.filter(
    (x) =>
      overview ||
      drill ||
      filter === "全部" ||
      (filter === "PAUSED"
        ? x.status.startsWith("PAUSED")
        : x.status === filter),
  );
  const x = visible.find((y) => y.id === s.sim.target) ?? visible[0];
  const enter = (v: string) => {
    if (x && !lab) select(x.id);
    if (v === "drill" && !lab) {
      const terms = x && deploymentTerms(x);
      if (x && terms) {
        const fresh = quote({
          ...s,
          draft: terms.draft,
          walletRole: terms.owner,
          signals: terms.signals,
          watchedSources: terms.sources,
        }).strategy;
        // Keep the published terms and fingerprints while resetting the simulated runtime.
        const instance = {
          ...fresh,
          corePolicyHash: x.corePolicyHash,
          crossChainBundleHash: x.crossChainBundleHash,
          compiledRequest: x.compiledRequest,
        };
        const path = publicationPath("stress", instance);
        update((t) => ({ ...t, useStressLab: true, stressLab: path.lab }));
      } else update((t) => ({ ...t, useStressLab: false }));
    }
    go(v);
  };
  const applyAction = (a: Parameters<typeof act>[1]) => {
    if (!x) return;
    try {
      if (lab) update((t) => stressTransition(t, x.id, a));
      else act(x.id, a);
      setMsg("");
    } catch (e) {
      setMsg(String(e));
    }
  };
  const action = (a: Parameters<typeof act>[1]) => {
    if (!x) return;
    const labels: Partial<Record<typeof a, string>> = {
      execute: "执行下一期定投",
      pause: "手动暂停",
      resume: "重锚恢复",
      settle: "原路提现结算",
    };
    if (!labels[a] || lab) {
      applyAction(a);
      return;
    }
    if (!s.walletConnected || s.walletRole !== x.owner) {
      setMsg("请使用策略所属的" + roleName(x.owner) + "模拟钱包确认。");
      connect();
      return;
    }
    setPending({ id: x.id, action: a, label: labels[a]! });
  };
  const totals = records.reduce(
    (a, x) => [
      a[0] + x.hotBuffer * tokenPriceUsd(x.inSym),
      a[1] + x.idleEst * tokenPriceUsd(x.inSym),
      a[2] + x.boughtOut * tokenPriceUsd(x.outSym),
    ],
    [0, 0, 0],
  );
  return (
    <Localized>
      {
        <>
          {pending &&
            x &&
            pending.id === x.id &&
            s.walletConnected &&
            x.owner === s.walletRole && (
              <Sign
                safe={x.owner === "treasury"}
                summary={"策略 #" + x.id + " · " + pending.label}
                cancel={() => setPending(null)}
                confirm={() => {
                  applyAction(pending.action);
                  setPending(null);
                }}
              />
            )}
          {overview && (
            <section className="ws-capital">
              <div>
                <small>
                  {wallet ? roleName(s.walletRole) : "全部模拟策略"} ·
                  当前托管估值
                </small>
                <div className="ws-amount">
                  {formatUsd(totals.reduce((a, b) => a + b, 0))}
                </div>
              </div>
              <div>
                <div className="ws-meter">
                  {totals.map((v, i) => (
                    <i key={i} style={{ flex: v }} />
                  ))}
                </div>
                <div className="ws-tabs">
                  {totals.map((v, i) => (
                    <small key={i}>
                      {["热缓冲", "生息估值", "已购产出"][i]} {formatUsd(v)}
                    </small>
                  ))}
                </div>
              </div>
            </section>
          )}
          {comparison}
          {!overview && !drill && (
            <div className="ws-tabs">
              {["全部", "ACTIVE", "PAUSED", "COMPLETED", "SETTLED"].map((v) => (
                <button
                  key={v}
                  aria-pressed={filter === v}
                  onClick={() => {
                    setFilter(v);
                    const first = records.find(
                      (y) => v === "全部" || y.status.startsWith(v),
                    );
                    if (first) select(first.id);
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          <div className={drill ? "ws-stack" : "ws-split ws-align"}>
            <section className="ws-panel">
              <h2>{drill ? "演练对象" : "策略持仓"}</h2>
              {drill && session.stressLab && (
                <div className="ws-tabs">
                  <button
                    aria-pressed={!!lab}
                    onClick={() =>
                      update((t) => ({ ...t, useStressLab: true }))
                    }
                  >
                    独立压测实例
                  </button>
                  <button
                    aria-pressed={!lab}
                    onClick={() =>
                      update((t) => ({ ...t, useStressLab: false }))
                    }
                  >
                    模拟持仓
                  </button>
                </div>
              )}
              {lab && <p>独立压测资金与水箱 · 冲击仅作用于此实例。</p>}
              {drill ? (
                <select
                  aria-label="目标策略"
                  value={x?.id ?? ""}
                  disabled={!!lab}
                  onChange={(e) => select(+e.target.value)}
                >
                  {records.map((y) => (
                    <option value={y.id} key={y.id}>
                      #{y.id} · {y.pair} · {roleName(y.owner)}
                    </option>
                  ))}
                </select>
              ) : (
                visible.map((y) => (
                  <button
                    className="ws-position"
                    key={y.id}
                    aria-pressed={x?.id === y.id}
                    onClick={() => select(y.id)}
                  >
                    <span className="ws-id">#{y.id}</span>
                    <span>
                      <b>{y.pair}</b>
                      <small>
                        {roleName(y.owner)} ·{" "}
                        {y.direction === "ACCUMULATE" ? "建仓" : "出货"} ·{" "}
                        {y.slicesDone}/{y.slicesTotal} 期
                      </small>
                    </span>
                    <em>{y.status}</em>
                  </button>
                ))
              )}
              {!visible.length && (
                <p>
                  此范围内没有策略。
                  <button onClick={() => go("create")}>创建策略</button>
                </p>
              )}
            </section>
            {x &&
              (overview ? (
                <div className="ws-stack">
                  <Events x={x} all={false} />
                  <div className="ws-tabs">
                    <button onClick={() => enter("strategies")}>
                      管理策略 →
                    </button>
                    <button onClick={() => enter("drill")}>
                      进入压力演练 →
                    </button>
                  </div>
                </div>
              ) : (
                <section className="ws-panel">
                  <div className="ws-panel-head">
                    <h2>
                      #{x.id} · {x.pair}
                    </h2>
                    <button
                      onClick={() => {
                        select(x.id);
                        proof();
                      }}
                    >
                      查看策略凭证 ↗
                    </button>
                  </div>
                  <strong>
                    {x.inSym} → {x.outSym}
                  </strong>
                  <small>
                    {routeLabel(x.sourceSnapshot ?? INITIAL_WATCHED_SOURCES)}
                  </small>
                  <small>
                    软跳过 {x.draftSnapshot?.softSkipPerHour ?? 3} 次/时 ·{" "}
                    {
                      (x.sourceSnapshot ?? INITIAL_WATCHED_SOURCES).find(
                        (y) => y.kind === "PEG_DEVIATION",
                      )?.thresholdLabel
                    }
                  </small>
                  <p>
                    {roleName(x.owner)} · {x.status} · {x.lasnaState} · v
                    {x.configVersion ?? 1}
                  </p>
                  {(!drill || passedShock(x)) && (
                    <div className="ws-actions">
                      <button
                        className="ws-primary"
                        disabled={!deploymentTerms(x)}
                        onClick={() => {
                          const terms = deploymentTerms(x);
                          if (terms) review(terms);
                        }}
                      >
                        升级为实际投入 →
                      </button>
                      {!x.draftSnapshot && (
                        <small>
                          此旧策略缺少创建快照，可在创建页重新核对参数。
                        </small>
                      )}
                    </div>
                  )}
                  <Stats
                    rows={[
                      [
                        "执行进度",
                        x.slicesDone +
                          "/" +
                          x.slicesTotal +
                          " 期 · " +
                          quantity(x.perExec, x.inSym),
                      ],
                      ["热缓冲", quantity(x.hotBuffer, x.inSym)],
                      [
                        "生息估值",
                        quantity(x.idleEst, x.inSym) +
                          "（本金 " +
                          quantity(x.idleCost, x.inSym) +
                          "）",
                      ],
                      drill
                        ? [
                            "Lasna 主水箱",
                            s.sim.tanks[1].reserve.toFixed(4) + " lREACT",
                          ]
                        : [
                            "累计换出",
                            quantity(x.boughtOut, x.outSym) +
                              " · 摩擦 " +
                              x.gasFrictionPct +
                              "%",
                          ],
                    ]}
                  />
                  {!drill && (
                    <>
                      <p>{x.signals.join(" · ")}</p>
                      <small>{x.watchedSourceBadges.join(" · ")}</small>
                      {x.disclosure && (
                        <details>
                          <summary>技术明细 · Safe 多签记录</summary>
                          <p>{x.disclosure}</p>
                        </details>
                      )}
                      <details>
                        <summary>四层配置与策略凭证</summary>
                        <p>
                          L-A · {x.direction} · 每 {x.intervalHours} 小时执行{" "}
                          {quantity(x.perExec, x.inSym)}
                        </p>
                        <p>
                          L-B · 热缓冲 {x.hotSlices} 期 · 最大冲击{" "}
                          {x.maxImpactCapPct ?? "未记录"}%
                        </p>
                        <p>L-C · {x.signals.join(" / ")}</p>
                        <p>
                          L-D · {x.watchedSourceBadges.join(" / ")}{" "}
                          {x.draftSnapshot
                            ? ` · 参考有效期 ${x.draftSnapshot.referenceAge ?? 86400} 秒 / 连续失败 ${x.draftSnapshot.failureLimit ?? 2} 次`
                            : ""}
                        </p>
                        <SimProof x={x} />
                      </details>
                      <p>
                        {
                          assist.analyzePortfolioComparison(
                            [
                              {
                                id: String(x.id),
                                status: x.status,
                                friction: Number(x.gasFrictionPct),
                                issue: x.alertText ?? undefined,
                              },
                            ],
                            wallet ? "wallet" : "sim",
                          ).text
                        }
                      </p>
                      {msg && <p role="status">{msg}</p>}
                      <div className="ws-actions">
                        <button
                          disabled={
                            x.status !== "ACTIVE" ||
                            x.slicesDone >= x.slicesTotal ||
                            x.hotBuffer + x.idleEst + 1e-10 < x.perExec
                          }
                          onClick={() => action("execute")}
                        >
                          模拟执行下一期定投
                        </button>
                        <button
                          disabled={
                            x.status !== "ACTIVE" &&
                            !x.status.startsWith("PAUSED")
                          }
                          onClick={() =>
                            action(x.status === "ACTIVE" ? "pause" : "resume")
                          }
                        >
                          {x.status.startsWith("PAUSED")
                            ? "重锚池深并恢复运行"
                            : "手动暂停"}
                        </button>
                        <button
                          disabled={x.status === "SETTLED"}
                          onClick={() => action("settle")}
                        >
                          原路提现结算
                        </button>
                        <button onClick={() => enter("drill")}>
                          带入压力演练 →
                        </button>
                      </div>
                    </>
                  )}
                </section>
              ))}
          </div>
          {drill && x && (
            <section className="ws-panel">
              <h2>注入单次冲击</h2>
              <div className="ws-shocks">
                {shocks.map((y) => (
                  <button
                    key={y.id}
                    disabled={
                      x.status !== "ACTIVE" ||
                      (y.id === "recall" && x.idleCost <= 0)
                    }
                    onClick={() => action(y.id)}
                  >
                    <small>{y.layer}</small>
                    <b>{y.name}</b>
                    <strong>{y.reading}</strong>
                  </button>
                ))}
              </div>
              {x.status.startsWith("PAUSED") && (
                <button onClick={() => action("resume")}>
                  重锚池深恢复为 ACTIVE
                </button>
              )}
              <p>
                {x.guardEvents[0]?.baseNote} {msg}
              </p>
              {lab ? (
                <button onClick={() => go("create")}>配置新的压测实例</button>
              ) : (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        promptText("清除本机全部模拟策略、账单及审批记录？"),
                      )
                    )
                      reset();
                  }}
                >
                  重置沙盒会话
                </button>
              )}
            </section>
          )}
          {!overview && x && <Events x={x} />}
          {!lab && (
            <div className="ws-audit-strip">
              <span>
                {wallet
                  ? (s.sim.ledger.find((r) =>
                      records.some((y) => r.strategyTag === "#" + y.id),
                    )?.event ?? "此账户暂无流水")
                  : (s.sim.notifications[0] ?? INITIAL_NOTIFICATIONS[0].title)}
              </span>
              <button
                onClick={() => {
                  if (drill) update((t) => ({ ...t, source: "sim" }));
                  enter("ledger");
                }}
              >
                查看全部流水 →
              </button>
            </div>
          )}
        </>
      }
    </Localized>
  );
}
