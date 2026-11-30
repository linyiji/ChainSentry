'use client';

import { GuardrailRules } from "./Run004Evidence";
import React, { useState } from 'react';
import { formatTokenAmount, formatUsd, tokenPriceUsd } from '../../lib/sentinel-core';
import type { MilestoneEventStamp, StrategyRecord } from '../../lib/sentinel-types';

interface MilestoneTrackProps {
  strategy: StrategyRecord;
  currentBlock: number;
}

export function MilestoneTrack({ strategy, currentBlock }: MilestoneTrackProps) {
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number | null>(null);

  const isBuy = strategy.direction === 'ACCUMULATE';
  const latestGuard = strategy.guardEvents[0] ?? null;
  const remainingSlices = Math.max(0, strategy.slicesTotal - strategy.slicesDone);
  const unspentUsd = (strategy.hotBuffer + strategy.idleEst) * tokenPriceUsd(strategy.inSym);

  const nodes: MilestoneEventStamp[] = [
    {
      id: `n1-${strategy.id}`,
      stage: 'CREATED',
      title: '1 · 部署建档',
      subtitle: `Block #${strategy.createdBlock.toLocaleString()}`,
      tone: 'neutral',
      originChain: 'Base Sepolia (84532)',
      originBlock: `#${strategy.createdBlock.toLocaleString()}`,
      lasnaNote: `已同步挂载 ${strategy.watchedSourceBadges.length} 组观察源至 Lasna O(1) 共享过滤器`,
      baseNote: `${strategy.crossChainBundleHash?"锁定跨链策略包哈希 "+strategy.crossChainBundleHash.slice(0,14)+"…":"模型池 · 未编码"}`,
      ruleMatched: '提币权死锁发起人 / Safe 多签',
    },
    {
      id: `n2-${strategy.id}`,
      stage: 'EXECUTION',
      title: `2 · 已执行 ${strategy.slicesDone}/${strategy.slicesTotal} 期`,
      subtitle:
        strategy.slicesDone > 0
          ? `${isBuy ? '已买' : '已收'} ${formatTokenAmount(strategy.boughtOut, strategy.outSym)} ${strategy.outSym}`
          : '等待首拍执行',
      tone: strategy.slicesDone > 0 ? 'emerald' : 'neutral',
      originChain: 'Base Sepolia (84532)',
      originBlock: strategy.slicesDone > 0 ? `#${(strategy.createdBlock + 4120).toLocaleString()}` : '待触发',
      lasnaNote: 'Cron 槽位到达后下发执行检查回调',
      baseNote:
        strategy.slicesDone > 0
          ? `累计投入 ${formatTokenAmount(strategy.spentTotal, strategy.inSym)} ${strategy.inSym}，通过 Option A 本地池深复核成交`
          : '尚未发生首期原子交割',
    },
    latestGuard
      ? {
          ...latestGuard,
          title: `3 · ${latestGuard.title}`,
        }
      : {
          id: `n3-clean-${strategy.id}`,
          stage: 'GUARD',
          title: '3 · 跨链护栏 0 触发',
          subtitle: '外链与本地盘口健康',
          tone: 'neutral',
          originChain: 'ETH L1 + Base 多链监听',
          originBlock: '全时段正常',
          lasnaNote: '未检测到外链主池闪崩、异常解锁或 90% 挤兑信号',
          baseNote: '无需踩刹车，按原定计划稳步推进',
        },
    {
      id: `n4-${strategy.id}`,
      stage: 'LIVE_HEAD',
      title: '4 · 当前区块值守',
      subtitle: `Base #${currentBlock.toLocaleString()}`,
      tone: strategy.status === 'ACTIVE' ? 'emerald' : 'amber',
      originChain: 'ETH L1 · Unichain · Base 实时流',
      originBlock: `Base #${currentBlock.toLocaleString()} (200ms/块)`,
      lasnaNote: `当前监控态：${strategy.lasnaState}`,
      baseNote:
        strategy.status === 'ACTIVE'
          ? `下次最早执行：${strategy.nextExecText}`
          : `当前状态 ${strategy.status}，未花本金安全留存本链`,
    },
    {
      id: `n5-${strategy.id}`,
      stage: 'REMAINING',
      title: strategy.status === 'CANCELLED' ? '5 · 已终止待提现' : `5 · 剩余 ${remainingSlices} 期`,
      subtitle: `${formatUsd(unspentUsd)} 在库隔离`,
      tone: 'neutral',
      originChain: 'Base Sepolia (84532)',
      originBlock: '零锁仓随时可退',
      lasnaNote:
        strategy.idleEst > 0
          ? '等待期资金正在 ERC-4626 赚取复利，受 90% 利用率抢跑撤回保护'
          : '100% 纯托管留存 Base 主金库，零外部借贷风险',
      baseNote: '任何时刻均可 2 步取消并原路提回 owner / Safe，无需前端许可',
    },
  ];

  const activeDetail = selectedNodeIdx !== null ? nodes[selectedNodeIdx] : null;

  return (
    <div style={{ marginTop: 6 }}>
      {/* Top Guardrail Band */}
      <div className="guardrail-band">
        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>常驻跨链护栏带：</span>
        {strategy.watchedSourceBadges.map((b) => (
          <span
            key={b}
            className={`chain-pill ${
              b.includes('ETH L1') ? 'l1' : b.includes('Unichain') ? 'unichain' : 'base'
            }`}
          >
            {b}
          </span>
        ))}
        <GuardrailRules />
        {strategy.signals.map((sig) => (
          <span
            key={sig}
            style={{
              fontSize: 10.5,
              color: 'var(--text-muted)',
              padding: '1px 6px',
              borderRadius: 4,
              background: '#161a18',
              border: '1px solid #232926',
            }}
          >
            {sig}
          </span>
        ))}
      </div>

      {/* 5-Node Compressed Milestone Track */}
      <div className="milestone-track">
        {nodes.map((node, idx) => {
          const isSelected = selectedNodeIdx === idx;
          const guardClass =
            idx === 2 && latestGuard
              ? latestGuard.tone === 'red'
                ? 'guard-pause'
                : 'guard-hit'
              : '';
          return (
            <button
              type="button"
              key={node.id}
              onClick={() => setSelectedNodeIdx(isSelected ? null : idx)}
              className={`milestone-node ${isSelected ? 'selected' : ''} ${guardClass}`}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  fontSize: 11.5,
                  fontWeight: 600,
                  color:
                    node.tone === 'red'
                      ? 'var(--red-300)'
                      : node.tone === 'amber'
                        ? 'var(--amber-300)'
                        : node.tone === 'emerald'
                          ? 'var(--emerald-400)'
                          : 'var(--text-primary)',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {node.title}
                </span>
                {idx === 3 && strategy.status === 'ACTIVE' && <span className="pulse-dot" />}
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 10.5,
                  color: 'var(--text-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {node.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Expandable Causal Evidence Panel */}
      {activeDetail && (
        <div
          className="surface-sub"
          style={{
            marginTop: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: '#fff' }}>
              节点因果核验 · {activeDetail.title}
            </strong>
            <button
              type="button"
              onClick={() => setSelectedNodeIdx(null)}
              className="btn-link"
              style={{ fontSize: 11, color: 'var(--text-muted)' }}
            >
              收起 ✕
            </button>
          </div>
          <div className="grid-3" style={{ fontSize: 11 }}>
            <div>
              <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>1 · 源链事件坐标</div>
              <div className="mono" style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                {activeDetail.originChain} · {activeDetail.originBlock}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>2 · Reactive Lasna 判定</div>
              <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                {activeDetail.lasnaNote}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>3 · Base 金库结果</div>
              <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                {activeDetail.baseNote}
              </div>
            </div>
          </div>
          {(activeDetail.ruleMatched ||
            activeDetail.savedExecutionLossUsd !== undefined ||
            activeDetail.isolatedCapitalUsd !== undefined) && (
            <div
              style={{
                paddingTop: 6,
                borderTop: '1px solid var(--border-card)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 14,
                fontSize: 11,
                color: 'var(--text-muted)',
              }}
            >
              {activeDetail.ruleMatched && (
                <span>
                  命中规则：<code className="mono" style={{ color: '#fff' }}>{activeDetail.ruleMatched}</code>
                </span>
              )}
              {activeDetail.savedExecutionLossUsd !== undefined && (
                <span>
                  当拍规避冲击磨损：
                  <strong className="mono" style={{ color: 'var(--emerald-400)', marginLeft: 4 }}>
                    +{formatUsd(activeDetail.savedExecutionLossUsd)}
                  </strong>
                </span>
              )}
              {activeDetail.isolatedCapitalUsd !== undefined && (
                <span>
                  锁仓隔离未花本金：
                  <strong className="mono" style={{ color: '#fff', marginLeft: 4 }}>
                    {formatUsd(activeDetail.isolatedCapitalUsd)}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
