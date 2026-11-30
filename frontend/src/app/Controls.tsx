"use client";
import { useEffect, useRef, useState } from "react";
import { type Address } from "viem";
import { unsignedCall, type Action } from "../core/adapters/unsignedCalls";
import { canClaim, checkpointKey } from "../core/workflows";
import { amountOut } from "../core/domain/poolMath";
import { clients, type Base } from "../lib/client";
import { vault, weth, pair } from "../lib/network";
import vaultAbi from "../lib/abis/StrategyVault";
import poolAbi from "../lib/abis/TestAMMPair";
import erc from "../lib/abis/MockERC20";
import { tr, type Lang } from "../lib/ledger";
export function Controls({
  lang,
  drill = false,
  base,
  account,
  pending,
  refresh,
}: {
  lang: Lang;
  drill?: boolean;
  base: Base;
  account?: Address;
  pending: boolean;
  refresh: () => void;
}) {
  const [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const t = tr(lang);
  const s = base.strategy,
    owner = account?.toLowerCase() === s?.owner.toLowerCase();
  const q = BigInt(base.supply) / 4n,
    wallet = base.wallet;
  const enoughLP = q > 0n && !!wallet && BigInt(wallet.lp) >= q;
  const amount = BigInt(s?.config.maxWhaleSellAmount ?? 0),
    enoughWeth = !!wallet && amount > 0n && BigInt(wallet.weth) >= amount;
  async function act(fn: string) {
    if (!account || !s) return;
    if (
      fn === "resumeStrategy" &&
      !confirm(
        t(
          "恢复将重置双边储备基准并递增配置版本。确认恢复？",
          "Reset reserve baselines and increase the version?",
        ),
      )
    )
      return;
    setBusy(true);
    try {
      const { publicClient: c, send, sendPrepared, verify } = clients(account);
      await verify();
      if (
        fn !== "withdrawFunds" &&
        (await c.readContract({
          address: vault,
          abi: vaultAbi,
          functionName: "currentId",
        })) !== base.id
      )
        throw Error("策略已切换，请刷新");
      let hash;
      if (fn === "drain") {
        const [supply, lp] = await Promise.all([
          c.readContract({
            address: pair,
            abi: poolAbi,
            functionName: "totalSupply",
          }),
          c.readContract({
            address: pair,
            abi: poolAbi,
            functionName: "balanceOf",
            args: [account],
          }),
        ]);
        const quarter = supply / 4n;
        if (!quarter || lp < quarter) throw Error("LP 不足全池的 25%");
        hash = await send(pair, poolAbi, "removeLiquidity", [quarter]);
      } else if (fn === "sell") {
        const [balance, allowance] = await Promise.all([
          c.readContract({
            address: weth,
            abi: erc,
            functionName: "balanceOf",
            args: [account],
          }),
          c.readContract({
            address: weth,
            abi: erc,
            functionName: "allowance",
            args: [account, pair],
          }),
        ]);
        if (balance < amount) throw Error("mWETH 余额不足");
        if (allowance < amount)
          await send(weth, erc, "approve", [pair, amount]);
        if (!mounted.current) return;
        const [r0, r1] = await c.readContract({
          address: pair,
          abi: poolAbi,
          functionName: "getReserves",
        });
        const minimum = amountOut(amount, r1, r0);
        const block = await c.getBlock();
        hash = await send(pair, poolAbi, "swapExactTokensForTokens", [
          weth,
          amount,
          minimum,
          account,
          block.timestamp + 300n,
        ]);
      } else if (fn === "cancelAndWithdraw") {
        await sendPrepared(
          unsignedCall("V1", vault, "cancelStrategy", [base.id]),
          vaultAbi,
        );
        try {
          localStorage.setItem(
            checkpointKey(account, vault, base.id),
            "CLAIM_PENDING",
          );
          localStorage.setItem(
            checkpointKey(account, vault, "pending-claim"),
            base.id,
          );
        } catch {}
        refresh();
        if (!mounted.current) return;
        hash = await sendPrepared(
          unsignedCall("V1", vault, "withdrawFunds", [base.id]),
          vaultAbi,
        );
      } else {
        if (fn === "withdrawFunds") {
          const historic = await c.readContract({
            address: vault,
            abi: vaultAbi,
            functionName: "getStrategy",
            args: [base.id],
          });
          if (
            !canClaim(
              {
                ...historic,
                remainingTokenIn: String(historic.remainingTokenIn),
                claimableTokenOut: String(historic.claimableTokenOut),
              },
              account,
            )
          )
            throw Error("Nothing claimable");
        }
        hash = await sendPrepared(
          unsignedCall("V1", vault, fn as Action, [base.id]),
          vaultAbi,
        );
      }
      if (fn === "withdrawFunds" || fn === "cancelAndWithdraw")
        try {
          localStorage.removeItem(checkpointKey(account, vault, base.id));
          const key = checkpointKey(account, vault, "pending-claim");
          if (localStorage.getItem(key) === base.id)
            localStorage.removeItem(key);
        } catch {}
      setNote(t("交易确认 ", "Confirmed ") + hash);
      refresh();
    } catch (e) {
      setNote(
        /reject|denied|4001/i.test(String(e))
          ? t("用户取消签名", "Signature declined")
          : t(
              "交易未完成，请刷新后重试",
              "Transaction incomplete. Refresh and retry.",
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy || !account}>
      {!drill && (
        <>
          <div className="buttons">
            {[
              [
                "pauseStrategy",
                t("暂停", "Pause"),
                s?.status === 1 && !pending,
              ],
              [
                "resumeStrategy",
                t("复核并恢复", "Review & resume"),
                [2, 3, 4].includes(s?.status ?? 0),
              ],
              [
                "cancelAndWithdraw",
                t("取消并原路提现", "Cancel & withdraw"),
                [1, 2, 3, 4].includes(s?.status ?? 0),
              ],
              [
                "withdrawFunds",
                t("原路提现", "Withdraw to owner"),
                canClaim(s, account),
              ],
            ].map(([fn, label, enabled]) => (
              <button
                key={String(fn)}
                disabled={!owner || !enabled}
                onClick={() => act(String(fn))}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      {drill && (
        <>
          <button
            disabled={!enoughLP || s?.status !== 1}
            onClick={() => act("drain")}
          >
            {t("撤池 25%", "Drain 25%")}
          </button>{" "}
          <button
            disabled={!enoughWeth || s?.status !== 1}
            onClick={() => act("sell")}
          >
            {t("巨鲸卖出", "Whale sell")}
          </button>
          {!enoughLP && (
            <p>
              {t(
                "LP 份额不足或钱包未连接。由 LP 持有者转入所需份额。",
                "Insufficient LP or wallet disconnected. Fund the shortfall from the LP holder.",
              )}
              <code>
                cast send {pair} &apos;transfer(address,uint256)&apos;{" "}
                {account ?? "$RECIPIENT"} {String(q - BigInt(wallet?.lp ?? 0))}{" "}
                --rpc-url &quot;$BASE_SEPOLIA_RPC_URL&quot; --account
                &quot;$LP_ACCOUNT&quot;
              </code>
            </p>
          )}
          {!enoughWeth && (
            <p>
              {t("卖出需要足额 mWETH。", "Insufficient mWETH for the sell.")}
            </p>
          )}
        </>
      )}
      <p role="status">{note}</p>
    </fieldset>
  );
}
