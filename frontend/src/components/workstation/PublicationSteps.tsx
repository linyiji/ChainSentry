"use client";
import { useRef, useState } from "react";
import { type Address, type Hex } from "viem";
import { type assemble, json } from "../../lib/product-compiler";
import { clients, message } from "../../lib/client";
import {
  checkSentinelAttachment,
  createdId,
  liveOperation,
} from "../../lib/workstation-live";
import { networks } from "../../lib/network";

type Step = "approve" | "create" | "bind" | "check";
type Progress = { step: Step; id?: string; pending?: Hex; hashes: Hex[]; observed?: {active:boolean;base:string;lasna:string} };
const initial: Progress = { step: "approve", hashes: [] };
const titles = {
  approve: "授权本次投入",
  create: "签名并创建策略",
  bind: "绑定本策略观察源",
  check: "查询已确认的监听状态",
};

export function PublicationSteps({
  storageKey,
  account,
  vault,
  core,
  config,
}: {
  storageKey: string;
  account: Address;
  vault: Address;
  core: string;
  config: {
    compiled: NonNullable<ReturnType<typeof assemble>["compiled"]>;
    binding: NonNullable<ReturnType<typeof assemble>["binding"]>;
  };
}) {
  const [progress, setProgress] = useState<Progress | null>(() => {
    try {
      return (
        JSON.parse(sessionStorage.getItem(storageKey) || "null") ?? initial
      );
    } catch {
      return null;
    }
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  if (!progress)
    return (
      <p role="alert">无法恢复此标签页的发布记录，请先核对钱包交易记录。</p>
    );
  const checkpoint = progress;
  const { step, id, pending, hashes } = checkpoint;
  const { compiled, binding } = config;
  function save(next: Progress) {
    sessionStorage.setItem(storageKey, JSON.stringify(next));
    setProgress(next);
  }
  async function advance() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNote("");
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(checkpoint));
      if (step === "check") {
        if (!binding.length) {
          setNote("已建仓；本策略未配置 Sentinel 观察源。");
          return;
        }
        const state = await checkSentinelAttachment(
          account,
          BigInt(id!),
          binding,
        );
        save({...checkpoint,observed:{active:state.active,base:String(state.base),lasna:String(state.lasna)}});
        setNote(
          (state.active ? "监听已确认" : "等待 Lasna 挂载并确认") +
            " · Base #" +
            state.base +
            " / Lasna #" +
            state.lasna,
        );
        return;
      }
      let hash = pending,
        strategyId = id;
      if (pending) {
        const { verify, publicClient } = clients(account);
        await verify();
        const receipt = await publicClient.getTransactionReceipt({
          hash: pending,
        });
        if (receipt.status !== "success") {
          save({ ...checkpoint, pending: undefined });
          throw Error("交易已回滚，可以重试。");
        }
        if (step === "create")
          strategyId = createdId(receipt, vault, account, core);
      } else {
        const result = await liveOperation(
          account,
          step,
          id ?? "",
          json(compiled),
          String(compiled.rules.maxTotalSpend),
          json(binding),
          (submitted) => {
            save({ ...checkpoint, pending: submitted });
          },
        );
        hash = result.hash;
        if ("id" in result && result.id) strategyId = result.id;
      }
      const next =
        step === "approve"
          ? "create"
          : step === "create" && binding.length
            ? "bind"
            : "check";
      save({
        step: next,
        id: strategyId,
        hashes: hash ? [...hashes, hash] : hashes,
      });
    } catch (e) {
      setNote(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>发布当前配置</h3>
      <ol className="ws-flow">
        {["待钱包授权", "已建仓 · 待绑定", "已绑定 · 等待 Lasna 监听", "监听已确认"].map((label,i)=>{
          const current=checkpoint.observed?.active?3:step==="check"&&binding.length?2:id?1:0;
          return <li key={label} aria-current={current===i?"step":undefined}>{label}{current===i&&<small>当前</small>}</li>;
        })}
      </ol>
      {checkpoint.observed && <small>Base #{checkpoint.observed.base} · Lasna #{checkpoint.observed.lasna}</small>}
      {id && (
        <p>
          Base 策略 #{id} ·{" "}
          {step === "bind"
            ? "待绑定观察源"
            : binding.length
              ? "已绑定，需核实监听"
              : "已建仓"}
        </p>
      )}
      <button type="button" disabled={busy} onClick={advance}>
        {busy ? "等待钱包或回执…" : pending ? "查询已发送交易" : titles[step]}
      </button>
      <p role="status">{note}</p>
      {[...hashes, ...(pending ? [pending] : [])].map((h) => (
        <p key={h}>
          <a
            href={networks.baseSepolia.explorerTxUrl + h}
            target="_blank"
            rel="noreferrer"
          >
            Base 回执 {h.slice(0, 10)}…
          </a>
        </p>
      ))}
    </section>
  );
}
