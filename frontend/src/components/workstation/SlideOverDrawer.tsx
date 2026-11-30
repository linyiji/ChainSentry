'use client';

import { GuardrailRules, Run004Evidence } from "./Run004Evidence";
import React, { useEffect, useState } from 'react';
import { DEPLOYED_CONTRACTS, ARCHIVE_PROTECTION_RECORDS } from '../../lib/initial-data';
import { formatTokenAmount, formatUsd, parseAiIntent } from '../../lib/sentinel-core';
import type {
  DrawerKind,
  NotificationItem,
  ProtectionRecord,
  RouteKey,
  StrategyRecord,
} from '../../lib/sentinel-types';

interface SlideOverDrawerProps {
  kind: DrawerKind;
  focusStrategyId?: number;
  disclosureStrategy?: StrategyRecord | null;
  strategies: StrategyRecord[];
  treasurySafe: string;
  walletAddress: string;
  walletBalances: Record<string, number>;
  lasnaDebt: number;
  lasnaReserves: number;
  sessionProtection: ProtectionRecord[];
  notifications: NotificationItem[];
  onClose: () => void;
  onRefuelLasna: () => void;
  onFaucetToken: (sym: string, amt: number) => void;
  onNavigate: (r: RouteKey) => void;
}

export function SlideOverDrawer({
  kind,
  focusStrategyId,
  disclosureStrategy,
  strategies,
  treasurySafe,
  walletAddress,
  walletBalances,
  lasnaDebt,
  lasnaReserves,
  sessionProtection,
  notifications,
  onClose,
  onRefuelLasna,
  onFaucetToken,
  onNavigate,
}: SlideOverDrawerProps) {
  const [selectedRescueId, setSelectedRescueId] = useState<number>(
    focusStrategyId ?? strategies[0]?.id ?? 1
  );
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);
  const [offlineSim, setOfflineSim] = useState<boolean>(false);

  // AI chat messages
  const [aiChat, setAiChat] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([
    {
      role: 'ai',
      text: '我是 ChainSentry 确定性策略助手（零私钥、与 MCP 同源）。你可以让我体检当前跨链风险，或用大白话组装跨链建仓/金库出货方案。',
    },
  ]);
  const [aiPrompt, setAiPrompt] = useState('');

  useEffect(() => {
    if (!kind) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kind, onClose]);

  if (!kind) return null;

  const copyText = (key: string, val: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(val).catch(() => {});
    }
    setCopiedFlag(key);
    setTimeout(() => setCopiedFlag(null), 1600);
  };

  const rescueCommands = [
    `# Base Sepolia SentinelVault: ${DEPLOYED_CONTRACTS.strategyVaultV2}`,
    `# 演练 #${selectedRescueId}。请先从链上回执独立核验并设置 STRATEGY_ID。`,
    `cast send ${DEPLOYED_CONTRACTS.strategyVaultV2} "cancelStrategy(uint256)" "\${STRATEGY_ID:?set_verified_onchain_strategy_id}" --rpc-url https://sepolia.base.org`,
    ``,
    `# Step 2: 将热缓冲 + 已成交资产 + 可赎回生息本息原路退回 owner / Safe`,
    `cast send ${DEPLOYED_CONTRACTS.strategyVaultV2} "withdrawFunds(uint256)" "\${STRATEGY_ID:?set_verified_onchain_strategy_id}" --rpc-url https://sepolia.base.org`,
    ``,
    `# Step 3 (仅生息底池枯竭时): 逃生舱直领底层 ERC-4626 份额`,
    `cast send ${DEPLOYED_CONTRACTS.strategyVaultV2} "claimRawYieldShares(uint256)" "\${STRATEGY_ID:?set_verified_onchain_strategy_id}" --rpc-url https://sepolia.base.org`,
  ].join('\n');

  const sendAiMsg = (preset?: string) => {
    const q = (preset ?? aiPrompt).trim();
    if (!q) return;
    setAiPrompt('');
    const next = [...aiChat, { role: 'user' as const, text: q }];
    if (/体检|诊断|风险|油箱/i.test(q)) {
      const act = strategies.filter((s) => s.status === 'ACTIVE').length;
      const paused = strategies.filter((s) => s.status === 'PAUSED_RISK').length;
      next.push({
        role: 'ai',
        text: `实时体检：活跃策略 ${act} 条，熔断锁仓 ${paused} 条；Lasna 系统欠款 ${
          lasnaDebt > 0 ? `${lasnaDebt.toFixed(7)} lREACT（Base 本地 Option A 兜底常驻有效）` : '0（双链满血）'
        }。`,
      });
    } else {
      const parsed = parseAiIntent(q);
      next.push({
        role: 'ai',
        text: parsed.blocked ? `⛔ ${parsed.reason}` : `✓ ${parsed.summary}（可前往策略构建器一键部署）`,
      });
    }
    setAiChat(next);
  };

  const titles: Record<Exclude<DrawerKind, null>, { title: string; sub: string }> = {
    ai: { title: 'AI 确定性策略助手', sub: '零私钥 · 与 Stdio MCP 共享白盒规则编译器' },
    fuel: { title: '双链运维 · 3-Payer Ops', sub: 'Base Router · Lasna Primary Guardian · Lasna Sentinel' },
    security: {
      title: '非托管安全底牌与离线自救演练',
      sub: '真实测试网合约坐标 · 即使官网下线亦可直接取回资产',
    },
    report: { title: '守护战报明细', sub: '严格分列实盘存证与本会话演练，绝不造假账' },
    disclosure: {
      title: '社区阳光出货承诺卡 (Proof-of-Non-Dumping)',
      sub: '供项目方 / DAO 对社区公开披露的链上可验证不砸盘凭证',
    },
    notifications: { title: '跨链简报与事件通知', sub: '点击条目可跳转对应工作区' },
    wallet: { title: '测试网钱包与水龙头', sub: walletAddress },
    audit: { title: '跨链实盘证据', sub: 'Run 004 观察窗口与 Run 003 交易归档' },
    mcp: { title: 'AI Agent / MCP 护栏接口', sub: 'Zero-Custody Stdio MCP Server (8/8 E2E)' },
  };

  const header = titles[kind];
  const savedTotal = sessionProtection.reduce((a, b) => a + b.savedExecutionLossUsd, 0);
  const isolatedTotal = sessionProtection.reduce((a, b) => a + (b.isolatedPrincipalUsd ?? 0), 0);

  const disclosureTarget =
    disclosureStrategy ?? strategies.find((s) => s.owner === 'treasury') ?? strategies[0];
  const disclosureText = disclosureTarget
    ? [
        `【链上阳光出货承诺 · Proof-of-Non-Dumping】`,
        `• 执行金库合约 (Base Sepolia): ${DEPLOYED_CONTRACTS.strategyVaultV2 ?? '尚未登记'}`,
        `• 金库 Safe 多签控制人: ${treasurySafe} (ChainSentry 零划转权限)`,
        `• 策略编号 / 交易对: #${disclosureTarget.id} · ${disclosureTarget.pair}`,
        `• 拆分计划: 共 ${disclosureTarget.slicesTotal} 期，每期固定 ${formatTokenAmount(disclosureTarget.perExec, disclosureTarget.inSym)} ${disclosureTarget.inSym}${disclosureTarget.maxImpactCapPct ? ` (单期冲击上限 ≤${disclosureTarget.maxImpactCapPct}%)` : ''}`,
        `• 跨链自动护盘停售条件: ${disclosureTarget.watchedSourceBadges.join(' / ')} — 一旦外链主池或本地池出现恐慌砸盘，1 秒自动停售护盘`,
        `• 不可篡改承诺哈希 (crossChainBundleHash): ${disclosureTarget.crossChainBundleHash}`,
      ].join('\n')
    : '';

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer-panel" aria-label={header.title}>
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 15, color: '#fff' }}>{header.title}</h3>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {header.sub}
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn btn-neutral">
            ✕
          </button>
        </div>

        <div
          style={{
            padding: 20,
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            fontSize: 12.5,
          }}
        >
          {/* FUEL / OPS DRAWER */}
          {kind === 'fuel' && (
            <>
              <section className="surface-sub ops-payers">
                <strong>V2.2 公共测试网付款账户</strong>
                {DEPLOYED_CONTRACTS.ready ? <>
                  <dl>
                    <dt>Lasna Primary Guardian</dt><dd>{DEPLOYED_CONTRACTS.primaryGuardian ?? '地址尚未归档'}</dd>
                    <dt>Lasna Sentinel</dt><dd>{DEPLOYED_CONTRACTS.lasnaCrossChainGuardian}</dd>
                    <dt>Base SentinelSignalRouter</dt><dd>{DEPLOYED_CONTRACTS.sentinelSignalRouter}</dd>
                  </dl>
                  <p>Lasna 补给合约 <code>{DEPLOYED_CONTRACTS.lasnaSystemContract}</code> · depositTo(payer)</p>
                  <a href={DEPLOYED_CONTRACTS.proxyWriteUrl} target="_blank" rel="noreferrer">BaseScan · Callback Proxy · depositTo(router) ↗</a>
                  <a href={DEPLOYED_CONTRACTS.routerWriteUrl} target="_blank" rel="noreferrer">BaseScan · Router Write Contract ↗</a>
                </> : <p>V2.2 公网验收待完成，签名入口锁定。</p>}
              </section>
              <strong>会话油箱演练 · SIMULATED_SESSION</strong>
              <div
                className="surface-sub"
                style={{
                  borderColor: lasnaDebt > 0 ? 'var(--amber-border)' : 'var(--emerald-border)',
                  background: lasnaDebt > 0 ? 'var(--amber-tint)' : 'var(--emerald-tint)',
                }}
              >
                <strong style={{ color: lasnaDebt > 0 ? 'var(--amber-300)' : 'var(--emerald-400)' }}>
                  {lasnaDebt > 0
                    ? '跨链监控存在待清测试欠款 · Base 本地防线 100% 有效'
                    : 'Base × Lasna 双链油箱全绿健康运行中'}
                </strong>
                <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                  中继油箱与你的金库本金<strong>物理隔离</strong>。即便 Lasna 欠费暂停转发，Base 本地 Option A 池深复核与自主提款权限仍完全不受影响。
                </p>
              </div>

              <div className="surface-sub" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Base Sepolia Callback Proxy</span>
                  <span className="mono" style={{ color: 'var(--emerald-400)' }}>debt = 0 · HEALTHY</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Lasna System Reserves</span>
                  <span className="mono">{lasnaReserves.toFixed(7)} lREACT</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Lasna System Debt</span>
                  <span
                    className="mono"
                    style={{ color: lasnaDebt > 0 ? 'var(--amber-300)' : 'var(--emerald-400)' }}
                  >
                    {lasnaDebt.toFixed(7)} lREACT
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>当前钱包可用 lREACT</span>
                  <span className="mono">{(walletBalances.lREACT ?? 0).toFixed(5)} lREACT</span>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)' }}>
                注：Reactive <code className="mono">AbstractPayer.pay()</code> 仅限系统内部调用；外部补给统一通过系统合约{' '}
                <code className="mono">{DEPLOYED_CONTRACTS.lasnaSystemContract.slice(0, 10)}…</code> 的 payable{' '}
                <code className="mono">depositTo(guardian)</code> 清偿欠款并注入储备。
              </p>

              {lasnaDebt > 0 && (
                <button
                  type="button"
                  onClick={onRefuelLasna}
                  className="btn btn-primary btn-lg"
                  style={{ width: '100%' }}
                >
                  模拟 depositTo(guardian) 补给 0.03 lREACT 清债
                </button>
              )}
            </>
          )}

          {/* SECURITY & OFFLINE SELF-RESCUE DRAWER */}
          {kind === 'security' && (
            <>
              <div
                className="surface-sub"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  <strong style={{ color: '#fff', fontSize: 12.5 }}>「拔网线」极端断网预演</strong>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    模拟 ChainSentry 官网彻底下线，验证仅靠区块浏览器即可独立取回全部资产
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOfflineSim((v) => !v)}
                  className={`btn ${offlineSim ? 'btn-amber' : 'btn-neutral'}`}
                >
                  {offlineSim ? '退出断网模拟' : '模拟官网宕机'}
                </button>
              </div>

              {offlineSim && (
                <div
                  className="surface-sub"
                  style={{ borderColor: 'var(--emerald-border)', background: 'var(--emerald-tint)', fontSize: 12 }}
                >
                  <strong style={{ color: 'var(--emerald-400)' }}>
                    离线自救演练
                  </strong>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
                    {DEPLOYED_CONTRACTS.ready ? '通过下方 BaseScan 链接核验策略后，可由 owner 直接提交提款。' : '公开部署登记完成后，此处将提供 BaseScan 提款入口。'}
                  </div>
                </div>
              )}

              <div className="surface-sub" style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong style={{ color: 'var(--emerald-400)' }}>代码级权限物理切分</strong>
                <div>
                  • <strong>仅发起人可提款：</strong>
                  <code className="mono">withdrawFunds(id)</code> 与 <code className="mono">claimRawYieldShares(id)</code>{' '}
                  强制校验 <code className="mono">msg.sender == s.owner</code>。
                </div>
                <div>
                  • <strong>真实合约地址 (Base Sepolia 84532)：</strong>
                  <div className="mono" style={{ fontSize: 11, color: '#fff', wordBreak: 'break-all', marginTop: 2 }}>
                    {DEPLOYED_CONTRACTS.ready ? DEPLOYED_CONTRACTS.strategyVaultV2 : 'V2.2 公网验收待完成，签名入口锁定。'}
                  </div>
                </div>
                {DEPLOYED_CONTRACTS.baseScanWriteUrl && <a
                  href={DEPLOYED_CONTRACTS.baseScanWriteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-neutral"
                  style={{ marginTop: 4 }}
                >
                  在 BaseScan 打开 Write Contract 直连面板 ↗
                </a>}
              </div>

              <div
                className="surface-sub"
                style={{
                  borderColor: 'var(--amber-border)',
                  background: 'var(--amber-tint)',
                  fontSize: 11.5,
                  color: 'var(--amber-300)',
                }}
              >
                Run 003 的测试网归档来自 <strong>Base Sepolia × Reactive Lasna</strong>。此处的演练策略 ID 仅在当前会话有效。
              </div>

              {DEPLOYED_CONTRACTS.ready && <div className="surface-sub" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: '#fff', fontSize: 12 }}>选择策略生成自救指令</strong>
                  <select
                    value={selectedRescueId}
                    onChange={(e) => setSelectedRescueId(Number(e.target.value))}
                    className="select mono"
                    style={{ width: 200 }}
                  >
                    {strategies.map((s) => (
                      <option key={s.id} value={s.id}>
                        #{s.id} · {s.pair} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 8,
                    background: '#090b0a',
                    border: '1px solid var(--border-card)',
                    fontSize: 10.5,
                    color: 'var(--text-secondary)',
                    overflowX: 'auto',
                  }}
                >
                  {rescueCommands}
                </pre>
                <button
                  type="button"
                  onClick={() => copyText('rescue', rescueCommands)}
                  className="btn btn-primary"
                >
                  {copiedFlag === 'rescue' ? '✓ 已复制自救命令' : '复制完整自救命令'}
                </button>
              </div>}
            </>
          )}

          {/* B2B PROOF-OF-NON-DUMPING DISCLOSURE DRAWER */}
          {kind === 'disclosure' && disclosureTarget && (
            <>
              <div
                className="surface-sub"
                style={{ borderColor: 'var(--emerald-border)', background: '#131d18', display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="badge badge-emerald">PUBLIC PROOF-OF-POLICY</span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Strategy #{disclosureTarget.id}
                  </span>
                </div>
                <strong style={{ fontSize: 14, color: '#fff' }}>
                  {disclosureTarget.pair} · 受保护透明出货承诺书
                </strong>
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    background: '#0b0e0d',
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid var(--border-card)',
                  }}
                >
                  {disclosureText}
                </pre>
                <button
                  type="button"
                  onClick={() => copyText('disc', disclosureText)}
                  className="btn btn-primary btn-lg"
                >
                  {copiedFlag === 'disc' ? '✓ 已复制社区公示全文' : '一键复制社区推特 / 治理论坛公示文案'}
                </button>
              </div>
            </>
          )}

          {/* PROTECTION REPORT DRAWER */}
          {kind === 'report' && (
            <>
              <Run004Evidence />
              <div className="grid-2">
                <div className="surface-sub">
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    本会话已省即时冲击磨损
                  </div>
                  <div className="mono" style={{ fontSize: 17, fontWeight: 600, color: 'var(--emerald-400)', marginTop: 4 }}>
                    +{formatUsd(savedTotal)}
                  </div>
                </div>
                <div className="surface-sub">
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    本会话熔断隔离未涉险本金
                  </div>
                  <div className="mono" style={{ fontSize: 17, fontWeight: 600, color: '#fff', marginTop: 4 }}>
                    {formatUsd(isolatedTotal)}
                  </div>
                </div>
              </div>

              <strong style={{ color: '#fff', fontSize: 12 }}>本会话演练记录 (SIMULATED_SESSION)</strong>
              {sessionProtection.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  暂未触发新拦截。可点击顶部「演练台」体验 ETH L1 闪崩跨链锁仓或滑点拦截。
                </div>
              ) : (
                sessionProtection.map((r) => (
                  <div key={r.id} className="surface-sub" style={{ fontSize: 11.5 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <strong style={{ color: '#fff' }}>
                        {r.strategyLabel} · {r.originLabel}
                      </strong>
                      <span className="mono" style={{ color: 'var(--emerald-400)' }}>
                        {r.savedExecutionLossUsd > 0
                          ? `省 ${formatUsd(r.savedExecutionLossUsd)}`
                          : r.isolatedPrincipalUsd
                            ? `隔离 ${formatUsd(r.isolatedPrincipalUsd)}`
                            : ''}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>{r.description}</div>
                  </div>
                ))
              )}

              <strong style={{ color: '#fff', fontSize: 12, marginTop: 4 }}>
                历史实盘存证 (ARCHIVE_RUN003 · 独立分账)
              </strong>
              {ARCHIVE_PROTECTION_RECORDS.map((r) => (
                <div key={r.id} className="surface-sub" style={{ fontSize: 11.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ color: '#fff' }}>{r.ts}</strong>
                    <span className="mono" style={{ color: 'var(--emerald-400)' }}>
                      {r.isolatedPrincipalUsd !== null
                        ? `隔离 ${formatUsd(r.isolatedPrincipalUsd)}`
                        : '金额未计入'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>{r.description}</div>
                </div>
              ))}
            </>
          )}

          {/* WALLET DRAWER */}
          {kind === 'wallet' && (
            <>
              <div className="surface-sub" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {Object.entries(walletBalances).map(([sym, val]) => (
                  <div key={sym} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>{sym}</span>
                    <span className="mono" style={{ color: '#fff' }}>
                      {formatTokenAmount(val, sym)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="grid-2">
                <button
                  type="button"
                  onClick={() => onFaucetToken('mUSDC', 5000)}
                  className="btn btn-primary"
                >
                  + 领取 5,000 mUSDC
                </button>
                <button
                  type="button"
                  onClick={() => onFaucetToken('mWETH', 3)}
                  className="btn btn-neutral"
                >
                  + 领取 3 mWETH
                </button>
              </div>
            </>
          )}

          {/* NOTIFICATIONS DRAWER */}
          {kind === 'notifications' &&
            notifications.map((n) => (
              <button
                type="button"
                key={n.id}
                onClick={() => {
                  if (n.targetRoute) onNavigate(n.targetRoute);
                  onClose();
                }}
                className="surface-sub"
                style={{ textAlign: 'left', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong style={{ color: '#fff' }}>{n.title}</strong>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-dim)' }}>
                    {n.time}
                  </span>
                </div>
                <div style={{ color: 'var(--text-muted)', marginTop: 4, fontSize: 12 }}>{n.body}</div>
              </button>
            ))}

          {/* AUDIT DRAWER */}
          {kind === 'audit' && (
            <>
              <Run004Evidence proof />
              <GuardrailRules />
              <strong>历史实盘存证 · ARCHIVE_RUN003</strong>
              <div className="surface-sub">
                <strong style={{ color: 'var(--emerald-400)' }}>Run 003 路径 B · 1 秒跨链锁仓</strong>
                <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
                  {ARCHIVE_PROTECTION_RECORDS[0].description}
                </p>
              </div>
              <div className="surface-sub">
                <strong style={{ color: 'var(--amber-300)' }}>Run 003 路径 A · 断链本地 Option A 兜底</strong>
                <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
                  撤池日志未转发（proven）+ 同期欠费（inferred），Base 金库本地池深复核零扣款拦死劣价成交。
                </p>
              </div>
            </>
          )}

          {/* MCP DRAWER */}
          {kind === 'mcp' && (
            <>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                为 Coinbase AgentKit / Claude / Cursor 提供交易前的<strong>确定性链上硬护栏</strong>（输出无签名交易载荷与 `crossChainBundleHash` 校验）：
              </p>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 8,
                  background: '#090b0a',
                  border: '1px solid var(--border-card)',
                  fontSize: 11,
                }}
              >
                {JSON.stringify(
                  {
                    mcpServers: {
                      chainsentry: {
                        command: 'node',
                        args: ['./packages/mcp-server/dist/index.js'],
                      },
                    },
                  },
                  null,
                  2
                )}
              </pre>
            </>
          )}

          {/* AI DRAWER */}
          {kind === 'ai' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 10 }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {aiChat.map((m, idx) => (
                  <div
                    key={idx}
                    className="surface-sub"
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      background: m.role === 'user' ? '#192520' : 'var(--bg-surface-sub)',
                      maxWidth: '90%',
                    }}
                  >
                    {m.text}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button type="button" onClick={() => sendAiMsg('诊断当前金库与油箱风险')} className="btn btn-neutral">
                  体检当前金库
                </button>
                <button
                  type="button"
                  onClick={() => sendAiMsg('3000 U 稳健买 ETH 并跨链监控主网解锁')}
                  className="btn btn-neutral"
                >
                  配 3000U 跨链单
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && sendAiMsg()}
                  placeholder="输入策略目标或风控问题…"
                  className="input"
                />
                <button type="button" onClick={() => sendAiMsg()} className="btn btn-primary">
                  发送
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
