'use client';

import React, { useState } from 'react';
import type { LedgerEntry, PoolSpec, RouteKey } from '../../lib/sentinel-types';

interface WatchlistViewProps {
  pools: PoolSpec[];
  onToggleWatch: (id: string) => void;
  onAddCustomPool: (addr: string) => void;
  onSelectForBuilder: (id: string) => void;
}

export function WatchlistView({
  pools,
  onToggleWatch,
  onAddCustomPool,
  onSelectForBuilder,
}: WatchlistViewProps) {
  const [addrInput, setAddrInput] = useState('');

  const handleAdd = () => {
    const trimmed = addrInput.trim();
    if (!trimmed) return;
    onAddCustomPool(trimmed);
    setAddrInput('');
  };

  return (
    <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 16, color: '#fff' }}>
            跨链标的与观察池注册库（Base 执行池 + ETH L1 / Unichain 观察源）
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
            管理本链可部署池与跨链观察参考池；新粘贴的合约地址在接入实时 RPC 读取前会诚实标记为「待链上体检」，绝不伪造储备数据。
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            id="watchlist-custom-addr"
            type="text"
            value={addrInput}
            onChange={(e) => setAddrInput(e.target.value)}
            placeholder="粘贴 0x... 池或锁仓合约地址登记观察"
            className="input mono"
            style={{ width: 280 }}
          />
          <button type="button" onClick={handleAdd} className="btn btn-primary">
            + 登记观察源
          </button>
        </div>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>标的 / 所在链</th>
              <th>储备深度</th>
              <th>100 U 冲击估算</th>
              <th>2% 砸盘推荐红线</th>
              <th>角色与状态</th>
              <th style={{ textAlign: 'right' }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {pools.map((p) => {
              const isPending = p.mode === 'PENDING_INSPECT';
              const dx = 100;
              const dy = !isPending && p.r0 > 0 ? (dx * 0.997 * p.r1) / (p.r0 + dx * 0.997) : 0;
              const s0 = !isPending && p.r1 > 0 ? p.r0 / p.r1 : 0;
              const avgImp =
                !isPending && dy > 0 && s0 > 0 ? ((dx / dy - s0) / s0) * 100 : 0;
              const whale2Pct = !isPending ? (Math.sqrt(1.02) - 1) * p.r1 : 0;

              return (
                <tr key={p.id}>
                  <td>
                    <div style={{ fontWeight: 600, color: '#fff' }}>{p.pair}</div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {p.chainLabel} · {p.address}
                    </div>
                  </td>
                  <td className="mono">
                    {isPending
                      ? '待连接 RPC 读取'
                      : `${p.r0.toLocaleString()} ${p.sym0}`}
                  </td>
                  <td className="mono">
                    {isPending ? '—' : `${avgImp.toFixed(2)}%`}
                  </td>
                  <td className="mono">
                    {isPending ? '—' : `${whale2Pct.toFixed(2)} ${p.sym1}`}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        p.mode === 'DEPLOYABLE'
                          ? 'badge-emerald'
                          : isPending
                            ? 'badge-amber'
                            : ''
                      }`}
                    >
                      {p.badgeLabel}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => onToggleWatch(p.id)}
                        className="btn btn-neutral"
                      >
                        {p.watched ? '✓ 监视中' : '+ 监视'}
                      </button>
                      {p.mode === 'DEPLOYABLE' && (
                        <button
                          type="button"
                          onClick={() => onSelectForBuilder(p.id)}
                          className="btn btn-primary"
                        >
                          去建策略
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface StatementsViewProps {
  ledger: LedgerEntry[];
  source: LedgerEntry["provenance"];
  onSource: (value: LedgerEntry["provenance"]) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onNavigate?: (r: RouteKey) => void;
}

export function StatementsView({
  ledger, source, onSource,
  onExportCsv,
  onExportJson,
}: StatementsViewProps) {
  return (
    <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 16, color: '#fff' }}>
            确定性跨链对账流水（严格区分实盘归档与会话演练）
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
            去重坐标 <code className="mono">chainId:txHash:logIndex</code>；TX_GROUP 表示交易级汇总。
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <label>账本 <select value={source} onChange={e=>onSource(e.target.value as LedgerEntry["provenance"])}>
            <option>SIMULATED_SESSION</option><option>ARCHIVE_RUN003</option>
          </select></label>
          <button type="button" onClick={onExportCsv} className="btn btn-primary">
            导出 CSV (BOM)
          </button>
          <button type="button" onClick={onExportJson} className="btn btn-neutral">
            导出 JSON
          </button>
        </div>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>时间 / 批次</th>
              <th>策略</th>
              <th>链与事件</th>
              <th>资产变动</th>
              <th>链上坐标 &amp; 来源分级</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((row) => (
              <tr key={row.id}>
                <td className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {row.ts}
                </td>
                <td className="mono" style={{ fontWeight: 600, color: '#fff' }}>
                  {row.strategyTag}
                </td>
                <td>{row.event}</td>
                <td className="mono" style={{ color: '#fff' }}>
                  {row.amountDelta}
                </td>
                <td>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    {row.coordinate}
                  </span>{' '}
                  <span
                    className={`badge ${
                      row.provenance === 'ARCHIVE_RUN003' ? 'badge-emerald' : ''
                    }`}
                    style={{ fontSize: 9.5, marginLeft: 4 }}
                  >
                    {row.provenance}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
