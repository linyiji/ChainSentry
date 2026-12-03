import { Localized } from "./locale";
import type { StatusResult } from "../../lib/api-contracts";
import { readEnvelope } from "../../lib/api-client";
import { useEffect, useState } from "react";
export function TestnetStatus({ initialId = "" }: { initialId?: string }) {
  const [id, setId] = useState(initialId),
    [selected, select] = useState(initialId),
    [bindHash, setBindHash] = useState(""),
    [proof, setProof] = useState(""),
    [snapshot, setSnapshot] = useState(""),
    [summary, setSummary] = useState("");
  useEffect(() => {
    if (!selected) return;
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch(
          "/api/strategy/" +
            selected +
            "/status" +
            (proof ? "?bindHash=" + encodeURIComponent(proof) : ""),
          { signal: control.signal, cache: "no-store" },
        );
        const data = await readEnvelope<StatusResult>(response);
        if (!control.signal.aborted) {
          setSnapshot(JSON.stringify(data, null, 2));
          setSummary(
            "Base 区块 " +
              data.blockNumber +
              " · 策略版本 " +
              data.health.account.version +
              " · " +
              (data.lasna === null
                ? "Lasna 状态未知"
                : data.lasna.matched
                  ? "Lasna 已绑定当前策略"
                  : "Lasna 未布防当前策略"),
          );
        }
      } catch (e) {
        if (!control.signal.aborted) {
          setSummary(e instanceof Error ? e.message : "暂时无法读取链上状态");
          setSnapshot("");
        }
      }
      if (!control.signal.aborted) timer = setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      control.abort();
      clearTimeout(timer);
    };
  }, [selected, proof]);
  return (
    <Localized>
      <section className="ws-panel">
        <h2>测试网策略状态</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            select(id);
            setProof(bindHash);
          }}
        >
          <label>
            链上策略 ID
            <input
              value={id}
              pattern="[1-9][0-9]*"
              required
              onChange={(e) => setId(e.target.value)}
            />
          </label>
          <label>
            Base 绑定交易（用于读取源池储备）
            <input
              value={bindHash}
              onChange={(e) => setBindHash(e.target.value)}
              pattern="0x[0-9a-fA-F]{64}"
            />
          </label>
          <button>读取策略</button>
        </form>
        <p role="status">{summary}</p>
        {snapshot && (
          <details>
            <summary>查看链上快照与储备</summary>
            <pre>{snapshot}</pre>
          </details>
        )}
      </section>
    </Localized>
  );
}
