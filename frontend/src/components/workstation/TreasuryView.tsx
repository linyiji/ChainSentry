'use client';

import React, { useState } from 'react';
import {
  computeCorePolicyHash,
  calcTreasuryDistribution,
  computeCrossChainBundleHash,
  formatTokenAmount,
  formatUsd,
} from '../../lib/sentinel-core';
import type {
  PoolSpec,
  StrategyRecord,
  TreasuryProposal,
  WatchedSourceSpec,
} from '../../lib/sentinel-types';
import { StrategyCard } from './StrategyCard';

interface TreasuryViewProps {
  pools: PoolSpec[];
  watchedSources: WatchedSourceSpec[];
  treasurySafe: string;
  threshold: number;
  signers: string[];
  balances: Record<string, number>;
  proposal: TreasuryProposal | null;
  strategies: StrategyRecord[];
  currentBlock: number;
  nowMs: number;
  onCreateProposal: (p: Omit<TreasuryProposal, 'id' | 'approvals'>) => void;
  onSignProposal: (signerIdx: number) => void;
  onCancelProposal: () => void;
  onExecuteProposal: () => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
  onCancel: (id: number) => void;
  onWithdraw: (id: number) => void;
  onClaimShares: (id: number) => void;
  onTopUp: (id: number) => void;
  onOpenSecurity: (id: number) => void;
  onOpenDisclosure: (s: StrategyRecord) => void;
}

export function TreasuryView({
  pools,
  watchedSources,
  treasurySafe,
  threshold,
  signers,
  balances,
  proposal,
  strategies,
  currentBlock,
  nowMs,
  onCreateProposal,
  onSignProposal,
  onCancelProposal,
  onExecuteProposal,
  onPause,
  onResume,
  onCancel,
  onWithdraw,
  onClaimShares,
  onTopUp,
  onOpenSecurity,
  onOpenDisclosure,
}: TreasuryViewProps) {
  const deployablePools = pools.filter((p) => p.mode === 'DEPLOYABLE');
  const [poolId, setPoolId] = useState(deployablePools[0]?.id ?? 'base-run003');
  const [amount, setAmount] = useState<number>(10);
  const [slices, setSlices] = useState<number>(20);
  const [hours, setHours] = useState<number>(6);
  const [impactCapPct, setImpactCapPct] = useState<number>(1.0);
  const [watchEthL1, setWatchEthL1] = useState<boolean>(true);
  const [watchUnichainShadow, setWatchUnichainShadow] = useState<boolean>(true);

  const selectedPool = deployablePools.find((p) => p.id === poolId) ?? deployablePools[0];
  const sellSym = selectedPool.sym1;
  const availBal = balances[sellSym] ?? 0;

  const calc = calcTreasuryDistribution({
    pool: selectedPool,
    amount,
    slices,
    hours,
    impactCapPct,
  });

  const activeSourcesForTreasury = watchedSources.map((s) => {
    if (s.id === 'src-l1-deep' || s.id === 'src-l1-vesting') return { ...s, enabled: watchEthL1 };
    if (s.id === 'src-unichain-shadow') return { ...s, enabled: watchUnichainShadow };
    return s;
  });

  const coreHash = computeCorePolicyHash({yieldEnabled:false,direction:"DISTRIBUTE",signals:[],amount,slices,
    intervalSeconds:hours*3600,decimals:18,hotSlices:0,impactCap:impactCapPct});
  const bundleHash = computeCrossChainBundleHash(
    coreHash,
    activeSourcesForTreasury
  );

  const watchedBadges = [
    `Base 本池冲击 ≤${impactCapPct}%`,
    ...(watchEthL1 ? ['ETH L1 主池闪崩停售', 'ETH L1 增发/解锁停售'] : []),
    ...(watchUnichainShadow ? ['Unichain 影子池抛压联动停售'] : []),
  ];

  const signedCount = proposal ? proposal.approvals.filter(Boolean).length : 0;
  const readyToExec = Boolean(proposal && signedCount >= threshold);

  const blockReasons: string[] = [];
  if (amount <= 0) blockReasons.push('请输入大于 0 的出货数量。');
  else if (amount > availBal) {
    blockReasons.push(
      `Safe 多签余额不足：计划卖出 ${formatTokenAmount(amount, sellSym)} ${sellSym}，当前可用 ${formatTokenAmount(availBal, sellSym)}。`
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Institutional B2B Header */}
      <div
        className="surface"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 16,
        }}
      >
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-emerald">机构 / 项目方金库主线</span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              跨链护盘出货 + 社区可验证承诺 (Proof-of-Non-Dumping)
            </span>
          </div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 600, color: '#fff' }}>
            受保护分批出货台：不砸穿自家池子，也不背“暗箱砸盘”黑锅
          </h2>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            按池深约束拆分每期卖出量；同时由 Reactive Lasna 跨链盯住 ETH 主网与 L2 同名池——一旦市场出现外部恐慌砸盘或抽池，1 秒自动停售护盘，并生成可公开给社区查验的链上承诺卡。
          </p>
        </div>

        <div className="surface-sub" style={{ minWidth: 240, fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>Safe 多签金库</span>
            <span className="mono" style={{ color: '#fff' }}>{treasurySafe}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ color: 'var(--text-muted)' }}>门限签名</span>
            <span className="mono" style={{ color: 'var(--emerald-400)' }}>
              {threshold} / {signers.length}
            </span>
          </div>
          {Object.entries(balances).map(([sym, val]) => (
            <div key={sym} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
              <span style={{ color: 'var(--text-dim)' }}>{sym} 储备</span>
              <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                {formatTokenAmount(val, sym)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Stepper */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
        <span className={`badge ${!proposal ? 'badge-emerald' : ''}`}>
          1 · 配置出货与跨链护盘条件
        </span>
        <span style={{ color: 'var(--text-dim)' }}>→</span>
        <span className={`badge ${proposal && !readyToExec ? 'badge-emerald' : ''}`}>
          2 · Safe 多签审批 ({signedCount}/{threshold})
        </span>
        <span style={{ color: 'var(--text-dim)' }}>→</span>
        <span className={`badge ${readyToExec ? 'badge-emerald' : ''}`}>
          3 · 部署上链 &amp; 生成社区阳光公示卡
        </span>
      </div>

      {/* 2-Column Treasury Planner */}
      <div className="builder-layout">
        <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--emerald-400)' }}>
              STEP 01 · PROTECTED DISTRIBUTION PLAN
            </div>
            <h3 style={{ margin: '3px 0 0', fontSize: 15, color: '#fff' }}>
              出货参数与跨链护盘观察源
            </h3>
          </div>

          <div className="grid-2" style={{ fontSize: 12 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: 5 }}>
                Base 执行池（资金留存本链零跨桥）
              </label>
              <select
                id="tr-pool-select"
                disabled={Boolean(proposal)}
                value={poolId}
                onChange={(e) => setPoolId(e.target.value)}
                className="select"
              >
                {deployablePools.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.pair} ({p.chainLabel}) · 卖出 {p.sym1} 换回 {p.sym0}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  color: 'var(--text-muted)',
                  marginBottom: 5,
                }}
              >
                <span>计划出货总量 ({sellSym})</span>
                <span className="mono" style={{ color: 'var(--text-dim)' }}>
                  可用 {formatTokenAmount(availBal, sellSym)}
                </span>
              </label>
              <input
                id="tr-amount-input"
                type="number"
                min="0"
                step="0.5"
                disabled={Boolean(proposal)}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="input mono"
              />
            </div>

            <div>
              <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: 5 }}>
                拆分期数
              </label>
              <input
                id="tr-slices-input"
                type="number"
                min="1"
                max="500"
                disabled={Boolean(proposal)}
                value={slices}
                onChange={(e) => setSlices(Number(e.target.value))}
                className="input mono"
              />
            </div>

            <div>
              <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: 5 }}>
                执行间隔（小时）
              </label>
              <input
                id="tr-hours-input"
                type="number"
                min="1"
                max="168"
                disabled={Boolean(proposal)}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                className="input mono"
              />
            </div>

            <div>
              <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: 5 }}>
                单期价格冲击上限（%）
              </label>
              <input
                id="tr-cap-input"
                type="number"
                min="0.1"
                max="10"
                step="0.1"
                disabled={Boolean(proposal)}
                value={impactCapPct}
                onChange={(e) => setImpactCapPct(Number(e.target.value))}
                className="input mono"
              />
            </div>
          </div>

          <div
            style={{
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 600, color: '#fff' }}>
              跨链护盘停售条件（外链异动 → 1 秒暂停本链出货，绝不落井下石）
            </div>
            <label
              className="surface-sub"
              style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                disabled={Boolean(proposal)}
                checked={watchEthL1}
                onChange={(e) => setWatchEthL1(e.target.checked)}
                style={{ marginTop: 3, accentColor: 'var(--emerald-500)' }}
              />
              <div style={{ fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="chain-pill l1">ETH L1</span>
                  <strong style={{ color: '#fff' }}>监听以太坊主网深池抽水与锁仓合约释放</strong>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11.5, marginTop: 2 }}>
                  一旦主池深度回撤 ≥15% 或出现大额解锁冲击，自动暂停金库出货护盘。
                </div>
              </div>
            </label>

            <label
              className="surface-sub"
              style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                disabled={Boolean(proposal)}
                checked={watchUnichainShadow}
                onChange={(e) => setWatchUnichainShadow(e.target.checked)}
                style={{ marginTop: 3, accentColor: 'var(--emerald-500)' }}
              />
              <div style={{ fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="chain-pill unichain">Unichain</span>
                  <strong style={{ color: '#fff' }}>监听跨 L2 同代币影子池恐慌抛压</strong>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11.5, marginTop: 2 }}>
                  外链同名池单笔砸盘 ≥2% 池深时联动停售，防止多链踩踏。
                </div>
              </div>
            </label>

            <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-dim)' }}>
              拟锁定跨链承诺哈希 (crossChainBundleHash): {bundleHash}
            </div>
          </div>
        </div>

        {/* Right Column: Impact Comparison + Safe Multisig */}
        <div className="sticky-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, color: '#fff' }}>
              恒定乘积池冲击对比（一次性砸盘 vs 受保护分批）
            </h3>
            <div className="grid-2" style={{ fontSize: 12 }}>
              <div className="surface-sub">
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>一次性市价砸出</div>
                <div className="mono" style={{ fontSize: 16, fontWeight: 600, color: '#fff', marginTop: 4 }}>
                  {formatUsd(calc.oneShotOutUsd)}
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--red-300)', marginTop: 2 }}>
                  瞬时砸盘冲击 {calc.oneShotImpactPct.toFixed(2)}%
                </div>
              </div>

              <div
                className="surface-sub"
                style={{ borderColor: 'var(--emerald-border)', background: '#141d19' }}
              >
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  受保护分批 · {slices} 期
                </div>
                <div className="mono" style={{ fontSize: 16, fontWeight: 600, color: '#fff', marginTop: 4 }}>
                  {formatUsd(calc.slicedNetUsd)}
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: 11,
                    color: calc.capSatisfied ? 'var(--emerald-400)' : 'var(--amber-300)',
                    marginTop: 2,
                  }}
                >
                  单期冲击 {calc.perSliceImpactPct.toFixed(2)}%
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              {calc.netAdvantageUsd >= 0 ? (
                <>
                  预计比一次性直接砸出多收回{' '}
                  <strong className="mono" style={{ color: 'var(--emerald-400)' }}>
                    +{formatUsd(calc.netAdvantageUsd)}
                  </strong>
                </>
              ) : (
                <>
                  当前单量较小，扣除分批 Gas 后净差额{' '}
                  <strong className="mono">{formatUsd(calc.netAdvantageUsd)}</strong>
                </>
              )}
              （已扣 {slices} 期执行 Gas {formatUsd(calc.execGasUsd)} 与 10 bps 协议费{' '}
              {formatUsd(calc.protocolFeeUsd)}，全程约 {calc.totalDays.toFixed(1)} 天）。
            </div>

            {!calc.capSatisfied && !proposal && (
              <div
                className="surface-sub"
                style={{
                  borderColor: 'var(--amber-border)',
                  background: 'var(--amber-tint)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 11.5,
                  color: 'var(--amber-300)',
                }}
              >
                <span>
                  单期冲击 {Math.abs(calc.perSliceImpactPct).toFixed(2)}% 超出 {impactCapPct}% 上限，建议拆至{' '}
                  {calc.recommendedSlices??"超过 1000"} 期。
                </span>
                {calc.recommendedSlices != null && (
                  <button
                    type="button"
                    onClick={() => setSlices(calc.recommendedSlices??slices)}
                    className="btn btn-amber"
                  >
                    采用 {calc.recommendedSlices} 期
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--emerald-400)' }}>
                STEP 02–03 · SAFE MULTISIG EXECUTION
              </div>
              <h3 style={{ margin: '3px 0 0', fontSize: 14.5, color: '#fff' }}>
                Safe 多签审批与上链锁定
              </h3>
            </div>

            {!proposal ? (
              <>
                {blockReasons.length > 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--amber-300)' }}>
                    {blockReasons.map((r) => (
                      <div key={r}>• {r}</div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  disabled={blockReasons.length > 0}
                  onClick={() =>
                    onCreateProposal({
                      poolId: selectedPool.id,
                      sym: sellSym,
                      amount,
                      slices,
                      hours,
                      impactCapPct,
                      bundleHash, coreHash,
                      watchedBadges,
                    })
                  }
                  className="btn btn-primary btn-lg"
                  style={{ width: '100%' }}
                >
                  生成 Safe 多签提案（需 {threshold}/{signers.length} 签名）
                </button>
              </>
            ) : (
              <>
                <div className="surface-sub" style={{ fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>提案号</span>
                    <span className="mono" style={{ color: '#fff' }}>{proposal.id}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                    <span style={{ color: 'var(--text-muted)' }}>锁定参数</span>
                    <span className="mono">
                      {proposal.amount} {proposal.sym} · {proposal.slices}期 · 每{proposal.hours}h
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {signers.map((sg, idx) => (
                    <div
                      key={sg}
                      className="surface-sub"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        fontSize: 12,
                      }}
                    >
                      <span>{sg}</span>
                      {proposal.approvals[idx] ? (
                        <span style={{ color: 'var(--emerald-400)', fontSize: 11.5 }}>✓ 已签名</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSignProposal(idx)}
                          className="btn btn-neutral"
                        >
                          模拟多签确认
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!readyToExec}
                  onClick={onExecuteProposal}
                  className="btn btn-primary btn-lg"
                  style={{ width: '100%' }}
                >
                  {readyToExec
                    ? '执行 Safe 提案 · 部署并生成阳光公示卡'
                    : `等待多签确认 (${signedCount}/${threshold})`}
                </button>
                <button
                  type="button"
                  onClick={onCancelProposal}
                  className="btn-link"
                  style={{ color: 'var(--text-muted)', textAlign: 'center' }}
                >
                  撤销提案以修改参数
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Active Treasury Strategies */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3
            style={{
              margin: 0,
              fontSize: 12,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--text-muted)',
            }}
          >
            运行中的金库受保护出货计划
          </h3>
          <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
            点击卡片右上角「阳光出货公示卡」可一键生成对社区披露凭证
          </span>
        </div>

        {strategies.length === 0 ? (
          <div className="surface" style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
            暂无运行中的金库出货计划。上方生成并通过 2/3 Safe 多签后将在此处实时跟踪，并支持跨链演练。
          </div>
        ) : (
          strategies.map((s) => (
            <StrategyCard
              key={s.id}
              strategy={s}
              currentBlock={currentBlock}
              illiquidMode={false}
              nowMs={nowMs}
              safeThresholdLabel={`${threshold}/${signers.length}`}
              onPause={onPause}
              onResume={onResume}
              onCancel={onCancel}
              onWithdraw={onWithdraw}
              onClaimShares={onClaimShares}
              onTopUp={onTopUp}
              onOpenSecurity={onOpenSecurity}
              onOpenDisclosure={onOpenDisclosure}
            />
          ))
        )}
      </div>
    </div>
  );
}
