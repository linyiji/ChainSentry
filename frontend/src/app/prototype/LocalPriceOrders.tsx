"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { localPairing } from "./ChainPublication";
import { useCopy } from "./locale";

type Order = {
  archived?:boolean;
  attempt: string;
  id?: string;
  next: string;
  busy?: boolean;
  status?: string;
  hot?: string;
  spent?: string;
  bought?: string;
  monitoring?: boolean;
  upPrice?: string;
  downPrice?: string;
  receipts: Record<string, string>;
};
type Standard = {
  id: string;
  status: number;
  hot: string;
  stage?: string;
  hashes: string[];
};
type Book = { orders: Order[]; published: Standard[] };
const empty: Book = { orders: [], published: [] };
const listId = "00000000-0000-0000-0000-000000000000";
const actions: Record<string, [string, string]> = {
  approve: ["授权 120 mUSDC", "Approve 120 mUSDC"],
  create: ["确认建仓", "Create strategy"],
  bind: ["绑定价格观察源", "Bind price source"],
  attach: ["挂载并确认监听", "Attach and verify monitoring"],
  up: ["演练上涨 5% 并执行下一期", "Run upside scenario and next installment"],
  down: ["演练下跌 10% 并撤回", "Run downside scenario and recall"],
};
const receipts: Record<string, [string, string]> = {
  approve: ["限额授权", "Approval"],
  create: ["策略建仓", "Creation"],
  bind: ["绑定观察源", "Source binding"],
  attach: ["Lasna 挂载", "Lasna attachment"],
  scheduledFill: ["定投成交", "DCA fill"],
  pauseAndRecall: ["暂停与赎回", "Pause and recall"],
};

export function LocalPriceOrders({
  view,
  manage,
}: {
  view: "create" | "strategies";
  manage: () => void;
}) {
  const tr = useCopy();
  const [paired, setPaired] = useState(false),
    [book, setBook] = useState<Book>(empty),
    [error, setError] = useState(""),
    [working, setWorking] = useState(false);
  const lock = useRef(false),
    revision = useRef(0);
  const load = useCallback(async (action: string, attempt = listId) => {
    const pair = localPairing();
    if (!pair) return;
    setPaired(true);
    const sequence = ++revision.current;
    const response = await fetch(
      "http://127.0.0.1:" + pair.port + "/price-orders",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + pair.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, attempt }),
        signal: AbortSignal.timeout(8000),
      },
    );
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    if (sequence === revision.current) {
      setBook(result);
      setError("");
    }
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (active && !lock.current)
        void load("list").catch((e) => {
          if (active) setError(e.message);
        });
    };
    refresh();
    const interval = setInterval(refresh, 1500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [load]);
  async function act(action: string, attempt: string) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    try {
      await load(action, attempt);
      if (action === "start") manage();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  if (!paired) return null;
  return (
    <section className="ws-panel">
      <small>{tr("本地 Anvil · 测试钱包", "Local Anvil · test wallet")}</small>
      <h2>
        {view === "create"
          ? tr("价格保护定投", "Price-protected DCA")
          : tr("本地策略与发布记录", "Local strategies and publications")}
      </h2>
      {view === "create" ? (
        <>
          <p>
            {tr(
              "mUSDC → mWETH · 120 mUSDC，分 12 期。以建仓价为基准，下跌达到 10% 时暂停并将生息资金撤回热桶；上涨 5% 时允许下一期按计划执行。",
              "120 mUSDC into mWETH over 12 installments. A 10% decline from entry pauses the strategy and recalls yield funds. A 5% rise allows the next scheduled installment.",
            )}
          </p>
          <small>
            {tr(
              "独立受控池 · 每期 10 mUSDC · 初始热桶 20 mUSDC · 演练滑点容忍 6%",
              "Isolated test pool · 10 mUSDC per installment · initial buffer 20 mUSDC · rehearsal slippage 6%",
            )}
          </small>
          <p>
            <button
              className="ws-primary"
              disabled={working}
              onClick={() => act("start", crypto.randomUUID())}
            >
              {tr("创建价格策略草案", "Create price strategy draft")}
            </button>{" "}
            <button onClick={manage}>
              {tr("查看已发布策略", "View published strategies")}
            </button>
          </p>
        </>
      ) : (
        <>
          {!book.orders.length && !book.published.length && (
            <p>
              {tr(
                "当前本地会话尚无策略。",
                "No strategies in this local session yet.",
              )}
            </p>
          )}
          {book.orders
            .slice()
            .reverse()
            .map((o) => (
              <article className="ws-panel" key={o.attempt}>
                <small>
                  {tr("独立演练", "Isolated rehearsal")} ·{" "}
                  {o.attempt.slice(0, 8)}
                </small>
                <h3>
                  {o.id
                    ? tr("已上链策略", "Published strategy") + " #" + o.id
                    : tr("待建仓草案", "Unpublished draft")}{" "}
                  · mUSDC / mWETH
                </h3>
                <p>
                  {o.status ?? tr("等待建仓", "Awaiting creation")}{" "}
                  {o.monitoring &&
                    tr(" · Lasna 监听已确认", " · Lasna monitoring confirmed")}
                  {o.hot !== undefined &&
                    " · " + tr("热桶", "Hot buffer") + " " + o.hot + " mUSDC"}
                </p>
                {o.upPrice && (
                  <p>
                    {tr("上涨后成交", "Upside fill")} · {o.spent} mUSDC →{" "}
                    {o.bought} mWETH
                  </p>
                )}
                {o.downPrice && (
                  <p>
                    {tr(
                      "下跌后已暂停，生息资金已赎回",
                      "Paused after decline; yield funds recalled",
                    )}{" "}
                    · {o.downPrice} mUSDC/mWETH
                  </p>
                )}
                {o.archived ? <small>{tr("本地归档 · 最近一次链上状态","Local archive · last observed state")}</small> : actions[o.next] ? (
                  <button
                    className="ws-primary"
                    disabled={working || o.busy}
                    onClick={() => act(o.next, o.attempt)}
                  >
                    {o.busy
                      ? tr("等待链上回执…", "Waiting for receipt…")
                      : tr(...actions[o.next])}
                  </button>
                ) : (
                  <small>
                    {o.next === "done"
                      ? tr("演练完成", "Rehearsal complete")
                      : o.next === "failed"
                        ? tr(
                            "演练中断 · 可查已取得的回执",
                            "Interrupted · inspect available receipts",
                          )
                        : tr("准备本地部署…", "Preparing local deployment…")}
                  </small>
                )}
                {Object.keys(o.receipts).length > 0 && (
                  <details>
                    <summary>
                      {tr("本地交易回执", "Local transaction receipts")} (
                      {Object.keys(o.receipts).length})
                    </summary>
                    {Object.entries(o.receipts).map(([k, h]) => (
                      <p key={k}>
                        {receipts[k] ? tr(...receipts[k]) : k}
                        <br />
                        <code style={{ overflowWrap: "anywhere" }}>{h}</code>
                      </p>
                    ))}
                  </details>
                )}
              </article>
            ))}
          {book.published.map((s) => (
            <article key={s.id}>
              <h3>
                {tr("共享本地金库", "Shared local vault")} · #{s.id}
              </h3>
              <p>
                {
                  [
                    "NONE",
                    "ACTIVE",
                    "PAUSED_USER",
                    "PAUSED_RISK",
                    "PAUSED_ERROR",
                    "COMPLETED",
                    "CANCELLED",
                  ][s.status]
                }{" "}
                · {formatUnits(BigInt(s.hot), 6)} mUSDC{" "}
                {s.stage === "confirmed" &&
                  tr(" · 监听已确认", " · Monitoring confirmed")}
              </p>
              {s.hashes.length > 0 && (
                <details>
                  <summary>
                    {tr("本地交易回执", "Local transaction receipts")}
                  </summary>
                  <pre>{s.hashes.join("\n")}</pre>
                </details>
              )}
            </article>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
