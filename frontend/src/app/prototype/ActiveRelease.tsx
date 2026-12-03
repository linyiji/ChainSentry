import { formatUnits } from "viem";
import current from "../../frozen/evidence/current.json";
import ledger from "../../frozen/evidence/run-004b/cost-ledger.json";
import runtime from "../../frozen/evidence/run-004b/verified-deployment.json";
import { networks } from "../../lib/network";
import { download } from "../../lib/ledger";
import { useCopy } from "./locale";
import { ReceiptLedger } from "./ReceiptLedger";

export function ActiveRelease({ view }: { view: string }) {
  const t = useCopy(),
    title = current.runId.toUpperCase();
  const passed = current.rounds.filter((r) => r.complete).length;
  const claims = current.settlement.claims;
  const total = (
    field: "principalAndYieldRaw" | "outputRaw",
    decimals: number,
  ) =>
    formatUnits(
      claims.reduce((sum, r) => sum + BigInt(r[field]), 0n),
      decimals,
    );
  return (
    <div className="ws-stack">
      <section className="ws-panel">
        <small>
          {title} · {current.status}
        </small>
        <h2>
          {view === "ledger"
            ? t("已结算的资金与费用", "Settled funds and fees")
            : view === "sentinel"
              ? t("跨链哨兵的实际响应", "How the sentinel responded")
              : t("已完成的公网策略", "Settled public strategies")}
        </h2>
        <div className="ws-data-row">
          <b>
            {passed}/{current.rounds.length} {t("分支通过", "branches passed")}
          </b>
          <b>
            {current.settlement.transactionCount} {t("笔交易", "transactions")}
          </b>
          <b>
            {current.settlement.residualsWei.every((v) => v === "0")
              ? "0 wei"
              : current.settlement.residualsWei.join(" / ")}{" "}
            {t("未归因差额", "unexplained")}
          </b>
        </div>
        <p>
          {t("共领回", "Claimed")} {total("principalAndYieldRaw", 6)} mUSDC +{" "}
          {total("outputRaw", 18)} mWETH
        </p>
      </section>
      {view !== "ledger" && (
        <section className="ws-panel ws-evidence-table">
          <h2>{t("三跳保护回执", "Protection receipts")}</h2>
          {current.rounds.map((r) => (
            <details key={r.label} open>
              <summary>
                #{r.strategyId} · {r.branch} · {r.state} · {r.blockSeconds}s
              </summary>
              <p>
                {r.branch === "A"
                  ? t(
                      "撤储后暂停，本次扣款",
                      "Paused after the drain. Debit during the shock",
                    ) +
                    ": " +
                    (r.spentDeltaRaw == null
                      ? "—"
                      : formatUnits(BigInt(r.spentDeltaRaw), 6)) +
                    " mUSDC"
                  : r.branch === "B"
                    ? t("净赎回", "Net redeemed") +
                      ": " +
                      (r.netRedeemedRaw == null
                        ? "—"
                        : formatUnits(BigInt(r.netRedeemedRaw), 6)) +
                      " mUSDC · " +
                      (r.sameVersionFillObserved
                        ? t(
                            "同版本后续成交",
                            "Subsequent fill at the same version",
                          )
                        : "—")
                    : t("本地复核解除告警", "Alert cleared on Base") +
                      " · " +
                      (r.softSkipBudgetReached ? "SoftSkipBudgetReached" : "—")}
              </p>
              <div className="ws-tabs">
                {r.hops.map((h, i) => (
                  <a key={h.url} href={h.url} target="_blank" rel="noreferrer">
                    {
                      [
                        t("源事件", "Origin"),
                        t("Lasna 派发", "Lasna dispatch"),
                        t("Base 保护", "Base protection"),
                      ][i]
                    }{" "}
                    #{h.block} ↗
                  </a>
                ))}
              </div>
            </details>
          ))}
        </section>
      )}
      {view === "sentinel" && (
        <section className="ws-panel ws-evidence-table">
          <h2>{t("已验证的部署", "Verified deployment")}</h2>
          <div className="ws-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("合约", "Contract")}</th>
                  <th>{t("地址", "Address")}</th>
                  <th>{t("运行时大小", "Runtime size")}</th>
                </tr>
              </thead>
              <tbody>
                {runtime.runtime
                  .filter((r) =>
                    ["vault", "router", "sentinel", "primaryGuardian"].includes(
                      r.label,
                    ),
                  )
                  .map((r) => (
                    <tr key={r.label}>
                      <td>
                        {
                          {
                            vault: "Base Vault",
                            router: "Base Router",
                            sentinel: "Lasna Sentinel",
                            primaryGuardian: "Lasna Primary Guardian",
                          }[r.label]
                        }
                      </td>
                      <td>
                        <a
                          href={
                            (r.chainId === networks.baseSepolia.chainId
                              ? networks.baseSepolia
                              : networks.reactiveLasna
                            ).explorerAddressUrl + r.address
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          {r.address} ↗
                        </a>
                      </td>
                      <td>{r.byteSize} B</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p>
            {t("期末无欠款的付款方", "Payers with zero closing debt")}{" "}
            {current.terminal.payers.filter((p) => p.debt === "0").length}/
            {current.terminal.payers.length} ·{" "}
            {t("动态监听已清理", "Dynamic watches cleared")}{" "}
            {current.terminal.clearedFilters}/{current.terminal.dynamicFilters}
          </p>
        </section>
      )}
      {view === "ledger" && (
        <section className="ws-panel">
          <h2>{t("账户对账", "Account reconciliation")}</h2>
          {ledger.wallets.map((w) => (
            <p key={w.chainId + w.address}>
              {w.chainId} · {w.address} · {w.unattributedDeltaWei} wei
            </p>
          ))}
          <div className="ws-table-wrap ws-evidence-table">
            <table>
              <thead>
                <tr>
                  <th>{t("网络", "Network")}</th>
                  <th>{t("一次性部署费", "Deployment fees")}</th>
                  <th>{t("服务净扣款", "Net service charges")}</th>
                </tr>
              </thead>
              <tbody>
                {current.settlement.chains.map((c) => (
                  <tr key={c.chainId}>
                    <td>
                      {c.chainId === networks.baseSepolia.chainId
                        ? "Base Sepolia"
                        : c.chainId === networks.reactiveLasna.chainId
                          ? "Reactive Lasna"
                          : "Unichain Sepolia"}{" "}
                      #{c.closingBlock}
                    </td>
                    <td>
                      {formatUnits(BigInt(c.deployFeeWei), 18)} {c.currency}
                    </td>
                    <td>
                      {formatUnits(BigInt(c.netServiceWei), 18)} {c.currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ReceiptLedger current />
          <button
            onClick={() =>
              download(
                "run-004b-cost-ledger.json",
                JSON.stringify(ledger, null, 2),
                "application/json",
              )
            }
          >
            {t("下载完整账本", "Download full ledger")}
          </button>
        </section>
      )}
    </div>
  );
}
