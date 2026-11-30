"use client";
import {pathA} from "../core/domain/ledger";
import { useState } from "react";
import { Audit, Trace } from "./Audit";
import { books, tr, type Lang } from "../lib/ledger";
import { receipt, run } from "../lib/archive";
import { Controls } from "./Controls";
import type { Base } from "../lib/client";
import type { Address } from "viem";
import metrics from "../../public/analytics/metrics.json";
export function Proof({
  lang,
  base,
  account,
  refresh,
}: {
  lang: Lang;
  base: Base | null;
  account?: Address;
  refresh: () => void;
}) {
  const [path, setPath] = useState(1),
    [minutes, setMinutes] = useState(5),
    [hours, setHours] = useState(12),
    [hour, setHour] = useState(7);
  const t = tr(lang),
    book = books[path],
    risk = book.rows.find((r) => r.group === 1)!,
    elapsed =
      Number(receipt("sell-risk-receipt").timestamp) -
      Number(receipt("sell-swap-receipt").timestamp);
  return (
    <>
      <div className="filters">
        {[
          t("A · 本地兜底", "A · Local failsafe"),
          t("B · 跨链熔断", "B · Circuit breaker"),
        ].map((v, i) => (
          <button key={v} aria-pressed={i === path} onClick={() => setPath(i)}>
            {v}
          </button>
        ))}
      </div>
      <section className="prooflead">
        <small>ARCHIVE_RUN003 · {path ? "L2" : "L3"}</small>
        <h2>
          {path
            ? t("三跳跨链主动熔断", "Three-hop circuit breaker")
            : t(
                "撤池后的本地兜底",
                "Local protection after the drain",
              )}
        </h2>
        <p>
          {path
            ? t(
                "源 Swap 与 Base 暂停回执相隔 " +
                  elapsed +
                  " 秒（Base 区块时间戳）。Guardian 仅可请求动作，最终由金库鉴权。",
                "Source swap to confirmed pause: " +
                  elapsed +
                  " s by Base block timestamps. The Guardian requests action; the vault authorizes it.",
              )
            : t(...pathA.proven)+" "+t(...pathA.inferred)}
        </p>
        {!path && <a href={"/run-003/"+pathA.traceFile}>{pathA.sequencingVerdict} ↗</a>}
        <Trace row={risk} lang={lang} />
        {!path && (
          <p>
            {t("暂停观察窗口", "Pause observation window")} · Lasna{" "}
            {run.window.lasna.join("–")} / Base {run.window.base.join("–")} ·{" "}
            <a href="/run-003/recovery-pause-window.json">
              Cron100 #{Number(run.window.cron[0].blockNumber)} ↗
            </a>
          </p>
        )}
        <details>
          <summary>
            {t("双端结算与债务", "Settlement and debt readings")}
          </summary>
          <pre>{path ? run.final : run.after}</pre>
          <a href={path ? "/run-003/final-debt.txt" : "/run-003/after.txt"}>
            {t("原始读数", "Raw readings")} ↗
          </a>
        </details>
      </section>
      <Audit key={path} book={book} lang={lang} />
      <section>
        <h2>{t("事件监听与定时轮询", "Event monitoring vs polling")}</h2>
        <p>
          {t(
            "Reactive 保存周期内的 Swap 与状态变化；仅在定时点检查储备的脚本可能错过已恢复的卖压。六参数退订使暂停策略停止接收动态事件。",
            "Reactive observes intra-cycle swaps and state changes. A scheduled reserve check can miss a sell followed by recovery. Exact six-field unsubscription stops dynamic deliveries while paused.",
          )}
        </p>
        <div className="split">
          <label>
            {t("轮询间隔", "Polling interval")} · {minutes} min
            <input
              type="range"
              min="1"
              max="60"
              value={minutes}
              onChange={(e) => setMinutes(+e.target.value)}
            />
          </label>
          <label>
            {t("预计暂停时长", "Expected pause")} · {hours} h
            <input
              type="range"
              min="1"
              max="48"
              value={hours}
              onChange={(e) => setHours(+e.target.value)}
            />
          </label>
        </div>
        <div className="numbers">
          <div>
            <small>Reactive · {t("动态监听", "Dynamic deliveries")}</small>
            <strong>0</strong>
          </div>
          <div>
            <small>
              {t(
                "持续轮询 · 模型请求数",
                "Continuous polling · modeled checks",
              )}
            </small>
            <strong>{Math.floor((hours * 60) / minutes)}</strong>
          </div>
        </div>
        <small>
          {t(
            "假设轮询器持续运行；Control 常驻，RPC 价格取决于服务商。",
            "Assumes uninterrupted polling. Control remains active. RPC pricing varies by provider.",
          )}
        </small>
      </section>
      <section>
        <small>SIMULATED</small>
        <h2>{t("24 小时合成压力回放", "24-hour synthetic stress replay")}</h2>
        <p>
          {t(
            "同一市场、预算与费率 · 阴跌后迅速反弹时，错过低位买入可能降低收益。",
            "Identical market, budget and fees. Missing low entries can reduce returns in a V-shaped recovery.",
          )}
        </p>
        <div
          className="chart"
          title={
            hour +
            " h · Blind DCA " +
            metrics.blind_nav[hour].toFixed(2) +
            " USDC · Guardian " +
            metrics.guardian_nav[hour].toFixed(2) +
            " USDC"
          }
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHour(
              Math.max(
                0,
                Math.min(
                  24,
                  Math.round(
                    (((e.clientX - r.left) / r.width) * 736 - 64) / 26,
                  ),
                ),
              ),
            );
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/analytics/ab_comparison_chart.svg"
            alt={t("两种策略每小时的净值", "Hourly NAV of both strategies")}
          />
        </div>
        <label>
          {t("查看时点", "Inspect hour")} · {hour} h
          <input
            type="range"
            min="0"
            max="24"
            value={hour}
            onChange={(e) => setHour(+e.target.value)}
          />
        </label>
        <strong>
          Blind DCA {metrics.blind_nav[hour].toFixed(2)} USDC · Guardian{" "}
          {metrics.guardian_nav[hour].toFixed(2)} USDC
        </strong>
        <p>
          {hour === 7
            ? t(
                "双边抽池 28% · L3 可拦截的深度条件",
                "28% bilateral drain · L3 depth condition",
              )
            : hour >= 8 && hour <= 11
              ? t(
                  "连续卖出 · L2 卖压条件",
                  "Successive sells · L2 sell condition",
                )
              : t(
                  "常规周期 · 未模拟 L1 滤噪事件",
                  "Scheduled cycle · no L1 noise event modeled",
                )}
        </p>
        <div className="scroll"><table>
          <thead>
            <tr>
              <th>{t("指标", "Metric")}</th>
              <th>Blind DCA</th>
              <th>Guardian</th>
              <th>Δ</th>
            </tr>
          </thead>
          <tbody>
            {metrics.rows.map(([k, ...r], i) => (
              <tr key={k}>
                <td>
                  {t(
                    String(k),
                    [
                      "Fills",
                      "Skipped orders",
                      "Average slippage (%)",
                      "Average cost (USDC/WETH)",
                      "Remaining cash (USDC)",
                      "Terminal NAV (USDC)",
                      "Maximum drawdown (%)",
                    ][i],
                  )}
                </td>
                {r.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <details className="panel">
        <summary>{t("受控压力演练沙盒", "Risk drill sandbox")}</summary>
        <p>
          {t(
            "仅操作当前 Base Sepolia 测试池，需钱包确认。",
            "Targets the controlled Base Sepolia pool. Wallet confirmation required.",
          )}
        </p>
        {base ? (
          <Controls
            drill
            lang={lang}
            base={base}
            account={account}
            pending={false}
            refresh={refresh}
          />
        ) : (
          t("测试网暂不可用", "Testnet unavailable")
        )}
      </details>
    </>
  );
}
