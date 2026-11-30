"use client";
import { useState } from "react";
import { formatUnits } from "viem";
import { tr, type Lang } from "../lib/ledger";
import { pair } from "../lib/network";
import type { Base } from "../lib/client";
type Pool = {
  address: string;
  block: string;
  reserves: string[];
  tokens: { symbol: string; decimals: number }[];
};
import { scanPool } from "../core/workflows";
export function Scan({
  base,
  lang,
  advance,
}: {
  base: Base | null;
  lang: Lang;
  advance: () => void;
}) {
  const [net, setNet] = useState("test"),
    [address, setAddress] = useState(""),
    [result, setResult] = useState<Pool | null>(null),
    [pending, setPending] = useState(false),
    [failed, setFailed] = useState(false);
  const t = tr(lang),
    test = net === "test";
  const pool =
    test && base
      ? {
          address: pair,
          block: base.blockNumber,
          reserves: base.reserves,
          tokens: [
            { symbol: "mUSDC", decimals: 6 },
            { symbol: "mWETH", decimals: 18 },
          ],
        }
      : result;
  async function scan() {
    setPending(true);
    setResult(null);
    setFailed(false);
    try {
      const r = await fetch(
        "/api/pool?network=" + net + "&pair=" + encodeURIComponent(address),
      );
      if (!r.ok) throw Error();
      setResult(await r.json());
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  const [x, y] = (pool?.reserves ?? ["0", "0"]).map(BigInt);
  const metrics =
    pool && x > 0n && y > 0n ? scanPool(x, y, pool.tokens[1].decimals) : null;
  return (
    <section>
      <h2>{t("目标池与压力体检", "Target pool & stress scan")}</h2>
      <fieldset disabled={pending}>
        <select
          aria-label={t("目标链", "Target chain")}
          value={net}
          onChange={(e) => {
            setNet(e.target.value);
            setResult(null);
            setFailed(false);
          }}
        >
          <option value="test">Base Sepolia · TestAMMPair</option>
          <option value="base">Base Mainnet · Read-Only Diagnostic</option>
          <option value="ethereum">
            Ethereum Mainnet · Read-Only Diagnostic
          </option>
        </select>
        {!test && (
          <div className="inline">
            <input
              aria-label="V2 Pair"
              placeholder="0x… Uniswap V2 Pair"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setResult(null);
              }}
            />
            <button onClick={scan}>{t("只读扫描", "Scan read-only")}</button>
          </div>
        )}
      </fieldset>
      {pool && metrics ? (
        <>
          <p>
            <code>{pool.address}</code> · #{pool.block}
          </p>
          <div className="numbers">
            {pool.tokens.map((token, i) => (
              <div key={i}>
                <small>
                  {token.symbol} {t("储备", "reserve")}
                </small>
                <strong>{formatUnits(i ? y : x, token.decimals)}</strong>
              </div>
            ))}
            <div>
              <small>{t("现货汇率", "Spot price")}</small>
              <strong>
                {formatUnits(
                  (x * 10n ** BigInt(pool.tokens[1].decimals + 8)) /
                    (y * 10n ** BigInt(pool.tokens[0].decimals)),
                  8,
                )}{" "}
                {pool.tokens[0].symbol}/{pool.tokens[1].symbol}
              </strong>
            </div>
          </div>
          <p>
            {t("双边撤走 20% 对应", "A 20% bilateral drain removes")}{" "}
            {pool.tokens
              .map(
                (v, i) =>
                  formatUnits((i ? y : x) * 2n, v.decimals + 1) +
                  " " +
                  v.symbol,
              )
              .join(" + ")}
            。
          </p>
          <p>
            {t(
              "使成交后现货价格下降 2% 的最小单笔卖量",
              "Smallest sale moving the post-trade spot price down 2%",
            )}{" "}
            · {formatUnits(metrics.postTradeSpot2pct, pool.tokens[1].decimals)}{" "}
            {pool.tokens[1].symbol} (V2 · 0.30%)
            <br />
            {t(
              "平均成交价冲击 2%（相对扣费后现货报价，连续曲线）",
              "2% average execution impact (fee-adjusted spot, continuous curve)",
            )}{" "}
            · {formatUnits(metrics.averageFill2pct, pool.tokens[1].decimals)}{" "}
            {pool.tokens[1].symbol}
          </p>
          <p>
            {test
              ? t(
                  "深度评级（相对 10 mUSDC 订单）",
                  "Depth rating relative to a 10 mUSDC order",
                ) +
                " · " +
                (metrics.deepForOrder
                  ? t(
                      "厚：订单小于输入储备的 0.1%",
                      "Deep: order below 0.1% of input reserves",
                    )
                  : t(
                      "敏感：订单达到储备的 0.1%",
                      "Sensitive: order at least 0.1% of reserves",
                    ))
              : t(
                  "按 token1 的 1 枚卖单评级",
                  "Depth rating for selling one token1 unit",
                ) +
                " · " +
                (metrics.sensitiveForUnit
                  ? t("敏感（触及 2% 冲击）", "Sensitive (≥2% impact)")
                  : t("低于 2% 冲击线", "Below 2% impact"))}
          </p>
        </>
      ) : (
        <p>
          {pending
            ? t("读取中…", "Reading…")
            : failed
              ? t(
                  "无法读取该交易对，请核对网络、地址与 RPC。",
                  "Pair unavailable. Check network, address and RPC.",
                )
              : test
                ? t("正在等候测试池储备", "Waiting for test pool reserves")
                : t(
                    "输入交易对地址以读取链上储备。",
                    "Enter a pair address to inspect its reserves.",
                  )}
        </p>
      )}
      <details>
        <summary>{t("预留适配器", "Reserved adapters")} · V2/V3</summary>
        {t("跨链池", "Cross-chain pools")} · Ethereum Sepolia / Unichain Sepolia
        <br />
        {t("借贷利用率保护", "Lending utilization guard")} · Aave / Morpho
      </details>
      <button
        className="primary"
        disabled={!test || !base || !x || !y}
        onClick={advance}
      >
        {t("继续编排规则", "Continue to rules")} →
      </button>
    </section>
  );
}
