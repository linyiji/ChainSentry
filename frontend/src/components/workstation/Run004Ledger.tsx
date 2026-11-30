"use client";

import ledger from "../../frozen/evidence/run-004/cost-ledger.json";
import { networks } from "../../lib/network";

const chainNames: Record<number, string> = {
  [networks.baseSepolia.chainId]: "Base",
  [networks.unichainSepolia.chainId]: "Unichain",
  [networks.reactiveLasna.chainId]: "Lasna",
};

export default function Run004Ledger() {
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(ledger, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "run-004-cost-ledger.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details className="show-ledger"><summary>全部 {ledger.transactions.length} 笔交易 · 原始成本账本</summary>
    <button onClick={download}>下载完整 JSON</button>
    <p>费用与转账金额以各链原生资产的最小单位 wei 记录。</p>
    {ledger.transactions.map(tx => <details key={tx.chainId + tx.txHash}>
      <summary>{chainNames[tx.chainId]} · {tx.stage} · #{tx.blockNumber} · {tx.txHash.slice(0, 10)}…</summary>
      <dl>{Object.entries(tx).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value == null ? "—" : String(value)}</dd></div>)}</dl>
    </details>)}
  </details>;
}
