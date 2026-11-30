"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { run004 } from "../../lib/run004-evidence";
import { networks } from "../../lib/network";
import { Run004Evidence } from "../workstation/Run004Evidence";
import { Drawer, Stats, zeroDebt, fmt } from "./Portfolio";
import { PoolRegistry } from "./PoolRegistry";
import { Health } from "./Health";
import { useSession } from "./SessionProvider";
import { books } from "../../lib/ledger";
import { useProduct } from "./ProductShell";

const Ledger = dynamic(() => import("../workstation/Run004Ledger"));
const actions: Record<string, string> = {
  A: "硬暂停 · 零扣款",
  B: "净赎回 · 保持运行",
  C: "本地复核 · 软跳过",
};
const origins: Record<string, string> = {
  A: "Unichain Sepolia · 流动性池",
  B: "Base Sepolia · 生息池",
  C: "Base Sepolia · 本地流动性池",
};
function shortFee(wei: string, unit: string) {
  const v = Number(fmt(wei, 18));
  return (
    (v > 0 && v < 0.000001
      ? "<0.000001"
      : v.toLocaleString("en-US", {
          maximumFractionDigits: unit === "ETH" ? 6 : 2,
        })) +
    " " +
    unit
  );
}

export function Sentinel() {
  const { source } = useProduct(),
    [ops, show] = useState(false),
    [audit, inspect] = useState(false);
  const { settlement, terminal, rounds } = run004;
  const { state } = useSession(),
    [selected, select] = useState("A");
  const active = rounds.find((r) => r.branch === selected);
  const third = rounds.find((r) => r.branch === "C");
  return (
    <>
      <div className="cp-title">
        <div>
          <small>
            {source === "run004"
              ? "Run 004 · 已结算的监控窗口"
              : source === "wallet"
                ? "我的钱包 · 只读"
                : source === "sim"
                  ? "SIMULATED_SESSION · 会话监控"
                  : "Run 003 · 历史监控窗口"}
          </small>
          <h1>跨链哨兵</h1>
        </div>
        {source === "run004" && (
          <button onClick={() => show(true)}>三方油箱与补给 ↗</button>
        )}
      </div>
      <PoolRegistry />
      {source === "sim" ? (
        <>
          <section className="cp-box">
            <h2>演练监控拓扑</h2>
            {state.sim.strategies.map((s) => (
              <article key={s.id}>
                <b>
                  策略 #{s.id} · {s.status}
                </b>
                <p>
                  {s.guardEvents[0]?.originChain ?? s.pair} →{" "}
                  {s.guardEvents[0]?.lasnaNote ?? s.lasnaState} →{" "}
                  {s.guardEvents[0]?.baseNote ?? "等待事件"}
                </p>
                <small>{s.lasnaState}</small>
              </article>
            ))}
          </section>
          <Health source={source} />
        </>
      ) : source === "wallet" ? (
        <>
          <p>
            当前连接读取的是公共协议付款方。个人策略的监听引用数尚无钱包索引，显示
            UNKNOWN。
          </p>
          <Health source={source} />
        </>
      ) : source === "run003" ? (
        <section className="cp-box">
          <h2>Run 003 · 监听历史</h2>
          {books.map((b) => (
            <p key={b.id}>
              {b.id} · {b.rows.length} 条归档记录
            </p>
          ))}
          <p>路径 A 为 Base 本地拦截，路径 B 为跨链主动暂停。</p>
          <Link href="/archive">核验历史控制事件与回执 →</Link>
        </section>
      ) : (
        <>
          <div className="cp-network cp-box">
            <h2>同一套哨兵，为每条策略独立处置风险</h2>
            <div className="cp-map">
              <div>
                <h3>源链观察池</h3>
                {rounds.map((r) => (
                  <button
                    className="route-node"
                    key={r.label}
                    aria-pressed={selected === r.branch}
                    onClick={() => select(r.branch)}
                  >
                    <small>
                      策略 #{r.strategyId} →{" "}
                      {r.branch === "B" ? "Primary Guardian" : "Sentinel shard"}
                    </small>
                    <b>{origins[r.branch]}</b>
                  </button>
                ))}
              </div>
              <div className="cp-relay">
                <h3>Reactive Lasna</h3>
                <article>
                  <small>共享监控层</small>
                  <b>Sentinel shard + Primary Guardian</b>
                  <p>
                    按来源链、合约和事件过滤器复用物理订阅。规则按策略
                    ID、版本和动作派发。
                  </p>
                  <small>
                    策略 #3 引用 {third?.refs?.join(" → ")} · 自愈免重绑
                  </small>
                </article>
              </div>
              <div>
                <h3>Base 风控路由 → 金库</h3>
                {rounds.map((r) => (
                  <button
                    className="route-node"
                    key={r.label}
                    aria-pressed={selected === r.branch}
                    onClick={() => select(r.branch)}
                  >
                    <small>策略 #{r.strategyId}</small>
                    <b>{actions[r.branch]}</b>
                  </button>
                ))}
              </div>
            </div>
            {active && (
              <div className="path-detail" aria-live="polite">
                <b>
                  策略 #{active.strategyId} · {actions[selected]}
                </b>
                <span>refCount {active.refs?.join(" → ") ?? "未记录"}</span>
                {active.hops.map((h, i) => (
                  <a key={h.url} href={h.url} target="_blank" rel="noreferrer">
                    {["源交易", "Lasna 派发", "Base 回执"][i]} ↗
                  </a>
                ))}
                {selected === "B" && (
                  <small>
                    本地分叉重放：
                    {run004.replay?.rows
                      .map(
                        (r) =>
                          r.gasLimit / 1000 +
                          "k " +
                          (r.dcaExecuted ? "成交" : "失败"),
                      )
                      .join(" / ")}
                  </small>
                )}
                {selected === "C" && (
                  <small>第 67 期回调失败，预算上限仍待公网复测。</small>
                )}
              </div>
            )}
            <p>
              #1 的暂停有独立回执；#3
              的引用数在其观察窗口保持稳定。三条路径分窗口采证，未测量共用同一个过滤器的并发节费额。
            </p>
          </div>
          <Stats
            items={[
              ["交易总数", String(settlement?.transactionCount ?? "—")],
              [
                "账户对账",
                `${settlement?.reconciledWallets}/${settlement?.walletCount} · 0 wei 差额`,
              ],
              [
                "动态监听清零",
                `${terminal?.clearedFilters}/${terminal?.dynamicFilters}`,
                terminal?.controlActive
                  ? "永久 Control 保留"
                  : "Control 待核验",
              ],
              ["付款方终态", zeroDebt ? "三方 debt = 0" : "待核验"],
            ]}
          />
          <div className="cp-box">
            <h2>网络运行成本</h2>
            <table>
              <thead>
                <tr>
                  <th>网络</th>
                  <th>一次性部署费</th>
                  <th>服务净扣款</th>
                </tr>
              </thead>
              <tbody>
                {settlement?.chains.map((c) => (
                  <tr key={c.chainId}>
                    <th>
                      {c.chainId === networks.baseSepolia.chainId
                        ? "Base Sepolia"
                        : c.chainId === networks.unichainSepolia.chainId
                          ? "Unichain Sepolia"
                          : "Reactive Lasna"}
                    </th>
                    <td>{shortFee(c.deployFeeWei, c.currency)}</td>
                    <td>{shortFee(c.netServiceWei, c.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details
            className="cp-box"
            onToggle={(e) => inspect(e.currentTarget.open)}
          >
            <summary>原始审计与调试明细</summary>
            {audit && (
              <>
                <Run004Evidence proof />
                <Ledger />
              </>
            )}
          </details>
          {ops && (
            <Drawer title="3-Payer · 终态与补给" close={() => show(false)}>
              {terminal?.payers.map((p) => (
                <article className="cp-box" key={p.payer}>
                  <h3>
                    {p.chainId === networks.baseSepolia.chainId
                      ? "Base · Callback Proxy / Router"
                      : p.payer.toLowerCase() === run004.sentinel?.toLowerCase()
                        ? "Lasna · Sentinel shard"
                        : "Lasna · Primary Guardian"}
                  </h3>
                  <code>{p.payer}</code>
                  <p>
                    debt {p.debt} · finalized #{p.blockNumber}
                  </p>
                  <small>补给接收方</small>
                  <code>
                    {p.chainId === networks.baseSepolia.chainId
                      ? networks.baseSepolia.callbackProxy
                      : networks.reactiveLasna.systemContract}
                  </code>
                  <p>depositTo({p.payer})</p>
                </article>
              ))}
              <p>以上为收尾读数。V2.2 写入锁定，补给参数仅供核验。</p>
            </Drawer>
          )}
        </>
      )}
      <Link
        href={"/strategies" + (source === "run004" ? "" : "?source=" + source)}
      >
        ← 返回金库与策略
      </Link>
    </>
  );
}
