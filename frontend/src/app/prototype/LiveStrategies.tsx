import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { callApi } from "../../lib/api-client";
import type { LiveStrategies as Snapshot } from "../../lib/api-contracts";
import deployment from "../../frozen/evidence/execution-contracts.json";
import { useCopy } from "./locale";
import { TestnetStatus } from "./TestnetStatus";

function amount(raw: string, token: string) {
  const asset = deployment.find(
    (row) => row.address.toLowerCase() === token.toLowerCase(),
  )?.label;
  if (asset === "cash") return formatUnits(BigInt(raw), 6) + " mUSDC";
  if (asset === "asset") return formatUnits(BigInt(raw), 18) + " mWETH";
  return raw + " raw · " + token.slice(0, 8) + "…";
}
export function LiveStrategies() {
  const t = useCopy(),
    [snapshot, save] = useState<Snapshot | null>(null),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0),
    [selection, select] = useState("");
  useEffect(() => {
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      setLoading(true);
      try {
        const data = await callApi(
          "/api/strategies/live",
          undefined,
          control.signal,
        );
        if (!control.signal.aborted) {
          save(data);
          setError(false);
        }
      } catch {
        if (!control.signal.aborted) setError(true);
      } finally {
        if (!control.signal.aborted) {
          setLoading(false);
          timer = setTimeout(load, 30000);
        }
      }
    }
    void load();
    return () => {
      control.abort();
      clearTimeout(timer);
    };
  }, [revision]);
  const selected = snapshot?.strategies.some((r) => r.id === selection)
    ? selection
    : snapshot?.strategies[0]?.id;
  return (
    <div className="ws-stack">
      <section className="ws-panel">
        <div className="ws-panel-head">
          <div>
            <small>ONCHAIN_LIVE · Base Sepolia</small>
            <h2>{t("公网实时策略", "Live vault strategies")}</h2>
          </div>
          <button disabled={loading} onClick={() => refresh((n) => n + 1)}>
            {loading ? t("正在读取", "Reading…") : t("立即刷新", "Refresh now")}
          </button>
        </div>
        {snapshot && (
          <p>
            {t("最近策略", "Recent strategies")} {snapshot.strategies.length} ·{" "}
            {t("最新编号", "Latest ID")} #{snapshot.nextId} · Base #
            {snapshot.observedBlock} · Lasna{" "}
            {snapshot.lasnaObservedBlock
              ? "#" + snapshot.lasnaObservedBlock
              : t("未知", "unknown")}{" "}
            · {new Date(snapshot.observedTimestamp * 1000).toISOString()} · 30s
          </p>
        )}
        {error && (
          <p role="alert">
            {snapshot
              ? t(
                  "刷新失败，显示上次观测。",
                  "Refresh failed. Showing the last observation.",
                )
              : t(
                  "暂时无法读取公网策略。",
                  "Live strategy reads are temporarily unavailable.",
                )}
          </p>
        )}
        {snapshot?.nextId === "0" && (
          <p>
            {t(
              "此金库尚未创建策略。",
              "No strategies have been created in this vault.",
            )}
          </p>
        )}
        <div className="ws-discovery-grid">
          {snapshot?.strategies.map((r) => (
            <button
              key={r.id}
              aria-pressed={selected === r.id}
              className="ws-strategy-choice"
              onClick={() => select(r.id)}
            >
              <strong>
                #{r.id} · {r.status}
              </strong>
              <small>
                {t("所有者", "Owner")} {r.owner.slice(0, 8)}…{r.owner.slice(-5)}
              </small>
              <span>
                {t("热桶", "Hot buffer")} {amount(r.hotBufferInRaw, r.tokenIn)}
              </span>
              <span>
                {t("可领取输出", "Claimable output")}{" "}
                {amount(r.claimableOutRaw, r.tokenOut)}
              </span>
              <small>
                v{r.version} · {r.executions} {t("次成交", "fills")} · Lasna{" "}
                {r.lasnaArmed === null
                  ? t("未知", "unknown")
                  : r.lasnaArmed
                    ? t("已布防", "armed")
                    : t("未布防", "not armed")}
              </small>
            </button>
          ))}
        </div>
      </section>
      {selected && <TestnetStatus key={selected} initialId={selected} />}
    </div>
  );
}
