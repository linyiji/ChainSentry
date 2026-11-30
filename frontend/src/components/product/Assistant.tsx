"use client";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "./SessionProvider";
import { useProduct } from "./ProductShell";
import { Drawer, WalletView } from "./Portfolio";
import { examples, fromIntent } from "../../lib/product-session";
import { assemble, json } from "../../lib/product-compiler";
import { parseAiIntent } from "../../lib/sentinel-core";
import { run004 } from "../../lib/run004-evidence";
import { books } from "../../lib/ledger";
import { Health } from "./Health";
export function Assistant({
  close,
  sandbox,
}: {
  close: () => void;
  sandbox: boolean;
}) {
  const { state, update } = useSession(),
    { source: selected } = useProduct(),
    source = sandbox ? "sim" : selected;
  const [input, type] = useState(state.draft.intent || examples[0]),
    result = parseAiIntent(input);
  const candidate = result.blocked
    ? null
    : fromIntent(state.draft, result, input);
  const compiled = candidate ? assemble(candidate) : null;
  return (
    <Drawer title="AI 策略助手" close={close}>
      <h3>金库体检</h3>
      {source === "wallet" ? (
        <WalletView />
      ) : source === "sim" ? (
        <p>
          浏览器会话 ·{" "}
          {state.sim.strategies
            .map((s) => "#" + s.id + " " + s.status)
            .join(" / ")}{" "}
          · {state.sim.notifications[0] ?? "等待首次操作"}
        </p>
      ) : source === "run003" ? (
        <p>Run 003 · {books.map((b) => b.id).join(" / ")} 历史账单</p>
      ) : (
        <p>
          Run 004 ·{" "}
          {run004.rounds
            .map((r) => "#" + r.strategyId + " " + r.state)
            .join(" / ")}
          （保护窗口）；本轮已收尾。
        </p>
      )}
      <Health source={source} />
      <h3>白盒意图编译</h3>
      <label>
        策略指令
        <input value={input} onChange={(e) => type(e.target.value)} />
      </label>
      <div className="cp-actions">
        {examples.map((s, i) => (
          <button key={s} onClick={() => type(s)}>
            示例 {i + 1}
          </button>
        ))}
      </div>
      {result.blocked ? (
        <p role="alert">{result.reason}</p>
      ) : (
        <>
          <p>{result.summary}</p>
          <p>明确输入 · {Object.values(result.explicitFields).join(" / ")}</p>
          <p>
            系统补齐 ·{" "}
            {Object.entries(result.inferredDefaults)
              .map(([k, v]) => k + " " + v)
              .join(" / ")}
          </p>
          <details>
            <summary>哈希与 MCP 载荷</summary>
            <pre>{json(compiled?.draft ?? compiled?.issue)}</pre>
          </details>
          <Link
            className="cp-primary"
            href="/create"
            onClick={() => {
              update((s) => ({ ...s, source, draft: candidate! }));
              close();
            }}
          >
            一键载入到创建页
          </Link>
        </>
      )}
    </Drawer>
  );
}
