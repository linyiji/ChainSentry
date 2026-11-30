import { explorerHref } from "./explorer";
import { Localized, useCopy } from "./locale";
import { historicalOrder } from "./historical-order";
import { readableAmount } from "./trade-context";
import { formatUnits } from "viem";
import run004 from "../../frozen/evidence/run-004/summary.json";
const rounds = run004.rounds;
const scenes: Record<
  string,
  { name: string; outcome: string; steps: string[] }
> = {
  A: {
    name: "跨链流动性硬熔断",
    outcome: "风险暂停",
    steps: ["受控池储备下降", "哨兵派发暂停请求", "金库暂停本期执行"],
  },
  B: {
    name: "生息池防挤兑撤回",
    outcome: "撤回热桶",
    steps: [
      "生息池利用率达到 92%",
      "Guardian 派发撤回请求",
      "资金回到热桶，策略保持运行",
    ],
  },
  C: {
    name: "瞬时冲击自愈",
    outcome: "本地复核",
    steps: [
      "本地池出现瞬时冲击",
      "哨兵请求 Base 复核",
      "本地风险解除，保留监听",
    ],
  },
};
const fmt = (raw?: string) => (raw == null ? "—" : formatUnits(BigInt(raw), 6));
const number = (raw: string | undefined) =>
  raw == null ? "—" : Number(raw).toFixed(2);
const principal = (r: (typeof rounds)[number]) =>
  r.hotBeforeRaw == null
    ? undefined
    : formatUnits(BigInt(r.hotBeforeRaw) + BigInt(r.netRedeemedRaw ?? 0), 6);
const short = (value: string) => value.slice(0, 7) + "…" + value.slice(-5);
const hopLabels = ["源链事件", "Lasna 派发", "Base 回执"];
export function Live({
  view,
  idx,
  choose,
  open,
  navigate,
  comparison,
}: {
  comparison?: React.ReactNode;
  view: string;
  idx: number;
  choose: (i: number) => void;
  open: (overlay: "proof") => void;
  navigate: (view: string) => void;
}) {
  const t = useCopy();
  const scene = rounds[idx],
    spec = scenes[scene.branch],
    settled = run004.settlement,
    terminal = run004.terminal;
  const total = rounds.reduce((sum, r) => sum + Number(principal(r) ?? 0), 0),
    repaid = number(settled?.claimedMUSDC);
  const elapsed = t(
    scene.blockSeconds + " 秒",
    scene.blockSeconds === 1 ? "1 second" : scene.blockSeconds + " seconds",
  );
  function stage() {
    return (
      <section className="ws-panel ws-stage">
        <div className="ws-panel-head">
          <div>
            <small>策略 #{scene.strategyId} · 保护过程</small>
            <h2>{spec.name}</h2>
          </div>
          <span className="ws-time">{elapsed}</span>
        </div>
        <ol>
          {scene.hops.map((h, i) => (
            <li key={h.url}>
              <i>{i + 1}</i>
              <div>
                <small>
                  {
                    [
                      scene.branch === "A"
                        ? "Unichain Sepolia"
                        : "Base Sepolia",
                      "Reactive Lasna",
                      "Base Sepolia",
                    ][i]
                  }
                </small>
                <b>
                  {spec.steps[i]}
                  {scene.branch === "A" && i === 0
                    ? " " + Number(scene.reserveDropBps) / 100 + "%"
                    : ""}
                </b>
                <small>
                  #{h.block} · {short(h.txHash)}
                </small>
              </div>
              <a
                href={explorerHref(h.url)}
                target="_blank"
                rel="noreferrer"
                aria-label={hopLabels[i] + "浏览器"}
              >
                ↗
              </a>
            </li>
          ))}
        </ol>
        <div className="ws-outcome">
          <small>
            {scene.branch === "A"
              ? "本轮定投扣款"
              : scene.branch === "B"
                ? "净赎回至热桶"
                : "用户钱包操作"}
          </small>
          <strong>
            {scene.branch === "A"
              ? fmt(scene.spentDeltaRaw) + " mUSDC"
              : scene.branch === "B"
                ? fmt(scene.netRedeemedRaw) + " mUSDC"
                : scene.nonce?.join(" → ") + " nonce"}
          </strong>
        </div>
        {!!scene.failedTickets?.length && (
          <p className="ws-note">
            第 {scene.failedTickets.map((x) => x.cycle).join(" / ")}{" "}
            期回调失败，{scene.branch === "B" ? "后续成交" : "软跳过预算上限"}
            待复测。
          </p>
        )}
      </section>
    );
  }
  function strategyList() {
    return (
      <section className="ws-panel ws-list">
        <div className="ws-panel-head">
          <div>
            <small>Base Sepolia</small>
            <h2>策略清单</h2>
          </div>
          <span className="ws-count">{rounds.length} 条</span>
        </div>
        <div className="ws-list-head">
          <span>策略 / 本金</span>
          <span>保护结果</span>
        </div>
        {rounds.map((r, i) => (
          <button
            className="ws-position"
            key={r.label}
            aria-pressed={idx === i}
            onClick={() => choose(i)}
          >
            <span className="ws-id">0{r.strategyId}</span>
            <span>
              <b>{scenes[r.branch].name}</b>
              <small>{number(principal(r))} mUSDC</small>
            </span>
            <em className={r.complete ? "mint" : "amber"}>
              {scenes[r.branch].outcome}
            </em>
            <i>›</i>
          </button>
        ))}
        <button className="ws-text" onClick={() => open("proof")}>
          查看选中策略的链上凭证 ↗
        </button>
      </section>
    );
  }
  function runOverview() {
    return (
      <>
        {view === "overview" && (
          <section className="ws-capital">
            <div>
              <small>本轮已领回本金</small>
              <div className="ws-amount">
                {repaid}
                <em>mUSDC</em>
              </div>
              <span className="ws-caption">
                <i />
                资金已结算 · 本轮投入 {number(String(total))} mUSDC
              </span>
            </div>
            <div className="ws-allocation">
              <div>
                <b>策略本金分布</b>
                <small>单位 mUSDC</small>
              </div>
              <div className="ws-bars">
                {rounds.map((r, i) => (
                  <button
                    key={r.label}
                    style={{ flex: Number(principal(r)) }}
                    aria-label={"选择策略 " + r.strategyId}
                    onClick={() => choose(i)}
                  />
                ))}
              </div>
              <div className="ws-allocation-labels">
                {rounds.map((r) => (
                  <span key={r.label}>
                    #{r.strategyId}{" "}
                    <b>
                      {fmt(
                        String(
                          BigInt(r.hotBeforeRaw ?? "0") +
                            BigInt(r.netRedeemedRaw ?? "0"),
                        ),
                      )}
                    </b>
                    <small>
                      热桶 {fmt(r.hotBeforeRaw)} · 赎回{" "}
                      {fmt(r.netRedeemedRaw ?? "0")}
                    </small>
                  </span>
                ))}
              </div>
            </div>
          </section>
        )}
        {comparison}
        <div className="ws-split">
          {strategyList()}
          {stage()}
        </div>
        <section className="ws-audit-strip">
          <span className="ws-indicator" />
          收尾对账 <b>{settled?.transactionCount} 笔交易</b>
          <span>
            {settled?.reconciledWallets}/{settled?.walletCount} 账户差额为 0 wei
          </span>
          <button onClick={() => navigate("ledger")}>查看账单 →</button>
        </section>
      </>
    );
  }
  if (view === "strategies")
    return (
      <Localized>
        {
          <>
            {strategyList()}
            <section className="ws-panel">
              <div className="ws-panel-head">
                <div>
                  <small>策略 #{scene.strategyId} · 资金生命周期</small>
                  <h2>{spec.name}</h2>
                </div>
                <button onClick={() => open("proof")}>核验回执 ↗</button>
              </div>
              <p>
                mUSDC → mWETH ·{" "}
                {(scene.branch === "A"
                  ? "Unichain Sepolia"
                  : scene.branch === "B"
                    ? "Base 生息池"
                    : "Base 本地池") + " → Lasna → Base Sepolia"}
              </p>
              <div className="ws-lifecycle">
                {[
                  ["建仓本金", number(principal(scene)) + " mUSDC"],
                  ["保护前热桶", fmt(scene.hotBeforeRaw) + " mUSDC"],
                  ["保护后热桶", fmt(scene.hotAfterRaw) + " mUSDC"],
                  ["保护窗口终态", scene.state ?? "待核验"],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
              <p>
                {scene.complete
                  ? "本次保护完整通过。"
                  : "已取得保护动作回执，后续周期仍有失败记录。"}{" "}
                收尾领取与协议费用可在资金账单核对。
              </p>
            </section>
            {stage()}
          </>
        }
      </Localized>
    );
  if (view === "sentinel")
    return (
      <Localized>
        {
          <>
            <section className="ws-panel">
              <div className="ws-panel-head">
                <div>
                  <small>跨链事件路由</small>
                  <h2>订阅与派发路径</h2>
                </div>
                <span className="ws-time">全程 {elapsed}</span>
              </div>
              <div className="ws-tabs">
                {rounds.map((r, i) => (
                  <button
                    key={r.label}
                    aria-pressed={idx === i}
                    onClick={() => choose(i)}
                  >
                    策略 #{r.strategyId}
                  </button>
                ))}
              </div>
              <div className="ws-topology">
                {scene.hops.map((h, i) => (
                  <a
                    key={h.url}
                    href={explorerHref(h.url)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <small>
                      {
                        [
                          scene.branch === "A"
                            ? "Unichain Sepolia"
                            : "Base Sepolia",
                          scene.branch === "B"
                            ? "Lasna · Primary Guardian"
                            : "Lasna · Sentinel shard",
                          "Base Sepolia · 金库",
                        ][i]
                      }
                    </small>
                    <b>{spec.steps[i]} ↗</b>
                    <small>#{h.block}</small>
                  </a>
                ))}
              </div>
              <p>
                {scene.refs
                  ? "本次观察窗口 refCount " + scene.refs.join(" → ")
                  : "本次路径没有逐策略 refCount 读数。"}{" "}
                三条策略按各自的观察窗口采证。
              </p>
            </section>
            <div className="ws-panel">
              <h2>监听与付款方终态</h2>
              <p>
                动态监听清零 {terminal?.clearedFilters}/
                {terminal?.dynamicFilters} ·{" "}
                {terminal?.controlActive
                  ? "永久 Control 保留"
                  : "Control 待核验"}
              </p>
              {terminal?.payers.map((p) => (
                <div className="ws-data-row" key={p.payer}>
                  <b>
                    {p.payer === run004.router
                      ? "Base Router"
                      : p.payer === run004.sentinel
                        ? "Lasna Sentinel"
                        : "Lasna Primary Guardian"}
                  </b>
                  <small>#{p.blockNumber}</small>
                  <span>debt {p.debt}</span>
                </div>
              ))}
            </div>
          </>
        }
      </Localized>
    );
  if (view === "ledger")
    return (
      <Localized>
        {
          <section className="ws-panel">
            <small>Run 004 · 结算窗口</small>
            <h2>资金对账</h2>
            <div className="ws-drill-bal">
              <span>
                交易 <b>{settled?.transactionCount} 笔</b>
              </span>
              <span>
                账户对账{" "}
                <b>
                  {settled?.reconciledWallets}/{settled?.walletCount}
                </b>
              </span>
              <span>
                本金领取 <b>{repaid} mUSDC</b>
              </span>
            </div>
            <div className="ws-data-row">
              <b>网络</b>
              <span>一次性部署费</span>
              <span>服务净扣款</span>
            </div>
            {settled?.chains.map((c) => (
              <div className="ws-data-row" key={c.chainId}>
                <b>
                  {c.chainId === 1301
                    ? "Unichain"
                    : c.chainId === 84532
                      ? "Base"
                      : "Lasna"}
                </b>
                <span>
                  {readableAmount(
                    Number(formatUnits(BigInt(c.deployFeeWei), 18)),
                    c.currency,
                  )}
                </span>
                <span>
                  {readableAmount(
                    Number(formatUnits(BigInt(c.netServiceWei), 18)),
                    c.currency,
                  )}
                </span>
              </div>
            ))}
            <details>
              <summary>技术明细 · 精确费用与观察窗口</summary>
              <pre>
                {JSON.stringify(
                  {
                    settlement: settled,
                    rounds: rounds.map((r) => ({
                      branch: r.branch,
                      blockSeconds: r.blockSeconds,
                      observerMs: r.observerMs,
                    })),
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          </section>
        }
      </Localized>
    );
  if (view === "proof")
    return (
      <Localized>
        {
          <section>
            <h3>
              策略 #{scene.strategyId} · {spec.name}
            </h3>
            <details>
              <summary>技术明细 · 原始建单与绑定参数</summary>
              <pre>{JSON.stringify(historicalOrder(idx).receipt, null, 2)}</pre>
            </details>
            {scene.hops.map((h, i) => (
              <p className="ws-proof" key={h.txHash}>
                <b>
                  {hopLabels[i]} · #{h.block} · log {h.logIndex ?? "未归档"}
                </b>
                <a href={explorerHref(h.url)} target="_blank" rel="noreferrer">
                  {h.txHash} ↗
                </a>
              </p>
            ))}
            {scene.failedTickets?.map((t) => (
              <p key={t.txHash}>
                <a href={explorerHref(t.url)} target="_blank" rel="noreferrer">
                  周期 {t.cycle} · CallbackFailure ↗
                </a>
              </p>
            ))}
          </section>
        }
      </Localized>
    );
  return <Localized>{runOverview()}</Localized>;
}
