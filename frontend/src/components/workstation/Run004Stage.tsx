"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { run004, type RunEvidence } from "../../lib/run004-evidence";
import { networks } from "../../lib/network";

type Round = RunEvidence["rounds"][number];
type Scene = "A" | "B" | "C";
const units = (raw?: string, decimals = 6) => raw == null ? "—" : formatUnits(BigInt(raw), decimals);
const money = (raw?: string) => units(raw).replace(/^(\d+)$/, "$1.00");
function Balance({ label, before, after, finished, max }: { label: string; before?: string; after?: string; finished: boolean; max: number }) {
  const current = finished ? after : before;
  return <div className="rs-balance"><small>{label}</small>
    <div className="rs-values"><span>{money(before)}</span><i>→</i><b>{money(current)}</b><small>mUSDC</small></div>
    <div className="rs-track"><i style={{ width: current == null || !max ? "0%" : Math.min(100, Number(current) / max * 100) + "%" }} /></div>
  </div>;
}

export function Scenario({ scene, r }: { scene: Scene; r: Round }) {
  const [frame, setFrame] = useState(5);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function play() {
    timers.current.forEach(clearTimeout);
    setFrame(0);
    timers.current = [400, 800, 1200, 1600, 2400].map((delay, i) => window.setTimeout(() => setFrame(i + 1), delay));
  }
  const a = scene === "A", b = scene === "B", finished = frame >= 4;
  const amount = units(r.netRedeemedRaw), drop = units(r.reserveDropBps, 2);
  const skip = r.events?.find(e => e.name === "ExternalTickSkipped");
  const cycle = skip?.cycle;
  const nonce = r.nonce, refs = r.refs;
  const actions = nonce?.[0] != null && nonce[1] != null ? nonce[1] - nonce[0] : null;
  const origin = r.hops[0]?.chainId === networks.unichainSepolia.chainId ? "Unichain" : "Base";
  const source = a ? `受控池储备骤降 ${drop}%` : b ? "生息池利用率升至 92%" : "池子储备短暂下降，随后恢复";
  const dispatch = a ? "识别撤池，派发硬暂停" : b ? "识别高利用率，派发撤回" : "派发风险告警，请求本地复核";
  const response = a ? `策略 #${r.strategyId} · 运行中 → 风险暂停` : b ? `${amount} mUSDC 撤回，策略继续运行` : "本地解除告警 · LocalRiskCleared";
  const headline = a ? "池子突然缩水，金库及时停下了定投。" : b ? "资金先撤回，后续定投仍待跑通。" : "波动已过去，用户无需重新布防。";
  const nodes = [source, dispatch, response];
  const labels = ["查看源交易", "查看 Lasna 派发", "查看 Base 回执"];
  const ceiling = run004.replay?.rows.find(row => row.callbackFailure)?.gasLimit;
  const successful = run004.replay?.rows.filter(row => row.dcaExecuted).slice(0, 2).map(row => row.gasLimit / 1000 + "k").join(" / ");
  return <div role="region" aria-label={"策略保护过程 " + scene} className="rs-panel" data-frame={frame}>
    <div className="rs-conclusion"><h2>{headline}</h2><button type="button" onClick={play}>▶ 播放 3 步因果动画</button></div>
    <div className="rs-flow">{nodes.map((title, i) => <Fragment key={i}>
      {i > 0 && <div className="rs-wire" data-pulse={frame === i * 2 - 1}>{i === 1 && <b>全程 {r.blockSeconds} s</b>}<i aria-hidden="true">→</i></div>}
      <div className={'rs-node node-' + i} data-on={frame >= i * 2}>
        <small><i />{[origin + " · 源链风险", "Reactive Lasna · 跨链派发", "Base 金库 · 保护动作"][i]}</small>
        <h3>{title}</h3>
        {r.hops[i] && <div className="rs-coord"><span>#{String("block" in r.hops[i] ? r.hops[i].block : "—")}</span><a href={r.hops[i].url} target="_blank" rel="noreferrer">{labels[i]} ↗</a></div>}
      </div>
    </Fragment>)}</div>
    <div className="rs-compare" data-after={finished}><header><b>{a ? "用户可用本金" : b ? "资金去了哪里" : "用户需要做什么"}</b><small>{finished ? "保护后" : "风险前"} · {finished ? "链上终态" : "过程回放"}</small></header>
      <div className={'rs-comp-grid scene-' + scene}>{a ? <>
        <Balance label="热缓冲本金" before={r.hotBeforeRaw} after={r.hotAfterRaw} max={Number(r.hotBeforeRaw)} finished={finished} />
        <div><small>本轮支出</small><strong>{finished ? units(r.spentDeltaRaw) : "—"} <em>mUSDC</em></strong></div>
        <div><small>策略状态</small><strong>{r.beforeState} <i>→</i> {finished ? r.state : "待复核"}</strong></div>
      </> : b ? <>
        <Balance label="生息池 · 本次撤回的资金" before={r.netRedeemedRaw} after="0" max={Number(r.hotAfterRaw)} finished={finished} />
        <span className="rs-transfer" aria-hidden="true">→</span>
        <Balance label="金库 · 安全热桶" before={r.hotBeforeRaw} after={r.hotAfterRaw} max={Number(r.hotAfterRaw)} finished={finished} />
      </> : <>
        <div><small>用户钱包操作</small><strong>{finished ? actions ?? "—" : "—"} 次</strong><small>Nonce {nonce?.[0]} → {finished ? nonce?.[1] : "…"}</small></div>
        <div><small>跨链监听</small><strong>{finished && refs?.[0] === refs?.[1] && Number(refs?.[0]) > 0 ? "持续在线" : "监测中"}</strong><small>refCount {refs?.[0]} → {finished ? refs?.[1] : "…"}</small></div>
        <div><small>后续第 {cycle} 期定投</small><strong>{finished && cycle ? "已自动跳过" : "等待复核"}</strong>{finished && skip && <small><a href={skip.url} target="_blank" rel="noreferrer">查看软跳过回执 ↗</a></small>}</div>
      </>}</div>
    </div>
    {!a && <div className="rs-note"><b>部分通过</b> {b ? "后续定投" : "预算上限回调"}{r.failedTickets?.map(t => <a key={t.txHash} href={t.url} target="_blank" rel="noreferrer">第 {t.cycle} 期 ↗ </a>)}触及 {ceiling && ceiling / 1000}k 回调 gas 上限。{b ? `本地重放 ${successful} 成交，公网签名仍锁定。` : "第 35 期由运维在 Lasna 重试，策略 owner 无需操作。SoftSkipBudgetReached 待 750k 公网复测。"}</div>}
  </div>;
}

