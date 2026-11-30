"use client";
import { useState } from "react";
import { formatUnits } from "viem";
import { networks } from "../lib/network";
import type { EventRow } from "../lib/archive";
import metrics from "../../public/analytics/metrics.json";
export const units = (v: unknown, n: number) =>
  v == null ? "未观测" : formatUnits(BigInt(String(v)), n);
export function Tx({ hash, lasna = false }: { hash: string; lasna?: boolean }) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      href={
        (lasna ? networks.reactiveLasna : networks.baseSepolia).explorerTxUrl +
        hash
      }
    >
      {lasna ? "Reactscan" : "BaseScan"} ↗ <code>{hash.slice(0, 8)}</code>
    </a>
  );
}
const reasons = [
  "NONE",
  "RESERVE_FLOOR_A1",
  "LIQUIDITY_DROP_A1",
  "WHALE_SELL_B1",
  "WHALE_BUY_B2",
  "CRON_BUDGET_C2",
  "REFERENCE_EXPIRED",
  "LOCAL_DEPTH_GUARD",
  "EVENT_BUDGET_C2",
];
function Row({ row, rows }: { row: EventRow; rows: EventRow[] }) {
  const [report, setReport] = useState("");
  const a = row.args,
    reason = reasons[Number(a.reason)],
    risk = rows.find(
      (r) => r.hash === row.hash && r.name === "RiskAlert",
    )?.args;
  async function explain() {
    try {
      const res = await fetch("/api/explain-risk", {
        method: "POST",
        body: JSON.stringify({
          reason,
          transaction: row.hash,
          observed: String(risk?.observed ?? "未观测"),
          threshold: String(risk?.threshold ?? "未观测"),
        }),
      });
      const r = await res.json();
      setReport(
        res.ok
          ? r.summary +
              " · 观测 " +
              r.observed +
              " / 阈值 " +
              r.threshold +
              " · " +
              r.mode
          : "此事件暂无复盘模板",
      );
    } catch {
      setReport("复盘暂不可用");
    }
  }
  return (
    <article className="record">
      <div>
        <strong>{row.name}</strong>
        <small>
          Base #{row.block} · log {row.index}
        </small>
      </div>
      <div>
        {row.name === "StrategyExecuted" ? (
          <>
            投入 {units(BigInt(String(a.net)) + BigInt(String(a.fee)), 6)} ·
            净入池 {units(a.net, 6)} · 费 {units(a.fee, 6)} mUSDC
            <br />
            {units(a.output, 18)} mWETH
          </>
        ) : row.name === "FundsWithdrawn" ? (
          <>
            {units(a.input, 6)} mUSDC / {units(a.output, 18)} mWETH
          </>
        ) : (
          <>
            {reason}{" "}
            {a.observed != null && (
              <code>
                {String(a.observed)} / {String(a.threshold)}
              </code>
            )}
          </>
        )}
      </div>
      <Tx hash={row.hash} />
      {reason && reason !== "NONE" && (
        <button onClick={explain}>解释事件</button>
      )}
      {report && <p>{report}</p>}
    </article>
  );
}
export function Records({ rows }: { rows: EventRow[] }) {
  return (
    <>
      {[...rows]
        .sort((a, b) => Number(b.block) - Number(a.block) || b.index - a.index)
        .filter((r) =>
          [
            "StrategyExecuted",
            "StrategyPaused",
            "RiskAlert",
            "FundsWithdrawn",
          ].includes(r.name),
        )
        .map((r) => (
          <Row key={r.hash + r.index} row={r} rows={rows} />
        ))}
    </>
  );
}
export function Replay() {
  return (
    <section>
      <h2>24 小时合成压力回放</h2>
      <p>
        相同的 24 次定投机会与 2,400 USDC 预算。第 7 小时双边撤池
        28%，随后连续卖出。
      </p>
      {/* The standalone SVG preserves its vector labels at every viewport. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/analytics/ab_comparison_chart.svg"
        width="736"
        height="282"
        alt="两组组合净值按小时变化，橙线 Blind DCA，绿线 Guardian"
      />
      <table>
        <thead>
          <tr>
            {["指标", "Blind DCA", "Guardian", "差值"].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.rows.map((r) => (
            <tr key={r[0]}>
              {r.map((v, i) => (
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>{metrics.method}</p>
    </section>
  );
}
