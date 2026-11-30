"use client";
import { useState } from "react";
import { useSession } from "./SessionProvider";
import { INITIAL_LEDGER } from "../../lib/initial-data";
import ledger from "../../frozen/evidence/run-004/cost-ledger.json";
export function csv(rows: Record<string, unknown>[], headers: string[]) {
  const cell = (v: unknown) =>
    '"' + String(v ?? "").replaceAll('"', '""') + '"';
  return (
    "\uFEFF" +
    [headers, ...rows.map((r) => headers.map((k) => r[k]))]
      .map((row) => row.map(cell).join(","))
      .join("\r\n")
  );
}
export function SessionLedger({
  tab,
  select,
}: {
  tab: number;
  select: (i: number) => void;
}) {
  const { state } = useSession();
  const [notice, say] = useState("");
  const src = ["SIMULATED_SESSION", "ONCHAIN_LIVE", "ARCHIVE_RUN003"][tab];
  const rows: Record<string, unknown>[] =
    tab === 1
      ? ledger.transactions.map((r) => ({ ...r, provenance: src }))
      : tab === 2
        ? INITIAL_LEDGER.map((r) => ({ ...r }))
        : state.sim.ledger.map((r) => ({ ...r }));
  function download(kind: string) {
    const headers = [...new Set(rows.flatMap(Object.keys))];
    const data =
      kind === "csv"
        ? csv(
            rows,
            headers.length
              ? headers
              : ["event", "amountDelta", "coordinate", "provenance"],
          )
        : JSON.stringify({ dataSource: src, rows }, null, 2);
    const url = URL.createObjectURL(
      new Blob([data], {
        type: kind === "csv" ? "text/csv;charset=utf-8" : "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = src + "." + kind;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say("已导出 " + rows.length + " 条记录");
  }
  return (
    <section className="cp-box">
      <h2>分来源账单</h2>
      <div className="cp-segments">
        {["本次交互流水", "Run 004 公网账本", "Run 003 归档账单"].map(
          (t, i) => (
            <button
              key={t}
              aria-pressed={tab === i}
              onClick={() => {
                say("");
                select(i);
              }}
            >
              {t}
            </button>
          ),
        )}
      </div>
      <p>
        {src} · {rows.length} 条记录
      </p>
      <button onClick={() => download("csv")}>导出 CSV</button>{" "}
      <button onClick={() => download("json")}>导出 JSON</button> {notice}
      {rows.map((r, i) => (
        <details key={i}>
          <summary>
            {String(r.strategyTag ?? r.stage)} · {String(r.event ?? r.txHash)}
          </summary>
          <pre>{JSON.stringify(r, null, 2)}</pre>
        </details>
      ))}
    </section>
  );
}
