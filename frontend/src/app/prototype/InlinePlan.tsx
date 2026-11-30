import { Localized, useCopy } from "./locale";
import { AIBadge } from "./PublishPanels";
import { useState } from "react";
import { examples, initialDraft } from "../../lib/product-session";
import { assist } from "../../lib/ai-assist";
import {
  INITIAL_V21_SIGNALS,
  INITIAL_WATCHED_SOURCES,
} from "../../lib/initial-data";
import { update, useSession, poolList } from "./model";
export function InlinePlan() {
  const t = useCopy();
  const englishExamples = [
    "Buy with 120 USDC over 12 installments daily, reserve drop 15%",
    "Sell 0.12 mWETH over 12 installments weekly",
    "Buy with 3000 USDC over 20 installments every 2 days, enable yield",
    "Buy when Musk tweets and sell on a drop",
  ];
  const s = useSession(),
    [text, setText] = useState(""),
    [feedback, setFeedback] = useState("");
  function apply() {
    const parsed = assist.compileStrategyIntent(text, s);
    if (parsed.blocked) {
      setFeedback(parsed.reason);
      return;
    }
    update((t) => ({ ...t, ...parsed.patch }));
    setFeedback(
      "已填入 · " +
        parsed.summary +
        "。显式：" +
        Object.entries(parsed.explicitFields)
          .map(([k, v]) => k + " " + v)
          .join("、") +
        "。默认：" +
        Object.entries(parsed.inferredDefaults)
          .map(([k, v]) => k + " " + v)
          .join("、"),
    );
  }
  function preset(i: number) {
    const pool = poolList(s).find(
      (p) =>
        p.mode === "DEPLOYABLE" && p.sym1 === (i === 2 ? "ALPHA" : "mWETH"),
    )!;
    update((t) => ({
      ...t,
      draft: {
        ...initialDraft,
        direction: i === 2 ? "DISTRIBUTE" : "ACCUMULATE",
        poolId: pool.id,
        pair: pool.address,
        amount: ["120", "3000", "3"][i],
        slices: [12, 20, 24][i],
        drop: i === 2 ? 15 : 20,
        useYield: i === 1,
      },
      signals: INITIAL_V21_SIGNALS.map((x) =>
        x.id === "drop" && i === 2 ? { ...x, val: 15 } : x,
      ),
      watchedSources: t.watchedSources.map((x) => ({
        ...x,
        enabled:
          !!x.locked ||
          (x.id === "src-base-yield"
            ? i === 1
            : x.id === "src-unichain-shadow"
              ? i === 2
              : !!INITIAL_WATCHED_SOURCES.find((y) => y.id === x.id)?.enabled),
      })),
    }));
    setFeedback("模板已载入，可继续调整。");
  }
  return (
    <Localized>
      {
        <div className="ws-inline">
          <h2>
            <AIBadge /> 意图快填
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              apply();
            }}
          >
            <input
              aria-label="策略指令"
              placeholder="例如：120 USDC 分 12 期，每天买一次"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button disabled={!text.trim()}>解析并填入</button>
          </form>
          <details>
            <summary>查看四条示例</summary>
            {examples.map((v, i) => (
              <button key={v} onClick={() => setText(t(v, englishExamples[i]))}>
                {i + 1} · {t(v, englishExamples[i])}
              </button>
            ))}
          </details>
          <div className="ws-tabs">
            {["稳健蓝筹定投", "大额生息均衡", "浅池国库出货"].map((v, i) => (
              <button key={v} onClick={() => preset(i)}>
                {v}
              </button>
            ))}
          </div>
          <small role="status">{feedback}</small>
        </div>
      }
    </Localized>
  );
}
