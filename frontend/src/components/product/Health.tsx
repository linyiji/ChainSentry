"use client";
import { useState } from "react";
import { useSession } from "./SessionProvider";
import { recordSim, type Source } from "../../lib/product-session";
import { run004 } from "../../lib/run004-evidence";
type Row = {
  name: string;
  known: boolean;
  balance?: string;
  reserves?: string;
  debt?: string;
  unit?: string;
  block?: string;
};
export const payers = ["Base Router", "Primary Guardian", "Sentinel shard"];
export function Health({ source }: { source: Source }) {
  const { state, update } = useSession(),
    [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    try {
      const res = await fetch("/api/payer-health", { cache: "no-store" });
      if (!res.ok) throw Error();
      setRows((await res.json()).rows);
    } catch {
      setRows(payers.map((name) => ({ name, known: false })));
    } finally {
      setBusy(false);
    }
  }
  if (source === "sim")
    return (
      <section className="cp-box">
        <h3>三方油箱 · 模拟补给</h3>
        {payers.map((p, i) => {
          const tank = state.sim.tanks[i];
          return (
            <p key={p}>
              {p} · 储备 {tank.reserve.toFixed(4)} · debt {tank.debt.toFixed(4)}{" "}
              {i ? "lREACT" : "ETH"}{" "}
              <button
                onClick={() =>
                  update((s) => ({
                    ...s,
                    sim: recordSim(
                      {
                        ...s.sim,
                        tanks: s.sim.tanks.map((t, j) =>
                          j === i
                            ? {
                                reserve: t.reserve + Math.max(0, 0.02 - t.debt),
                                debt: Math.max(0, t.debt - 0.02),
                              }
                            : t,
                        ),
                      },
                      p,
                      "模型油箱补给",
                      "0.02 " + (i ? "lREACT" : "ETH"),
                    ),
                  }))
                }
              >
                模拟补给 0.02
              </button>
            </p>
          );
        })}
      </section>
    );
  if (source === "run003")
    return (
      <p>Run 003 · 历史 V1 双端付款体系，本窗口没有 V2.2 三方油箱读数。</p>
    );
  return (
    <section className="cp-box">
      <h3>三方油箱 · {source === "run004" ? "结算窗口" : "只读 RPC"}</h3>
      {source === "run004" ? (
        run004.terminal?.payers.map((p) => (
          <p key={p.payer}>
            {p.payer === run004.router
              ? payers[0]
              : p.payer === run004.sentinel
                ? payers[2]
                : payers[1]}{" "}
            · debt {p.debt} · #{p.blockNumber}
          </p>
        ))
      ) : (
        <>
          <button onClick={refresh} disabled={busy}>
            {busy ? "读取中…" : "读取 finalized 油箱"}
          </button>
          {(rows.length
            ? rows
            : payers.map((name) => ({ name, known: false }) as Row)
          ).map((r) => (
            <p key={r.name}>
              {r.name} ·{" "}
              {r.known
                ? "原生 " +
                  r.balance +
                  " / 储备 " +
                  r.reserves +
                  " / debt " +
                  r.debt +
                  " " +
                  r.unit +
                  " · #" +
                  r.block
                : "UNKNOWN"}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
