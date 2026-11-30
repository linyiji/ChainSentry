import { explorerHref } from "./explorer";
import { ArchiveLedger, Reconciliation } from "./Forensics";
import { Localized, useCopy } from "./locale";
import { compactDescription } from "./trade-context";
import { ReceiptLedger } from "./ReceiptLedger";
import { useState } from "react";
import { books, download, usdText } from "../../lib/ledger";
import { ARCHIVE_PROTECTION_RECORDS } from "../../lib/initial-data";
import data from "../../frozen/evidence/run-004/summary.json";
import { mine, update, useSession } from "./model";
import { Stats } from "./Builder";
import { formatUnits } from "viem";
import { networks } from "../../lib/network";
export function Archive({
  idx,
  choose,
  view,
  go,
  proof,
  comparison,
}: {
  idx: number;
  choose: (i: number) => void;
  comparison?: React.ReactNode;
  view: string;
  go: (v: string) => void;
  proof: () => void;
}) {
  const t = useCopy();
  const b = books[idx],
    fact = ARCHIVE_PROTECTION_RECORDS[idx === 0 ? 1 : 0];
  return (
    <Localized>
      {
        <>
          <div className="ws-tabs">
            {books.map((x, i) => (
              <button
                key={x.id}
                aria-pressed={idx === i}
                onClick={() => choose(i)}
              >
                #{i} · {i ? "跨链巨鲸熔断" : "本地池深复核"}
              </button>
            ))}
          </div>
          {comparison}
          <section className="ws-panel">
            <small>ARCHIVE_RUN003 · Path {idx ? "B" : "A"}</small>
            <h2>
              {fact.strategyLabel} · {b.status}
            </h2>
            <p>
              mUSDC → mWETH ·{" "}
              {idx
                ? "Base 本地池 → Lasna → Base Sepolia"
                : "Base 本地池 → Base 本地复核"}
            </p>
            <p>{fact.description}</p>
            <Stats
              rows={[
                ["已支出", usdText(b.spent)],
                ["成功执行", String(b.fills) + " 次"],
                ["计入保护本金", usdText(b.protected)],
                ["配置版本", String(b.version)],
              ]}
            />
            <p>策略资金以 Base 回执为准。监听和付款方读数按归档窗口核对。</p>
            {view !== "proof" && (
              <div className="ws-tabs">
                <button onClick={proof}>查看归档凭证</button>
                <button onClick={() => go("ledger")}>归档账单 →</button>
              </div>
            )}
          </section>
          {view !== "overview" && (
            <section className="ws-panel">
              <h2>事件与来源坐标</h2>
              {b.rows.map((r, ordinal) => (
                <details
                  key={r.id + "-" + r.block + "-" + r.index + "-" + ordinal}
                >
                  <summary>
                    {compactDescription(t(...r.summary))} · #{r.block}
                  </summary>
                  <p>{t(...r.summary)}</p>
                  {r.hops.map((h, i) => (
                    <p key={i}>
                      {t(...h.role)} · {h.chain} #{h.block} ·{" "}
                      {h.index < 0 ? "交易级" : "log " + h.index}
                      <br />
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={explorerHref(
                          (h.chain === "Base"
                            ? networks.baseSepolia.explorerTxUrl
                            : networks.reactiveLasna.explorerTxUrl) + h.hash,
                        )}
                      >
                        {h.hash} ↗
                      </a>
                    </p>
                  ))}
                </details>
              ))}
            </section>
          )}
        </>
      }
    </Localized>
  );
}
const categories = ["全部", "建单与交割", "风控与拦截", "治理与结算"];
export function Statements({
  go,
  live,
}: {
  go: (v: string) => void;
  live: React.ReactNode;
}) {
  const s = useSession(),
    [category, C] = useState(0),
    source = s.source;
  const isLive = source === "run004",
    arch = source === "run003",
    wallet = source === "wallet";
  const rows = isLive
    ? data.rounds.flatMap((r) => [
        {
          id: r.label,
          ts: r.blockSeconds + " 秒",
          strategyTag: "#" + r.strategyId,
          event:
            r.branch === "A"
              ? "撤池硬暂停"
              : r.branch === "B"
                ? "生息撤回"
                : "本地复核",
          amountDelta: r.netRedeemedRaw
            ? "赎回 " + formatUnits(BigInt(r.netRedeemedRaw), 6) + " mUSDC"
            : r.spentDeltaRaw != null
              ? "扣款 " + formatUnits(BigInt(r.spentDeltaRaw), 6) + " mUSDC"
              : "nonce " + r.nonce?.join(" → "),
          coordinate: r.hops.map((h) => h.txHash).join(" → "),
          category: 2,
          provenance: data.dataSource,
        },
        ...(r.failedTickets ?? []).map((t) => ({
          id: t.txHash,
          ts: "周期 " + t.cycle,
          strategyTag: "#" + r.strategyId,
          event: "CallbackFailure",
          amountDelta: "回调失败",
          coordinate: t.txHash,
          category: 2,
          provenance: data.dataSource,
        })),
      ])
    : s.sim.ledger
        .filter(
          (r) =>
            !wallet ||
            (s.walletConnected &&
              mine(s, true).some((y) => r.strategyTag === "#" + y.id)),
        )
        .map((r) => ({
          ...r,
          category: /创建|Safe|定投交割/.test(r.event)
            ? 1
            : /结算|手动|恢复|补给/.test(r.event)
              ? 3
              : 2,
        }));
  const filtered = rows.filter(
    (r) => category === 0 || r.category === category,
  );
  return (
    <Localized>
      {
        <>
          <div className="ws-tabs">
            {(
              [
                ["sim", "交互沙盒流水"],
                ["wallet", "我的账户流水"],
                ["run004", "Run 004 结算对账"],
                ["run003", "Run 003 归档账本"],
              ] as const
            ).map(([k, n]) => (
              <button
                key={k}
                aria-pressed={source === k}
                onClick={() => {
                  C(0);
                  update((t) => ({ ...t, source: k }));
                }}
              >
                {n}
              </button>
            ))}
          </div>
          {isLive && (
            <>
              {live}
              <Reconciliation />
              <ReceiptLedger />
              <section className="ws-panel">
                <h2>三策略资金核对</h2>
                {data.rounds.map((r) => (
                  <div className="ws-rule" key={r.label}>
                    <b>
                      #{r.strategyId} · {r.state}
                    </b>
                    <span>
                      保护前热桶 {formatUnits(BigInt(r.hotBeforeRaw), 6)} →{" "}
                      {formatUnits(BigInt(r.hotAfterRaw), 6)} mUSDC
                    </span>
                  </div>
                ))}
              </section>
            </>
          )}
          {arch ? (
            <ArchiveLedger />
          ) : (
            <section className="ws-panel">
              <div className="ws-panel-head">
                <h2>{isLive ? "保护回执索引" : "事件流水"}</h2>
                <button
                  onClick={() =>
                    download(
                      "chainsentry-" + source + "-ledger.json",
                      JSON.stringify(
                        {
                          dataSource: isLive
                            ? "ONCHAIN_LIVE"
                            : "SIMULATED_SESSION",
                          category: categories[category],
                          scope: wallet ? s.walletRole : source,
                          ...(isLive && category === 0
                            ? { settlement: data.settlement }
                            : {}),
                          rows: filtered,
                        },
                        null,
                        2,
                      ),
                      "application/json",
                    )
                  }
                >
                  导出当前账单 JSON ↓
                </button>
              </div>
              <div className="ws-tabs">
                {categories.map((k, i) => (
                  <button
                    key={k}
                    aria-pressed={category === i}
                    onClick={() => C(i)}
                  >
                    {k}
                  </button>
                ))}
              </div>
              {filtered.map((r) => (
                <details key={r.id}>
                  <summary>
                    {r.strategyTag} · {compactDescription(r.event)}{" "}
                    <small>{r.amountDelta}</small>
                  </summary>
                  <p>
                    {r.ts} · {r.provenance} · {r.event}
                  </p>
                  <code>{r.coordinate}</code>
                </details>
              ))}
              {!filtered.length && (
                <p>
                  当前范围内没有流水。
                  {!arch && !isLive && (
                    <button onClick={() => go("create")}>去建单 →</button>
                  )}
                </p>
              )}
            </section>
          )}
        </>
      }
    </Localized>
  );
}
