"use client";
import { useState, useRef, useEffect } from "react";
import { keccak256, encodeFunctionData, formatUnits, type Address } from "viem";
import {
  parameters,
  presets,
  preset,
  resultSchema,
  type Form,
  type Context,
} from "../lib/ruleSchema";
import { pair, vault, usd } from "../lib/network";
import { clients, type Base } from "../lib/client";
import abi from "../lib/abis/StrategyVault";
import erc from "../lib/abis/MockERC20";
import { tr, download, type Lang, type Text } from "../lib/ledger";
import { unsignedCall } from "../core/adapters/unsignedCalls";
import { compilePolicyAndPrepare, checkpointKey } from "../core/workflows";
import { CostEstimate } from "./CostEstimate";
import { Scan } from "./Scan";
const fields: Record<keyof Form, [Text, string, Text]> = {
  amountPerExecution: [
    ["单笔投入", "Order size"],
    "mUSDC",
    ["每次成功买入才扣除毛额。", "Debited only on a successful purchase."],
  ],
  maxTotalSpend: [
    ["本金预算", "Escrow budget"],
    "mUSDC",
    ["创建时一次性存入金库。", "Deposited in full at creation."],
  ],
  maxExecutions: [
    ["成交上限", "Fill limit"],
    "×",
    ["达到次数后停止自动化。", "Automation stops at this fill count."],
  ],
  minInterval: [
    ["买入间隔", "Minimum interval"],
    "s",
    ["提前到达的周期不会买入。", "Early ticks do not buy."],
  ],
  minReserve0Floor: [
    ["稳定币储备底线", "Stable reserve floor"],
    "mUSDC",
    ["低于底线即暂停。", "Pause below this reserve."],
  ],
  minReserve1Floor: [
    ["目标资产储备底线", "Asset reserve floor"],
    "mWETH",
    ["低于底线即暂停。", "Pause below this reserve."],
  ],
  maxReserveDropBps: [
    ["双边撤池红线", "Bilateral depth loss"],
    "%",
    [
      "阈值过窄可能因普通流动性调整误停。",
      "A tight threshold can pause on routine liquidity changes.",
    ],
  ],
  slippageBps: [
    ["滑点上限", "Slippage limit"],
    "%",
    [
      "产出低于最低报价时成交失败，本次不收协议费。",
      "An output below the limit fails without a protocol fee.",
    ],
  ],
  maxReferenceAge: [
    ["基准有效期", "Reference lifetime"],
    "h",
    [
      "超期后暂停，需人工复核。",
      "An expired reference pauses the strategy for review.",
    ],
  ],
  maxConsecutiveFailures: [
    ["连续失败上限", "Failure limit"],
    "×",
    ["连续失败达到上限后暂停。", "Pause after this many consecutive failures."],
  ],
  maxWhaleSellAmount: [
    ["单笔卖压红线", "Whale sell limit"],
    "mWETH",
    [
      "单笔达到阈值触发跨链暂停并退订。拆单可能绕过单笔阈值，池深护栏独立生效。",
      "A qualifying sale requests a pause and removes listeners. Split orders can fall below this limit; the depth check remains independent.",
    ],
  ],
  maxWhaleBuyAmount: [
    ["大额买入阈值", "Whale buy limit"],
    "mUSDC",
    [
      "买压可仅记录，依下方开关决定。",
      "Large buys are observed; pausing depends on the switch.",
    ],
  ],
  pauseOnWhaleBuy: [
    ["大额买入暂停", "Pause on whale buy"],
    "",
    [
      "开启后大额买入也可触发暂停。",
      "When enabled, large buys can pause the strategy.",
    ],
  ],
  maxMonitoredEvents: [
    ["事件预算", "Event quota"],
    "×",
    [
      "第 N+1 条有效市场日志触发暂停请求。",
      "The next eligible market log after N requests a pause.",
    ],
  ],
};
const quick = [
  "amountPerExecution",
  "maxTotalSpend",
  "maxExecutions",
  "maxReserveDropBps",
  "maxWhaleSellAmount",
  "slippageBps",
  "maxReferenceAge",
  "maxMonitoredEvents",
] as (keyof Form)[];
export function Create({
  base,
  account,
  lang,
  done,
  connect,
}: {
  base: Base | null;
  account?: Address;
  lang: Lang;
  done: () => void;
  connect: () => void;
}) {
  const t = tr(lang),
    [step, setStep] = useState(0),
    [intent, setIntent] = useState(""),
    [draft, setDraft] = useState<Form | null>(null),
    [stamp, setStamp] = useState<Context | null>(null),
    [status, setStatus] = useState(""),
    [mode, setMode] = useState("fallback_preset"),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [modified, setModified] = useState<string[]>([]),
    [feedback, setFeedback] = useState<Text>(["", ""]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const context = base
    ? {
        pairAddress: pair,
        observedBlock: base.blockNumber,
        reserve0: base.reserves[0],
        reserve1: base.reserves[1],
      }
    : null;
  async function compile(text: string) {
    if (!context) return;
    setBusy(true);
    setChecked(false);
    setIntent(text);
    setFeedback(["", ""]);
    try {
      const r = resultSchema.parse(
        await (
          await fetch("/api/compile-rule", {
            method: "POST",
            body: JSON.stringify({ intent: text, context }),
          })
        ).json(),
      );
      setStatus(r.status);
      setMode(r.mode);
      setModified([]);
      if (r.status === "compiled") {
        setDraft(r.draft);
        setStamp(r.context);
        if (!presets.some((p) => p === text))
          setModified([
            "amountPerExecution",
            "maxExecutions",
            ...(/%/.test(text) ? ["maxReserveDropBps"] : []),
          ]);
      } else setDraft(null);
    } catch {
      setStatus("needs_clarification");
      setDraft(null);
    } finally {
      setBusy(false);
    }
  }
  let args: ReturnType<typeof parameters> | undefined;
  try {
    if (draft && base)
      args = compilePolicyAndPrepare(
        {
          version: "V1",
          form: draft,
          maxCronTriggers: BigInt(base.maxCronTriggers),
        },
        vault,
      ).rules;
  } catch {}
  const policy = args
    ? JSON.stringify(
        {
          chainId: networks.baseSepolia.chainId,
          vault,
          context: stamp,
          config: args,
        },
        (_, v) => (typeof v === "bigint" ? String(v) : v),
        2,
      )
    : "";
  const locked = !!base?.strategy && ![5, 6].includes(base.strategy.status);
  const noFunds = !!(
    args &&
    base?.wallet &&
    BigInt(base.wallet.usd) < args.maxTotalSpend
  );
  const ready = !!(
    checked &&
    args &&
    base?.wallet &&
    account &&
    !locked &&
    !noFunds &&
    status === "compiled"
  );
  function update(k: keyof Form, v: string | boolean) {
    if (!draft) return;
    setDraft({ ...draft, [k]: v });
    setChecked(false);
    setModified([...modified, k]);
  }
  async function submit() {
    if (!ready || !args || !account) return;
    setBusy(true);
    try {
      const { verify, publicClient: c, sendPrepared } = clients(account);
      await verify();
      const available = await c.readContract({
        address: usd,
        abi: erc,
        functionName: "allowance",
        args: [account, vault],
      });
      if (available < args.maxTotalSpend)
        await sendPrepared(
          unsignedCall("V1", usd, "approve", [vault, args.maxTotalSpend]),
          erc,
        );
      const key = checkpointKey(
        account,
        vault,
        keccak256(
          encodeFunctionData({
            abi,
            functionName: "createAndActivateStrategy",
            args: [args],
          }),
        ),
      );
      try {
        localStorage.setItem(key, "CREATE_PENDING");
      } catch {}
      if (!mounted.current) return;
      await sendPrepared(
        unsignedCall("V1", vault, "createAndActivateStrategy", [args]),
        abi,
      );
      try {
        localStorage.removeItem(key);
      } catch {}
      if (mounted.current) done();
    } catch (e) {
      setFeedback(
        /reject|denied|4001/i.test(String(e))
          ? [
              "用户取消签名。重试时会复用现有授权。",
              "Signature declined. Retry reuses the existing allowance.",
            ]
          : [
              "创建未完成，请核对钱包、余额及策略状态后重试。",
              "Creation incomplete. Check wallet, balances and strategy state before retrying.",
            ],
      );
    } finally {
      setBusy(false);
    }
  }
  function table(keys: (keyof Form)[]) {
    if (!draft) return null;
    return (
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                t("参数项", "Parameter"),
                t("来源", "Origin"),
                t("配置值", "Value"),
                t("触发后果", "Boundary consequence"),
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const [label, unit, consequence] = fields[k],
                factor = unit === "%" ? 100 : unit === "h" ? 3600 : 1,
                normalized = [
                  "minReserve0Floor",
                  "minReserve1Floor",
                  "maxWhaleSellAmount",
                  "maxWhaleBuyAmount",
                ].includes(k);
              const source = modified.includes(k)
                ? t("用户输入", "User input")
                : normalized
                  ? t("池深归一化", "Pool normalized")
                  : mode === "llm"
                    ? t("AI 补参", "AI default")
                    : t("离线预设", "Preset default");
              return (
                <tr key={k}>
                  <td>{t(...label)}</td>
                  <td>
                    <span className="chip">{source}</span>
                  </td>
                  <td>
                    {k === "pauseOnWhaleBuy" ? (
                      <input
                        type="checkbox"
                        aria-label={t(...label)}
                        checked={draft[k]}
                        onChange={(e) => update(k, e.target.checked)}
                      />
                    ) : (
                      <label className="stepper">
                        <input
                          aria-label={t(...label)}
                          type="number"
                          min="0"
                          step={
                            unit === "%"
                              ? "0.01"
                              : unit === "mUSDC"
                                ? "0.000001"
                                : unit === "mWETH"
                                  ? "any"
                                  : unit === "h"
                                    ? "any"
                                    : "1"
                          }
                          value={
                            factor === 1
                              ? draft[k]
                              : draft[k] === ""
                                ? ""
                                : Number(draft[k]) / factor
                          }
                          onChange={(e) =>
                            update(
                              k,
                              e.target.value === ""
                                ? ""
                                : factor === 1
                                  ? e.target.value
                                  : String(
                                      Math.round(
                                        Number(e.target.value) * factor,
                                      ),
                                    ),
                            )
                          }
                        />
                        {unit}
                      </label>
                    )}
                  </td>
                  <td>
                    {k === "maxReserveDropBps"
                      ? t(
                          "双边储备均下降满 " +
                            Number(draft[k]) / 100 +
                            "% 时暂停。",
                          "Both reserves must fall by " +
                            Number(draft[k]) / 100 +
                            "% to pause. ",
                        )
                      : ""}
                    {t(...consequence)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      <CostEstimate lang={lang} />
      <div className="steps">
        {[
          t("目标池体检", "Scan pool"),
          t("编排规则", "Review rules"),
          t("资金与上线", "Fund & launch"),
        ].map((s, i) => (
          <button
            key={s}
            aria-current={step === i ? "step" : undefined}
            disabled={i > step || busy}
            onClick={() => {
              setStep(i);
              if (i < 2) setChecked(false);
            }}
          >
            {i + 1}　{s}
          </button>
        ))}
      </div>
      {step === 0 && (
        <Scan base={base} lang={lang} advance={() => setStep(1)} />
      )}
      {step === 1 && (
        <section>
          <h2>{t("用自己的话设规则", "Describe your rule")}</h2>
          <fieldset disabled={busy}>
            <div className="presets">
              {presets.map((name, i) => (
                <button
                  key={name}
                  onClick={() => compile(name)}
                  title={
                    context
                      ? t("撤池红线", "Depth loss") +
                        " " +
                        Number(preset(i, context).maxReserveDropBps) / 100 +
                        "% · " +
                        t("卖压阈值", "Sell threshold") +
                        " " +
                        preset(i, context).maxWhaleSellAmount +
                        " mWETH"
                      : undefined
                  }
                >
                  {
                    [
                      t("演示 · 两次定投", "Demo · two buys"),
                      t("蓝筹保守型", "Blue-chip conservative"),
                      t("L2 生态成长", "L2 ecosystem growth"),
                    ][i]
                  }
                </button>
              ))}
            </div>
            <label>
              {t("定投意图", "Purchase rule")}
              <textarea
                value={intent}
                placeholder={t(
                  "定投 10 mUSDC，共2次，双边池深下跌20%暂停",
                  "Buy 10 mUSDC 2 times, pause at 20% depth loss",
                )}
                onChange={(e) => {
                  setIntent(e.target.value);
                  setStatus("");
                  setDraft(null);
                  setChecked(false);
                }}
              />
            </label>
            <button
              onClick={() => compile(intent)}
              disabled={!intent.trim() || !context}
            >
              {t("编译规则", "Compile rule")}
            </button>
            {status && status !== "compiled" && (
              <aside role="status">
                {status === "unsupported_intent"
                  ? t(
                      "合约无法观测该链下条件。",
                      "This off-chain condition cannot be observed.",
                    )
                  : t(
                      "需要澄清金额、次数或条件。",
                      "Clarify the order size, count or condition.",
                    )}{" "}
                <button
                  onClick={() => {
                    setIntent(
                      t(
                        "定投 10 mUSDC，共2次，双边池深下跌20%暂停",
                        "Buy 10 mUSDC 2 times, pause at 20% depth loss",
                      ),
                    );
                    setStatus("");
                  }}
                >
                  {t("改用池深规则示例", "Use a depth-rule example")}
                </button>
              </aside>
            )}
            {draft && (
              <>
                <div className="topline">
                  <h3>{t("白盒参数审计", "Parameter review")}</h3>
                  <details>
                    <summary>
                      {t("高级 / Policy JSON", "Advanced / Policy JSON")}
                    </summary>
                    <pre>{policy}</pre>
                    <button
                      disabled={!policy}
                      onClick={() =>
                        download("policy.json", policy, "application/json")
                      }
                    >
                      {t("导出 Policy JSON", "Export policy JSON")}
                    </button>
                  </details>
                </div>
                <p>
                  {mode === "llm"
                    ? t("LLM 编译", "LLM compiled")
                    : t("确定性离线预设", "Deterministic preset")}{" "}
                  · #{stamp?.observedBlock}
                </p>
                {table(quick)}
                <details>
                  <summary>
                    {t("其他执行边界", "Additional execution boundaries")}
                  </summary>
                  {table(
                    (Object.keys(fields) as (keyof Form)[]).filter(
                      (k) => !quick.includes(k),
                    ),
                  )}
                </details>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  {t(
                    "我已核对补全参数及其触发边界后果",
                    "I reviewed the completed parameters and their consequences",
                  )}
                </label>
                <button
                  className="primary"
                  disabled={!checked || !args}
                  onClick={() => setStep(2)}
                >
                  {t("确认资金权限", "Review capital permissions")} →
                </button>
              </>
            )}
          </fieldset>
        </section>
      )}
      {step === 2 && draft && (
        <section>
          <h2>{t("资金权限与上线", "Capital boundary & launch")}</h2>
          <div className="numbers">
            {[
              [t("规则提议", "Rule proposal"), "User / AI Agent"],
              [
                t("按规买入或暂停", "Buy or pause by policy"),
                "Reactive Guardian",
              ],
              [
                t("独占原路提现", "Exclusive withdrawal"),
                t("发起钱包", "Initiating wallet"),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>

          <h3>V1 Pure Escrow</h3>
          <p>
            {t(
              "本金专款隔离，无外部借贷敞口。可取消后提回剩余本金与已购资产，分别等待两笔 Base 交易确认。",
              "Dedicated escrow with no lending exposure. Cancel, then withdraw remaining principal and purchased assets in two confirmed Base transactions.",
            )}
          </p>
          <details>
            <summary>
              V2 Idle Yield Adapter · {t("架构预留", "Reserved")}
            </summary>
            {t(
              "预留两期缓冲，其余路由至 ERC-4626；利用率达 90% 提前撤离，withdrawShares 为份额退出接口。",
              "Proposed: two-order buffer, ERC-4626 for the remainder, early exit at 90% utilization and a withdrawShares escape route.",
            )}
          </details>
          <ol>
            <li>
              {t("本次存入", "Deposit")} <b>{draft.maxTotalSpend} mUSDC</b> ·{" "}
              {t(
                "Base 创建 gas 参考约 0.0000024 ETH，实际以钱包估算为准。",
                "Indicative Base launch gas ≈ 0.0000024 ETH. Check the wallet estimate.",
              )}
            </li>
            <li>
              {t(
                "监听与回调由运营方垫付，成功成交才收取 0.10% 协议费。",
                "Operator reserves fund monitoring and callbacks. Successful fills incur a 0.10% protocol fee.",
              )}
            </li>
            <li>
              {t("市场事件配额", "Market-event quota")}{" "}
              {draft.maxMonitoredEvents} ·{" "}
              {t(
                "测试网无最低金额。主网 $500/笔是费用模型假设，尚待实测。",
                "No testnet minimum. The modeled $500 mainnet break-even requires validation.",
              )}
            </li>
          </ol>
          <details>
            <summary>
              {t("查看底层合约参数", "Raw contract audit")} · 14
            </summary>
            <pre>{policy}</pre>
          </details>
          {!account && (
            <button onClick={connect}>{t("连接钱包", "Connect wallet")}</button>
          )}
          <button
            className="primary"
            disabled={!ready || busy}
            onClick={submit}
          >
            {t("确认参数并创建", "Confirm & create")}
          </button>
          <p role="status">
            {locked
              ? t("已有未终结策略", "A strategy is still open")
              : noFunds
                ? t("mUSDC 余额不足", "Insufficient mUSDC")
                : t(...feedback)}
          </p>
        </section>
      )}
    </>
  );
}
import { networks } from "../lib/network";
