"use client";
import Link from "next/link";
import { useState } from "react";
import archive from "../../frozen/evidence/run-004/summary.json";
import { explorerHref } from "../../app/prototype/explorer";
import "./landing.css";

export function Landing() {
  const [en, setEnglish] = useState(true),
    [index, select] = useState(0);
  const t = (english: string, chinese: string) => (en ? english : chinese);
  const r = archive.rounds[index],
    totals = archive.branches.reduce(
      (a, b) => [a[0] + b.completed, a[1] + b.attempted],
      [0, 0],
    );
  const labels = [
    t("Why Reactive", "为什么采用 Reactive"),
    t("Live circuits", "公网保护过程"),
    t("Custody", "资金权限"),
    "MCP",
  ];
  const ids = ["why-reactive", "circuits", "custody", "mcp"];
  const outcomes = [
    t("Reserve drain → hard pause", "撤储 → 硬暂停"),
    t("Yield utilization → recall", "高利用率 → 撤回热桶"),
    t("Transient dip → alert cleared", "瞬时波动 → 本地复核解除告警"),
  ];
  const ctas = (
    <>
      <Link className="btn btn-primary" href="/prototype">
        {t("Launch Workbench", "进入工作台")} ↗
      </Link>
      <Link className="btn btn-secondary" href="/archive">
        {t("Archived Run 003", "历史归档")} ↗
      </Link>
    </>
  );
  return (
    <div className="cs-landing" lang={en ? "en" : "zh-CN"} id="top">
      <header className="nav">
        <div className="container nav-inner">
          <a className="brand" href="#top">
            ChainSentry
          </a>
          <nav className="nav-links">
            {ids.map((id, i) => (
              <a key={id} href={"#" + id}>
                {labels[i]}
              </a>
            ))}
          </nav>
          <div className="nav-actions">
            <button
              className="lang-btn"
              aria-pressed={en}
              onClick={() => setEnglish(true)}
            >
              EN
            </button>
            <button
              className="lang-btn"
              aria-pressed={!en}
              onClick={() => setEnglish(false)}
            >
              中文
            </button>
            {ctas}
          </div>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="container">
            <div className="hero-eyebrow">Reactive Network · Run 004</div>
            <h1>
              {t(
                "Stop the next order when liquidity disappears.",
                "流动性消失时，拦住下一笔定投。",
              )}
            </h1>
            <p className="hero-sub">
              {t(
                "The sentinel watches pool events across chains. The Base vault checks the risk again before it spends.",
                "哨兵跨链监听池子事件，Base 金库在动用本金前复核风险。",
              )}
            </p>
            <div className="hero-cta">{ctas}</div>
            <div className="metrics-strip">
              <div className="metric-cell">
                <div className="metric-val">{totals.join("/")}</div>
                {t(
                  "Complete rounds · controlled testnet pools",
                  "完整通过轮次 · 公网受控测试池",
                )}
              </div>
              {archive.rounds.map((x, i) => (
                <div className="metric-cell" key={x.branch}>
                  <div className="metric-val">{x.blockSeconds}s</div>
                  <div>
                    {x.branch} · {outcomes[i]}
                  </div>
                  <small>
                    {x.complete
                      ? t("Round complete", "整轮通过")
                      : t(
                          "Protective step proven · round partial",
                          "保护子步骤已证实 · 整轮部分通过",
                        )}
                  </small>
                </div>
              ))}
            </div>
            <p>
              {t(
                "Times are differences between sample block timestamps. V2.2 public signing is locked for this run.",
                "秒数为样本的区块时间戳之差。本轮 V2.2 公网签名锁定。",
              )}
            </p>
          </div>
        </section>
        <section className="block" id={ids[0]}>
          <div className="container">
            <div className="section-head">
              <h2>{labels[0]}</h2>
            </div>
            <div className="table-wrap">
              <table className="compare">
                <thead>
                  <tr>
                    {[
                      "",
                      "Reactive",
                      t("Off-chain observer", "链下观察器"),
                      t("Messaging protocol", "跨链消息协议"),
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    [
                      t("Trigger", "触发"),
                      t("Existing pool logs", "既有池事件"),
                      t("Polling or stream", "轮询或流订阅"),
                      t("Application sends a message", "应用发送消息"),
                    ],
                    [
                      t("Decision", "决策"),
                      "ReactVM",
                      t("Operator process", "运维进程"),
                      t("Application policy", "应用规则"),
                    ],
                    [
                      t("Delivery", "投递"),
                      t("Proxy + sender check", "代理与发送者认证"),
                      t("Authorized operator", "授权执行者"),
                      t("Verified message + peer", "验证消息与对端"),
                    ],
                    [
                      t("Costs", "成本"),
                      t("Subscriptions and callbacks", "订阅与回调"),
                      t("RPC and uptime", "RPC 与服务运行"),
                      t("Message and delivery fees", "消息与投递费"),
                    ],
                  ].map((row) => (
                    <tr key={row[0]}>
                      {row.map((x, i) => (
                        <td key={i}>{x}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              {t(
                "The eight-second polling comparison is a model.",
                "8 秒轮询对照属于模型估算。",
              )}
            </p>
          </div>
        </section>
        <section className="block" id={ids[1]}>
          <div className="container">
            <h2>{labels[1]}</h2>
            <div className="hero-cta">
              {archive.rounds.map((x, i) => (
                <button
                  key={x.branch}
                  className={
                    "btn " + (index === i ? "btn-primary" : "btn-secondary")
                  }
                  aria-pressed={index === i}
                  onClick={() => select(i)}
                >
                  Branch {x.branch}
                </button>
              ))}
            </div>
            <h3>{outcomes[index]}</h3>
            <p>
              {
                [
                  t(
                    "The Base strategy paused with zero installment spend.",
                    "Base 策略暂停，当期扣款为零。",
                  ),
                  t(
                    "100 mUSDC returned to the hot buffer. Later DCA callbacks failed at the 500k ceiling.",
                    "100 mUSDC 退回热缓冲。后续定投回调受 500k 上限约束失败。",
                  ),
                  t(
                    "Owner nonce and watch references stayed constant. The budget-limit event still needs public verification.",
                    "Owner nonce 与监听引用保持不变，软跳过预算上限仍待公网验证。",
                  ),
                ][index]
              }
            </p>
            <div className="hops-grid">
              {r.hops.map((h, i) => (
                <a
                  className="hop-box"
                  key={h.txHash}
                  target="_blank"
                  rel="noreferrer"
                  href={explorerHref(h.url)}
                >
                  <span className="hop-step">
                    {
                      [
                        index === 0 ? "Unichain Sepolia" : "Base Sepolia",
                        "Reactive Lasna",
                        "Base Sepolia",
                      ][i]
                    }
                  </span>
                  <strong className="hop-title">
                    {
                      [
                        t("Source event", "源事件"),
                        t("Lasna dispatch", "Lasna 派发"),
                        t("Base receipt", "Base 回执"),
                      ][i]
                    }{" "}
                    ↗
                  </strong>
                  <span className="hop-detail">
                    #{h.block} · {h.txHash.slice(0, 6)}…{h.txHash.slice(-4)}
                  </span>
                </a>
              ))}
            </div>
            <p>
              {archive.settlement.transactionCount}{" "}
              {t("transactions", "笔交易")} ·{" "}
              {archive.settlement.reconciledWallets}/
              {archive.settlement.walletCount}{" "}
              {t("accounts reconciled to 0 wei", "账户核对至 0 wei")} ·{" "}
              {archive.settlement.claimedMUSDC} mUSDC {t("claimed", "领回")}
            </p>
          </div>
        </section>
        <section className="block" id={ids[2]}>
          <div className="container">
            <h2>{labels[2]}</h2>
            <div className="split-2">
              <article className="panel">
                <h3>V2.2 · Base</h3>
                <p>
                  {t(
                    "The wallet approves the exact deposit. The vault keeps accounts by strategy and only the owner can withdraw eligible balances.",
                    "钱包按本次入金额度授权。金库按策略记账，仅 owner 可领取符合条件的资产。",
                  )}
                </p>
              </article>
              <article className="panel">
                <h3>{t("V3 roadmap", "V3 路线图")}</h3>
                <p>
                  {t(
                    "Wallet-resident assets, Safe modules, four separate roles and automatic yield re-entry are future deployment goals.",
                    "钱包留币、Safe Module、四角色分离与收益自动重新入池均属后续部署路线图。",
                  )}
                </p>
              </article>
            </div>
          </div>
        </section>
        <section className="block" id={ids[3]}>
          <div className="container">
            <h2>
              {t("Risk checks for trading agents", "交易 Agent 的风控接口")}
            </h2>
            <p>
              guardian_scan_pool → guardian_compile_policy →
              guardian_prepare_transaction
            </p>
            <p>
              {t(
                "The stdio service inspects pool depth, checks rules and prepares unsigned calldata. The wallet retains signing authority.",
                "stdio 服务读取池深、校验规则、准备无签名载荷；签名权归钱包。",
              )}
            </p>
            <Link className="btn btn-primary" href="/prototype">
              {t("Inspect the strategy workflow", "查看策略工作流")} ↗
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
