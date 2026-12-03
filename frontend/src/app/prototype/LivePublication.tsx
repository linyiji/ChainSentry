"use client";
import { Localized } from "./locale";
import { useState } from "react";
import {
  getAddress,
  parseAbi,
  parseEventLogs,
  parseUnits,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { callApi, ApiRequestError } from "../../lib/api-client";
import {
  StrategyLifecycleStage as Stage,
  type HealthResult,
} from "../../lib/api-contracts";
import { compileV2, computePolicyHash } from "../../core/domain/policy";
import { unsignedCall } from "../../core/adapters/unsignedCalls";
import { computeCrossChainBundleHash } from "../../core/domain/sentinel";
import { DEPLOYED_CONTRACTS as deployment } from "../../lib/workstation-deployment";
import {
  decodeSources,
  inspectWalletPool,
  verifyDeployment,
} from "../../lib/workstation-live";
import { networks } from "../../lib/network";
import { routerAbi } from "../../lib/sentinel-abi";
import vaultAbi from "../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import type { DeploymentTerms } from "./publication";

const stringify = (x: unknown) =>
  JSON.stringify(x, (_, value) =>
    typeof value === "bigint" ? String(value) : value,
  );
async function post(url: string, data: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stringify(data),
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.error || "Request failed");
  return body;
}
async function mapPrototypeDraftToLiveInput(
  terms: DeploymentTerms,
  account: Address,
  pair: Address,
  yieldAddress: string,
  sourceAddresses: string[],
) {
  const { publicClient, v, r } = await verifyDeployment(account);
  const skipLimit = await publicClient.readContract({
    address: r,
    abi: parseAbi(["function maxSoftSkipsPerHour() view returns(uint8)"]),
    functionName: "maxSoftSkipsPerHour",
  });
  if (skipLimit !== terms.draft.softSkipPerHour)
    throw Error(
      "当前 Router 软跳过上限为 " + skipLimit + " 次/小时，请调整草案。",
    );
  const snapshot = await inspectWalletPool(account, pair);
  const original = JSON.parse(terms.compiledRequest!).arguments;
  const [input, output] = snapshot.tokens;
  if (input.symbol !== terms.input || output.symbol !== terms.output)
    throw Error("执行池代币与草案不匹配");
  const amount = parseUnits(String(terms.draft.amount), input.decimals);
  if (amount !== BigInt(original.depositRaw))
    throw Error("投入资产精度与草案不匹配");
  const adapter = await publicClient.readContract({
    address: v,
    abi: parseAbi(["function dexFor(address) view returns(address)"]),
    functionName: "dexFor",
    args: [pair],
  });
  if (adapter === zeroAddress) throw Error("金库未登记该执行池");
  const policy = compileV2(
    {
      ...original.policy,
      pair,
      adapter,
      tokenIn: input.address,
      tokenOut: output.address,
      yieldAdapter:
        getAddress(original.policy.yieldAdapter) === zeroAddress
          ? zeroAddress
          : getAddress(yieldAddress),
    },
    amount,
  );
  const draft = {
    policy,
    depositRaw: String(amount),
    vault: v,
    chainId: networks.baseSepolia.chainId,
  };
  const compiled = await callApi("/api/strategy/compile", {
    ...draft,
    policy: JSON.parse(stringify(policy)),
  });
  const policyHash = computePolicyHash(policy, draft.chainId, v);
  if (compiled.policyCommitment !== policyHash) throw Error("编译指纹不一致");
  const anchored = await post("/api/strategy/sources", {
    sources: original.watchedSources.map((s: object, i: number) => ({
      ...s,
      sourceContract: getAddress(sourceAddresses[i]),
    })),
  });
  const sources = decodeSources(anchored.sources);
  if (!sources.length) throw Error("请选择观察源");
  return {
    ...draft,
    policyHash,
    sources,
    bundle: computeCrossChainBundleHash(policyHash, sources),
  };
}
type Preview = Awaited<ReturnType<typeof mapPrototypeDraftToLiveInput>>;
type Progress = {
  approveHash?: Hex;
  createHash?: Hex;
  bindHash?: Hex;
  strategyId?: string;
  stage?: Stage;
  armed?: boolean;
  lasnaHash?: Hex;
};
export function LivePublication({
  terms,
  account,
  health,
  setHealth,
}: {
  terms: DeploymentTerms;
  account?: Address;
  health: HealthResult | null;
  setHealth: (result: HealthResult) => void;
}) {
  const mappingKey = [
    "chainsentry.route.v1",
    deployment.strategyVaultV2,
    account,
    terms.compiledRequest,
  ].join(":");
  const [savedRoute] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(mappingKey) || "{}");
    } catch {
      return {};
    }
  });
  const [pair, setPair] = useState<string>(savedRoute.pair || ""),
    [yieldAddress, setYield] = useState<string>(savedRoute.yieldAddress || ""),
    [addresses, setAddresses] = useState<string[]>(savedRoute.addresses || []);
  const [preview, setPreview] = useState<Preview>(),
    [progress, setProgress] = useState<Progress>({}),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const original = terms.compiledRequest
    ? JSON.parse(terms.compiledRequest).arguments
    : undefined;
  const storageKey = (p: Preview) =>
    [
      "chainsentry.issue.v1",
      p.chainId,
      p.vault,
      account,
      p.policyHash,
      p.bundle,
      stringify(
        p.sources.map(
          ({
            originChainId,
            sourceContract,
            sourceKind,
            guardAction,
            threshold,
            vesting,
          }) => ({
            originChainId,
            sourceContract,
            sourceKind,
            guardAction,
            threshold,
            vesting,
          }),
        ),
      ),
    ].join(":");
  async function act() {
    if (!account || !original) return;
    setBusy(true);
    setMessage("");
    try {
      const fresh = await callApi("/api/health/onchain", undefined);
      setHealth(fresh);
      if (!fresh.signingAllowed) throw Error(fresh.blockingReasons.join(" · "));
      if (!preview) {
        const p = await mapPrototypeDraftToLiveInput(
          terms,
          account,
          getAddress(pair),
          yieldAddress,
          addresses,
        );
        localStorage.setItem(
          mappingKey,
          JSON.stringify({ pair, yieldAddress, addresses }),
        );
        const saved = JSON.parse(localStorage.getItem(storageKey(p)) || "{}");
        if (saved.sources) p.sources = decodeSources(saved.sources);
        setProgress({ stage: Stage.DRAFT_VERIFIED, ...saved });
        setPreview(p);
        return;
      }
      const p = preview,
        key = storageKey(p);
      await navigator.locks.request(key, async () => {
        const state: Progress = JSON.parse(localStorage.getItem(key) || "{}");
        const save = (patch: Partial<Progress>) => {
          Object.assign(state, patch);
          localStorage.setItem(
            key,
            stringify({ ...state, sources: p.sources }),
          );
          setProgress({ ...state });
        };
        save({});
        const {
          wallet,
          publicClient: c,
          verify,
          v,
          r,
        } = await verifyDeployment(account);
        const confirm = async (hash: Hex) => {
          const receipt = await c.waitForTransactionReceipt({ hash });
          if (receipt.status !== "success") {
            if (hash === state.createHash) save({ createHash: undefined });
            if (hash === state.approveHash) save({ approveHash: undefined });
            if (hash === state.bindHash) save({ bindHash: undefined });
            throw Error("交易回滚，可重试当前步骤 " + hash);
          }
          return receipt;
        };
        if (!state.createHash) {
          if (state.approveHash) await confirm(state.approveHash);
          const prepared = await callApi("/api/strategy/prepare", {
            normalizedPolicy: JSON.parse(stringify(p.policy)),
            policyCommitment: p.policyHash,
            depositRaw: p.depositRaw,
            owner: account,
          });
          const approving = prepared.needsApproval;
          const tx = approving
            ? unsignedCall("V2.1", p.policy.tokenIn, "approve", [
                v,
                BigInt(p.depositRaw),
              ])
            : unsignedCall(
                "V2.1",
                v,
                "createStrategy",
                [p.policy, BigInt(p.depositRaw)],
                BigInt(prepared.transaction.value),
              );
          if (!approving) {
            const fees = parseAbi([
              "function smallThreshold() view returns(uint256)",
              "function activationFeeWei() view returns(uint256)",
            ]);
            const threshold = await c.readContract({
              address: v,
              abi: fees,
              functionName: "smallThreshold",
            });
            const expected =
              BigInt(p.depositRaw) < threshold
                ? await c.readContract({
                    address: v,
                    abi: fees,
                    functionName: "activationFeeWei",
                  })
                : 0n;
            if (tx.value !== expected) throw Error("激活费不匹配");
          }
          if (
            tx.to !== prepared.transaction.to ||
            tx.data !== prepared.transaction.data ||
            prepared.policyCommitment !== p.policyHash
          )
            throw Error("交易与草案不匹配");
          await verify();
          const hash = await wallet.sendTransaction({
            to: tx.to,
            data: tx.data,
            value: tx.value,
          });
          save(approving ? { approveHash: hash } : { createHash: hash });
          if (approving) {
            await confirm(hash);
            save({ stage: Stage.APPROVED });
            return;
          }
        }
        const created = await confirm(state.createHash!);
        const events = parseEventLogs({
          abi: vaultAbi as Abi,
          eventName: "StrategyCreated",
          logs: created.logs.filter((l) => getAddress(l.address) === v),
        });
        const event = events
          .map(
            (x) =>
              x.args as unknown as {
                owner: Address;
                policyHash: Hex;
                id: bigint;
              },
          )
          .find(
            (e) =>
              getAddress(e.owner) === account && e.policyHash === p.policyHash,
          );
        if (!event) throw Error("建仓回执与草案不匹配");
        if (!state.strategyId) {
          save({ strategyId: String(event.id), stage: Stage.CREATED_UNBOUND });
          return;
        }
        if (!state.bindHash) {
          await verify();
          const { request } = await c.simulateContract({
            address: r,
            abi: routerAbi,
            functionName: "bindSources",
            args: [event.id, p.sources],
            account,
          });
          save({ bindHash: await wallet.writeContract(request) });
          return;
        }
        await confirm(state.bindHash);
        save({ stage: Stage.SOURCES_BOUND_PENDING_LASNA });
        const receipt = await c.getTransactionReceipt({ hash: state.bindHash });
        const bound = parseEventLogs({
          abi: routerAbi,
          eventName: "SourcesBound",
          logs: receipt.logs.filter((l) => getAddress(l.address) === r),
        }).find((l) => l.args.id === event.id && l.args.core === p.policyHash);
        if (!bound) throw Error("绑定回执与策略不一致");
        for (let attempt = 0; attempt < 10; attempt++) {
          try {
            const armed = await callApi("/api/sentinel/bind-lasna", {
              owner: account,
              strategyId: String(event.id),
              policyVersion: bound.args.version,
              policyCommitment: p.policyHash,
              createTxHash: state.createHash!,
              bindSourcesTxHash: state.bindHash,
            });
            if (armed.stage === Stage.CROSS_CHAIN_ARMED) {
              save({
                stage: Stage.CROSS_CHAIN_ARMED,
                armed: true,
                lasnaHash: armed.lasnaExecution.sentinelTxHash ?? undefined,
              });
              return;
            }
            setMessage("Lasna 交易确认中");
          } catch (e) {
            if (
              !(e instanceof ApiRequestError) ||
              !["ERR_LOCK_BUSY", "ERR_RECEIPT_NOT_FINALIZED"].includes(
                e.error.code,
              ) ||
              attempt === 9
            )
              throw e;
            await new Promise((resolve) =>
              setTimeout(resolve, (e.error.retryAfterSec ?? 3) * 1000),
            );
            continue;
          }
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "请求失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Localized>
      <section className="ws-panel">
        <h2>Base Sepolia · 测试网签发</h2>
        {original && (
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await callApi("/api/strategy/compile", original);
                if (result.policyCommitment !== terms.corePolicyHash)
                  throw Error("草案指纹校验失败");
                setMessage(
                  "模型草案已通过服务端校验 · " + result.policyCommitment,
                );
              } catch (e) {
                setMessage(e instanceof Error ? e.message : "编译失败");
              } finally {
                setBusy(false);
              }
            }}
          >
            校验当前模拟草案
          </button>
        )}
        <ol>
          {[
            [
              "代币精确授权",
              progress.approveHash
                ? "已提交"
                : progress.createHash
                  ? "额度充足"
                  : "待核验",
            ],
            [
              "Base 建仓",
              progress.strategyId
                ? "已确认 · " + progress.strategyId
                : progress.createHash
                  ? "已提交"
                  : "待执行",
            ],
            ["Base 观察源绑定", progress.bindHash ? "已提交" : "待执行"],
            ["Lasna 布防", progress.armed ? "已核验" : "待执行"],
          ].map(([label, status]) => (
            <li key={label}>
              {label} · {status}
            </li>
          ))}
        </ol>
        <fieldset className="ws-source-inputs" disabled={busy || !!preview}>
          <label>
            <span>执行池地址</span>
            <input value={pair} onChange={(e) => setPair(e.target.value)} />
          </label>
          {original &&
            getAddress(original.policy.yieldAdapter) !== zeroAddress && (
              <label>
                <span>生息适配器地址</span>
                <input
                  value={yieldAddress}
                  onChange={(e) => setYield(e.target.value)}
                />
              </label>
            )}
          {original?.watchedSources.map(
            (s: { originChainId: string; sourceKind: number }, i: number) => (
              <label key={i}>
                <span>
                  观察源 {i + 1} · 链 {s.originChainId} · 类型 {s.sourceKind}
                </span>
                <input
                  value={addresses[i] || ""}
                  onChange={(e) =>
                    setAddresses((prev) => {
                      const next = [...prev];
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                />
              </label>
            ),
          )}
        </fieldset>
        {preview && (
          <details open>
            <summary>待签策略与观察源</summary>
            <pre>{stringify(preview)}</pre>
          </details>
        )}
        <p>
          {progress.armed
            ? "跨链哨兵已布防"
            : progress.stage === Stage.SOURCES_BOUND_PENDING_LASNA
              ? "已建仓，跨链保护待确认"
              : progress.strategyId
                ? "已建仓 #" + progress.strategyId + "，待确认 Base 观察源绑定"
                : progress.stage === Stage.APPROVED
                  ? "授权完成，待链上建仓"
                  : preview
                    ? "草案已校验，待授权"
                    : "等待校验草案"}
        </p>
        {Object.entries(progress)
          .filter(([k, v]) => k.endsWith("Hash") && v)
          .map(([k, v]) => (
            <p key={k}>
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  (k === "lasnaHash"
                    ? networks.reactiveLasna
                    : networks.baseSepolia
                  ).explorerTxUrl + v
                }
              >
                {k} · {String(v)}
              </a>
            </p>
          ))}
        <button
          disabled={
            !health?.signingAllowed ||
            !account ||
            busy ||
            progress.armed ||
            !original
          }
          onClick={act}
        >
          {!health
            ? "核验签名中"
            : !health.signingAllowed
              ? "公开签名锁定"
              : !preview
                ? "编译并检查真实部署指纹"
                : !progress.approveHash && !progress.createHash
                  ? "授权或建仓"
                  : !progress.strategyId
                    ? "创建或核验策略"
                    : !progress.bindHash
                      ? "绑定 Base 观察源"
                      : "核验并布防 Lasna"}
        </button>
        {message && <p role="alert">{message}</p>}
      </section>
    </Localized>
  );
}
