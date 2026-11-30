'use client';

import React, { useState } from 'react';
import { formatTokenAmount, formatUsd, tokenPriceUsd } from '../../lib/sentinel-core';
import type { StrategyRecord } from '../../lib/sentinel-types';
import { MilestoneTrack } from './MilestoneTrack';

interface StrategyCardProps {
  strategy: StrategyRecord;
  currentBlock: number;
  illiquidMode: boolean;
  nowMs: number;
  safeThresholdLabel: string;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
  onCancel: (id: number) => void;
  onWithdraw: (id: number) => void;
  onClaimShares: (id: number) => void;
  onTopUp: (id: number) => void;
  onOpenSecurity: (id: number) => void;
  onOpenDisclosure?: (strategy: StrategyRecord) => void;
}

export function StrategyCard({
  strategy: s,
  currentBlock,
  illiquidMode,
  nowMs,
  safeThresholdLabel,
  onPause,
  onResume,
  onCancel,
  onWithdraw,
  onClaimShares,
  onTopUp,
  onOpenSecurity,
  onOpenDisclosure,
}: StrategyCardProps) {
  const [expanded, setExpanded] = useState(false);

  const isBuy = s.direction === 'ACCUMULATE';
  const unspentPrincipalUsd = (s.hotBuffer + s.idleCost) * tokenPriceUsd(s.inSym);
  const totalValueUsd = (s.hotBuffer+s.idleEst)*tokenPriceUsd(s.inSym) + s.boughtOut * tokenPriceUsd(s.outSym);

  const hasCashOrOut = s.hotBuffer > 1e-9 || s.boughtOut > 1e-9;
  const hasIdle = s.idleCost > 0;
  const canClaim = s.status === 'CANCELLED' && (hasCashOrOut || hasIdle);
  const cooldownLeftSec = s.pausedAtMs
    ? Math.max(0, Math.ceil((s.pausedAtMs + 10000 - nowMs) / 1000))
    : 0;

  const statusMeta = {
    ACTIVE: { badge: 'badge-emerald', label: '运行受保护' },
    COMPLETED: { badge: 'badge-emerald', label: '执行完毕 · 待结算' },
    SETTLED: { badge: '', label: '已结算' },
    PAUSED_MANUAL: { badge: 'badge-amber', label: '已手动暂停' },
    PAUSED_USER: { badge: 'badge-amber', label: '已手动暂停' },
    PAUSED_RISK: { badge: 'badge-red', label: '跨链/本地熔断锁仓' },
    CANCELLED: { badge: '', label: '已取消 · 待提现' },
  }[s.status];

  // Direction-aware execution price metric
  let priceMetricNode: React.ReactNode = <span style={{ color: 'var(--text-dim)' }}>尚未首次成交</span>;
  if (s.boughtOut > 0 && s.spentTotal > 0) {
    if (isBuy) {
      const avgEntry = (s.spentTotal * tokenPriceUsd(s.inSym)) / s.boughtOut;
      const pnlPct = ((tokenPriceUsd(s.outSym) - avgEntry) / avgEntry) * 100;
      priceMetricNode = (
        <span>
          持仓均价 <strong className="mono" style={{ color: '#fff' }}>${avgEntry.toFixed(2)}</strong> · 现货浮动{' '}
          <span
            className="mono"
            style={{ color: pnlPct >= 0 ? 'var(--emerald-400)' : 'var(--text-secondary)' }}
          >
            {pnlPct >= 0 ? '+' : ''}
            {pnlPct.toFixed(2)}%
          </span>
        </span>
      );
    } else {
      const avgExit = (s.boughtOut * tokenPriceUsd(s.outSym)) / s.spentTotal;
      const vsSpotPct = ((avgExit - tokenPriceUsd(s.inSym)) / tokenPriceUsd(s.inSym)) * 100;
      priceMetricNode = (
        <span>
          实际出货均价 <strong className="mono" style={{ color: '#fff' }}>${avgExit.toFixed(2)}</strong> · 较现价{' '}
          <span className="mono" style={{ color: 'var(--text-secondary)' }}>
            {vsSpotPct >= 0 ? '+' : ''}
            {vsSpotPct.toFixed(2)}%
          </span>
        </span>
      );
    }
  }

  return (
    <article
      id={`strategy-card-${s.id}`}
      className="surface surface-interactive"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      {/* Top Row: Identity + Hero Value + Actions */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              #{s.id}
            </span>
            <strong style={{ fontSize: 16, color: '#fff' }}>{s.pair}</strong>
            <span className="badge">
              {isBuy ? '分批建仓 (Buy)' : `受保护分批出货 · 卖 ${s.inSym}`}
            </span>
            {s.owner === 'treasury' && (
              <span className="badge badge-emerald">金库 · Safe {safeThresholdLabel}</span>
            )}
            <span className={`badge ${statusMeta.badge}`}>{statusMeta.label}</span>
            {s.smallTicket && (
              <span
                className="badge badge-amber"
                title="小额单链上 Gas 摩擦占比偏高，仅作透明标记，不限制使用"
              >
                小额 · 单期摩擦约 {s.gasFrictionPct}%
              </span>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
          >
            <span>
              {s.status === 'PAUSED_RISK' ? (
                cooldownLeftSec > 0 ? (
                  <span style={{ color: 'var(--amber-300)' }}>10s 时间戳冷却剩余 {cooldownLeftSec}s</span>
                ) : (
                  <span style={{ color: 'var(--emerald-400)' }}>冷却已满 · 可核验盘口后重锚恢复</span>
                )
              ) : (
                <span>下次状态：{s.nextExecText}</span>
              )}
            </span>
            <span>·</span>
            {priceMetricNode}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
          <div style={{ textAlign: 'right' }}>
            <div className="mono" style={{ fontSize: 19, fontWeight: 600, color: '#fff' }}>
              {formatUsd(totalValueUsd)}
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              进度 {s.slicesDone}/{s.slicesTotal} 期
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {s.owner === 'treasury' && onOpenDisclosure && (
              <button
                type="button"
                onClick={() => onOpenDisclosure(s)}
                className="btn btn-amber"
              >
                阳光出货公示卡
              </button>
            )}
            {s.status === 'ACTIVE' && (
              <button type="button" onClick={() => onPause(s.id)} className="btn btn-neutral">
                暂停
              </button>
            )}
            {(s.status === 'PAUSED_USER' || s.status === 'PAUSED_RISK') && (
              <button type="button" onClick={() => onResume(s.id)} className="btn btn-primary">
                {cooldownLeftSec > 0 ? `冷却 ${cooldownLeftSec}s` : '重锚恢复'}
              </button>
            )}
            {s.status === 'CANCELLED' && (
              <button
                type="button"
                disabled={!canClaim}
                onClick={() => onWithdraw(s.id)}
                className="btn btn-primary"
              >
                {!canClaim ? '已结清' : illiquidMode && hasIdle ? '先领热桶资金' : '原路提现'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="btn btn-neutral"
            >
              {expanded ? '收起 ▴' : '详情 ▾'}
            </button>
          </div>
        </div>
      </div>

      {/* Honest Dual-Metric Protection Strip (Zero Fake Price-Prediction Claims) */}
      <div
        className="surface-sub"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          padding: '9px 13px',
          fontSize: 11.5,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>

          <span>
            <span style={{ color: 'var(--text-muted)' }}>在库受保护未涉险本金：</span>
            <strong className="mono" style={{ color: '#fff', marginLeft: 4 }}>
              {formatUsd(unspentPrincipalUsd)}
            </strong>
          </span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
          零锁仓 · 提款权独占归属 {s.owner === 'treasury' ? 'Safe 多签' : 'Owner 钱包'}
        </span>
      </div>

      {/* Alert Banner when Paused or Recalled */}
      {s.alertText && (
        <div
          style={{
            padding: '10px 13px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 12,
            background: s.status === 'PAUSED_RISK' ? 'var(--red-tint)' : '#161a19',
            border: `1px solid ${s.status === 'PAUSED_RISK' ? 'var(--red-border)' : 'var(--border-card)'}`,
            color: s.status === 'PAUSED_RISK' ? 'var(--red-300)' : 'var(--text-secondary)',
          }}
        >
          {s.alertText}
        </div>
      )}

      {/* 5-Node Compressed Milestone Timeline (Clickable) */}
      <MilestoneTrack strategy={s} currentBlock={currentBlock} />

      {/* Progressive Disclosure Details */}
      {expanded && (
        <div
          style={{
            paddingTop: 12,
            borderTop: '1px solid var(--border-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div className="grid-4" style={{ fontSize: 12 }}>
            <div className="surface-sub">
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>待执行热缓冲</div>
              <div className="mono" style={{ fontWeight: 600, marginTop: 4 }}>
                {formatTokenAmount(s.hotBuffer, s.inSym)} {s.inSym}
              </div>
            </div>
            <div className="surface-sub">
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>生息本金 / 当前估值</div>
              <div className="mono" style={{ fontWeight: 600, marginTop: 4 }}>
                {isBuy ? `${s.idleCost.toFixed(0)} / ${s.idleEst.toFixed(2)}` : '纯托管 · 不生息'}
              </div>
            </div>
            <div className="surface-sub">
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {isBuy ? '累计购入标的' : '累计出货回款'}
              </div>
              <div className="mono" style={{ fontWeight: 600, marginTop: 4 }}>
                {formatTokenAmount(s.boughtOut, s.outSym)} {s.outSym}
              </div>
            </div>
            <div className="surface-sub">
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Reactive 跨链态</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
                {s.lasnaState}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              fontSize: 11.5,
            }}
          >
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-dim)' }}>
              版本 {s.configVersion??1} · 储备锚 {s.referenceReserves?.join(" / ")??"初始模型"} · bundleHash: {s.crossChainBundleHash?s.crossChainBundleHash.slice(0,22)+"…"+s.crossChainBundleHash.slice(-8):"模型池 · 未编码"}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                onClick={() => onOpenSecurity(s.id)}
                className="btn btn-neutral"
              >
                BaseScan 离线自救命令
              </button>
              {s.status === 'ACTIVE' && (
                <button type="button" onClick={() => onTopUp(s.id)} className="btn btn-neutral">
                  {isBuy ? '+ 追加 200 mUSDC' : `+ 追加 0.2 ${s.inSym}`}
                </button>
              )}
              {s.status !== 'CANCELLED' && (
                <button type="button" onClick={() => onCancel(s.id)} className="btn btn-danger">
                  Step 1 · 取消策略解锁提现
                </button>
              )}
              {s.status === 'CANCELLED' && illiquidMode && hasIdle && (
                <button
                  type="button"
                  onClick={() => onClaimShares(s.id)}
                  className="btn btn-amber"
                >
                  逃生舱 · 直领 ERC-4626 份额
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
