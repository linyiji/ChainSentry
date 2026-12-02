"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import archive from "../../frozen/evidence/run-004/summary.json";
import { callApi } from "../../lib/api-client";
import type { HealthResult } from "../../lib/api-contracts";
import "./landing.css";

const repo = "https://github.com/linyiji/ChainSentry";
const doc = (path: string) => repo + "/blob/main/" + path;
const drain = archive.rounds.find((round) => round.branch === "A")!;
const chains = ["Unichain", "Lasna", "Base"];

export function Landing() {
  const [en, english] = useState(true),
    [health, setHealth] = useState<HealthResult>(),
    [failed, setFailed] = useState(false),
    [refresh, reload] = useState(0);
  const t = (a: string, b: string) => (en ? a : b);
  useEffect(() => {
    const control = new AbortController();
    async function read() {
      try {
        const result = await callApi(
          "/api/health/onchain",
          undefined,
          control.signal,
        );
        if (!control.signal.aborted) {
          setHealth(result);
          setFailed(false);
        }
      } catch {
        if (!control.signal.aborted) {
          setFailed(true);
          setHealth(undefined);
        }
      }
    }
    void read();
    return () => control.abort();
  }, [refresh]);
  const sections = [
    ["architecture", t("Architecture", "三链架构")],
    ["why-reactive", t("Why Reactive", "方案对比")],
    ["mcp", "MCP"],
    ["verification", t("Evidence", "验证记录")],
  ];
  const dimensions = [
    [
      t("Pool access", "源池接入"),
      t("Subscribe to existing Sync logs", "直接订阅既有 Sync 日志"),
      t("A sender or adapter initiates a message", "发送端或适配器发起消息"),
      t("Configure a feed or log trigger", "配置数据源或日志触发器"),
      t("Read pool state via RPC", "通过 RPC 读取池状态"),
    ],
    [
      t("Triggers", "触发机制"),
      t("Pool events and native Cron", "池事件与原生 Cron"),
      t("Application sends or requests data", "应用发送消息或请求数据"),
      t("Time, log or custom upkeep", "定时、日志或自定义检查"),
      t("Operator sets the interval", "运营方设定轮询周期"),
    ],
    [
      t("Per-strategy filtering", "逐策略过滤"),
      t("Evaluate on Lasna before a Base callback", "Lasna 判断后才派发回调"),
      t(
        "Application chooses which messages to send",
        "应用决定哪些消息值得发送",
      ),
      t(
        "Implement checks and add cross-chain delivery",
        "实现检查，再接入跨链投递",
      ),
      t("Evaluate each policy in the worker", "服务进程逐条计算"),
    ],
    [
      t("Audit trail", "可审计性"),
      t("Pool log, dispatch and Base receipt", "源日志、派发与 Base 回执"),
      t("Message and delivery receipts", "消息与投递回执"),
      t("Feed updates and upkeep transactions", "数据更新与执行交易"),
      t("Worker logs and submitted transactions", "服务日志与已提交交易"),
    ],
    [
      t("Authority", "资金权限"),
      t(
        "Scoped protective callbacks. Only the owner claims funds",
        "保护回调权限受限，本金仅由所有者领回",
      ),
      t(
        "Receiver enforces peer and action permissions",
        "接收端限定对端与操作权限",
      ),
      t("Vault scopes the executor's actions", "金库限定执行器权限"),
      t("Vault scopes the signing account", "金库限定签名账户权限"),
    ],
  ];
  const architecture = [
    [
      "Unichain Sepolia",
      "Sync",
      t("Observe the pool", "观察外部资金池"),
      t(
        "An existing pool emits reserve updates. Its contract stays untouched and users keep their principal on Base.",
        "现有流动池照常发出储备变化日志，源池无需改造。用户本金留在 Base。",
      ),
    ],
    [
      "Reactive Lasna",
      "react() + Cron",
      t("Evaluate each strategy", "逐策略判定风险"),
      t(
        "The shared Sentinel filters pool events by threshold. The Primary Guardian handles scheduled ticks and yield stress. Protocol accounts fund the callbacks.",
        "共享哨兵按阈值过滤池事件，主守护合约处理定时心跳与生息压力。协议账户承担回调费用。",
      ),
    ],
    [
      "Base Sepolia",
      "Callback Proxy",
      t("Guard the next trade", "保护下一笔交易"),
      t(
        "The router checks the callback sender and strategy version. The vault can pause a strategy or recall idle funds, and checks local depth before each swap.",
        "路由校验回调身份与策略版本。金库按规则暂停策略或撤回闲置资金，每次换仓前复核本地深度。",
      ),
    ],
  ];
  return (
    <div className="cs-landing" lang={en ? "en" : "zh-CN"} id="top">
      <header className="landing-nav">
        <div className="wrap nav-row">
          <a className="wordmark" href="#top">
            <i aria-hidden="true" />
            ChainSentry
          </a>
          <nav aria-label={t("Sections", "页面导航")}>
            {sections.map(([id, label]) => (
              <a key={id} href={"#" + id}>
                {label}
              </a>
            ))}
          </nav>
          <div className="language">
            <button aria-pressed={en} onClick={() => english(true)}>
              EN
            </button>
            <button aria-pressed={!en} onClick={() => english(false)}>
              中文
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="wrap">
            <div className="hero-grid">
              <div>
                <p className="native">
                  <i />
                  Built Natively on Reactive Network · Unichain × Lasna × Base
                </p>
                <h1>
                  {t(
                    "Reactive Cross-Chain Risk Guardrails for Autonomous DeFi Vaults",
                    "基于 Reactive Network 的原生跨链风控哨兵",
                  )}
                </h1>
                <p className="lead">
                  {t(
                    "ChainSentry watches existing liquidity pools through Reactive contracts. Pool events and Cron drive on-chain risk checks. When liquidity drains, a callback can pause the next trade while principal stays on Base.",
                    "Reactive 合约订阅既有资金池日志与 Cron 心跳，在链上判断撤池和挤兑风险。触发阈值后，回调可暂停下一笔交易，用户本金始终留在 Base。",
                  )}
                </p>
                <div className="actions">
                  <Link className="button primary" href="/prototype">
                    {t("Open workbench", "打开策略工作台")} ↗
                  </Link>
                  <a className="button" href="#why-reactive">
                    {t("Compare architectures", "查看架构对比")} ↓
                  </a>
                </div>
                <p className="links">
                  <a href={repo}>GitHub ↗</a>
                  <a href="#mcp">{t("MCP integration", "MCP 接入")} ↓</a>
                </p>
              </div>
              <aside className="trace">
                <div className="trace-head">
                  <b>{t("Reserve drain", "撤池保护")}</b>
                  <span>RUN 004 / A</span>
                </div>
                <div className="trace-plot">
                  <div className="reserve-ring">
                    <strong>−22%</strong>
                    <span>{t("reserves", "储备变化")}</span>
                  </div>
                  <div className="trace-result">
                    <small>Base Sepolia</small>
                    <b>PAUSED_RISK</b>
                    <span>
                      {t("Next installment stopped", "下一期定投已暂停")}
                    </span>
                  </div>
                </div>
                <ol className="receipts">
                  {drain.hops.map((hop, i) => (
                    <li key={hop.chainId}>
                      <a href={hop.url}>
                        <span>{chains[i]}</span>
                        <code>#{hop.block} ↗</code>
                      </a>
                    </li>
                  ))}
                </ol>
              </aside>
            </div>
            <div className="metrics">
              {[
                [
                  drain.blockSeconds + " s",
                  t(
                    "Source → Base block-time difference",
                    "源链与 Base 的区块时间戳差",
                  ),
                  doc("JUDGE.md"),
                ],
                [
                  "0 mUSDC",
                  t("Spent on the paused installment", "该次暂停的定投扣款"),
                  doc("evidence/run-004/benchmark-raw.json"),
                ],
                [
                  "155 tx",
                  t(
                    "Four accounts reconciled · 0 wei unexplained",
                    "四账户对账 · 未解释差额 0 wei",
                  ),
                  doc("evidence/run-004/cost-ledger.json"),
                ],
              ].map(([value, label, url]) => (
                <a key={value} href={url}>
                  <strong>{value}</strong>
                  <span>{label} ↗</span>
                </a>
              ))}
            </div>
          </div>
        </section>
        <section id="architecture">
          <div className="wrap">
            <h2>
              {t(
                "Three chains. One vault for user funds.",
                "三条链协同，本金存于 Base 金库",
              )}
            </h2>
            <div id="custody" className="path">
              {architecture.map(([name, fn, title, body]) => (
                <article key={name}>
                  <p className="chain-name">{name}</p>
                  <h3>{title}</h3>
                  <p>{body}</p>
                  <code>{fn}</code>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section id="why-reactive">
          <div className="wrap">
            <h2>
              {t("Why Reactive Network?", "为什么采用 Reactive Network？")}
            </h2>
            <p className="intro">
              {t(
                "One pool event can affect two strategies differently. Reactive keeps their thresholds on Lasna and requests a protective callback only for the strategy at risk.",
                "同一笔撤池可以影响两条策略。Lasna 保存各自阈值，在链上筛选后，只为触线策略请求保护回调。",
              )}
            </p>
            <div
              className="matrix"
              role="region"
              tabIndex={0}
              aria-label={t("Architecture comparison", "架构对比")}
            >
              <table>
                <thead>
                  <tr>
                    {[
                      t("Design choice", "设计维度"),
                      "Reactive Network",
                      "CCIP / LayerZero",
                      t("Oracle / Keeper", "预言机 / Keeper"),
                      t("Polling bot", "轮询 Bot"),
                    ].map((x) => (
                      <th scope="col" key={x}>
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dimensions.map(([label, ...cells]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      {cells.map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="source-note">
              {t(
                "Comparison of integration responsibilities. The timed sample above measures ChainSentry only.",
                "此表比较各方案的接入职责。上方时延数据仅来自 ChainSentry 受控样本。",
              )}{" "}
              <a href="https://dev.reactive.network/reactive-contracts">
                Reactive docs ↗
              </a>
            </p>
          </div>
        </section>
        <section id="mcp">
          <div className="wrap">
            <h2>
              {t(
                "From agent intent to wallet approval",
                "从 Agent 意图到钱包签名",
              )}
            </h2>
            <div className="tools">
              {[
                [
                  "guardian_scan_pool",
                  t(
                    "Read pool depth, reserves and risk.",
                    "读取池深、储备与风险。",
                  ),
                ],
                [
                  "guardian_compile_policy",
                  t(
                    "Compile the rules and verify the strategy fingerprint.",
                    "编译护栏规则，核验策略指纹。",
                  ),
                ],
                [
                  "guardian_prepare_transaction",
                  t(
                    "Prepare unsigned calldata for the owner's wallet.",
                    "生成未签名 calldata，交由所有者钱包确认。",
                  ),
                ],
              ].map(([name, desc]) => (
                <article key={name}>
                  <code>{name}</code>
                  <p>{desc}</p>
                </article>
              ))}
            </div>
            <a className="text-link" href={doc("mcp-server/README.md")}>
              {t("Connect an MCP client", "配置 MCP 客户端")} ↗
            </a>
          </div>
        </section>
        <section id="verification">
          <div className="wrap">
            <h2>{t("Verification & audit trail", "验证记录与审计轨迹")}</h2>
            <div id="circuits" className="timeline">
              {[
                [
                  "Run 003",
                  t("Archived testnet", "测试网归档"),
                  t(
                    "A sell shock paused the strategy. In a separate drain, the Base depth check stopped the next order.",
                    "砸盘触发暂停；另一例撤池中，Base 的深度复核拦住了下一笔订单。",
                  ),
                  doc("evidence/runs/run-003-full-mvp/README.md"),
                ],
                [
                  "Run 004",
                  t("Public testnet · 1/3", "公网测试网 · 1/3"),
                  t(
                    "Branch A completed. Branch B recalled 100 mUSDC. Later B/C cycles failed under the 500k callback ceiling.",
                    "A 分支完整通过，B 分支撤回 100 mUSDC。B/C 后续周期受 500k 回调额度限制。",
                  ),
                  doc("docs/run-004/BENCHMARK.md"),
                ],
                [
                  "Run 004B",
                  t("Local Anvil · 3/3", "本地 Anvil · 3/3"),
                  t(
                    "Three local rounds passed with 750k Primary and 500k Sentinel allowances. Public preflight exceeded its budget.",
                    "Primary 750k、Sentinel 500k 配置在本地三轮通过。公网预检超出预算。",
                  ),
                  doc("docs/run-004b/README.md"),
                ],
                [
                  "Run 005",
                  t("Local differential test", "本地双策略对照"),
                  t(
                    "One 22% drain triggered one callback. The 15% policy paused and the 35% policy filled. 147 contract and 78 frontend tests passed locally. Public verification is pending.",
                    "单次 22% 撤池触发一次回调。15% 策略暂停，35% 策略正常成交。本地通过 147 项合约和 78 项前端测试，公网待验证。",
                  ),
                  doc("contracts/test/v22/Sentinel.t.sol"),
                ],
              ].map(([run, label, body, url]) => (
                <article key={run}>
                  <a href={url}>{run} ↗</a>
                  <div>
                    <b>{label}</b>
                    <p>{body}</p>
                  </div>
                </article>
              ))}
            </div>
            <div className="release">
              <div>
                <small>{t("Current release gate", "当前发布门禁")}</small>
                <strong role="status">
                  {health
                    ? health.releaseStatus +
                      " · " +
                      (health.signingAllowed
                        ? t("Signing available", "签名开放")
                        : t("Signing locked", "签名锁定"))
                    : failed
                      ? t("Health service unavailable", "健康服务暂不可用")
                      : t("Checking health…", "正在读取健康状态…")}
                </strong>
              </div>
              <button onClick={() => reload((n) => n + 1)}>
                {t("Refresh", "刷新状态")} ↻
              </button>
            </div>
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <b>ChainSentry</b>
          <a href={doc("LICENSE")}>MIT License ↗</a>
          <a href="#top">{t("Back to top", "返回顶部")} ↑</a>
        </div>
      </footer>
    </div>
  );
}
