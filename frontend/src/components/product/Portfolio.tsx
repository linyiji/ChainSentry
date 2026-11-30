"use client";
import Link from "next/link";
import { ChainSentryWorkstation } from "../workstation/ChainSentryWorkstation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatUnits, getAddress } from "viem";
import { run004, type RunEvidence } from "../../lib/run004-evidence";
import { books } from "../../lib/ledger";
import { networks } from "../../lib/network";
import { DEPLOYED_CONTRACTS } from "../../lib/workstation-deployment";
import { ownerStrategyPage } from "../../lib/workstation-live";
import { Scenario } from "../workstation/Run004Stage";
import { useProduct } from "./ProductShell";

export const strategyNames: Record<string, string> = {
  A: "跨链流动性硬熔断",
  B: "生息防挤兑与定投",
  C: "瞬时自愈与软跳过",
};
export const fmt = (raw?: string, d = 6) =>
  raw == null ? "—" : formatUnits(BigInt(raw), d);
export const zeroDebt =
  run004.terminal?.payers.length === 3 &&
  run004.terminal.payers.every((p) => p.debt === "0");
export function Stats({ items }: { items: [string, string, string?][] }) {
  return (
    <div className="cp-stats">
      {items.map(([k, v, s]) => (
        <article key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
          {s && <span>{s}</span>}
        </article>
      ))}
    </div>
  );
}
export function Drawer({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="cp-drawer"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button onClick={close}>关闭 ×</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Card({
  name,
  tag,
  amount,
  children,
  active,
  open,
}: {
  name: string;
  tag: string;
  amount: string;
  children: ReactNode;
  active?: boolean;
  open: () => void;
}) {
  return (
    <button className="cp-card" aria-pressed={active} onClick={open}>
      <small>{tag}</small>
      <h3>{name}</h3>
      <strong>{amount}</strong>
      <div>{children}</div>
      <span>
        {active
          ? "当前策略"
          : active === false
            ? "切换策略"
            : "查看策略详情 ↗"}
      </span>
    </button>
  );
}
export function roundSummary(r: RunEvidence["rounds"][number]) {
  if (r.branch === "A")
    return `储备下降 ${fmt(r.reserveDropBps, 2)}%，${r.blockSeconds} 秒暂停定投，本次扣款 ${fmt(r.spentDeltaRaw)} mUSDC。`;
  if (r.branch === "B")
    return `利用率达到 92%，${r.blockSeconds} 秒净赎回 ${fmt(r.netRedeemedRaw)} mUSDC，策略保持 ACTIVE。`;
  return `${r.blockSeconds} 秒解除告警，第 ${r.events?.find((e) => e.name === "ExternalTickSkipped")?.cycle} 期跳过定投。钱包 nonce ${r.nonce?.join(" → ")}，监听引用 ${r.refs?.join(" → ")}。`;
}
function Rescue({ close }: { close: () => void }) {
  const { source } = useProduct();
  if (source === "run003")
    return (
      <Drawer title="Run 003 · 归档提款核验" close={close}>
        <p>
          此处展示历史策略的领取记录。使用归档中的策略 ID、owner 和 Base
          回执核验已结算金额。
        </p>
        <Link href="/archive">查看归档领取记录 ↗</Link>
      </Drawer>
    );
  return (
    <Drawer title="离线自救提款" close={close}>
      <p>
        用策略 owner 钱包核对 Base Sepolia 金库、策略 ID
        与可领取金额。取消策略后，已结算资产由 owner
        领取；底池无法赎回时可按协议条件领取原始份额。
      </p>
      <dl>
        <dt>取消策略</dt>
        <dd>cancelStrategy(uint256)</dd>
        <dt>领取资金</dt>
        <dd>withdrawFunds(uint256)</dd>
        <dt>领取生息份额</dt>
        <dd>claimRawYieldShares(uint256)</dd>
      </dl>
      {run004.vault && (
        <p>
          Run 004 金库{" "}
          <a
            href={
              networks.baseSepolia.explorerAddressUrl +
              run004.vault +
              "#readContract"
            }
            target="_blank"
            rel="noreferrer"
          >
            {run004.vault} · 只读核验 ↗
          </a>
        </p>
      )}
      {DEPLOYED_CONTRACTS.baseScanWriteUrl ? (
        <a href={DEPLOYED_CONTRACTS.baseScanWriteUrl}>金库 Write Contract ↗</a>
      ) : (
        <p className="cp-notice">
          V2.2 写入锁定 · 公网三分支完整验收与双链身份校验是开启条件。
        </p>
      )}
    </Drawer>
  );
}
type WalletItem = Awaited<
  ReturnType<typeof ownerStrategyPage>
>["strategies"][number];
const statuses = [
  "未建仓",
  "运行中",
  "用户暂停",
  "风险暂停",
  "异常暂停",
  "已完成",
  "已取消",
];
export function WalletPortfolio({ sentinel = false }: { sentinel?: boolean }) {
  const { wallet, connect, refresh } = useProduct();
  const account = wallet.account,
    block = wallet.block,
    network = wallet.network;
  const [items, setItems] = useState<WalletItem[]>([]),
    [cursor, setCursor] = useState(0n),
    [more, setMore] = useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(
      Boolean(
        account &&
          block &&
          run004.vault &&
          network === networks.baseSepolia.chainId,
      ),
    ),
    [selected, open] = useState<WalletItem>();
  const [retry, reload] = useState(0);
  useEffect(() => {
    if (
      !account ||
      !block ||
      network !== networks.baseSepolia.chainId ||
      !run004.vault
    )
      return;
    let current = true;
    ownerStrategyPage(account, getAddress(run004.vault), BigInt(block), cursor)
      .then((page) => {
        if (current) {
          setItems((prev) =>
            cursor === 0n ? page.strategies : [...prev, ...page.strategies],
          );
          setMore(page.more);
        }
      })
      .catch(() => {
        if (current) setError("当前区块的策略读取未完成，请重试。");
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [account, network, block, cursor, retry]);
  return (
    <>
      <Stats
        items={[
          [
            "钱包地址",
            account ? account.slice(0, 8) + "…" + account.slice(-6) : "未连接",
          ],
          [
            "Base Sepolia ETH",
            wallet.eth ?? "—",
            block ? "观察区块 #" + block : "待读取",
          ],
          [
            "V2.2 写入",
            DEPLOYED_CONTRACTS.ready ? "已登记" : "已锁定",
            "须三分支全部通过公网验收",
          ],
        ]}
      />
      <div className="cp-box">
        <h2>{sentinel ? "我的策略监控范围" : "名下的策略"}</h2>
        <p>
          {account ?? "请连接钱包以读取本人资产。"}{" "}
          {account && network !== networks.baseSepolia.chainId
            ? "请在钱包中切换至 Base Sepolia。"
            : ""}
        </p>
        <button onClick={account ? refresh : connect}>
          {account ? "刷新余额与区块" : "连接只读钱包"}
        </button>
        {busy && <p>正在链上读取…</p>}
        {error && (
          <p role="alert">
            {error}{" "}
            <button
              onClick={() => {
                setBusy(true);
                setError("");
                reload((v) => v + 1);
              }}
            >
              重试
            </button>
          </p>
        )}
        {!run004.vault && <p>缺少已核验的金库地址，暂无法查询策略。</p>}
        {run004.vault && !busy && !error && block && !items.length && (
          <p>该钱包在已知 V2.2 金库中暂无策略。</p>
        )}
        {sentinel && (
          <p>
            钱包上下文仅展示当前可核验的 Base 策略。Lasna
            监听引用需按策略单独核验。
          </p>
        )}
        <div className="cp-cards">
          {items.map((x) => (
            <Card
              key={x.id}
              name={"策略 #" + x.id}
              tag={statuses[x.status] ?? "未知状态"}
              amount={x.hot + " " + x.symbol}
              open={() => open(x)}
            >
              热缓冲余额 · #{block}
            </Card>
          ))}
        </div>
        {more && !busy && !error && (
          <button
            onClick={() => {
              setBusy(true);
              setCursor(BigInt(items.length));
            }}
          >
            加载下一页
          </button>
        )}
      </div>
      {selected && (
        <Drawer
          title={"钱包策略 #" + selected.id}
          close={() => open(undefined)}
        >
          <p>{selected.pair}</p>
          <p>
            热缓冲 {selected.hot} {selected.symbol} · 可领取输入资产{" "}
            {selected.claimable} {selected.symbol}
          </p>
          <p>
            离线自救顺序：由 Owner 核对当前状态后调用 cancelStrategy(
            {selected.id})、withdrawFunds({selected.id}
            )。底池枯竭时核对剩余份额并调用 claimRawYieldShares({selected.id})。
            <br />
            生息份额原始单位 {selected.shares} · Base 区块 #{block}
          </p>
        </Drawer>
      )}
    </>
  );
}
export function WalletView({ sentinel = false }: { sentinel?: boolean }) {
  const { wallet } = useProduct();
  return (
    <WalletPortfolio
      key={[wallet.account, wallet.network, wallet.block].join("-")}
      sentinel={sentinel}
    />
  );
}
export function ArchivePortfolio() {
  const [index, select] = useState<number>();
  const selected = index == null ? null : books[index];
  return (
    <>
      <Stats
        items={[
          [
            "已核验隔离本金",
            "$" + Number(fmt(String(books[1].protected))).toFixed(2),
            "Run 003 · mUSDC 归档面值",
          ],
          ["运行路径", String(books.length), "Base Sepolia × Reactive Lasna"],
          ["策略保护", "本地复核 / 跨链熔断"],
        ]}
      />
      <div className="cp-cards">
        {books.map((book, i) => (
          <Card
            key={book.id}
            tag={"历史归档 · 路径 " + (i ? "B" : "A")}
            name={i ? "巨鲸卖压熔断" : "本地池深拦截"}
            amount={
              i ? fmt(String(book.protected)) + " mUSDC 隔离" : "本期扣款 0"
            }
            open={() => select(i)}
          >
            {i
              ? "卖压回调抢先暂停后续定投。"
              : "撤池日志未转发，Base 成交前复核池深。"}
          </Card>
        ))}
      </div>
      {selected && (
        <Drawer title="Run 003 策略归档" close={() => select(undefined)}>
          <p>
            策略 ID <code>{selected.id}</code>
          </p>
          <p>
            成交次数 {selected.fills} · 已投入 {fmt(String(selected.spent))}{" "}
            mUSDC
          </p>
          <Link href="/archive">打开归档和原始交易 ↗</Link>
        </Drawer>
      )}
    </>
  );
}
export function Strategies() {
  const { source } = useProduct(),
    [rescue, showRescue] = useState(false),
    [selected, open] = useState<string>();
  const r = run004.rounds.find((r) => r.label === selected) ?? run004.rounds[0];
  const elapsed = run004.rounds.flatMap((r) =>
    r.blockSeconds == null ? [] : [r.blockSeconds],
  );
  const claims = run004.settlement?.claimedMUSDC;
  // Each Run 004 account had zero spend in its observation window. B also held yield principal.
  const positions = Array.from(
    new Map(
      run004.rounds.filter((r) => r.strategyId).map((r) => [r.strategyId, r]),
    ).values(),
  );
  function capital(r: RunEvidence["rounds"][number]) {
    if (
      r.hotBeforeRaw == null ||
      (r.branch === "B" && r.netRedeemedRaw == null)
    )
      return undefined;
    return BigInt(r.hotBeforeRaw) + BigInt(r.netRedeemedRaw ?? 0);
  }
  const total = positions.every((r) => capital(r) != null)
    ? positions.reduce((sum, r) => sum + capital(r)!, 0n)
    : undefined;
  const compact = (v: bigint | undefined) =>
    v == null ? "—" : formatUnits(v, 6).replace(/^(\d+)$/, "$1.00");
  // The archived benchmark confirms each position returned its full principal.
  const reconciled =
    claims != null && total != null && formatUnits(total, 6) === claims;
  if (source === "sim") return <ChainSentryWorkstation portfolio />;
  return (
    <>
      <div className="cp-title">
        <div>
          <small>
            {source === "wallet"
              ? "我的钱包 · 只读"
              : source === "run003"
                ? "历史归档 · Run 003"
                : "Base Sepolia · Run 004 公网实盘"}
          </small>
          <h1>金库与策略</h1>
        </div>
        <div>
          <Link className="cp-primary" href="/create">
            ＋ 创建策略
          </Link>{" "}
          <button onClick={() => showRescue(true)}>离线自救提款</button>
        </div>
      </div>
      {source === "wallet" ? (
        <WalletView />
      ) : source === "run003" ? (
        <ArchivePortfolio />
      ) : (
        <>
          <Stats
            items={[
              [
                "本轮累计本金",
                compact(total) + " mUSDC",
                positions.length + " 条受保护策略",
              ],
              [
                "已全额领回",
                claims ? Number(claims).toFixed(2) + " mUSDC" : "待核验",
                "已完成收尾",
              ],
              [
                "跨链响应",
                elapsed.length
                  ? Math.min(...elapsed) + "–" + Math.max(...elapsed) + " 秒"
                  : "—",
                "两端区块时间差",
              ],
              [
                "运行终态",
                zeroDebt ? "三方零欠款" : "待核验",
                "Base 与 Lasna · finalized",
              ],
            ]}
          />
          <div className="cp-sub">
            <h2>受保护策略</h2>
            <Link href="/sentinel">查看共享哨兵 →</Link>
          </div>
          <div
            className="strategy-picker"
            role="group"
            aria-label="切换公网策略"
          >
            {positions.map((item) => (
              <button
                type="button"
                className="cp-card"
                key={item.label}
                aria-pressed={item.label === r?.label}
                onClick={() => open(item.label)}
              >
                <small>
                  策略 #{item.strategyId} · {item.blockSeconds} 秒 ·{" "}
                  {item.complete ? "完整实证" : "部分实证"}
                </small>
                <b>{strategyNames[item.branch]}</b>
                <span>
                  {item.branch === "A"
                    ? "暂停 · 扣款 " + fmt(item.spentDeltaRaw) + " mUSDC"
                    : item.branch === "B"
                      ? "撤回 " +
                        fmt(item.netRedeemedRaw) +
                        " mUSDC · 第 " +
                        item.failedTickets?.map((x) => x.cycle).join(" / ") +
                        " 期失败"
                      : "nonce " +
                        item.nonce?.join(" → ") +
                        " · 引用 " +
                        item.refs?.join(" → ") +
                        " · 第 " +
                        item.failedTickets?.[0]?.cycle +
                        " 期待复测"}
                </span>
                <small>
                  已领回 {reconciled ? compact(capital(item)) : "待核验"} mUSDC
                </small>
              </button>
            ))}
          </div>
          {r && (
            <section aria-label={"策略详情 #" + r.strategyId} key={r.label}>
              <div className="rs-shell cp-journey">
                <Scenario scene={r.branch as "A" | "B" | "C"} r={r} />
              </div>
              <p>
                保护窗口结束后，本策略领取金额为{" "}
                {reconciled ? compact(capital(r)) : "待核验"} mUSDC。
              </p>
            </section>
          )}
        </>
      )}
      {rescue && <Rescue close={() => showRescue(false)} />}
    </>
  );
}
