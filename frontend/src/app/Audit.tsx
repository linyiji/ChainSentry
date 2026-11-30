"use client";
import { settleAndReport } from "../core/workflows";
import { useState } from "react";
import {
  groups,
  download,
  tr,
  usdText,
  type Statement,
  type Lang,
  type Entry,
  exact,
} from "../lib/ledger";
import { networks } from "../lib/network";
export function Trace({ row, lang }: { row: Entry; lang: Lang }) {
  const t = tr(lang);
  return (
    <div className="hops">
      {row.hops.map((h, i) => (
        <div key={h.hash + h.index}>
          <small>
            {h.chain} · #{h.block}
          </small>
          <b>{t(...h.role)}</b>
          <a
            target="_blank"
            rel="noreferrer"
            href={
              (h.chain === "Base"
                ? networks.baseSepolia
                : networks.reactiveLasna
              ).explorerTxUrl + h.hash
            }
          >
            {h.hash.slice(0, 10)} ↗
          </a>
          {h.file && (
            <a href={"/run-003/" + h.file} target="_blank" rel="noreferrer">
              {t("原始回执", "Receipt")} ↗
            </a>
          )}
          {i < row.hops.length - 1 && <i>→</i>}
        </div>
      ))}
    </div>
  );
}
function exportBook(book: Statement, lang: Lang, format: string) {
  const t = tr(lang),
    names = [
      t("策略 ID", "Strategy ID"),
      t("配置版本", "Config version"),
      t("周期", "Cycle"),
      t("时间 UTC", "UTC timestamp"),
      t("控制序号", "Control sequence"),
      t("证据坐标", "Chain coordinates"),
      t("类别", "Category"),
      t("标签", "Label"),
      t("摘要", "Summary"),
      t("本金变动 mUSDC", "Principal delta mUSDC"),
      t("资产变动 mWETH", "Asset delta mWETH"),
      t("协议费 mUSDC", "Protocol fee mUSDC"),
      t("风控码", "Risk code"),
      t("保护本金 mUSDC", "Protected mUSDC"),
      t("Base 交易", "Base transactions"),
      t("Lasna 交易", "Lasna transactions"),
    ];
  const rows = book.rows.map((r) => [
    r.id,
    r.version,
    r.cycle,
    r.time ? new Date(r.time * 1000).toISOString() : "",
    String(r.seq),
    r.hops
      .map(
        (h) =>
          h.chain +
          " #" +
          h.block +
          " / " +
          h.hash +
          (h.index >= 0 ? " / " + h.index : ""),
      )
      .join(" | "),
    t(...groups[r.group]),
    r.tag,
    t(...r.summary),
    exact(r.cash, 6),
    exact(r.output, 18),
    exact(r.fee, 6),
    r.reason,
    r.protected === null ? "" : exact(r.protected, 6),
    ...["Base", "Lasna"].map((chain) =>
      r.hops
        .filter((h) => h.chain === chain)
        .map((h) => h.hash)
        .join(" "),
    ),
  ]);
  const bounds = book.observations.reduce<
    Record<string, { from: string; to: string }>
  >((result, o) => {
    if (o.blockNumber !== null) {
      const h = o.blockNumber,
        prior = result[o.chainId];
      result[o.chainId] = {
        from: !prior || BigInt(h) < BigInt(prior.from) ? h : prior.from,
        to: !prior || BigInt(h) > BigInt(prior.to) ? h : prior.to,
      };
    }
    return result;
  }, {});
  const window = book.window ?? bounds;
  names.push("dataSource", "observationWindow");
  rows.forEach((row) => row.push(book.dataSource, JSON.stringify(window)));
  const { brief } = settleAndReport(book);
  const csv = (v: string) => '"' + v.replaceAll('"', '""') + '"';
  download(
    (book.live ? "live-" + book.id : "run003-" + (book.sell ? "B" : "A")) +
      "-" +
      lang +
      "." +
      format,
    format === "csv"
      ? "\uFEFF" +
          [names, ...rows].map((r) => r.map(csv).join(",")).join("\r\n")
      : JSON.stringify(
          {
            ...brief,
            dataSource: book.dataSource,
            window,
            rows: rows.map((r) =>
              Object.fromEntries(names.map((n, i) => [n, r[i]])),
            ),
          },
          null,
          2,
        ),
    format === "csv" ? "text/csv;charset=utf-8" : "application/json",
  );
}
export function Audit({ book, lang }: { book: Statement; lang: Lang }) {
  const [filter, setFilter] = useState(-1),
    t = tr(lang);
  const [banner, setBanner] = useState("");
  const { brief } = settleAndReport(book);
  const protectedAmount =
    brief.protectedRaw === null
      ? t("未知", "unknown")
      : usdText(BigInt(brief.protectedRaw));
  const message = t(
    `本次观察记录了 ${brief.fills} 笔成交。已核算协议费 ${usdText(BigInt(brief.protocolFeesRaw))}。保护本金为 ${protectedAmount}（${brief.dataSource}）。`,
    `The observation includes ${brief.fills} fills. Recorded protocol fees total ${usdText(BigInt(brief.protocolFeesRaw))}. Protected principal is ${protectedAmount} (${brief.dataSource}).`,
  );
  async function notify() {
    try {
      if (
        "Notification" in window &&
        (Notification.permission === "granted" ||
          (Notification.permission === "default" &&
            (await Notification.requestPermission()) === "granted"))
      ) {
        new Notification(t("晨间平安简报", "Morning safety briefing"), {
          body: message,
        });
        setBanner("");
        return;
      }
    } catch {
      /* Browser or OS policy can disable desktop notifications. */
    }
    setBanner(message);
  }
  const counts = ["L1", "L2", "L3"].map(
    (k) => book.rows.filter((r) => r.tag.startsWith(k)).length,
  );
  return (
    <section className="audit">
      <div className="topline">
        <h2>{t("金融对账单", "Financial statement")}</h2>
        <div>
          {["CSV", "JSON"].map((f) => (
            <button
              key={f}
              onClick={() => exportBook(book, lang, f.toLowerCase())}
            >
              {t("导出", "Export")} {f} ↓
            </button>
          ))}
        </div>
      </div>
      <code>{book.id}</code>
      <section>
        <h3>{t("晨间平安简报", "Morning safety briefing")}</h3>
        <p>{message}</p>
        <button onClick={notify}>
          {t("触发桌面唤醒通知", "Send desktop notification")}
        </button>
        {banner === message && <aside role="status">{banner}</aside>}
      </section>
      <div className="numbers">
        {[
          [
            t("累计避险本金", "Protected principal"),
            book.protected === null ? "—" : usdText(book.protected),
          ],
          [
            t("含费平均建仓价", "Gross average entry"),
            book.avg + " mUSDC/mWETH",
          ],
          ["L1 / L2 / L3", counts.join(" / ")],
          [
            t("已证实避免空转", "Verified idle cycles"),
            book.idle === null ? "—" : book.idle + " Cron100",
          ],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="filters">
        {[t("全部", "All"), ...groups.map((g) => t(...g))].map((g, i) => (
          <button
            key={g}
            aria-pressed={filter === i - 1}
            onClick={() => setFilter(i - 1)}
          >
            {g}
          </button>
        ))}
      </div>
      {book.rows
        .filter((r) => filter < 0 || r.group === filter)
        .map((r) => (
          <details key={r.tag + r.block + r.index} className="entry">
            <summary>
              <span className={"chip level" + r.group}>{r.tag}</span>
              <strong>{t(...r.summary)}</strong>
              <small>
                {r.time
                  ? new Date(r.time * 1000).toISOString().slice(11, 19) + " UTC"
                  : t("区块观察", "Block observation")}{" "}
                · v{r.version || "—"}
              </small>
            </summary>
            <Trace row={r} lang={lang} />
            <details>
              <summary>{t("原始事件参数", "Raw event payload")}</summary>
              <pre>{JSON.stringify(r.raw, null, 2)}</pre>
            </details>
          </details>
        ))}
    </section>
  );
}
