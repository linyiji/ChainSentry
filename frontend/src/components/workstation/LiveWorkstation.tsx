"use client";
import { useEffect, useRef, useState } from "react";
import { getAddress, type Address } from "viem";
import { pair, guardian, weth } from "../../lib/network";
import { callApi } from "../../lib/api-client";
import { message } from "../../lib/client";
import { DEPLOYED_CONTRACTS as dep } from "../../lib/workstation-deployment";
import {
  draftFromPool,
  inspectWalletPool,
  liveOperation,
  refuel,
} from "../../lib/workstation-live";

export function LiveWorkstation() {
  const [account, setAccount] = useState<Address>(),
    [address, setAddress] = useState<string>(pair),
    [draft, setDraft] = useState(""),
    [sources, setSources] = useState("[]"),
    [amount, setAmount] = useState(""),
    [id, setId] = useState(""),
    [fuel, setFuel] = useState(""),
    [target, setTarget] = useState<"V1" | "Sentinel">("V1"),
    [snapshot, setSnapshot] = useState(""),
    [result, setResult] = useState(""),
    [busy, setBusy] = useState(false);
  const [direction, setDirection] = useState<"DISTRIBUTE" | "ACCUMULATE">(
      "ACCUMULATE",
    ),
    [risk, setRisk] = useState<string>(weth),
    [slices, setSlices] = useState("20"),
    [interval, setIntervalSeconds] = useState("86400");
  const lock = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    const provider = window.ethereum;
    const reset = () => {
      generation.current++;
      setAccount(undefined);
      setSnapshot("");
      setResult("");
      setId("");
    };
    provider?.on?.("accountsChanged", reset);
    provider?.on?.("chainChanged", reset);
    return () => {
      provider?.removeListener?.("accountsChanged", reset);
      provider?.removeListener?.("chainChanged", reset);
    };
  }, []);
  async function run(fn: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setResult("");
    const current = generation.current;
    try {
      const r = await fn();
      if (current === generation.current) setResult(JSON.stringify(r, null, 2));
    } catch (e) {
      if (current === generation.current) setResult(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const ready = dep.ready;
  function action(op: Parameters<typeof liveOperation>[1], label: string) {
    return (
      <button
        className="btn btn-neutral"
        disabled={!account || !ready || busy}
        onClick={() =>
          run(async () => {
            if(["approve","create","bind"].includes(op)){
              const health=await callApi("/api/health/onchain",undefined);if(!health.signingAllowed)throw Error(health.blockingReasons.join(" · "));
            }
            const r = await liveOperation(
              account!,
              op,
              id,
              draft,
              amount,
              sources,
            );
            if ("id" in r && r.id != null) setId(r.id);
            return r;
          })
        }
      >
        {label}
      </button>
    );
  }
  return (
    <main className="live-panel">
      <h1>测试网链上工作台</h1>
      <button
        className="btn btn-primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (!window.ethereum) throw Error("请安装 EIP-1193 钱包");
            const [a] = await window.ethereum.request({
              method: "eth_requestAccounts",
            });
            setAccount(getAddress(a));
            return { account: a };
          })
        }
      >
        {account ?? "连接钱包"}
      </button>
      <section>
        <h2>Base Sepolia 池与钱包</h2>
        <label>
          V2 Pair{" "}
          <input
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setSnapshot("");
            }}
          />
        </label>
        <button
          className="btn btn-neutral"
          disabled={!account || busy}
          onClick={() =>
            run(async () => {
              setSnapshot("");
              const s = await inspectWalletPool(account!, getAddress(address));
              setSnapshot(JSON.stringify(s, null, 2));
              return "读取完成";
            })
          }
        >
          检查储备与持仓
        </button>
        <pre>{snapshot}</pre>
      </section>
      <section>
        <h2>策略建仓</h2>
        <p>
          {ready
            ? dep.strategyVaultV2
            : "部署清单尚未登记 V2.2 Vault、Router 与 Sentinel。建仓和领取暂不可用。"}
        </p>
        <label>
          资金方向{" "}
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as typeof direction)}
          >
            <option value="ACCUMULATE">买入风险资产</option>
            <option value="DISTRIBUTE">卖出风险资产</option>
          </select>
        </label>
        <label>
          风险资产{" "}
          <input value={risk} onChange={(e) => setRisk(e.target.value)} />
        </label>
        <label>
          期数{" "}
          <input value={slices} onChange={(e) => setSlices(e.target.value)} />
        </label>
        <label>
          间隔（秒）{" "}
          <input
            value={interval}
            onChange={(e) => setIntervalSeconds(e.target.value)}
          />
        </label>
        <button
          className="btn btn-neutral"
          disabled={!account || busy || !ready || !amount}
          onClick={() =>
            run(async () => {
              const policy = await draftFromPool(
                account!,
                getAddress(address),
                BigInt(amount),
                Number(slices),
                Number(interval),
                direction,
                getAddress(risk),
              );
              setDraft(JSON.stringify(policy, null, 2));
              return "纯托管草案已生成，请核对策略后授权。";
            })
          }
        >
          从链上池生成策略
        </button>
        <label>
          MCP 规范化策略 JSON
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <label>
          投入金额（tokenIn 最小单位）{" "}
          <input value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          观察源 JSON
          <textarea
            value={sources}
            onChange={(e) => setSources(e.target.value)}
          />
        </label>
        {action("approve", "1 · 授权本次投入")}
        {action("create", "2 · 创建策略")}
        {action("bind", "3 · 绑定观察源")}
      </section>
      <section>
        <h2>绑定与历史领取</h2>
        <label>
          策略 ID <input value={id} onChange={(e) => setId(e.target.value)} />
        </label>
        {action("cancelStrategy", "取消策略")}
        {action("withdrawFunds", "领取资产")}
        {action("claimRawYieldShares", "领取原始份额")}
      </section>
      <section>
        <h2>Lasna 运行储备</h2>
        <label>
          收款合约{" "}
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value as typeof target)}
          >
            <option value="V1">Run 003 Guardian</option>
            <option value="Sentinel" disabled={!ready}>
              V2.2 Sentinel
            </option>
          </select>
        </label>
        <p>{target === "V1" ? guardian : dep.lasnaCrossChainGuardian}</p>
        <label>
          lREACT{" "}
          <input value={fuel} onChange={(e) => setFuel(e.target.value)} />
        </label>
        <button
          className="btn btn-neutral"
          disabled={!account || busy || !fuel || (target === "Sentinel" && !ready)}
          onClick={() =>
            run(() => refuel(window.ethereum!, account!, fuel, target))
          }
        >
          签名存入 depositTo
        </button>
      </section>
      <pre role="status">{busy ? "等待钱包或 RPC 确认…" : result}</pre>
    </main>
  );
}
