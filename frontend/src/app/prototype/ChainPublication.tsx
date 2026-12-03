"use client";
import { useEffect, useRef, useState } from "react";
import { getAddress, type Address, parseAbi, keccak256, toBytes } from "viem";
import { PublicationSteps } from "../../components/workstation/PublicationSteps";
import { DEPLOYED_CONTRACTS as deployment } from "../../lib/workstation-deployment";
import runtime from "../../frozen/evidence/execution-contracts.json";
import { clients } from "../../lib/client";
import { networks } from "../../lib/network";
import { json } from "../../lib/product-compiler";
import type { DeploymentTerms } from "./publication";
import { executionPlan, type SourceAnchor } from "./chain-plan";
import { useCopy } from "./locale";

const pairKey = "chainsentry.workspace.local-pair";
export function localPairing() {
  if (
    typeof window === "undefined" ||
    !["127.0.0.1", "localhost"].includes(location.hostname) ||
    location.protocol !== "http:"
  )
    return null;
  const fragment = new URLSearchParams(location.hash.slice(1)).get("anvil");
  if (fragment && /^\d{1,5}\.[a-f0-9]{64}$/.test(fragment)) {
    sessionStorage.setItem(pairKey, fragment);
    history.replaceState(null, "", location.pathname + location.search);
  }
  const match = /^(\d{1,5})\.([a-f0-9]{64})$/.exec(
    sessionStorage.getItem(pairKey) ?? "",
  );
  return match && Number(match[1]) <= 65535
    ? { port: match[1], token: match[2] }
    : null;
}
type LocalState = {
  stage: string;
  id: string;
  hashes: string[];
  blocks?: string[];
  account: string;
};
async function requestLocal(terms: DeploymentTerms, action: string) {
  const pair = localPairing();
  if (!pair) throw Error("Local Anvil session unavailable");
  const res = await fetch("http://127.0.0.1:" + pair.port + "/publication", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + pair.token,
    },
    body: json({
      terms,
      action,
      attempt: sessionStorage.getItem("chainsentry.workspace.attempt"),
    }),
    signal: AbortSignal.timeout(45000),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result as LocalState;
}

async function publicPlan(terms: DeploymentTerms, account: Address) {
  if (!deployment.ready || !deployment.strategyVaultV2)
    throw Error("Public deployment locked");
  const address = (label: string) => {
    const item = runtime.find(
      (r) => r.chainId === networks.baseSepolia.chainId && r.label === label,
    );
    if (!item) throw Error("Missing verified " + label);
    return getAddress(item.address);
  };
  if (address("vault") !== deployment.strategyVaultV2)
    throw Error("Execution manifest mismatch");
  const connection = clients(account);
  await connection.verify();
  if (address("router") !== deployment.sentinelSignalRouter)
    throw Error("Router manifest mismatch");
  const limit = await connection.publicClient.readContract({
    address: address("router"),
    abi: parseAbi(["function maxSoftSkipsPerHour() view returns(uint8)"]),
    functionName: "maxSoftSkipsPerHour",
  });
  const key = [
    "chainsentry.workspace.anchors",
    sessionStorage.getItem("chainsentry.workspace.attempt"),
    account,
    deployment.strategyVaultV2,
    keccak256(toBytes(json(terms))),
  ].join("/");
  const saved = JSON.parse(sessionStorage.getItem(key) || "{}") as Record<
    string,
    SourceAnchor
  >;
  const anchors: Record<string, SourceAnchor> = {};
  for (const s of terms.sources.filter((s) => s.enabled && !s.locked)) {
    const external =
      s.chainId === networks.unichainSepolia.chainId &&
      s.kind === "DEX_RESERVE_SYNC" &&
      deployment.rehearsalPool === getAddress(s.sourceContract.toLowerCase());
    const yieldSource =
      s.chainId === networks.baseSepolia.chainId &&
      s.kind === "YIELD_UTILIZATION";
    if (!external && !yieldSource)
      throw Error("未登记此观察源 / Unregistered source: " + s.name);
    const resolved = external
      ? deployment.rehearsalPool!
      : address("yieldPool");
    if (saved[s.id]?.address === resolved) {
      anchors[s.id] = saved[s.id];
      continue;
    }
    const res = await fetch(
      "/api/publication-anchors?" + (external ? "external" : "skip"),
    );
    if (!res.ok) throw Error("Finalized anchor unavailable");
    const snapshot = await res.json();
    anchors[s.id] = external
      ? {
          address: deployment.rehearsalPool!,
          block: snapshot.anchorBlock,
          reserves: [snapshot.reference0, snapshot.reference1],
        }
      : { address: address("yieldPool"), block: snapshot.baseBlock };
  }
  const pool = {
    pair: address("pair"),
    asset: address("asset"),
    cash: address("cash"),
    dex: address("dex"),
    yieldPool: address("yieldPool"),
    vault: address("vault"),
  };
  const plan = executionPlan(terms, pool, anchors, limit);
  sessionStorage.setItem(key, json(anchors));
  return plan;
}

export function ChainPublication({ terms }: { terms: DeploymentTerms }) {
  const tr = useCopy();
  const [local, setLocal] = useState(false),
    [state, setState] = useState<LocalState | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [account, setAccount] = useState<Address>(),
    [plan, setPlan] = useState<Awaited<ReturnType<typeof publicPlan>>>();
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    if (localPairing()) {
      void Promise.resolve().then(() => {
        if (active) setLocal(true);
      });
      requestLocal(terms, "status")
        .then((x) => {
          if (active) setState(x);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }
    return () => {
      active = false;
    };
  }, [terms]);
  const stage = state?.stage ?? "approve";
  const labels = [
    tr("待钱包授权", "Awaiting wallet approval"),
    tr("已建仓 · 待绑定", "Created · awaiting binding"),
    tr("已绑定 · 等待 Lasna 监听", "Bound · awaiting Lasna"),
    tr("监听已确认", "Monitoring confirmed"),
  ];
  const index =
    stage === "confirmed"
      ? 3
      : stage === "check"
        ? 2
        : stage === "bind" || stage === "baseOnly"
          ? 1
          : 0;
  async function advance() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (local) {
        setState(await requestLocal(terms, state?.stage ?? "status"));
        return;
      }
      if (!deployment.ready || !window.ethereum)
        throw Error(
          tr(
            "部署未开放或未检测到钱包",
            "Deployment locked or wallet unavailable",
          ),
        );
      const [selected] = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      const wallet = getAddress(selected);
      const prepared = await publicPlan(terms, wallet);
      setAccount(wallet);
      setPlan(prepared);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="ws-panel">
      <h2>{tr("部署流水线", "Deployment pipeline")}</h2>
      <p>
        {local
          ? tr(
              "本地 Anvil · 测试钱包与受控观察源",
              "Local Anvil · test wallet and controlled sources",
            )
          : deployment.ready
            ? tr("Base Sepolia · 钱包签名", "Base Sepolia · wallet signing")
            : tr(
                "公网只读 · 开放签名需要 3/3 finalized 和四个部署身份一致。",
                "Public testnet · signing requires 3/3 finalized branches and four matching contract identities.",
              )}
      </p>
      {(!plan || local) && (
        <ol className="ws-flow">
          {labels.map((label, i) => (
            <li
              key={label}
              aria-current={local && state && i === index ? "step" : undefined}
            >
              {label}
              {local && state && i === index && (
                <small>
                  {state.id ? "#" + state.id : tr("当前", "Current")}
                </small>
              )}
            </li>
          ))}
        </ol>
      )}
      {state?.account && (
        <small>
          {tr("本地测试钱包", "Local test wallet")} ·{" "}
          {state.account.slice(0, 8)}…{state.account.slice(-4)}
        </small>
      )}
      {state?.blocks && (
        <p>
          Base #{state.blocks[0]} · Lasna #{state.blocks[1]}
        </p>
      )}
      {state?.hashes.length ? (
        <details>
          <summary>
            {tr("本地链上回执", "Local transaction receipts")} (
            {state.hashes.length})
          </summary>
          <pre>{state.hashes.join("\n")}</pre>
        </details>
      ) : null}
      {plan && account && !local && deployment.strategyVaultV2 ? (
        <PublicationSteps
          key={account + plan.core}
          storageKey={[
            "chainsentry.workspace",
            sessionStorage.getItem("chainsentry.workspace.attempt"),
            account,
            plan.core,
            keccak256(toBytes(json(plan.binding))),
          ].join("/")}
          core={plan.core}
          account={account}
          vault={deployment.strategyVaultV2}
          config={plan}
        />
      ) : (
        <button
          className="ws-primary"
          disabled={
            busy ||
            (!local && !deployment.ready) ||
            ["confirmed", "baseOnly"].includes(stage)
          }
          onClick={advance}
        >
          {busy
            ? tr("等待回执…", "Waiting for receipt…")
            : !local && !deployment.ready
              ? tr("V2.2 实盘签名已锁定", "V2.2 public signing locked")
              : !local
                ? tr("连接钱包并核对策略", "Connect wallet and review")
                : !state
                  ? tr("读取本地部署", "Read local deployment")
                  : {
                      approve: tr("授权本次投入", "Approve exact deposit"),
                      create: tr("创建金库策略", "Create vault strategy"),
                      bind: tr("绑定观察源", "Bind sources"),
                      check: tr(
                        "挂载并核验 Lasna 监听",
                        "Attach and verify Lasna monitoring",
                      ),
                      confirmed: labels[3],
                      baseOnly: tr(
                        "已建仓 · 无外部观察源",
                        "Created · no external sources",
                      ),
                    }[stage]}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
