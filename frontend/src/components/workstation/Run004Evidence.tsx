import { formatUnits } from "viem";
import { networks } from "../../lib/network";
import { run004, type RunEvidence } from "../../lib/run004-evidence";
import { DEPLOYED_CONTRACTS as deployed } from "../../lib/workstation-deployment";

const hopLabels = ["源事件", "Lasna 派发", "Base 回执"];
const scenarios: Record<string, string> = { A: "跨链撤池", B: "收益池撤回", C: "短暂风险恢复" };
const stateLabel: Record<string, string> = { ACTIVE: "运行中", PAUSED_RISK: "风险暂停" };
const money = (raw: string) => formatUnits(BigInt(raw), 6).replace(/^(\d+)$/, "$1.00");

function RoundStory({ round }: { round: RunEvidence["rounds"][number] }) {
  const cleared = round.events?.some(e => e.name === "LocalRiskCleared");
  const skipped = round.events?.find(e => e.name === "ExternalTickSkipped" && e.cycle != null);
  return <>
    {round.reserveDropBps != null && <h3>外链池储备下降 {formatUnits(BigInt(round.reserveDropBps), 2)}%{round.state === "PAUSED_RISK" && "，定投已暂停"}</h3>}
    {round.netRedeemedRaw != null && <h3>{money(round.netRedeemedRaw)} mUSDC 已撤回热缓冲</h3>}
    {cleared && <h3>Base 复核后解除风险告警</h3>}
    {round.beforeState && round.state && <p>策略状态　{stateLabel[round.beforeState]} → {stateLabel[round.state]}</p>}
    {round.hotBeforeRaw != null && round.hotAfterRaw != null && <p>热缓冲余额　<b>{money(round.hotBeforeRaw)} → {money(round.hotAfterRaw)} mUSDC</b></p>}
    {round.spentDeltaRaw != null && <p>观察期内扣款 {formatUnits(BigInt(round.spentDeltaRaw), 6)} mUSDC</p>}
    {skipped && <p>第 {skipped.cycle} 周期跳过定投。</p>}
    {round.nonce?.[0] != null && round.nonce[0] === round.nonce[1] && Number(round.refs?.[0]) > 0 && round.refs?.[0] === round.refs?.[1] && <p>观察期内，策略所有者无需发交易或重绑监听。</p>}
    {round.sameVersionFillObserved === false && <p>公网未观察到同版本后续 DCA 成交。</p>}
    {round.softSkipBudgetReached === false && <p>软跳过次数达到上限后的行为仍待公网验证。</p>}
    {round.blockSeconds != null && <p>源事件与 Base 回执的区块时间差　<b>{round.blockSeconds} 秒</b></p>}
  </>;
}

function Run004Rounds({ evidence }: { evidence: RunEvidence }) {
  return <>
    <div className="proof-cards">{evidence.rounds.map(round => (
      <article key={round.label} className="proof-card">
        <header><strong>{round.branch} · {scenarios[round.branch]}</strong><small>{round.complete ? "完成" : "部分实证"}</small></header>
        <RoundStory round={round} />
        <details className="round-receipts"><summary>查看因果链与回执</summary>
        <p>{round.hops[0]?.chainId === networks.unichainSepolia.chainId ? "Unichain" : "Base"} 源事件 → Lasna 派发 → Base 执行</p>
        {round.observerMs != null && <p>观察器发现时间差　{round.observerMs} ms（轮询采样）</p>}
        <p>{round.label} · {round.strategyId && `策略 #${round.strategyId} · `}{round.state}</p>
        <div className="proof-links">{round.hops.map((hop, index) => (
          <a key={hop.url + index} href={hop.url} target="_blank" rel="noreferrer">
            {hopLabels[index]} <code>{hop.url.slice(-66, -60)}…{hop.url.slice(-4)}</code> ↗
          </a>
        ))}</div>
        {round.events?.map(e => <p key={e.url + e.name}><a href={e.url} target="_blank" rel="noreferrer">{e.name}{e.cycle && ` · 周期 ${e.cycle}`} ↗</a></p>)}
        {round.nonce && <p>Owner nonce {round.nonce.map(n => n ?? "—").join(" → ")}</p>}
        {round.refs && <p>refCount {round.refs.map(n => n ?? "—").join(" → ")} {Number(round.refs[0]) > 0 && round.refs[0] === round.refs[1] && "· 无需重绑"}</p>}
        {round.failedTickets?.map(t => <p key={t.txHash}><a className="failed-ticket" href={t.url} target="_blank" rel="noreferrer">周期 {t.cycle} · CallbackFailure <code>{t.txHash.slice(0, 6)}…{t.txHash.slice(-4)}</code> ↗</a></p>)}
        {round.softSkipBudgetReached === false && <p>公网回执未确认 SoftSkipBudgetReached。</p>}
        </details>
      </article>
    ))}</div>
    <details className="round-receipts"><summary>查看样本数与延迟统计</summary>
    <p>区块时间差取自两条链的区块时间戳。观察器按轮询发现事件，采样先后可产生零或负差值。分位数仅统计完整通过的轮次。</p>
    <table>
      <caption>P50 / P90 / P95 · 已完成轮次</caption>
      <thead><tr><th>分支</th><th>完成 / 尝试</th><th>区块时间差 (s)</th><th>观察延迟 (ms)</th></tr></thead>
      <tbody>{evidence.branches?.map(branch => (
        <tr key={branch.branch}>
          <th scope="row">{branch.branch}</th>
          <td>{branch.completed}/{branch.attempted}</td>
          <td>{branch.blockSeconds.map(value => value ?? "—").join(" / ")}</td>
          <td>{branch.observerMs.map(value => value ?? "—").join(" / ")}</td>
        </tr>
      ))}</tbody>
    </table>
    </details>
  </>;
}

function Settlement({ evidence }: { evidence: RunEvidence }) {
  const { settlement, terminal } = evidence;
  if (!settlement && !terminal) return null;
  const chainNames: Record<number, string> = {
    [networks.unichainSepolia.chainId]: "Unichain Sepolia",
    [networks.baseSepolia.chainId]: "Base Sepolia",
    [networks.reactiveLasna.chainId]: "Lasna",
  };
  return <section aria-label="终态与成本" className="proof-settlement">
    <strong>终态与成本</strong>
    {settlement?.transactionCount != null && <p>{settlement.transactionCount} 笔交易 · {settlement.reconciledWallets}/{settlement.walletCount} 账户对账差额为 0 wei</p>}
    {settlement?.claimedMUSDC && <p>合计领回 {settlement.claimedMUSDC} mUSDC</p>}
    {terminal && <p>{terminal.payers.filter(p => p.debt === "0").length}/{terminal.payers.length} 付款方 debt == 0 · 动态监听清零 {terminal.clearedFilters}/{terminal.dynamicFilters} · 永久 Control {terminal.controlActive ? "保留" : "未确认"}</p>}
    <div className="proof-cards">{settlement?.chains.map(c => <article key={c.chainId} className="proof-card">
      <header><strong>{chainNames[c.chainId]}</strong><small>{c.chainId}</small></header>
      <p>部署费 <b>{formatUnits(BigInt(c.deployFeeWei), 18)} {c.currency}</b></p>
      <p>服务净扣款 <b>{formatUnits(BigInt(c.netServiceWei), 18)} {c.currency}</b></p>
      {c.closingBlock != null && <small>finalized #{c.closingBlock}</small>}
    </article>)}</div>
  </section>;
}

export function Run004Evidence({ proof = false, evidence = run004 }: { proof?: boolean; evidence?: RunEvidence }) {
  const live = evidence.status !== "PENDING";
  return (
    <section className="run004-evidence" aria-label="Run 004 Live Evidence">
      <h2>Run 004 公网实证</h2>
      {live && <p>{evidence.dataSource} · 本次演练的链上归档 · {evidence.status}</p>}
      {!live && <p>Pending live Run 004 broadcast</p>}
      {live && <Run004Rounds evidence={evidence} />}
      {evidence.replay && <details className="proof-replay"><summary>SIMULATED · Branch B 本地分叉重放</summary>
        <table><caption>本地分叉 · 回调额度与执行结果</caption><thead><tr><th>请求额度与结果</th><th>实际消耗 gas</th></tr></thead>
          <tbody>{evidence.replay.rows.map(r => <tr key={r.gasLimit}><td>{r.gasLimit.toLocaleString("en-US")} gas · {r.callbackFailure ? "回调失败" : r.dcaExecuted ? "成交" : "未成交"}</td><td>{r.gasUsed.toLocaleString("en-US")}</td></tr>)}</tbody>
        </table>
      </details>}
      {evidence.status === "PARTIAL_LIVE" && <p>3/3 finalized 验收未满足，V2.2 实盘签名保持锁定。</p>}
      <Settlement evidence={evidence} />
      {proof && !!evidence.accounting?.length && <details>
        <summary>逐账户对账与付款方明细</summary>
        {evidence.accounting.map(line => <p key={line}>{line}</p>)}
      </details>}
      {deployed.rehearsalPool && <p>Unichain 受控池 <code>{deployed.rehearsalPool}</code></p>}
      {deployed.rehearsalVesting && <p>Unichain 解锁合约 <code>{deployed.rehearsalVesting}</code></p>}
    </section>
  );
}

export function GuardrailRules() {
  return (
    <details className="guardrail-rules">
      <summary>V2.2 护栏 · 软跳过预算 / Base 复核 / 确认后退订</summary>
      <ul>
        <li>每个策略按滚动 1 小时计数，默认最多实际跳过 3 次。Router 所有者可将限额设为 0–16，硬熔断始终优先。</li>
        <li>Base 在回调时复核本地储备或脱锚条件。池已恢复时发出 LocalRiskCleared，保留版本与规则，无需重绑。</li>
        <li>Lasna 派发硬风险请求后继续监听，收到对应版本的 Base 暂停或终态 Control 后才卸载规则。</li>
      </ul>
    </details>
  );
}
