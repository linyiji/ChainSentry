import {
  calcBuilderEconomics,
  calcTreasuryDistribution,
} from "../../lib/sentinel-core";
import { pools } from "../../lib/product-session";
import type { defaultDraft } from "./account-draft";
export function DraftEconomics({ draft }: { draft: typeof defaultDraft }) {
  const pool = pools.find((p) => p.id === draft.pool),
    amount = Number(draft.amount),
    slices = Number(draft.slices),
    days = Number(draft.days),
    sell = draft.side === "卖出";
  if (
    !pool ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isInteger(slices) ||
    slices < 2 ||
    slices > 1000 ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365
  )
    return <p>输入有效金额、2–1000 期和 1–365 天的间隔即可测算。</p>;
  const symbol = sell ? pool.sym1 : pool.sym0,
    usd = (v: number) =>
      "$" + v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const economics = calcBuilderEconomics({
    direction: sell ? "DISTRIBUTE" : "ACCUMULATE",
    inSym: symbol,
    amount,
    slices,
    intervalDays: days,
    yieldRequested: false,
    hotSlicesRequested: 0,
    gasGwei: 1,
  });
  const impact = sell
    ? calcTreasuryDistribution({
        pool,
        amount,
        slices,
        hours: days * 24,
        impactCapPct: 1,
        gasGwei: 1,
      })
    : undefined;
  const metrics = [
    [
      "单期投入",
      economics.perExec.toLocaleString("en-US", { maximumFractionDigits: 8 }) +
        " " +
        symbol,
    ],
    ...(impact
      ? [
          [
            "一次卖出 / 分期平均冲击",
            Math.abs(impact.oneShotImpactPct).toFixed(3) +
              "% / " +
              Math.abs(impact.perSliceImpactPct).toFixed(3) +
              "%",
          ],
          ["拆单相对一次卖出的净差额", usd(impact.netAdvantageUsd)],
        ]
      : [
          [
            "协议费 / DEX 费",
            usd(economics.totalProtocolFeeUsd) +
              " / " +
              usd(economics.totalDexFeeUsd),
          ],
          ["全周期执行 Gas", usd(economics.totalExecGasUsd)],
        ]),
  ];
  return (
    <div className="ws-estimate">
      <h3>执行成本预估</h3>
      {metrics.map(([k, v]) => (
        <div className="ws-data-row" key={k}>
          <small>{k}</small>
          <b>{v}</b>
        </div>
      ))}
      <p>
        {sell ? "使用预设池储备并假定每期间恢复深度。" : "以纯托管草案估算。"}
        模型 Gas 价格 1 Gwei，DEX 费 0.3%，协议费 0.1%。
      </p>
    </div>
  );
}
