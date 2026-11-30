"use client";
import Link from "next/link";
import { useState } from "react";
import { getAddress, zeroAddress } from "viem";
import { useSession } from "./SessionProvider";
import { pools } from "../../lib/product-session";
import { networks } from "../../lib/network";
import { poolGate } from "../../lib/sentinel-core";
export function PoolRegistry() {
  const { state, update } = useSession(),
    [address, type] = useState(""),
    [message, say] = useState("");
  const list = [...pools, ...state.customPools];
  function register() {
    try {
      const checked = getAddress(address.trim());
      if (
        checked === zeroAddress ||
        list.some(
          (p) =>
            p.chainId === networks.baseSepolia.chainId &&
            p.address.toLowerCase() === checked.toLowerCase(),
        )
      )
        throw Error("重复或零地址");
      update((s) => ({
        ...s,
        customPools: [
          ...s.customPools,
          {
            ...pools[0],
            id: checked,
            address: checked,
            pair: "自定义 Base 观察池",
            chainLabel: "Base Sepolia",
            badgeLabel: "待检查",
            mode: "PENDING_INSPECT",
            r0: 0,
            r1: 0,
            sym0: "?",
            sym1: "?",
          },
        ],
      }));
      type("");
      say("已登记，待链上检查。");
    } catch {
      say("请输入有效且唯一的 Base Pair 地址。");
    }
  }
  return (
    <details className="cp-box" open>
      <summary>观察池库 · {list.length} 个池</summary>
      <div className="pool-list">
        {list.map((p) => (
          <article key={p.id}>
            <small>{p.chainLabel}</small>
            <b>{p.pair}</b>
            <code>{p.mode}</code>
            <span>
              {p.id === pools[0].id
                ? "受控测试池 · 执行前核验"
                : p.mode === "DEPLOYABLE"
                  ? "仅模型可用 · 地址待核验"
                  : poolGate(p)}
            </span>
            {!poolGate(p) && (
              <Link
                href="/create"
                onClick={() =>
                  update((s) => ({
                    ...s,
                    draft: {
                      ...s.draft,
                      poolId: p.id,
                      pair: p.address,
                      parsed: "",
                    },
                  }))
                }
              >
                选为执行池 →
              </Link>
            )}
          </article>
        ))}
      </div>
      <label>
        自定义 Base Pair{" "}
        <input
          placeholder="0x…"
          value={address}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <button onClick={register}>登记观察池</button>
      <span role="status">{message}</span>
    </details>
  );
}
