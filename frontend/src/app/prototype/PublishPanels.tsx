import { explorerHref } from "./explorer";
import { Custody } from "./Forensics";
import { useCopy, Localized } from "./locale";
import type { HealthResult } from "../../lib/api-contracts";
import { callApi } from "../../lib/api-client";
import { useEffect, useState } from "react";
import { executeOrder } from "../../lib/product-session";
import type { StrategyRecord } from "../../lib/sentinel-types";
import { run004 } from "../../lib/run004-evidence";

import { networks } from "../../lib/network";
import vectors from "../../frozen/contracts/artifacts-v2/policy-vectors.json";
import {
  deploymentTerms,
  publicationPath,
  type DeploymentTerms,
} from "./publication";
import { quantity, roleName, update, useSession } from "./model";
import { routeLabel } from "./trade-context";
import { LivePublication } from "./LivePublication";
import type { Address } from "viem";
import { Sign } from "./Sign";

const stringValue = (_: string, v: unknown) =>
  typeof v === "bigint" ? v.toString() : v;
function CustodyNote() {
  const t = useCopy();
  return (
    <p className="ws-custody-note">
      {t(
        "本金仅存于 Base 非托管金库。无需向 Unichain 或 Lasna 转币，协议的 Lasna 账户承担跨链哨兵费用。",
        "Principal stays in the non-custodial Base vault. Users need no funds on Unichain or Lasna. The protocol’s Lasna accounts pay the cross-chain sentinel fees.",
      )}
    </p>
  );
}
export function AIBadge() {
  return <span className="ws-ai">AI</span>;
}

export function AgentInfrastructure() {
  const example = vectors.cases.find((c) => c.name === "optIn")!.policy;
  return (
    <Localized>
      {
        <section className="ws-panel ws-agent">
          <h2>MCP Agent 接入底座</h2>
          <p>
            ChainSentry 优先提供标准 Model Context Protocol 接口。Claude、Cursor
            及适配 MCP 的 Eliza、GOAT 交易智能体可复用同一套非托管风控工具。
          </p>
          <ol className="ws-flow">
            <li>Agent 描述交易意图</li>
            <li>
              编译白盒护栏 · 零私钥<small>guardian_compile_policy</small>
            </li>
            <li>向钱包提交受保护策略，待授权执行</li>
          </ol>
          <small>
            仓库内置 stdio 服务已通过端到端验证。Run 004
            的一次撤池实测中，源事件与 Base 暂停的区块时间差为 1
            秒，该期扣款为零。
          </small>
          <details>
            <summary>查看 MCP 工具调用示例</summary>
            <pre>
              {JSON.stringify(
                {
                  method: "tools/call",
                  params: {
                    name: "guardian_compile_policy",
                    arguments: {
                      protocolVersion: "V2.1",
                      chainId: vectors.chainId,
                      vault: vectors.vault,
                      policy: example,
                      depositRaw: example.rules.maxTotalSpend,
                    },
                  },
                },
                null,
                2,
              )}
            </pre>
          </details>
        </section>
      }
    </Localized>
  );
}

export function PublishPanel({
  strategy,
  back,
  go,
  wallet,
  review,
}: {
  strategy: StrategyRecord;
  back: () => void;
  go: (v: string) => void;
  wallet: () => void;
  review: (t: DeploymentTerms) => void;
}) {
  const s = useSession(),
    [sim, setSim] = useState(false),
    [sign, setSign] = useState(false),
    [note, setNote] = useState("");
  const dao = strategy.owner === "treasury",
    pending = s.sim.proposal,
    matches = s.walletConnected && s.walletRole === strategy.owner;
  const sameProposal =
    !pending ||
    JSON.stringify(deploymentTerms(pending.strategy), stringValue) ===
      JSON.stringify(deploymentTerms(strategy), stringValue);
  function submit(approved = false) {
    try {
      let complete = false;
      update((cur) => {
        if (!cur.walletConnected || cur.walletRole !== strategy.owner)
          throw Error("请选择策略所属的模拟账户。");
        const path = publicationPath("simulate", strategy);

        const order = approved ? cur.sim.proposal : path.order;
        if (
          !order ||
          (approved && !sameProposal) ||
          order.strategy.owner !== cur.walletRole
        )
          throw Error("模拟账户与提案不匹配。");
        if (dao && !approved) {
          if (cur.sim.proposal) throw Error("请先处理现有 Safe 提案。");
          if (order.amount > (cur.sim.safeBalances[order.strategy.inSym] ?? 0))
            throw Error("模拟资金不足");
          return { ...cur, sim: { ...cur.sim, proposal: order } };
        }
        const next = executeOrder(cur.sim, order);
        complete = true;
        return { ...cur, source: "sim", sim: next };
      });
      if (complete) go("strategies");
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setSign(false);
    }
  }
  const simPanel = sim && (
    <section className="ws-panel" aria-label="模拟运行确认">
      <h2>{roleName(strategy.owner)} · 模拟运行确认</h2>
      {!matches ? (
        <button className="ws-primary" onClick={wallet}>
          连接或切换至{roleName(strategy.owner)}模拟账户
        </button>
      ) : dao && pending && !sameProposal ? (
        <p>
          已有另一条 Safe 提案待处理。返回配置后选择「查看待签 Safe
          提案」，可执行或撤销原提案。
        </p>
      ) : dao && pending ? (
        <>
          <p>
            当前待签提案 · {quantity(pending.amount, pending.strategy.inSym)} ·{" "}
            {pending.strategy.pair} · {pending.strategy.slicesTotal} 期
          </p>
          {["Treasury Lead", "Risk Officer", "Ops Signer"].map((name, i) => (
            <label className="ws-sign" key={name}>
              <input
                type="checkbox"
                checked={pending.approvals[i]}
                onChange={() =>
                  update((t) => {
                    const p = t.sim.proposal;
                    return p
                      ? {
                          ...t,
                          sim: {
                            ...t.sim,
                            proposal: {
                              ...p,
                              approvals: p.approvals.map((v, k) =>
                                k === i ? !v : v,
                              ),
                            },
                          },
                        }
                      : t;
                  })
                }
              />
              {name}
            </label>
          ))}
          <button
            className="ws-primary"
            disabled={pending.approvals.filter(Boolean).length < 2}
            onClick={() => submit(true)}
          >
            执行 Safe 2/3 模拟建单
          </button>{" "}
          <button
            onClick={() =>
              update((t) => ({ ...t, sim: { ...t.sim, proposal: null } }))
            }
          >
            撤销提案
          </button>
        </>
      ) : (
        <button
          className="ws-primary"
          onClick={() => (dao ? submit() : setSign(true))}
        >
          {dao ? "发起 Safe 2/3 多签提案" : "模拟授权并签名建单 →"}
        </button>
      )}
      {sign && matches && (
        <Sign
          approval
          summary={
            strategy.draftSnapshot!.amount +
            " " +
            strategy.inSym +
            " · " +
            strategy.pair +
            " · " +
            strategy.slicesTotal +
            " 期"
          }
          confirm={() => submit()}
          cancel={() => setSign(false)}
        />
      )}
      {note && <p role="alert">{note}</p>}
    </section>
  );
  return (
    <Localized>
      {
        <div className="ws-stack">
          <section className="ws-panel">
            <button onClick={back}>← 返回配置</button>
            <h2>选择策略执行方式</h2>
            <CustodyNote />
            <p>
              {strategy.inSym} → {strategy.outSym} ·{" "}
              {strategy.draftSnapshot!.amount} {strategy.inSym} ·{" "}
              {strategy.slicesTotal} 期 · {routeLabel(strategy.sourceSnapshot!)}
            </p>
            <div className="ws-publish-options">
              <button aria-pressed={sim} onClick={() => setSim(true)}>
                <b>模拟运行</b>
                <small>用模拟钱包投入，逐期核对成交与分桶。</small>
              </button>
              <button
                onClick={() => {
                  const path = publicationPath("stress", strategy);
                  update((t) => ({
                    ...t,
                    stressLab: path.lab,
                    useStressLab: true,
                  }));
                  go("drill");
                }}
              >
                <b>压力测试</b>
                <small>用同一配置开启独立风洞，直接注入极端冲击。</small>
              </button>
              <button
                onClick={() => {
                  const path = publicationPath("live", strategy);
                  review(path.terms);
                }}
              >
                <b>实际投入</b>
                <small>检查部署状态、签名权限与真实执行池。</small>
              </button>
            </div>
          </section>
          {simPanel}
        </div>
      }
    </Localized>
  );
}
export function DeploymentReview({
  terms: t,
  onSandbox,
  testnet,
  account,
  back,
}: {
  terms: DeploymentTerms;
  onSandbox: () => void;
  testnet: boolean;
  account?: Address;
  back: () => void;
}) {
  const copy = useCopy();
  const [health, setHealth] = useState<HealthResult | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    callApi("/api/health/onchain", undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setHealth(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUnavailable(true);
      });
    return () => controller.abort();
  }, []);
  const primary = health?.lasnaContracts.primaryGuardian;
  const gas = (value: number | null) =>
    value === null
      ? copy("待核验", "unverified")
      : value.toLocaleString("en-US");
  const contracts = [
    ["Base 金库", run004.vault, networks.baseSepolia],
    ["Base 风控路由", run004.router, networks.baseSepolia],
    ["Lasna 共享哨兵", run004.sentinel, networks.reactiveLasna],
    ["Lasna 主守护合约", run004.primaryGuardian, networks.reactiveLasna],
  ] as const;
  return (
    <Localized>
      {
        <div className="ws-stack">
          <section className="ws-panel">
            <button onClick={back}>← 返回</button>
            <h2>实际投入 · 上链检核</h2>
            <CustodyNote />
            {!health?.signingAllowed && (
              <div className="ws-upgrade">
                <button className="ws-primary" onClick={onSandbox}>
                  {copy("一键体验沙盒演示", "Play sandbox demo")} →
                </button>
                <details>
                  <summary>
                    {copy("公网升级状态", "Public upgrade status")} ·{" "}
                    {health
                      ? copy("签名锁定", "Signing locked")
                      : unavailable
                        ? copy("暂时无法读取", "Service unavailable")
                        : copy("正在核验", "Checking")}
                  </summary>
                  {health && (
                    <>
                      <p>
                        {health.releaseStatus} ·{" "}
                        {copy(
                          "以下项目需通过才能开放签名。",
                          "Signing opens when all release checks pass.",
                        )}
                      </p>
                      {primary && (
                        <p>
                          Primary callback gas · {copy("实测", "Observed")}{" "}
                          {gas(primary.callbackGasLimit)} →{" "}
                          {copy("目标", "Target")}{" "}
                          {gas(primary.expectedCallbackGasLimit)}
                        </p>
                      )}
                      <ul aria-label={copy("签名锁定原因", "Signing blockers")}>
                        {health.blockingReasons.map((reason) => (
                          <li key={reason}>
                            <code>{reason}</code>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {!health && (
                    <p>
                      {copy(
                        "核验完成前可先在本地体验双策略对照。",
                        "Explore the local two-policy scenario while the public checks are unavailable or pending.",
                      )}
                    </p>
                  )}
                </details>
              </div>
            )}
            <p>
              {t.input} → {t.output} · {t.pool} · {roleName(t.owner)}
            </p>
            <strong>
              {t.draft.amount} {t.input} · {t.draft.slices} 期
            </strong>
            <p>{routeLabel(t.sources)}</p>
            <p>
              {t.signals
                .filter((x) => x.enabled)
                .map((x) => x.name + " " + x.val + x.unit)
                .join(" · ")}{" "}
              · 软跳过 {t.draft.softSkipPerHour} 次/时
            </p>
            <details>
              <summary>完整参数与编译指纹</summary>
              <pre>
                {JSON.stringify(
                  {
                    ...t,
                    compiledRequest: t.compiledRequest
                      ? JSON.parse(t.compiledRequest)
                      : null,
                  },
                  (_, v) => (typeof v === "bigint" ? v.toString() : v),
                  2,
                )}
              </pre>
              <small>
                指纹属于创建时的模型域。公开部署前需按真实执行池、资产地址与金库域复核。
              </small>
            </details>
          </section>
          <Custody />
          <section className="ws-panel">
            <h2>部署流水线</h2>
            {!testnet && (
              <ol className="ws-flow">
                {[
                  "授权投入代币",
                  "创建金库策略",
                  "绑定 Base 观察源",
                  "核验 Lasna 订阅",
                ].map((a) => (
                  <li key={a}>
                    {a}
                    <small>待执行</small>
                  </li>
                ))}
              </ol>
            )}
            {testnet ? (
              <LivePublication
                key={
                  (account || "") + t.corePolicyHash + t.crossChainBundleHash
                }
                terms={t}
                health={health}
                setHealth={setHealth}
                account={account}
              />
            ) : (
              <p>切换顶部钱包模式至 Base Sepolia 测试网以查看签发流程。</p>
            )}
          </section>
          <section className="ws-panel">
            <h2>Run 004 已部署合约</h2>
            <div className="ws-tabs">
              {contracts.map(
                ([label, address, chain]) =>
                  address && (
                    <a
                      key={label}
                      href={explorerHref(chain.explorerAddressUrl + address)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {label} ↗
                    </a>
                  ),
              )}
            </div>
          </section>
        </div>
      }
    </Localized>
  );
}
