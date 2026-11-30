"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import {
  books,
  windowStatement,
  tr,
  num,
  usdText,
  ethText,
  type Book,
  type Lang,
  type Text,
} from "../lib/ledger";
import type { Base } from "../lib/client";
import { networks, vault } from "../lib/network";
import { checkpointKey, observeStrategy } from "../core/workflows";
import type { MonitorTrack } from "../core/domain/dualChainState";
import { Audit } from "./Audit";
import { Create } from "./Create";
import { Controls } from "./Controls";
import { Proof } from "./Proof";
import type { EventRow } from "../lib/archive";
const statuses: Text[] = [
  ["无策略", "None"],
  ["执行中", "Active"],
  ["手动暂停", "Paused · User"],
  ["风控暂停", "Paused · Risk"],
  ["异常暂停", "Paused · Error"],
  ["已完成", "Completed"],
  ["已取消", "Cancelled"],
];
const paths: Text[] = [
  ["池深守护定投", "Liquidity-aware DCA"],
  ["巨鲸卖压守护", "Whale sell protection"],
];
type Lasna = MonitorTrack & {
  blockNumber: string;
  id: string;
  version: string;
  pending: boolean;
  timestamp: string;
  monitored: string;
};
function Lines({ items }: { items: [string, string][] }) {
  return (
    <dl>
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
function Depth({
  baseline,
  reserves,
  lang,
}: {
  baseline: bigint[];
  reserves: bigint[];
  lang: Lang;
}) {
  const t = tr(lang);
  return (
    <div className="depth">
      <small>{t("当前 / 基准池深", "Observed / baseline depth")}</small>
      {["mUSDC", "mWETH"].map((symbol, i) => {
        const pct = baseline[i]
          ? Number((reserves[i] * 10000n) / baseline[i]) / 100
          : 0;
        return (
          <div key={symbol}>
            <label>
              {symbol}
              <b>{pct.toFixed(2)}%</b>
            </label>
            <progress value={Math.min(100, pct)} max={100} />
            <small>
              {num(reserves[i], i ? 18 : 6, 2, 4)} /{" "}
              {num(baseline[i], i ? 18 : 6, 2, 4)}
            </small>
          </div>
        );
      })}
    </div>
  );
}
function Card({
  book,
  lang,
  open,
}: {
  book: Book;
  lang: Lang;
  open: () => void;
}) {
  const t = tr(lang),
    i = Number(book.sell);
  return (
    <article className={"strategy path" + i}>
      <div className="cardhead">
        <span className="pairicon" aria-hidden="true">
          Ξ
        </span>
        <div>
          <small>BASE SEPOLIA · mUSDC / mWETH</small>
          <h2>{t(...paths[i])}</h2>
        </div>
        <span className="chip state">{t(...statuses[book.status])}</span>
      </div>
      <div className="meta">
        <code title={book.id}>
          {book.id.slice(0, 12)}…{book.id.slice(-6)}
        </code>
        <b>v{book.version}</b>
        <span className={"chip layer" + i}>
          {book.sell
            ? t("L2 跨链熔断", "L2 Circuit breaker")
            : t("L3 本地兜底", "L3 Local failsafe")}
        </span>
      </div>
      <div className="cardvalue">
        <small>{t("累计买入", "Total purchased")}</small>
        <strong>
          {num(book.bought, 18, 2, 8)} <em>mWETH</em>
        </strong>
      </div>
      <Lines
        items={[
          [t("成交进度", "Fills"), book.fills + " / " + book.cfg.maxExecutions],
          [t("平均建仓价", "Average entry"), book.avg + " mUSDC/mWETH"],
          [t("剩余待投", "Remaining budget"), usdText(book.cash)],
          [t("资金模式", "Custody"), "100% Pure Escrow"],
        ]}
      />
      <Depth baseline={book.baseline} reserves={book.reserves} lang={lang} />
      <p className="limits">
        {t("双边撤池", "Depth loss")}{" "}
        <b>{Number(book.cfg.maxReserveDropBps) / 100}%</b>　
        {t("单笔卖压", "Whale sell")}{" "}
        <b>{ethText(BigInt(String(book.cfg.maxWhaleSellAmount)))}</b>
      </p>
      <div className="last">{t(...book.rows[0].summary)}</div>
      <div className="foot">
        <button className="primary" onClick={open}>
          {t("查看金融对账单", "View statement")} ↗
        </button>
        <small>{t("归档只读", "Read-only archive")}</small>
      </div>
      <div className="archived-actions">
        <button disabled>{t("暂停 / 恢复", "Pause / resume")}</button>
        <button disabled>{t("取消并原路提现", "Cancel & withdraw")}</button>
      </div>
    </article>
  );
}
function LiveJournal({ lang, id }: { lang: Lang; id: string }) {
  const t = tr(lang),
    [end, setEnd] = useState(""),
    [retry, setRetry] = useState(0),
    [failed, setFailed] = useState(false),
    [history, setHistory] = useState<{
      fromBlock: string;
      toBlock: string;
      fromTimestamp: string;
      toTimestamp: string;
      records: EventRow[];
    } | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/live?chain=history&end=" + end)
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        if (!active) return;
        if (!v) { setFailed(true); return; }
        setFailed(false);
        setHistory(previous => !previous || !end ? v : {
          ...previous, fromBlock: v.fromBlock, fromTimestamp: v.fromTimestamp,
          records: [...v.records, ...previous.records],
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [end, retry]);
  return (
    <details>
      <summary>{t("查看链上对账记录", "View live statement")}</summary>
      {failed && <button onClick={() => setRetry(retry + 1)}>{t("重试读取", "Retry history")}</button>}
      {history ? (
        <>
          <small>
            Base #{history.fromBlock}–{history.toBlock} · {new Date(Number(history.fromTimestamp) * 1000).toISOString()} – {new Date(Number(history.toTimestamp) * 1000).toISOString()}
          </small>
          <Audit
            book={windowStatement(id, history.records, {
              fromBlock: history.fromBlock,
              toBlock: history.toBlock,
              fromTimestamp: history.fromTimestamp,
              toTimestamp: history.toTimestamp,
            })}
            lang={lang}
          />
          <button
            disabled={history.fromBlock === "0"}
            onClick={() => setEnd(String(BigInt(history.fromBlock) - 1n))}
          >
            {t("加载更早流水", "Load earlier activity")}
          </button>
        </>
      ) : (
        t("暂不可用", "Unavailable")
      )}
    </details>
  );
}
export default function Page() {
  const [lang, setLang] = useState<Lang>("zh"),
    [view, setView] = useState(0),
    [live, setLive] = useState(false),
    [filter, setFilter] = useState(-1),
    [detail, setDetail] = useState<number | null>(null),
    [drawer, setDrawer] = useState(false),
    [telemetry, setTelemetry] = useState(false),
    [rev, setRev] = useState(0),
    [selectedId, setSelectedId] = useState(""),
    [idInput, setIdInput] = useState(""),
    [pendingClaim, setPendingClaim] = useState("");
  const [account, setAccount] = useState<Address>(),
    [wrong, setWrong] = useState(false),
    [base, setBase] = useState<Base | null>(null),
    [lasna, setLasna] = useState<Lasna | null>(null),
    [walletMsg, setWalletMsg] = useState<Text>(["", ""]);
  const t = tr(lang),
    refresh = () => setRev((n) => n + 1);
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title =
      lang === "zh"
        ? "DeFi Strategy Guardian · 策略工作台"
        : "DeFi Strategy Guardian · Workbench";
  }, [lang]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawer(false);
        setDetail(null);
        setTelemetry(false);
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      let a: Address | undefined;
      try {
        if (window.ethereum) {
          const [accounts, chain] = await Promise.all([
            window.ethereum.request({ method: "eth_accounts" }),
            window.ethereum.request({ method: "eth_chainId" }),
          ]);
          a = accounts[0];
          if (active) {
            setAccount(a);
            try {
              setPendingClaim(
                a
                  ? (localStorage.getItem(
                      checkpointKey(a, vault, "pending-claim"),
                    ) ?? "")
                  : "",
              );
            } catch {
              setPendingClaim("");
            }
            setWrong(Number(chain) !== networks.baseSepolia.chainId);
          }
        }
      } catch {
        if (active) setAccount(undefined);
      }
      const read = async (chain: string) => {
        try {
          const res = await fetch(
            "/api/live?chain=" +
              chain +
              (a ? "&account=" + a : "") +
              (chain === "base" && selectedId ? "&id=" + selectedId : ""),
            { cache: "no-store" },
          );
          return res.ok ? res.json() : null;
        } catch {
          return null;
        }
      };
      await Promise.all([
        read("base").then((v) => {
          if (active) setBase(v);
        }),
        read("lasna").then((v) => {
          if (active) setLasna(v);
        }),
      ]);
    };
    void load();
    const timer = setInterval(load, 30000);
    const changed = () => {
      setAccount(undefined);
      setBase(null);
      refresh();
    };
    window.ethereum?.on?.("accountsChanged", changed);
    window.ethereum?.on?.("chainChanged", changed);
    return () => {
      active = false;
      clearInterval(timer);
      window.ethereum?.removeListener?.("accountsChanged", changed);
      window.ethereum?.removeListener?.("chainChanged", changed);
    };
  }, [rev, selectedId]);
  async function connect() {
    try {
      if (!window.ethereum) {
        setWalletMsg([
          "请安装兼容的浏览器钱包。",
          "Install an injected browser wallet.",
        ]);
        return;
      }
      if (
        Number(await window.ethereum.request({ method: "eth_chainId" })) !==
        networks.baseSepolia.chainId
      )
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [
            { chainId: "0x" + networks.baseSepolia.chainId.toString(16) },
          ],
        });
      await window.ethereum.request({ method: "eth_requestAccounts" });
      setWalletMsg(["", ""]);
      refresh();
    } catch {
      setWalletMsg([
        "连接或切链未获确认。",
        "Connection or network switch was declined.",
      ]);
    }
  }
  const signing =
    !wrong &&
    account &&
    base?.wallet?.address.toLowerCase() === account.toLowerCase()
      ? account
      : undefined;
  const warning =
    !base ||
    !lasna ||
    base.debt == null ||
    lasna.debt == null ||
    base.credit == null ||
    lasna.credit == null ||
    lasna.nativeBalance == null
      ? null
      : BigInt(base.debt) > 0n ||
        BigInt(lasna.debt) > 0n ||
        BigInt(base.credit) === 0n ||
        (BigInt(lasna.credit) === 0n && BigInt(lasna.nativeBalance) === 0n);
  const mine =
    account && base?.strategy?.owner.toLowerCase() === account.toLowerCase()
      ? base.strategy
      : null;
  const dual = observeStrategy(
    base?.strategy
      ? {
          id: base.id,
          seq: base.seq,
          debt: base.debt,
          status: base.strategy.status,
          version: base.strategy.configVersion,
        }
      : null,
    lasna,
  );
  const pending = dual.pausePending;
  const acquired =
    mine &&
    (BigInt(mine.claimableTokenOut) > 0n ||
      Number(mine.successfulExecutions) === 0)
      ? BigInt(mine.claimableTokenOut)
      : null;
  const units = (v: string | null | undefined, symbol: string) =>
    v == null ? "UNKNOWN" : formatUnits(BigInt(v), 18) + " " + symbol;
  const nav = [
    t("策略工作台", "Workbench"),
    t("新建策略", "Create strategy"),
    t("实盘审计与架构证明", "Verified proof & architecture"),
  ];
  return (
    <>
      <header className="global">
        <div className="brand">
          <span className="shield" aria-hidden="true">
            G
          </span>
          <div>
            <b>DeFi Strategy Guardian</b>
            <small>
              {t("确定性风控自动化", "Deterministic Risk-First Automation")}
            </small>
          </div>
        </div>
        <nav>
          <Link href="/strategies">金库与策略</Link>
          {nav.map((n, i) => (
            <button
              key={i}
              aria-current={view === i ? "page" : undefined}
              onClick={() => {
                setSelectedId("");
                setIdInput("");
                setView(i);
                setDetail(null);
              }}
            >
              {n}
            </button>
          ))}
        </nav>
        <div className="tools">
          <button
            className="water"
            aria-expanded={telemetry}
            onClick={() => setTelemetry(!telemetry)}
          >
            <i
              className={warning === null ? "unknown" : warning ? "warn" : ""}
            />
            {t("引擎水位", "Engine")}
          </button>
          <button onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            {lang === "zh" ? "EN" : "中文"}
          </button>
          <button className="primary" onClick={() => setDrawer(true)}>
            {account
              ? account.slice(0, 8) + "…"
              : t("连接钱包", "Connect wallet")}
          </button>
        </div>
      </header>
      {telemetry && (
        <div className="telemetry panel">
          <h3>{t("双链服务储备", "Engine reserves")}</h3>
          <Lines
            items={[
              [
                `Lasna reserves #${lasna?.blockNumber ?? "—"}`,
                units(lasna?.credit, "lREACT"),
              ],
              [
                `Base Proxy reserves #${base?.blockNumber ?? "—"}`,
                units(base?.credit, "ETH"),
              ],
            ]}
          />
          <Lines
            items={[
              ["Guardian · native", units(lasna?.nativeBalance, "lREACT")],
              ["System · debt", units(lasna?.debt, "lREACT")],
              ["Proxy · debt", units(base?.debt, "ETH")],
            ]}
          />
          <p>
            {t(
              "每 30 秒核对一次。Base 储备耗尽、Lasna 自有余额与储备均耗尽，或存在债务时显示琥珀灯；读数缺失显示灰灯。",
              "Checked every 30 seconds. Amber indicates debt, an empty Base reserve, or exhausted Lasna balance and reserve. Missing readings show gray.",
            )}
          </p>
        </div>
      )}
      <main>
        <div className="heading">
          <div>
            <small>BASE SEPOLIA　/　REACTIVE LASNA</small>
            <h1>{nav[view]}</h1>
          </div>
          {view === 0 && (
            <button
              className="primary"
              onClick={() => {
                setSelectedId("");
                setView(1);
              }}
            >
              ＋ {t("新建策略", "Create strategy")}
            </button>
          )}
        </div>
        {view === 0 && (
          <>
            <div className="topline">
              <div className="toggle">
                <button aria-pressed={!live} onClick={() => setLive(false)}>
                  {t("已验证演示", "Verified demo")}
                </button>
                <button aria-pressed={live} onClick={() => setLive(true)}>
                  {t("我的策略", "My strategies")}
                </button>
              </div>
              <small>
                {live
                  ? "Base #" + (base?.blockNumber ?? "—")
                  : "Verified Testnet Demo · Base Sepolia + Lasna"}
              </small>
            </div>
            {live && (
              <div>
                <label>
                  {t("历史策略 ID", "Historical strategy ID")}{" "}
                  <input
                    value={idInput}
                    onChange={(e) => setIdInput(e.target.value.trim())}
                    placeholder="0x…"
                  />
                </label>
                <button
                  disabled={!/^0x[0-9a-f]{64}$/i.test(idInput)}
                  onClick={() => {
                    setBase(null);
                    setSelectedId(idInput);
                  }}
                >
                  {t("查询", "Look up")}
                </button>
                <button
                  disabled={!selectedId}
                  onClick={() => {
                    setBase(null);
                    setSelectedId("");
                    setIdInput("");
                  }}
                >
                  {t("当前策略", "Current strategy")}
                </button>
                {pendingClaim && pendingClaim !== selectedId && (
                  <button
                    onClick={() => {
                      setBase(null);
                      setSelectedId(pendingClaim);
                      setIdInput(pendingClaim);
                    }}
                  >
                    {t("继续上次领取", "Resume pending claim")}
                  </button>
                )}
                <p>
                  ONCHAIN_LIVE · Base {base?.blockNumber ?? "UNKNOWN"} · Lasna{" "}
                  {lasna?.blockNumber ?? "UNKNOWN"} · {dual.monitoring}{" "}
                  {dual.riskRequestId}
                </p>
              </div>
            )}
            <div className="filters">
              {[-1, 1, 3, 5, 6].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f < 0 ? t("全部", "All") : t(...statuses[f])}
                </button>
              ))}
            </div>
            {!live ? (
              <div className="cards">
                {books
                  .filter((b) => filter < 0 || b.status === filter)
                  .map((b) => (
                    <Card
                      key={b.id}
                      book={b}
                      lang={lang}
                      open={() => setDetail(Number(b.sell))}
                    />
                  ))}
                {!books.some((b) => filter < 0 || b.status === filter) && (
                  <section>
                    {t(
                      "此状态暂无归档策略。",
                      "No archived strategies with this status.",
                    )}
                  </section>
                )}
              </div>
            ) : mine && base && (filter < 0 || filter === mine.status) ? (
              <section>
                <div className="topline">
                  <h2>mUSDC / mWETH</h2>
                  <span className="chip">
                    {pending
                      ? t("暂停确认中", "Pause Pending")
                      : t(...statuses[mine.status])}
                  </span>
                </div>
                <code>
                  {base.id} · v{mine.configVersion}
                </code>
                <Lines
                  items={[
                    [
                      t("待投本金", "Remaining principal"),
                      usdText(BigInt(mine.remainingTokenIn)),
                    ],
                    [
                      t("已成交", "Filled"),
                      mine.successfulExecutions +
                        " / " +
                        mine.config.maxExecutions,
                    ],
                    [
                      t("待领取资产", "Claimable assets"),
                      ethText(BigInt(mine.claimableTokenOut)),
                    ],
                    [
                      t("事件配额使用", "Event quota used"),
                      (lasna?.id === base.id &&
                      lasna.version === mine.configVersion
                        ? lasna.monitored
                        : "—") +
                        " / " +
                        mine.config.maxMonitoredEvents,
                    ],
                    [
                      t("累计买入", "Total purchased"),
                      acquired !== null ? ethText(acquired) : "—",
                    ],
                    [
                      t("平均建仓价", "Average entry"),
                      acquired
                        ? num(
                            (BigInt(mine.totalSpent) * 10n ** 18n) / acquired,
                            6,
                            2,
                            2,
                          ) + " mUSDC/mWETH"
                        : "—",
                    ],
                    [t("资本模式", "Capital mode"), "100% Pure Escrow"],
                    [
                      t("风控阈值", "Depth / sell limits"),
                      mine.config.maxReserveDropBps / 100 +
                        "% / " +
                        ethText(BigInt(mine.config.maxWhaleSellAmount)),
                    ],
                  ]}
                />
                <Depth
                  lang={lang}
                  baseline={[
                    BigInt(mine.baselineReserve0),
                    BigInt(mine.baselineReserve1),
                  ]}
                  reserves={base.reserves.map(BigInt)}
                />
                <Controls
                  lang={lang}
                  base={base}
                  account={signing}
                  pending={!!pending}
                  refresh={refresh}
                />
                <LiveJournal lang={lang} id={base.id} />
              </section>
            ) : (
              <section>
                {account
                  ? t(
                      "暂无符合条件的钱包策略，或 RPC 暂不可用。",
                      "No matching wallet strategy, or RPC unavailable.",
                    )
                  : t(
                      "连接钱包查看自己的策略。",
                      "Connect your wallet to view your strategies.",
                    )}
              </section>
            )}
          </>
        )}
        {view === 1 && (
          <Create
            base={base}
            account={signing}
            lang={lang}
            connect={() => setDrawer(true)}
            done={() => {
              setSelectedId("");
              setIdInput("");
              setView(0);
              setLive(true);
              setFilter(-1);
              refresh();
            }}
          />
        )}
        {view === 2 && (
          <Proof lang={lang} base={base} account={signing} refresh={refresh} />
        )}
        <footer>
          DeFi Strategy Guardian <span>Base Sepolia · Reactive Lasna</span>
        </footer>
      </main>
      {detail !== null && (
        <div className="overlay" onClick={() => setDetail(null)}>
          <aside
            className="drawer wide"
            role="dialog"
            aria-modal="true"
            aria-label={t("策略详情", "Strategy detail")}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="topline">
              <h2>{t(...paths[detail])}</h2>
              <button autoFocus onClick={() => setDetail(null)}>
                {t("关闭", "Close")} ×
              </button>
            </div>
            <Audit book={books[detail]} lang={lang} />
          </aside>
        </div>
      )}
      {drawer && (
        <div className="overlay" onClick={() => setDrawer(false)}>
          <aside
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t("钱包接入", "Wallet access")}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="topline">
              <h2>{t("钱包接入", "Wallet access")}</h2>
              <button autoFocus onClick={() => setDrawer(false)}>
                {t("关闭", "Close")} ×
              </button>
            </div>
            <small>Active Testnet · Base Sepolia 84532</small>
            <p>
              <code>{account ?? "—"}</code>
            </p>
            <Lines
              items={[
                [
                  t("测试网余额", "Testnet balance"),
                  base?.wallet
                    ? formatUnits(BigInt(base.wallet.eth), 18) + " ETH"
                    : "—",
                ],
                [
                  "mUSDC",
                  base?.wallet ? usdText(BigInt(base.wallet.usd)) : "—",
                ],
                [
                  t("金库授权", "Vault allowance"),
                  base?.wallet ? usdText(BigInt(base.wallet.allowance)) : "—",
                ],
              ]}
            />
            <button className="primary" onClick={connect}>
              {wrong
                ? t("切换至 Base Sepolia", "Switch to Base Sepolia")
                : t("连接浏览器钱包", "Connect browser wallet")}
            </button>
            <p role="status">{t(...walletMsg)}</p>
            <h3>{t("同源地址隔离", "Same-owner withdrawal isolation")}</h3>
            <p>
              {t(
                "本金和已购资产仅可提现回发起策略的同一钱包地址。",
                "Principal and purchased assets can only be withdrawn to the initiating wallet.",
              )}
            </p>
            <small>Architecture Reserved · V2 Adapter</small>
            {[
              "Safe Multisig",
              "Institutional MPC / Fireblocks",
              "Compliant Passkey Wallet",
            ].map((v) => (
              <div className="reserved" key={v}>
                {v} <small>{t("预留", "Reserved")}</small>
              </div>
            ))}
          </aside>
        </div>
      )}
    </>
  );
}
