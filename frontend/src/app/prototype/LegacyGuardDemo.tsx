"use client";

import { useState } from "react";
import { formatUnits } from "viem";
import snapshots from "./legacy-sandbox.json";
import { useCopy } from "./locale";

type Copy = ReturnType<typeof useCopy>;
type Snapshot = typeof snapshots.wallet;
const rows: Record<string, Snapshot> = snapshots;
const units = (raw: string, decimals: number) => formatUnits(BigInt(raw), decimals);
const stateNames = ["EMPTY", "SUBSCRIPTION_PENDING", "ACTIVE", "PAUSED_RISK", "LEGACY_PENDING", "LEGACY_VESTING", "COMPLETED_LEGACY"];

function actions(key: string, t: Copy): [string, string][] {
  const [origin, step] = key.split("-");
  if (key === "wallet") return [["pending", t("A 授权并建仓", "Approve and fund as A")]];
  if (key === "pending") return [["active", t("确认监听", "Confirm monitoring")]];
  if (step === "grace") return [
    [origin + "-veto", t("A 在宽限期内撤销", "Veto during grace as A")],
    [origin + "-1", t("快进 14 天 · B 领取首期", "Advance 14 days · B claims the first installment")],
  ];
  if (step && Number(step) >= 1 && Number(step) < 6) return [[origin + "-" + (Number(step) + 1), t("快进 30 天 · B 领取下一期", "Advance 30 days · B claims the next installment")]];
  if (step) return [];
  const options: [string, string][] = [];
  if (key === "active") options.push(["deferred", t("+5% · 高 Gas 跳过", "+5% · defer at high gas")]);
  if (key === "active" || key === "deferred") options.push(["buy", t("+5% · 常规档买入", "+5% · buy at normal gas")]);
  if (key === "buy") options.push(["sell", t("−3% · 卖出一半", "−3% · sell half")]);
  if (key === "sell") options.push(["stop", t("−5% · 急救档清仓", "−5% · emergency exit")]);
  if (key !== "deferred") options.push([key + "-grace", t("快进 180 天 · 启动宽限期", "Advance 180 days · start grace")]);
  return options;
}

function explanation(key: string, row: Snapshot, t: Copy) {
  const step = key.split("-")[1];
  if (step === "grace") return t("已连续 180 天无成交或保活。A 有 14 天撤销，B 此时可领取 0。", "No fill or heartbeat for 180 days. A has 14 days to veto. B can claim zero today.");
  if (step === "veto") return t("A 已撤销划转，恢复先前的策略状态，重新计算 180 天。", "A vetoed the transfer. The previous strategy state is restored and the 180-day clock restarts.");
  if (step === "6") return t("六期结清。最后一期包含舍入尾差，两种代币分别到账。", "All six installments settled. The final payment includes rounding remainders for both tokens.");
  if (Number(step) > 0) return t("已向固定的 B 钱包划转到期份额，累计 ", "Vested tokens paid to the fixed B wallet, totaling ") + row.released + " / 6";
  const messages: Record<string, [string, string]> = {
    wallet: ["A 持有演练本金。入金时锁定价格规则和 B 的收款地址。", "A holds the starting capital. Funding commits the price rules and B’s address."],
    pending: ["热桶与生息份额已到账。收到监听确认后才可成交。", "The cash buffer and yield shares are funded. Trading awaits monitoring confirmation."],
    active: ["监听已确认。可触发价格变动，也可直接演练失活。", "Monitoring is confirmed. Move the price or jump to inactivity."],
    deferred: ["2 gwei 超过常规上限 1 gwei。本次支出为零，失活计时继续。", "2 gwei exceeds the 1 gwei routine cap. Nothing was spent and the inactivity clock continues."],
    buy: ["价格达到建仓锚点的 105%。使用热桶中的 10 mUSDC 买入。", "Price reached 105% of the opening anchor. The buffer spent 10 mUSDC."],
    sell: ["价格降至建仓锚点的 97%。卖出所持 mWETH 的 50%，所得进入热桶。", "At 97% of the opening anchor, half the mWETH position was sold into the cash buffer."],
    stop: ["价格降至建仓锚点的 95%。4 gwei 在急救上限内，已卖清持仓、赎回生息份额并暂停。", "At 95% of the anchor, 4 gwei was within the emergency cap. Holdings were sold, shares redeemed and trading paused."],
  };
  return t(...messages[key]);
}

export function LegacyGuardDemo() {
  const t = useCopy();
  const [key, select] = useState<string | null>(null);
  const row = rows[key ?? "wallet"];
  return <section className="ws-panel ws-legacy" aria-label="LegacyGuard DCA">
    <header className="ws-panel-head">
      <div><small>{t("模拟 · Foundry 合约回放", "Simulated · Foundry contract replay")}</small>
        <h2>{t("LegacyGuard 遗产与价格保护", "LegacyGuard · Price protection and inheritance")}</h2></div>
      <button onClick={() => select(key === null ? "wallet" : null)} aria-expanded={key !== null}>
        {key === null ? t("开始演练", "Start rehearsal") : t("收起演练", "Close rehearsal")}
      </button>
    </header>
    <p>{t("价格触发分期交易。连续 180 天没有成交或 A 主动保活，B 才会进入领取流程。", "Price moves trigger trades. B’s claim process starts after 180 days without a fill or a heartbeat from A.")}</p>
    {key !== null && <>
      <small>{t("受控测试池 · 固定建仓锚点 1,000 mUSDC/mWETH · Gas 上限 1 / 5 gwei", "Controlled test pool · fixed opening anchor of 1,000 mUSDC/mWETH · gas caps of 1 / 5 gwei")}</small>
      <div aria-live="polite"><p><b>{stateNames[Number(row.state)]}</b> · {t("第 ", "Day ")}{Math.floor((Number(row.at) - Number(snapshots.wallet.at)) / 86400)}</p>
        <p>{explanation(key, row, t)}</p></div>
      <div className="ws-demo-policies">
        <article><strong>{t("A · 出资钱包与策略余额", "A · Funder wallet and strategy balances")}</strong>
          <dl><dt>{t("钱包余额", "Wallet balance")}</dt><dd>{units(row.walletCash, 6)} mUSDC</dd>
            <dt>{t("策略热桶", "Strategy cash buffer")}</dt><dd>{units(row.hot, 6)} mUSDC</dd>
            <dt>{t("持仓", "Position")}</dt><dd>{units(row.asset, 18)} mWETH</dd>
            <dt>{t("生息池份额", "Yield vault shares")}</dt><dd>{units(row.shares, 6)} {t("份", "shares")}</dd></dl>
        </article>
        <article><strong>{t("B · 收款钱包已到账", "B · Tokens received")}</strong>
          <dl><dt>mUSDC</dt><dd>{units(row.bCash, 6)}</dd>
            <dt>mWETH</dt><dd>{units(row.bAsset, 18)}</dd>
            <dt>{t("已领取期数", "Installments paid")}</dt><dd>{row.released} / 6</dd></dl>
        </article>
      </div>
      <div className="ws-actions">
        {actions(key, t).map(([next, label], i) => <button key={next} className={i === 0 ? "ws-primary" : undefined} onClick={() => select(next)}>{label}</button>)}
        {key !== "wallet" && <button onClick={() => select("wallet")}>{t("重置演练", "Reset rehearsal")}</button>}
      </div>
    </>}
  </section>;
}
