import { explorerHref } from "./explorer";
import { useState } from "react";
import {
  decodeFunctionData,
  parseAbi,
  decodeAbiParameters,
  parseAbiParameters,
  formatUnits,
  type Hex,
} from "viem";
import samples from "../../frozen/evidence/run-004/inspector.json";
import verified from "../../frozen/evidence/run-004/verified-deployment.json";
import summary from "../../frozen/evidence/run-004/summary.json";
import ledger from "../../frozen/evidence/run-004/cost-ledger.json";
import { networks } from "../../lib/network";
import { books, groups, download } from "../../lib/ledger";
import { useCopy } from "./locale";

const json = (v: unknown) =>
  JSON.stringify(
    v,
    (_, val) => (typeof val === "bigint" ? val.toString() : val),
    2,
  );
function Raw({ value }: { value: unknown }) {
  const t = useCopy();
  return (
    <details>
      <summary>{t("原始字段与 ABI 字节", "Raw fields and ABI bytes")}</summary>
      <pre>{json(value)}</pre>
    </details>
  );
}
function Grid({ heads, rows }: { heads: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="ws-table-wrap ws-evidence-table">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const link = (url: string, name: string) => (
  <a href={explorerHref(url)} target="_blank" rel="noreferrer">
    {name} ↗
  </a>
);
const short = (s: string) => s.slice(0, 8) + "…" + s.slice(-5);
const receiverAbi = parseAbi([
  "function applySignal(address reactive_, (uint256 strategyId,uint32 version,bytes32 bundle,(uint256 originChainId,address sourceContract,uint8 sourceKind,uint8 guardAction) source,uint256 originBlock,uint256 originTx,uint256 originIndex,uint256 observedValue) s)",
  "function onYieldRecall(address reactive_,address adapter,bytes32 key)",
]);
export function sampleFor(branch: string) {
  const s = samples.find((r) => r.branch === branch);
  if (!s) throw Error("Unknown public sample");
  const [origin, dispatch, base] = s.hops.map(
    (h) => h.logs.find((e) => e.index === h.index)!,
  );
  const words = decodeAbiParameters(
    parseAbiParameters(branch === "B" ? "uint16" : "uint112,uint112"),
    origin.data as Hex,
  ).map(String);
  let payload = "payload" in dispatch.args ? dispatch.args.payload : undefined,
    gas: string | null = null,
    target = summary.router,
    destination = String(networks.baseSepolia.chainId);
  if (s.systemLog) {
    const [, encoded] = decodeAbiParameters(
      parseAbiParameters("uint8, bytes"),
      s.systemLog.data as Hex,
    );
    const [args] = decodeAbiParameters(
      parseAbiParameters("(uint256,address,uint64,bytes)"),
      encoded,
    );
    destination = String(args[0]);
    target = args[1];
    gas = String(args[2]);
    payload = args[3];
  }
  if (!payload) throw Error("Missing dispatch payload");
  const decoded = decodeFunctionData({
    abi: receiverAbi,
    data: payload as Hex,
  });
  if (decoded.functionName === "applySignal") {
    const signal = decoded.args[1],
      hop = s.hops[0];
    if (
      signal.originTx !== BigInt(hop.tx) ||
      signal.originIndex !== BigInt(hop.index) ||
      signal.originBlock !== BigInt(hop.block) ||
      signal.source.originChainId !== BigInt(hop.chain) ||
      signal.source.sourceContract.toLowerCase() !==
        origin.address.toLowerCase()
    )
      throw Error("Signal does not reference the selected origin log");
  } else if (
    decoded.args[1].toLowerCase() !== origin.address.toLowerCase() ||
    !("payload" in dispatch.args) ||
    dispatch.args.payload !== payload
  )
    throw Error("Recall payload does not match dispatch");
  return {
    s,
    origin,
    dispatch,
    base,
    words,
    payload,
    gas,
    target,
    destination,
    decoded,
  };
}
export function Inspector({ initialBranch = "A" }: { initialBranch?: string }) {
  const t = useCopy(),
    [branch, choose] = useState(initialBranch),
    [step, setStep] = useState(0);
  if (!samples.length)
    return (
      <section className="ws-panel">
        <h2>{t("暂无三跳实证", "No three-hop evidence available")}</h2>
      </section>
    );
  const {
      s,
      origin,
      dispatch,
      base,
      words,
      payload,
      gas,
      target,
      destination,
      decoded,
    } = sampleFor(
      samples.some((r) => r.branch === branch) ? branch : samples[0].branch,
    ),
    b = s.branch === "B",
    a = s.branch === "A";
  const stages = [
      t("源池日志", "Origin log"),
      t("Lasna 决策", "Lasna decision"),
      t("Base 执行", "Base execution"),
    ],
    h = s.hops[step];
  const narrative = a
    ? t(
        "撤池 22% → 跨链请求硬暂停 → 当期扣款为零",
        "22% reserve drain → cross-chain halt → zero installment spend",
      )
    : b
      ? t(
          "利用率 92% → 主守护合约发出撤回请求 → 100 mUSDC 回到热桶",
          "92% utilization → guardian requests recall → 100 mUSDC returned to the buffer",
        )
      : t(
          "储备瞬降并恢复 → 告警抵达 → 本地复核清除告警",
          "Reserves dip and recover → alert arrives → local recheck clears it",
        );
  return (
    <section className="ws-panel ws-inspector">
      <small>ONCHAIN_LIVE · Run 004</small>
      <h2>
        {t(
          "Reactive 链上事件与回调解码器",
          "On-chain event-to-callback inspector",
        )}
      </h2>
      <div className="ws-tabs">
        {samples.map((r) => (
          <button
            key={r.branch}
            aria-pressed={branch === r.branch}
            onClick={() => {
              choose(r.branch);
              setStep(0);
            }}
          >
            Branch {r.branch}
          </button>
        ))}
      </div>
      <h3>{narrative}</h3>
      <div className="ws-hop-tabs">
        {stages.map((v, i) => (
          <button key={v} aria-pressed={step === i} onClick={() => setStep(i)}>
            {i + 1} · {v}
          </button>
        ))}
      </div>
      <small>
        {h.chain} · #{h.block} · log {h.index} ·{" "}
        {link(h.url, t("查验交易", "Inspect transaction"))}
      </small>
      {step === 0 ? (
        <>
          <h3>{b ? "UtilizationUpdated(uint16)" : "Sync(uint112,uint112)"}</h3>
          <p>
            {t(
              "订阅已有事件即可观察受控测试池，源池无需发送跨链消息。",
              "The subscription observes an existing controlled test-pool event. The pool does not send a cross-chain message.",
            )}
          </p>
          <p>
            {b
              ? "9,200 bps = 92%"
              : "reserve0 = " + words[0] + " · reserve1 = " + words[1]}
            {!a &&
              !b &&
              " · " +
                t(
                  "同交易第二条 Sync 恢复储备",
                  "A second Sync restores reserves in the same transaction",
                )}
          </p>
          <p>
            <code>
              {short(origin.address)} · topic0 {short(origin.topics[0])}
            </code>
          </p>
          <Raw
            value={{
              emitter: origin.address,
              topic0: origin.topics[0],
              data: origin.data,
              abiDecoded: words,
              logs: h.logs,
            }}
          />
        </>
      ) : step === 1 ? (
        <>
          <h3>
            {b
              ? "PoolGuardianReactiveV2.react"
              : "CrossChainSentinelReactive.react"}
          </h3>
          <p>
            {b
              ? t(
                  "ABI 解出 9,200 bps，命中主守护合约 ≥9,000 bps 的撤回阈值。",
                  "The guardian decodes 9,200 bps and crosses its 9,000 bps recall threshold.",
                )
              : t(
                  "分别计算两侧储备跌幅，取较小值。2,200 bps 命中绑定的 2,000 bps 阈值。",
                  "The sentinel takes the smaller reserve decline. The observed 2,200 bps crosses the bound 2,000 bps threshold.",
                )}
          </p>
          <p>
            SYSTEM.requestCallbackV_1_0 → {destination} · {short(target)} ·{" "}
            {gas
              ? Number(gas).toLocaleString("en-US") + " gas"
              : t(
                  "仅归档 Dispatch 载荷，未归档系统 gas 字段",
                  "Dispatch payload archived; system gas field unavailable",
                )}
          </p>
          <p>
            {b
              ? t(
                  "回调接收方是 Router 的 onYieldRecall。",
                  "The router receives onYieldRecall.",
                )
              : t(
                  "applySignal 载荷保留策略版本、监控承诺及源日志坐标。",
                  "The applySignal payload carries the strategy version, monitoring commitment and source-log coordinate.",
                )}
          </p>
          <p>
            {t(
              "共享过滤器在首个引用时订阅，最后一个引用释放时精确六参数退订。",
              "Shared sentinel filters subscribe on first use and unsubscribe with the same six fields after their last reference.",
            )}{" "}
            {s.refs[0] !== null
              ? "refCount " + s.refs.join(" → ")
              : t(
                  "本窗口未归档分策略引用计数。",
                  "Per-strategy reference counts were not recorded for this window.",
                )}
          </p>
          <Raw
            value={{
              dispatch,
              sourceSubscriptions: s.lifecycle,
              call: {
                destination,
                target,
                gasLimit: gas,
                selector: payload.slice(0, 10),
                decoded,
                payload,
              },
              systemLog: s.systemLog,
            }}
          />
        </>
      ) : (
        <>
          <h3>{base.name}</h3>
          <p>
            {t(
              "第一道锁：只有 Base 官方 Callback Proxy 可以投递。",
              "First lock: only the Base Callback Proxy may deliver.",
            )}{" "}
            {short(networks.baseSepolia.callbackProxy)}
          </p>
          <p>
            {b
              ? t(
                  "第二道锁：固定的 Primary Guardian 必须通过 onlyCallbackSender。Router 对消息键去重，再分页赎回，策略仍为 ACTIVE。",
                  "Second lock: onlyCallbackSender checks the pinned Primary Guardian. The router consumes the message key and redeems in pages; the strategy stays ACTIVE.",
                )
              : t(
                  "第二道锁：authorizedSentinels[rvmId] 验证分片，再检查版本、绑定、观察源及重放键。",
                  "Second lock: authorizedSentinels[rvmId] authenticates the shard, followed by version, commitment, route and replay checks.",
                )}
          </p>
          <p>
            {a
              ? t(
                  "Vault 发出 StrategyControl 确认暂停。哨兵等待匹配的 Control 再摘除规则。",
                  "The vault emits StrategyControl confirming the pause. The sentinel waits for matching Control before detaching rules.",
                )
              : b
                ? t(
                    "同版本后续 DCA 公网失败。撤回动作有实证，整轮部分通过。",
                    "The later same-version DCA failed on the public testnet. The recall is proven; the round is partial.",
                  )
                : t(
                    "LocalRiskCleared 提前返回。没有硬暂停 Control，监听引用 1 → 1。",
                    "LocalRiskCleared returns early. There is no hard-pause Control; the watch reference stays 1 → 1.",
                  )}
          </p>
          <Raw value={h.logs} />
        </>
      )}
    </section>
  );
}
export function TechnicalComparison() {
  const t = useCopy();
  return (
    <details className="ws-panel">
      <summary>
        {t(
          "为何选择 Reactive？四维技术对照",
          "Why Reactive? Four design comparisons",
        )}
      </summary>
      <Grid
        heads={[
          t("维度", "Dimension"),
          "Reactive",
          t("自运维 Bot", "Operator bot"),
          "CCIP / LayerZero",
        ]}
        rows={[
          [
            t("触发", "Trigger"),
            t("订阅已有链上日志", "Subscribe to existing logs"),
            t("轮询或 WebSocket", "Polling or WebSocket"),
            t("应用主动提交消息", "Application sends a message"),
          ],
          [
            t("决策", "Decision"),
            t("ReactVM 执行规则", "Rules execute in the ReactVM"),
            t("由进程执行", "Rules execute in a process"),
            t("由发送或接收应用定义", "Sender or receiver defines policy"),
          ],
          [
            t("认证", "Authentication"),
            t("代理 + 授权 RVM", "Proxy + authorized RVM"),
            t("密钥或执行权限", "Operator key or delegated authority"),
            t(
              "协议验证消息，接收端校验对端",
              "Protocol verifies message; app checks peer",
            ),
          ],
          [
            t("运维", "Operations"),
            t("订阅、回调费用与欠款", "Subscriptions, callback fees and debt"),
            t("进程可用性、重试与密钥", "Uptime, retries and keys"),
            t(
              "通道配置、消息费与投递",
              "Lane / path configuration, fees and delivery",
            ),
          ],
        ]}
      />
      <small>
        {link("https://dev.reactive.network/reactive-contracts", "Reactive")} ·{" "}
        {link("https://docs.chain.link/ccip/concepts/architecture", "CCIP")} ·{" "}
        {link(
          "https://docs.layerzero.network/v2/concepts/protocol/layerzero-endpoint",
          "LayerZero",
        )}
      </small>
    </details>
  );
}
export function GasEvidence() {
  const t = useCopy(),
    fail = summary.rounds.find((r) => r.branch === "B")!.failedTickets![0];
  return (
    <details className="ws-panel">
      <summary>
        {t(
          "回调 Gas 敏感度与失败根因",
          "Callback gas sensitivity and failure analysis",
        )}
      </summary>
      <Grid
        heads={[
          t("证据", "Evidence"),
          "Gas limit",
          t("外层交易 gasUsed", "Outer gas used"),
          t("结果", "Outcome"),
        ]}
        rows={[
          [
            link(fail.url, "ONCHAIN_LIVE · #" + fail.cycle),
            "500,000",
            Number(fail.gasUsed).toLocaleString("en-US"),
            "CallbackFailure",
          ],
          ...summary.replay.rows.map((r) => [
            "SIMULATED · fork #64790569",
            r.gasLimit.toLocaleString("en-US"),
            r.gasUsed.toLocaleString("en-US"),
            r.dcaExecuted ? "DcaExecuted" : "CallbackFailure",
          ]),
        ]}
      />
      <p>
        {t(
          "前序块重放显示 Vault 用尽转发 gas，随后 Router 在复位重入锁时耗尽余量。公网代理记录失败并计费。Run 004B 已在公网验证 750k 主守护合约。",
          "In the preceding-block replay, the vault exhausted forwarded gas and the router ran out while resetting its reentrancy lock. The public proxy recorded and billed the failed callback. Run 004B verified the 750k Primary on public testnets.",
        )}
      </p>
    </details>
  );
}
const net = (id: number) =>
  id === networks.baseSepolia.chainId
    ? "Base Sepolia"
    : id === networks.reactiveLasna.chainId
      ? "Reactive Lasna"
      : "Unichain Sepolia";
export function DeploymentMatrix() {
  const t = useCopy();
  return (
    <details className="ws-panel">
      <summary>
        {t(
          "三链部署身份与字节码矩阵",
          "Three-chain deployment and bytecode matrix",
        )}
      </summary>
      <Grid
        heads={[
          t("网络 / 角色", "Network / role"),
          t("地址", "Address"),
          "Runtime B",
          "EIP-170 B",
          t("核验区块 / codeHash", "Verified block / codeHash"),
        ]}
        rows={[
          ...verified.runtime.map((r) => [
            net(r.chainId) +
              " · " +
              (r.label === "vault" ? "SentinelVault" : r.label),
            <code key="addr">{r.address}</code>,
            r.byteSize.toLocaleString("en-US"),
            24576 - r.byteSize,
            <span key="hash">
              #{r.block}
              <br />
              <code>{r.codeHash}</code>
            </span>,
          ]),
          ...[
            [
              networks.unichainSepolia.chainId,
              "Callback Proxy",
              networks.unichainSepolia.callbackProxy,
            ],
            [
              networks.baseSepolia.chainId,
              "Callback Proxy",
              networks.baseSepolia.callbackProxy,
            ],
            [
              networks.reactiveLasna.chainId,
              "System",
              networks.reactiveLasna.systemContract,
            ],
          ].map(([id, role, addr]) => [
            net(Number(id)) + " · " + role,
            <code key="infra">{addr}</code>,
            "—",
            "—",
            t(
              "官方配置；无此份运行时代码哈希记录",
              "Configured infrastructure; no runtime hash in this archive",
            ),
          ]),
        ]}
      />
      <Raw value={verified.bindings} />
    </details>
  );
}
export function Custody() {
  const t = useCopy();
  return (
    <section className="ws-panel">
      <h2>{t("资金位置与授权边界", "Custody and approval boundaries")}</h2>
      <div className="ws-custody">
        <article>
          <small>V2.2 · Run 004</small>
          <h3>
            {t("按策略隔离的 Base 金库", "Strategy-isolated Base escrow")}
          </h3>
          <p>
            {t(
              "钱包按本次入金精确授权，建仓后代币进入 SentinelVault，按 strategyId 记账。授权额度由前端控制，ERC-20 allowance 本身按钱包和 spender 记录。",
              "The wallet approves the exact deposit. Creation transfers tokens into SentinelVault, which accounts for them by strategyId. ERC-20 allowance is scoped to owner and spender; the client requests a bounded amount.",
            )}
          </p>
          <p>
            {t(
              "取消并满足领取条件后，仅策略 owner 可调用 withdrawFunds(id)。前端离线时仍可用自己的钱包直接调用合约。",
              "Once the strategy is claimable, only its owner can call withdrawFunds(id), including directly from their wallet during a frontend outage.",
            )}
          </p>
        </article>
        <article>
          <small>
            {t("扩展设计 · 尚未部署", "Proposed extension · not deployed")}
          </small>
          <h3>
            {t(
              "钱包留币与 Safe 模块",
              "Wallet-resident assets and Safe modules",
            )}
          </h3>
          <p>
            {t(
              "资产留在 EOA 或 Safe。拟用目标白名单与每期精确限额，拒绝无限授权。经认证的 Reactive 回调可设置冻结标记，由已启用的 Safe Module / Guard 在执行时检查。",
              "Assets would remain in the EOA or Safe. The proposed adapter restricts targets and grants a bounded allowance per installment. An authenticated Reactive callback would set a freeze flag enforced by an enabled Safe module or guard.",
            )}
          </p>
          <small>
            {t(
              "普通 EOA 可绕过委托路径自行转账；此方案不能冻结钱包本身。",
              "An EOA can still transfer its own assets directly. The freeze applies only to the delegated execution path.",
            )}
          </small>
        </article>
      </div>
    </section>
  );
}
export function Reconciliation() {
  const t = useCopy();
  return (
    <details className="ws-panel">
      <summary>
        {t(
          "三链四账户期初、期末与残差",
          "Opening and closing balances · four accounts across three chains",
        )}
      </summary>
      <Grid
        heads={[
          t("链 / 账户", "Chain / account"),
          t("期初 wei", "Opening wei"),
          t("期末 wei", "Closing wei"),
          t("净变化 wei", "Net change wei"),
          t("未归因残差 wei", "Unattributed wei"),
        ]}
        rows={ledger.wallets.map((w) => [
          net(w.chainId) + " · " + short(w.address),
          w.openingWei + " @ " + w.openingBlock,
          w.closingWei + " @ " + w.closingBlock,
          w.netChangeWei,
          w.unattributedDeltaWei,
        ])}
      />
      <Raw value={ledger.wallets} />
      <button
        onClick={() =>
          download("run004-cost-ledger.json", json(ledger), "application/json")
        }
      >
        {t(
          "导出完整成本账本 · 原始精度",
          "Export complete cost ledger · exact integers",
        )}
      </button>
    </details>
  );
}
export function ArchiveLedger() {
  const t = useCopy(),
    [group, set] = useState(-1);
  const records = books
    .flatMap((b, i) => b.rows.map((r) => ({ path: i ? "B" : "A", ...r })))
    .filter((r) => group < 0 || r.group === group);
  return (
    <section className="ws-panel">
      <small>ARCHIVE_RUN003</small>
      <h2>{t("逐笔归档账本", "Itemized archive statement")}</h2>
      <p>
        <b>proven</b> ·{" "}
        {t(
          "路径 A 未转发撤池日志，Base 本地复核阻止支出。",
          "On path A the drain log was not forwarded. Base blocked the spend locally.",
        )}{" "}
        <b>inferred</b> ·{" "}
        {t(
          "同期欠款是可能原因。",
          "Contemporaneous debt is a possible explanation.",
        )}
      </p>
      <div className="ws-tabs">
        {[["全部", "All"], ...groups].map(([z, e], i) => (
          <button
            key={e}
            aria-pressed={group === i - 1}
            onClick={() => set(i - 1)}
          >
            {t(z, e)}
          </button>
        ))}
      </div>
      <button
        onClick={() =>
          download(
            "run003-statement.json",
            json({ dataSource: "ARCHIVE_RUN003", rows: records }),
            "application/json",
          )
        }
      >
        {t("导出所选记录", "Export selection")}
      </button>
      {records.map((r, i) => (
        <details key={i}>
          <summary>
            Path {r.path} · {t(...r.summary)} · #{r.block}
          </summary>
          <p>
            proven · {r.tag} · {r.reason} · {t("执行费", "Execution fee")}{" "}
            {formatUnits(r.fee, 6)} mUSDC
          </p>
          {r.hops.map((h, j) => (
            <p key={j}>
              {link(
                (h.chain === "Base"
                  ? networks.baseSepolia
                  : networks.reactiveLasna
                ).explorerTxUrl + h.hash,
                t(...h.role) + " · " + h.chain + " #" + h.block,
              )}
            </p>
          ))}
          <Raw value={r.raw} />
        </details>
      ))}
    </section>
  );
}
