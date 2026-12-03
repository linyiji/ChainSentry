"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { callApi } from "../../lib/api-client";
import type { HealthResult } from "../../lib/api-contracts";
import type { LandingEvidence } from "./evidence";

const repo = "https://github.com/linyiji/ChainSentry";
const doc = (path: string) => repo + "/blob/main/" + path;
type Translate = (en: string, zh: string) => string;

function Matrix({
  label,
  headers,
  rows,
}: {
  label: string;
  headers: string[];
  rows: string[][];
}) {
  return (
    <div className="cs-matrix" tabIndex={0} role="region" aria-label={label}>
      <table aria-label={label}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([title, ...cells]) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              {cells.map((cell, i) => (
                <td key={headers[i + 1]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReceiptLinks({
  hops,
  t,
}: {
  hops: LandingEvidence["drain"]["hops"];
  t: Translate;
}) {
  const labels = [
    t("Signal", "源事件"),
    t("Dispatch", "派发"),
    t("Protection", "保护回执"),
  ];
  return (
    <ol className="cs-hops">
      {hops.map((hop, i) => (
        <li key={hop.url}>
          <a href={hop.url}>
            <small>{labels[i]}</small>
            <b>{hop.chain} ↗</b>
            <span>#{hop.block}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

function RuntimeHealth({ t }: { t: Translate }) {
  const [health, setHealth] = useState<HealthResult>();
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    callApi("/api/health/onchain", undefined, request.signal)
      .then((result) => {
        if (!request.signal.aborted) {
          setHealth(result);
          setPhase("ready");
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setPhase("failed");
      });
    return () => request.abort();
  }, [attempt]);
  return (
    <div className="cs-health">
      <div>
        <b>{t("Publication status", "发布状态")}</b>
        <p role="status" aria-live="polite">
          {phase === "loading"
            ? t("Checking deployment…", "正在核验部署…")
            : phase === "failed"
              ? t("Current status unavailable", "暂时无法读取当前状态")
              : health?.releaseStatus +
                " · " +
                (health?.signingAllowed
                  ? t("Wallet signing available", "钱包签名已开放")
                  : t(
                      "Wallet signing awaits finalized verification",
                      "公网签名待完整终局验证",
                    ))}
        </p>
      </div>
      <button
        disabled={phase === "loading"}
        onClick={() => {
          setPhase("loading");
          refresh((n) => n + 1);
        }}
      >
        {t("Refresh", "刷新")} ↻
      </button>
    </div>
  );
}

function ProductComparison({ t }: { t: Translate }) {
  return (
    <Matrix
      label={t("Strategy tool comparison", "策略工具对比")}
      headers={[
        t("Decision", "使用环节"),
        "ChainSentry",
        t("Scheduled DEX order", "普通 DEX 定投"),
        t("Hosted trading bot", "托管交易 Bot"),
        t("Slippage limit / alert", "滑点 / 人工告警"),
      ]}
      rows={[
        [
          t("Before funding", "入金前"),
          t("Inspect depth and rehearse six shocks", "体检池深，预演六类冲击"),
          t("Set pair, size and interval", "配置交易对、金额和间隔"),
          t("Inspect the provider’s risk rules", "核对服务商的风控规则"),
          t("Estimate tolerance per trade", "逐笔估算滑点容忍度"),
        ],
        [
          t("Idle capital", "闲置本金"),
          t(
            "Keep a cash buffer and opt into ERC-4626 yield",
            "保留热缓冲，可选 ERC-4626 生息",
          ),
          t("Reserve input for future orders", "预留未来订单本金"),
          t("Depends on the venue and mandate", "取决于平台及授权"),
          t("Move funds between pools manually", "自行调拨和赎回"),
        ],
        [
          t("Proportional LP exit", "等比撤池"),
          t(
            "Compare reserves to the strategy’s baseline",
            "将双边储备与策略基准比较",
          ),
          t(
            "Order stays due unless a depth rule intervenes",
            "需额外池深规则拦截到期单",
          ),
          t("Needs a reserve watcher", "需配置储备监控"),
          t(
            "Minimum output can still pass in a shallower pool",
            "池深下降时仍可能满足最低输出",
          ),
        ],
        [
          t("Transient or lasting stress", "短时或持续冲击"),
          t("Skip one tick, recall yield or pause", "单期跳过、撤回生息或暂停"),
          t(
            "Fill, retry or fail per order terms",
            "按订单条件成交、重试或失败",
          ),
          t("Operator implements recovery", "运营方配置恢复逻辑"),
          t("User interprets the alert and intervenes", "收到告警后手工处理"),
        ],
        [
          t("Control and records", "权限与对账"),
          t(
            "Owner withdrawals and receipt-level reconciliation",
            "所有者提款，逐回执对账",
          ),
          t("Check approvals and individual fills", "核对授权与各笔成交"),
          t(
            "Review API keys, custody and exports",
            "核查 API 密钥、托管与导出",
          ),
          t(
            "Wallet signs each trade and reconciles swaps",
            "钱包签名并自行归集流水",
          ),
        ],
      ]}
    />
  );
}

function Engine({ t }: { t: Translate }) {
  return (
    <>
      <div className="cs-path" id="architecture">
        {[
          [
            t("External pools", "外部资金池"),
            t(
              "Emit reserve, swap or utilization events.",
              "发出储备、成交或利用率日志。",
            ),
          ],
          [
            "Reactive Lasna",
            t(
              "Evaluate each mandate on a pool event or Cron tick.",
              "收到市场事件或 Cron 后按策略单独判断。",
            ),
          ],
          [
            t("Base vault", "Base 金库"),
            t(
              "Authenticate the request and authorize the swap or protective action.",
              "验证回调身份，在本地决定成交或保护动作。",
            ),
          ],
        ].map(([name, body]) => (
          <article key={name}>
            <h3>{name}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
      <p className="cs-sub" id="custody">
        {t(
          "Funds stay on Base. Idle principal can enter an approved Base yield vault. Only signals and action requests cross chains.",
          "资金始终位于 Base，闲置本金可进入获准的 Base 生息池。跨链传递的是信号与保护请求。",
        )}
      </p>
      <div className="cs-notes">
        {[
          [
            t("Subscribe at the source", "直接订阅源池"),
            t(
              "Read existing Sync, Swap and compatible utilization events. Integrating a pool with these events requires no change to its contracts.",
              "订阅已有 Sync、Swap 和兼容的利用率事件。源池已发出对应事件即可接入。",
            ),
          ],
          [
            t("Two clocks, one policy", "周期执行与突发风控"),
            t(
              "Cron schedules installments. Market events can interrupt between installments. Once armed, the contracts run with the browser closed.",
              "Cron 触发分期，突发市场事件可在两期之间触发保护。监听确认后可关闭浏览器。",
            ),
          ],
          [
            t("Shared pool, separate thresholds", "同池监听，独立阈值"),
            t(
              "A local 22% drain paused the 15% policy while the 35% policy filled. Retiring the last rule removes the matching six-field dynamic filter and its future trigger costs; Control stays subscribed.",
              "本地撤池 22% 时，15% 策略暂停，35% 策略成交。最后一条规则退出后按六参数撤销对应动态监听，停止其后续触发计费，并保留 Control。",
            ),
          ],
          [
            t("Final authority on Base", "Base 保留最终执行权"),
            t(
              "Check strategy ID, version, cycle, deadline and local depth before spending. The callback cannot change the recipient. Local V3 also verifies four roles and Permit2 funding on Base, with separate Lasna confirmation.",
              "扣款前核对策略 ID、版本、周期、截止时间及本地池深。回调无权修改收款人。本地 V3 已验证四角色及 Base 侧 Permit2 原子入金，Lasna 另行确认。",
            ),
          ],
        ].map(([head, body]) => (
          <article key={head}>
            <h3>{head}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
      <Matrix
        label={t("Automation architecture comparison", "自动化架构对比")}
        headers={[
          t("Integration", "接入职责"),
          "Reactive Network",
          "CCIP / LayerZero",
          t("Oracle / Keeper", "预言机 / Keeper"),
          t("Polling service", "轮询服务"),
        ]}
        rows={[
          [
            t("Input", "输入"),
            t("Subscribe to existing pool logs", "订阅已有池日志"),
            t("An app or adapter sends a message", "应用或适配器发消息"),
            t(
              "Configured feed, log or upkeep condition",
              "配置喂价、日志或执行条件",
            ),
            t("Worker queries RPC", "进程读取 RPC"),
          ],
          [
            t("Scheduling", "调度"),
            t("Events and native Cron", "事件与原生 Cron"),
            t("App supplies triggers", "应用提供触发器"),
            t("Time or condition triggers", "时间或条件触发"),
            t("Operator chooses poll interval", "运营方选择轮询间隔"),
          ],
          [
            t("Filtering", "分流"),
            t("Per-policy thresholds on Lasna", "Lasna 逐策略比较阈值"),
            t("Application filters messages", "应用筛选消息"),
            t(
              "Implement checks and cross-chain delivery",
              "自行实现检查与跨链投递",
            ),
            t("Worker evaluates each policy", "进程逐条计算"),
          ],
          [
            t("Evidence", "核验"),
            t("Source log, dispatch, Base receipt", "源事件、派发、Base 回执"),
            t("Message and delivery receipts", "消息与投递记录"),
            t("Feed or upkeep transactions", "更新或执行交易"),
            t("Worker logs and submitted transactions", "服务日志与已提交交易"),
          ],
        ]}
      />
      <p className="cs-footnote">
        {t("Integration references", "接入文档")} ·{" "}
        <a href="https://dev.reactive.network/reactive-contracts">Reactive</a> ·{" "}
        <a href="https://docs.chain.link/ccip/concepts/architecture">CCIP</a> ·{" "}
        <a href="https://docs.layerzero.network/v2/concepts/layerzero-protocol-architecture">
          LayerZero
        </a>{" "}
        ·{" "}
        <a href="https://docs.chain.link/data-streams/architecture">
          Automation
        </a>
      </p>
    </>
  );
}

function Scenarios({ e, t }: { e: LandingEvidence; t: Translate }) {
  const { drain: a, recall: b, recovery: c } = e;
  const scenarios = [
    {
      title: t("A liquidity exit across chains", "外部主池等比撤池"),
      value: "−" + a.drop + "%",
      detail: t(
        `Unichain reserves fell with little change in spot price. Lasna dispatched a hard stop. Base paused the strategy in ${a.seconds} s and debited ${a.spent} mUSDC.`,
        `Unichain 等比撤储，现货价几乎不变。Lasna 派发硬熔断，Base 在 ${a.seconds} 秒区块时间差内暂停，扣款 ${a.spent} mUSDC。`,
      ),
      hops: a.hops,
    },
    {
      title: t("A crowded yield pool", "生息池利用率激增"),
      value: b.utilization + "%",
      detail: t(
        `At this utilization, ${b.amount} mUSDC returned to the Base buffer in ${b.seconds} s. The strategy stayed active. Later scheduled purchases at cycles ${b.failures.map((x) => x.cycle).join(" / ")} failed.`,
        `利用率达到阈值，${b.amount} mUSDC 在 ${b.seconds} 秒内净赎回热桶，策略保持运行。后续第 ${b.failures.map((x) => x.cycle).join("、")} 期定投回调失败。`,
      ),
      hops: b.hops,
    },
    {
      title: t("A transient market alert", "短时波动后自愈"),
      value: c.seconds + " s",
      detail: t(
        `Base rechecked the pool and cleared the alert. Cycle ${c.cycle} was then skipped. Owner nonce ${c.nonce}, rule references ${c.refs}. The later skip-budget limit remains unconfirmed.`,
        `Base 复核后解除误报，随后第 ${c.cycle} 期自动跳过。所有者 nonce ${c.nonce}，监听引用 ${c.refs}。后续软跳过预算上限仍待公网核验。`,
      ),
      hops: c.hops,
    },
  ];
  return (
    <>
      <div className="cs-cases" id="circuits">
        {scenarios.map((s, i) => (
          <article key={s.hops[0].url}>
            <div className="cs-case-stat">{s.value}</div>
            <h3>{s.title}</h3>
            <p>{s.detail}</p>
            <ReceiptLinks hops={s.hops} t={t} />
            {i === 1 && (
              <a className="cs-fine-link" href={b.failures[0].url}>
                {t("Later callback failure", "后续失败回执")} ↗
              </a>
            )}
            {i === 2 && (
              <a className="cs-fine-link" href={c.skipUrl}>
                {t("Skipped installment", "跳过该期的回执")} ↗
              </a>
            )}
          </article>
        ))}
        <article>
          <div className="cs-case-stat">−25%</div>
          <h3>
            {t("Protection during a relay gap", "跨链未送达时的本地兜底")}
          </h3>
          <p>
            {t(
              "The reserve drain was never forwarded. When a later execution callback arrived, Base checked local reserves and refused the order. Principal spent and new protocol fees were both zero.",
              "撤池日志未被转发。后来一笔执行回调到达时，Base 本地储备复核拦截订单，本期本金支出和新增协议费均为零。",
            )}
          </p>
          <div className="cs-inline-links">
            {e.fallback.map((h, i) => (
              <a key={h.url} href={h.url}>
                {i === 0 ? t("Drain", "撤池") : t("Base refusal", "Base 拦截")}{" "}
                #{h.block} ↗
              </a>
            ))}
            <a href={doc("evidence/runs/run-003-full-mvp/README.md")}>
              {t("Relay trace", "未转发追踪")} ↗
            </a>
          </div>
        </article>
      </div>
      <div className="cs-close">
        <strong>{e.transactions} tx</strong>
        <p>
          {t(
            `${e.wallets} accounts reconciled across three chains. Maximum unexplained difference: ${e.maxResidualWei} wei. ${e.settledPayers}/${e.payers} payers closed with zero debt; ${e.cleared}/${e.filters} dynamic filters cleared.`,
            `三链 ${e.wallets} 个账户对账，最大未解释差额 ${e.maxResidualWei} wei。${e.settledPayers}/${e.payers} 付款方终态欠款为零，${e.cleared}/${e.filters} 项动态监听清零。`,
          )}
        </p>
        <a href={doc("evidence/run-004/cost-ledger.json")}>
          {t("Open ledger", "查看账本")} ↗
        </a>
      </div>
      <p className="cs-footnote">
        {t(
          `These archived Run 004 samples used controlled pools on Unichain Sepolia and Base Sepolia with Reactive Lasna. Seconds compare source and destination block timestamps. Run 004 passed ${e.complete}/${e.attempted} full rounds.`,
          `以上为 Run 004 归档样本，使用 Unichain Sepolia 与 Base Sepolia 的受控池，经 Reactive Lasna 派发。耗时取源链与目的链区块时间差。Run 004 整轮通过 ${e.complete}/${e.attempted}。`,
        )}{" "}
        <a href={doc("docs/run-004/BENCHMARK.md")}>
          {t("Run 004 benchmark", "Run 004 基准报告")} ↗
        </a>
        {e.finalized004b && <>{" "}
          <a href={doc("docs/run-004b/BENCHMARK.md")}>
            {t(
              `Run 004B · ${e.finalized004b.completed}/${e.finalized004b.attempted} finalized public rounds`,
              `Run 004B · ${e.finalized004b.completed}/${e.finalized004b.attempted} 轮公网终局回执`,
            )} ↗
          </a>
        </>}
      </p>
      <RuntimeHealth t={t} />
    </>
  );
}

export function Landing({ evidence: e }: { evidence: LandingEvidence }) {
  const [en, setEnglish] = useState(true);
  const t: Translate = (english, chinese) => (en ? english : chinese);
  const a = e.drain;
  const launch = t("Launch Workstation", "进入策略工作台");
  const steps = [
    [
      t("Inspect and allocate", "体检与编排"),
      t(
        "Check pool depth and order impact. Schedule DCA buys or treasury sells, then split idle funds between upcoming installments and an optional ERC-4626 yield vault.",
        "检查池深和单笔价格冲击，配置分批买入或国库减持。给近期订单预留热缓冲，剩余本金可选 ERC-4626 生息。",
      ),
    ],
    [
      t("Stress-test the rules", "投前压力推演"),
      t(
        "Run six market shocks before funding. Inspect the skipped order, recalled balance or pause each threshold would produce.",
        "入金前演练六类冲击，观察各阈值会跳过哪一期、撤回多少资金或何时暂停。",
      ),
    ],
    [
      t("Approve and publish", "授权并发布"),
      t(
        "Start with a draft from the workstation or an MCP agent. Review the exact allowance in your wallet, create on Base, bind sources and wait for Lasna confirmation. Public signing follows the release gate.",
        "从工作台或 MCP 草案开始，钱包审核精确授权，在 Base 建仓、绑定观察源并等待 Lasna 确认。公网签名按发布门禁开放。",
      ),
    ],
    [
      t("Monitor and reconcile", "自动处置与对账"),
      t(
        "Let guarded installments execute around the clock. Trace a skip, yield recall or hard stop to the receipts, then reconcile each asset and service fee.",
        "监听生效后按期自动执行。逐笔追踪软跳过、生息撤回或硬暂停，并按资产与服务费核对账单。",
      ),
    ],
  ];
  return (
    <div className="cs-landing" lang={en ? "en" : "zh-CN"} id="top">
      <header className="cs-nav">
        <div className="cs-wrap cs-nav-inner">
          <a className="cs-brand" href="#top">
            <span aria-hidden="true">◈</span>ChainSentry
          </a>
          <nav aria-label={t("Main navigation", "主导航")}>
            {[
              ["workstation", t("Workstation", "工作台")],
              ["comparison", t("Compare", "工具对比")],
              ["engine", t("Engine", "引擎")],
              ["scenarios", t("Receipts", "链上回执")],
              ["agents", "MCP"],
            ].map(([id, label]) => (
              <a href={"#" + id} key={id}>
                {label}
              </a>
            ))}
          </nav>
          <div className="cs-language">
            <button aria-pressed={en} onClick={() => setEnglish(true)}>
              EN
            </button>
            <button
              lang="zh-CN"
              aria-pressed={!en}
              onClick={() => setEnglish(false)}
            >
              中文
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className="cs-hero">
          <div className="cs-wrap">
            <div className="cs-hero-grid">
              <div className="cs-hero-copy">
                <p className="cs-kicker">
                  {t(
                    "Non-custodial strategy workstation",
                    "非托管链上策略工作台",
                  )}
                </p>
                <h1>
                  {t("Automate your", "自动执行你的")}
                  <br />
                  <em>{t("DeFi strategy.", "DeFi 策略。")}</em>
                </h1>
                <p className="cs-lead">
                  {t(
                    "Schedule buys and treasury sales on Base. Test your liquidity guardrails before funding, and let the vault protect the next trade when market conditions change.",
                    "在 Base 编排分批买入与国库减持。入金前先推演流动性风险，市场变化时，金库会按你设定的规则保护下一笔交易。",
                  )}
                </p>
                <div className="cs-actions">
                  <Link className="cs-button cs-primary" href="/terminal">
                    {launch} →
                  </Link>
                  <a className="cs-button" href="#scenarios">
                    {t("Explore on-chain receipts", "查看链上实证")} ↓
                  </a>
                </div>
              </div>
              <aside
                className="cs-monitor"
                aria-label={t(
                  "Recorded strategy protection",
                  "已记录的策略保护",
                )}
              >
                <div className="cs-monitor-head">
                  <span className="cs-led" />
                  {t("Strategy monitor", "策略监控")}
                  <span className="cs-record">
                    {t("Testnet replay", "测试网回放")}
                  </span>
                </div>
                <div className="cs-monitor-body">
                  <div className="cs-line">
                    <h2>
                      {t("Scheduled buy", "分批买入")} <small>#{a.id}</small>
                    </h2>
                    <span>Base Sepolia</span>
                  </div>
                  <p className="cs-chart-label">
                    {t("Unichain pool reserves", "Unichain 池储备")} · −{a.drop}%
                  </p>
                  <div
                    className="cs-chart"
                    role="img"
                    aria-label={t(
                      `Pool reserves fell from 100% to ${100 - a.drop}% of baseline`,
                      `池储备从基准的 100% 降至 ${100 - a.drop}%`,
                    )}
                  >
                    {[100, 100 - a.drop].map((v, i) => (
                      <div className="cs-column" key={i}>
                        <span>
                          {i === 0
                            ? t("Before drain", "撤池前")
                            : t("After drain", "撤池后")}
                        </span>
                        <div className="cs-bar-area">
                          <i style={{ height: v + "%" }} />
                          <b>{v}%</b>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cs-decision">
                    <span className="cs-stop" aria-hidden="true">
                      Ⅱ
                    </span>
                    <div>
                      <b>{t("Next installment paused", "下一期自动暂停")}</b>
                      <p>
                        {t(
                          `${a.before} → ${a.after} mUSDC in the vault buffer`,
                          `金库热缓冲 ${a.before} → ${a.after} mUSDC`,
                        )}
                      </p>
                    </div>
                  </div>
                  <ReceiptLinks hops={a.hops} t={t} />
                  <p className="cs-claim">
                    {t("Settlement", "结算")} ·{" "}
                    {t("Principal claimed by owner", "本金已由所有者领回")}
                  </p>
                </div>
              </aside>
            </div>
            <div className="cs-metrics">
              {[
                [
                  a.seconds + " s",
                  t(
                    "Drain to pause · block timestamps",
                    "撤池至暂停 · 区块时间差",
                  ),
                ],
                [
                  t("3 tiers", "3 级"),
                  t("Skip · recall · pause", "跳过 · 撤回 · 暂停"),
                ],
                [
                  e.transactions + " tx",
                  t(
                    `${e.maxResidualWei} wei reconciliation difference`,
                    `对账差额 ${e.maxResidualWei} wei`,
                  ),
                ],
                ["225+", t("Local regression checks", "本地回归用例")],
              ].map(([value, label]) => (
                <div key={value}>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section id="workstation">
          <div className="cs-wrap">
            <h2>
              {t(
                "From a trading plan to a guarded order",
                "从交易计划到受保护的订单",
              )}
            </h2>
            <div className="cs-workflow">
              {steps.map(([name, desc], i) => (
                <article key={name}>
                  <span className="cs-step">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3>{name}</h3>
                  <p>{desc}</p>
                </article>
              ))}
            </div>
            <p className="cs-sub">
              {t("Seven workspaces", "七个工作区")} <span> / </span>
              {t(
                "Vault overview · Strategies · Builder · Pool library · Sentinel · Stress lab · Ledger",
                "金库总览 · 策略管理 · 创建策略 · 观察池库 · 跨链哨兵 · 压力演练 · 资金账单",
              )}
            </p>
          </div>
        </section>
        <section id="comparison">
          <div className="cs-wrap">
            <h2>
              {t(
                "Which guardrails come with your order?",
                "你的订单自带哪些保护？",
              )}
            </h2>
            <p className="cs-intro">
              {t(
                "A scheduled order sets the trading time. Five other decisions determine how the next installment handles risk. Individual tools and providers vary.",
                "定投计划决定交易时间。下一笔如何应对风险，还取决于下面五项设置。不同工具的具体能力以配置为准。",
              )}
            </p>
            <ProductComparison t={t} />
          </div>
        </section>
        <section id="engine">
          <div className="cs-wrap" id="why-reactive">
            <h2>
              {t("Powered by Reactive Network", "由 Reactive Network 驱动")}
            </h2>
            <Engine t={t} />
          </div>
        </section>
        <section id="scenarios">
          <div className="cs-wrap" id="verification">
            <h2>
              {t(
                "What happened to the next installment?",
                "风险发生后，下一期定投怎样了？",
              )}
            </h2>
            <p className="cs-intro">
              {t(
                "Follow four recorded testnet cases from market conditions to the vault’s decision.",
                "从四个测试网案例追踪市场变化、保护指令与金库决定。",
              )}
            </p>
            <Scenarios e={e} t={t} />
          </div>
        </section>
        <section id="agents">
          <div className="cs-wrap" id="mcp">
            <h2>
              {t(
                "Bring your wallet or your trading agent",
                "从钱包或交易 Agent 接入",
              )}
            </h2>
            <p className="cs-intro">
              {t(
                "Use the workstation directly, or connect an MCP client over stdio. The agent prepares unsigned calldata. The owner reviews the terms and signs when publication is available.",
                "可以直接使用工作台，也可以通过 stdio 接入 MCP 客户端。Agent 生成未签名的调用数据，由所有者核对条款，在发布开放时签名。",
              )}
            </p>
            <ol className="cs-agent-flow">
              {[
                "guardian_scan_pool",
                "guardian_compile_policy",
                "guardian_prepare_transaction",
                t("Owner wallet approval", "所有者钱包授权"),
              ].map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
            <div className="cs-actions">
              <Link className="cs-button cs-primary" href="/terminal">
                {launch} →
              </Link>
              <a className="cs-button" href={doc("mcp-server/README.md")}>
                {t("Connect MCP", "配置 MCP")} ↗
              </a>
            </div>
          </div>
        </section>
      </main>
      <footer>
        <div className="cs-wrap">
          <b>ChainSentry</b>
          <a href="/archive">{t("Historical archive", "历史归档")}</a>
          <a href={repo}>GitHub ↗</a>
          <a href={doc("LICENSE")}>MIT ↗</a>
          <a href="#top">{t("Back to top", "回到顶部")} ↑</a>
        </div>
      </footer>
    </div>
  );
}
