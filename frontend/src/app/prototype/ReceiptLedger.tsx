"use client";
import currentLedger from "../../frozen/evidence/run-004b/cost-ledger.json";
import { explorerHref } from "./explorer";
import { Localized, useCopy } from "./locale";

import { download } from "../../lib/ledger";
import { useState } from "react";
import archiveLedger from "../../frozen/evidence/run-004/cost-ledger.json";
import summary from "../../frozen/evidence/run-004/summary.json";
import { networks } from "../../lib/network";
const chains = [
  networks.unichainSepolia,
  networks.baseSepolia,
  networks.reactiveLasna,
];
const explorers = new Map(
  summary.rounds.flatMap((r) =>
    r.hops.map((h) => [h.chainId, h.url.slice(0, -h.txHash.length)] as const),
  ),
);
const stages: Record<string, string> = {
  deploy: "部署",
  funding: "注资",
  branchA: "硬熔断",
  branchB: "收益撤回",
  branchC: "波动自愈",
  cleanup: "收尾",
};
export function ReceiptLedger({ current = false }: { current?: boolean } = {}) {
  const ledger = current ? currentLedger : archiveLedger;
  const t = useCopy();
  const [chain, setChain] = useState("all"),
    [branch, setBranch] = useState("all");
  const [filter, setFilter] = useState("all"),
    [page, setPage] = useState(0);
  const rows = ledger.transactions.filter(
    (r) =>
      (filter === "all" ||
        (r.stage.startsWith("branch") ? "benchmark" : r.stage) === filter) &&
      (chain === "all" || String(r.chainId) === chain) &&
      (branch === "all" || r.stage === "branch" + branch),
  );
  const pages = Math.ceil(rows.length / 8);
  return (
    <Localized>
      {
        <details className="ws-receipts">
          <summary>核对逐笔回执 · {ledger.transactions.length} 笔</summary>
          <div className="ws-data-row">
            <label>
              阶段　
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">全部阶段</option>
                {["deploy", "funding", "benchmark", "cleanup"].map((s) => (
                  <option key={s} value={s}>
                    {s === "benchmark"
                      ? t("分支采证", "Benchmark")
                      : (stages[s] ?? s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("链", "Chain")}{" "}
              <select
                value={chain}
                onChange={(e) => {
                  setChain(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">{t("所有链", "All networks")}</option>
                {chains.map((n, i) => (
                  <option key={n.chainId} value={n.chainId}>
                    {["Unichain", "Base", "Lasna"][i]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("分支", "Branch")}{" "}
              <select
                value={branch}
                onChange={(e) => {
                  setBranch(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">{t("全部分支", "All branches")}</option>
                {["A", "B", "C"].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </label>
            <button
              onClick={() =>
                download(
                  (current ? "run004b" : "run004") + "-filtered-transactions.json",
                  JSON.stringify(
                    {
                      dataSource: "ONCHAIN_LIVE",
                      filters: { stage: filter, chain, branch },
                      transactions: rows,
                    },
                    null,
                    2,
                  ),
                  "application/json",
                )
              }
            >
              {t("导出筛选交易", "Export filtered transactions")}
            </button>
            <small>
              {rows.length} 笔 · 第 {pages ? page + 1 : 0}/{pages} 页
            </small>
          </div>
          {rows.slice(page * 8, page * 8 + 8).map((r) => (
            <div className="ws-data-row" key={r.chainId + r.txHash}>
              <div>
                <b>
                  {stages[r.stage] ?? r.stage} ·{" "}
                  {("labels" in r && Array.isArray(r.labels) ? r.labels.join(" / ") : "") || "交易"}
                </b>
                <small>
                  {r.chainId === chains[0].chainId
                    ? "Unichain"
                    : r.chainId === chains[1].chainId
                      ? "Base"
                      : "Lasna"}{" "}
                  #{r.blockNumber} · 费用 {r.nativeFeeWei} wei
                </small>
              </div>
              <details>
                <summary>
                  {t("归档交易明细", "Archived transaction details")}
                </summary>
                <pre>{JSON.stringify(r, null, 2)}</pre>
              </details>
              <a
                target="_blank"
                rel="noreferrer"
                href={explorerHref(explorers.get(r.chainId)! + r.txHash)}
              >
                {r.txHash.slice(0, 8)}…{r.txHash.slice(-5)} ↗
              </a>
            </div>
          ))}
          <div className="ws-actions">
            <button disabled={!page} onClick={() => setPage((p) => p - 1)}>
              上一页
            </button>
            <button
              disabled={page + 1 >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              下一页
            </button>
          </div>
        </details>
      }
    </Localized>
  );
}
