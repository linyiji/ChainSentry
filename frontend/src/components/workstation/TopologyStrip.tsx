'use client';

import React, { useState } from 'react';
import type { DrawerKind, RouteKey } from '../../lib/sentinel-types';

export type ConduitStatusMode = 'calm' | 'cross_l1' | 'risk' | 'recall' | 'degraded';

interface TopologyStripProps {
  mode: ConduitStatusMode;
  statusMessage: string;
  scannedBlocks24h: number;
  filteredSpikesCount: number;
  yieldUtilBps: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onNavigate: (route: RouteKey) => void;
  onOpenDrawer: (drawer: DrawerKind) => void;
}

export function TopologyStrip({
  mode,
  statusMessage,
  scannedBlocks24h,
  filteredSpikesCount,
  yieldUtilBps,
  expanded,
  onToggleExpand,
  onNavigate,
  onOpenDrawer,
}: TopologyStripProps) {
  const [inspectedNode, setInspectedNode] = useState<string | null>(null);

  const l1Stroke = mode === 'cross_l1' ? '#ef4444' : '#38bdf8';
  const baseStroke = mode === 'risk' ? '#ef4444' : mode === 'degraded' ? '#f59e0b' : '#10b981';
  const yieldStroke = mode === 'recall' ? '#f59e0b' : '#10b981';
  const cbStroke =
    mode === 'cross_l1' || mode === 'risk'
      ? '#ef4444'
      : mode === 'degraded'
        ? '#525c57'
        : '#34d399';

  const nodeDetails: Record<
    string,
    { text: string; actionLabel: string; action: () => void }
  > = {
    l1Deep: {
      text: 'ETH L1 主流动性深池 (11155111)：在套利搬砖传导到 Base 之前，提前捕获主网抽池与暴跌并跨链锁死 Base 金库。',
      actionLabel: '配置跨链观察哨 →',
      action: () => onNavigate('builder'),
    },
    l1Unlock: {
      text: 'ETH L1 代币合约 / Vesting 解锁库：监听 Transfer(0x0) 异常增发或大额解锁转出，筹码跨桥砸盘前冻结接盘或停售护盘。',
      actionLabel: '查看构建器矩阵 →',
      action: () => onNavigate('builder'),
    },
    arbShadow: {
      text: 'Unichain 影子池 & Curve 锚定池：监听跨 L2 同名资产恐慌抛压及稳定币汇率脱锚。',
      actionLabel: '管理跨链池库 →',
      action: () => onNavigate('watchlist'),
    },
    basePool: {
      text: `Base 本地执行池 & ERC-4626 生息池：当前底池利用率 ${(yieldUtilBps / 100).toFixed(
        1
      )}%（≥90% 自动抢跑撤回热桶）。`,
      actionLabel: '查看对账记录 →',
      action: () => onNavigate('statements'),
    },
    lasnaHub: {
      text: 'Reactive Lasna 跨链状态机 (CrossChainSentinelReactive)：按 (chainId, contract, topic0) O(1) 引用计数订阅，永不触碰用户本金。',
      actionLabel: '查看双链运维油箱 →',
      action: () => onOpenDrawer('fuel'),
    },
    vault: {
      text: 'Base 非托管主金库 (StrategyVaultV2 + SentinelSignalRouter)：100% 本金留存本链零跨桥，内置 Option A 本地物理兜底。',
      actionLabel: '核验离线自救底牌 →',
      action: () => onOpenDrawer('security'),
    },
    agent: {
      text: 'DAO Safe 多签 & Zero-Custody MCP：为项目方输出阳光出货承诺卡，为 AI Agent 提供确定性硬护栏。',
      actionLabel: '打开 MCP 接口 →',
      action: () => onOpenDrawer('mcp'),
    },
  };

  const currentInfo = inspectedNode ? nodeDetails[inspectedNode] : null;

  return (
    <div className="surface-compact" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Calm 1-Line Patrol Workload Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span
            className="pulse-dot"
            style={{
              background:
                mode === 'cross_l1' || mode === 'risk'
                  ? '#ef4444'
                  : mode === 'recall' || mode === 'degraded'
                    ? '#f59e0b'
                    : '#10b981',
            }}
          />
          <strong style={{ color: '#fff' }}>全链先知值守中</strong>
          <span style={{ color: 'var(--text-dim)' }}>·</span>
          <span style={{ color: 'var(--text-secondary)' }}>{statusMessage}</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            24h 已巡检 {scannedBlocks24h.toLocaleString()} 块 · 已过滤 {filteredSpikesCount} 次异常毛刺 · 底池{' '}
            {(yieldUtilBps / 100).toFixed(1)}%
          </span>
          <button type="button" onClick={onToggleExpand} className="btn btn-neutral">
            {expanded ? '收起跨链拓扑 ▴' : '展开跨链观察拓扑 ▾'}
          </button>
        </div>
      </div>

      {/* Expandable Multi-Chain SVG Topology */}
      {expanded && (
        <div
          style={{
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <svg
              viewBox="0 0 920 220"
              style={{ width: '100%', minWidth: 680, height: 'auto', userSelect: 'none' }}
            >
              <text x="115" y="14" textAnchor="middle" fill="#68736d" fontSize="9.5" fontFamily="monospace">
                MULTI-CHAIN WATCHED SOURCES (跨链观察源)
              </text>
              <text x="460" y="14" textAnchor="middle" fill="#68736d" fontSize="9.5" fontFamily="monospace">
                REACTIVE LASNA HUB (状态机中枢)
              </text>
              <text x="808" y="14" textAnchor="middle" fill="#68736d" fontSize="9.5" fontFamily="monospace">
                BASE NON-CUSTODIAL LAYER (本链资金层)
              </text>

              {/* Left -> Center Wires */}
              <path
                d="M 224 46 C 292 46, 302 94, 366 94"
                stroke={l1Stroke}
                strokeWidth="1.8"
                fill="none"
                className={mode === 'cross_l1' ? 'wire-alert' : 'wire-calm'}
              />
              <path
                d="M 224 94 C 292 94, 302 108, 366 108"
                stroke={l1Stroke}
                strokeWidth="1.7"
                fill="none"
                className={mode === 'cross_l1' ? 'wire-alert' : 'wire-calm'}
              />
              <path
                d="M 224 142 C 292 142, 302 122, 366 122"
                stroke="#64748b"
                strokeWidth="1.4"
                fill="none"
                className="wire-idle"
              />
              <path
                d="M 224 190 C 292 190, 302 136, 366 136"
                stroke={mode === 'recall' ? yieldStroke : baseStroke}
                strokeWidth="1.8"
                fill="none"
                className={mode === 'risk' || mode === 'recall' ? 'wire-alert' : 'wire-calm'}
              />

              {/* Center -> Right Wires */}
              <path
                d="M 556 102 C 626 102, 636 66, 704 66"
                stroke={cbStroke}
                strokeWidth="1.9"
                fill="none"
                className={mode === 'cross_l1' || mode === 'risk' ? 'wire-alert' : 'wire-calm'}
              />
              <path
                d="M 556 128 C 626 128, 636 164, 704 164"
                stroke="#6ee7b7"
                strokeOpacity="0.6"
                strokeWidth="1.5"
                fill="none"
                className="wire-calm"
              />

              {/* Source Nodes */}
              <g onClick={() => setInspectedNode('l1Deep')} style={{ cursor: 'pointer' }}>
                <rect x="8" y="26" width="216" height="40" rx="8" fill="#13191c" stroke="#26404d" />
                <circle cx="22" cy="46" r="3.2" fill="#38bdf8" />
                <text x="33" y="43" fill="#f1f5f9" fontSize="11" fontWeight="600">
                  ETH L1 主流动性深池
                </text>
                <text x="33" y="57" fill="#7dd3fc" fontSize="9.5" fontFamily="monospace">
                  Chain 11155111 · 先知抽池预警
                </text>
              </g>

              <g onClick={() => setInspectedNode('l1Unlock')} style={{ cursor: 'pointer' }}>
                <rect x="8" y="74" width="216" height="40" rx="8" fill="#13191c" stroke="#26404d" />
                <circle cx="22" cy="94" r="3.2" fill="#38bdf8" />
                <text x="33" y="91" fill="#f1f5f9" fontSize="11" fontWeight="600">
                  ETH L1 代币解锁 / 增发库
                </text>
                <text x="33" y="105" fill="#7dd3fc" fontSize="9.5" fontFamily="monospace">
                  Mint / Vesting Unlock 监控
                </text>
              </g>

              <g onClick={() => setInspectedNode('arbShadow')} style={{ cursor: 'pointer' }}>
                <rect x="8" y="122" width="216" height="40" rx="8" fill="#131618" stroke="#272e33" />
                <circle cx="22" cy="142" r="3.2" fill="#94a3b8" />
                <text x="33" y="139" fill="#cbd5e1" fontSize="11" fontWeight="500">
                  Unichain 影子池 / Curve 锚定池
                </text>
                <text x="33" y="153" fill="#7c8782" fontSize="9.5" fontFamily="monospace">
                  跨 L2 砸盘 &amp; 稳定币脱锚源
                </text>
              </g>

              <g onClick={() => setInspectedNode('basePool')} style={{ cursor: 'pointer' }}>
                <rect x="8" y="170" width="216" height="40" rx="8" fill="#141917" stroke="#26352e" />
                <circle cx="22" cy="190" r="3.2" fill="#10b981" />
                <text x="33" y="187" fill="#eef2f0" fontSize="11" fontWeight="600">
                  Base 执行池 &amp; 生息底池
                </text>
                <text x="33" y="201" fill="#8a948f" fontSize="9.5" fontFamily="monospace">
                  40块净抛压 · 90% 防挤兑撤回
                </text>
              </g>

              {/* Center Hub */}
              <g onClick={() => setInspectedNode('lasnaHub')} style={{ cursor: 'pointer' }}>
                <rect x="366" y="74" width="190" height="84" rx="11" fill="#141c18" stroke="#10b981" strokeOpacity="0.55" />
                <circle cx="384" cy="96" r="3.5" fill="#10b981" />
                <text x="396" y="100" fill="#ffffff" fontSize="12" fontWeight="600">
                  Reactive Lasna 中枢
                </text>
                <text x="384" y="120" fill="#8fa399" fontSize="9.5" fontFamily="monospace">
                  CrossChainSentinelReactive
                </text>
                <text x="384" y="138" fill="#34d399" fontSize="9.5" fontFamily="monospace">
                  O(1) 多链订阅 · 零资金托管
                </text>
              </g>

              {/* Right Protected Targets */}
              <g onClick={() => setInspectedNode('vault')} style={{ cursor: 'pointer' }}>
                <rect x="704" y="38" width="208" height="58" rx="9" fill="#141917" stroke="#26352e" />
                <circle cx="720" cy="60" r="3.2" fill="#10b981" />
                <text x="731" y="63" fill="#ffffff" fontSize="11.5" fontWeight="600">
                  Base 非托管金库 &amp; 双桶
                </text>
                <text x="720" y="81" fill="#8a948f" fontSize="9.5" fontFamily="monospace">
                  零跨桥 · Option A · 逃生舱
                </text>
              </g>

              <g onClick={() => setInspectedNode('agent')} style={{ cursor: 'pointer' }}>
                <rect x="704" y="134" width="208" height="58" rx="9" fill="#141917" stroke="#252d2a" />
                <circle cx="720" cy="156" r="3.2" fill="#6ee7b7" />
                <text x="731" y="159" fill="#ffffff" fontSize="11.5" fontWeight="600">
                  DAO Safe 多签 / AI MCP
                </text>
                <text x="720" y="177" fill="#8a948f" fontSize="9.5" fontFamily="monospace">
                  阳光出货承诺卡 · 零私钥护栏
                </text>
              </g>
            </svg>
          </div>

          {currentInfo && (
            <div
              className="surface-sub"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>{currentInfo.text}</span>
              <button type="button" onClick={currentInfo.action} className="btn-link">
                {currentInfo.actionLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
