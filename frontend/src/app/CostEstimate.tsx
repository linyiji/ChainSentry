"use client";
import { useState } from "react";
import { formatUnits } from "viem";
import { tr, type Lang } from "../lib/ledger";
import { modelSchedule } from "../core/workflows/modelSchedule";

const fields = [
  ["budget", "总预算（mUSDC）", "Total budget · mUSDC", "200"],
  ["periods", "期数", "Fills", "20"],
  ["slices", "热缓冲期数", "Hot buffer slices", "2"],
  ["days", "间隔（天）", "Interval · days", "7"],
  ["apy", "预估年化收益（%）", "Estimated APY · %", "5"],
  ["fee", "收益分成（%）", "Performance fee · %", "10"],
  ["gas", "预估 Gas（gwei）", "Estimated gas · gwei", "0.1"],
  ["ceiling", "Gas 上限（gwei）", "Gas ceiling · gwei", "1"],
  ["native", "每 ETH 折合 mUSDC", "mUSDC per ETH", "2000"],
  ["units", "每笔执行 gas", "Gas units per fill", "180000"],
  ["refill", "每次补给 gas", "Gas units per refill", "100000"],
  ["deposit", "存入 gas", "Gas units per deposit", "100000"],
  [
    "reactive",
    "全周期监听及回调费（mUSDC）",
    "Total Reactive cost · mUSDC",
    "0.1",
  ],
  [
    "impact",
    "单笔 DEX 冲击成本（mUSDC）",
    "DEX impact per fill · mUSDC",
    "0.01",
  ],
  ["limit", "单笔总成本上限（bps）", "Total cost cap · bps", "100"],
] as const;
export function CostEstimate({ lang }: { lang: Lang }) {
  const t = tr(lang),
    [distribute, setDistribute] = useState(false),
    [form, setForm] = useState<Record<string, string>>(() =>
      Object.fromEntries(fields.map(([k, , , v]) => [k, v])),
    );
  const symbol = distribute ? "mWETH" : "mUSDC",
    places = distribute ? 18 : 6;
  let result;
  try {
    result = modelSchedule(form, distribute);
  } catch {}
  return (
    <details>
      <summary>
        {t("V2.1 成本与生息测算", "V2.1 cost and yield estimate")} · ESTIMATED
      </summary>
      <p>
        {t(
          "以下为可编辑假设。首笔立即执行，每耗完一批热缓冲时补给。",
          "Editable assumptions. The first fill is immediate; refills occur when each hot tranche is exhausted.",
        )}
      </p>
      <label>
        {t("策略方向", "Direction")}{" "}
        <select
          value={distribute ? "DISTRIBUTE" : "ACCUMULATE"}
          onChange={(e) => {
            const selling = e.target.value === "DISTRIBUTE";
            setDistribute(selling);
            setForm({
              ...form,
              budget: selling ? "0.1" : "200",
              native: selling ? "1" : "2000",
              impact: selling ? "0.000005" : "0.01",
              reactive: selling ? "0.00005" : "0.1",
            });
          }}
        >
          <option value="ACCUMULATE">{t("分批建仓", "Accumulate")}</option>
          <option value="DISTRIBUTE">{t("分批离场", "Distribute")}</option>
        </select>
      </label>
      {distribute && (
        <p>
          {t(
            "离场测算需要以 mWETH 为 token0 的独立池。当前按纯托管估算；净卖压仍按该池 token1 计量。",
            "Distribution requires a separate mWETH-token0 pool. This estimate uses escrow. Net selling pressure is measured in that pool’s token1.",
          )}
        </p>
      )}
      <div className="split">
        {fields.map(([key, zh, en]) => (
          <label key={key}>
            {t(zh, en).replaceAll("mUSDC", symbol)}
            <input
              inputMode="decimal"
              maxLength={32}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {result ? (
        <>
          <p>
            {t("热桶本金", "Hot principal")}{" "}
            {formatUnits(result.hotRaw, places)} {symbol}
          </p>
          <p>
            {t(
              "监听与回调 / Gas / 协议费 / DEX 冲击",
              "Monitoring and callbacks / gas / protocol fee / DEX impact",
            )}{" "}
            ·{" "}
            {[
              result.cost.reactiveRaw,
              result.cost.gasRaw,
              result.cost.protocolRaw,
              result.cost.dexImpactRaw,
            ]
              .map((v) => formatUnits(v, places))
              .join(" / ")}{" "}
            {symbol} · {result.layerBps.map(String).join(" / ")} bps
          </p>
          <p>
            {t("单笔总成本", "Cost per fill")}{" "}
            {formatUnits(result.cost.totalRaw, places)} {symbol} ·{" "}
            {String(result.cost.costBps)} bps
            {" · "}
            {result.cost.gasAllowed && result.cost.costAllowed
              ? t("通过门槛", "Within limits")
              : t("超过门槛", "Above limit")}
          </p>
          <p>
            {t(
              "等待期收益扣费及存取 Gas 后",
              "Waiting-period yield after fees and gas",
            )}{" "}
            {formatUnits(result.forecast.netRaw, places)} {symbol}
            {" · "}
            {result.forecast.recommendation === "OPT_IN" ? (
              t("可考虑启用生息", "Consider opt-in yield")
            ) : (
              <strong>
                {t(
                  "推荐降级为 100% 纯托管，避免倒贴存取 Gas",
                  "Use 100% escrow to avoid deposit and redemption gas",
                )}
              </strong>
            )}
          </p>
        </>
      ) : (
        <p>
          {t("请核对金额、期数与费率。", "Check amounts, periods and rates.")}
        </p>
      )}
    </details>
  );
}
