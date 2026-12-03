"use client";
import { PublishConfigured } from "./PublishConfigured";
import dynamic from "next/dynamic";
import { useState } from "react";
import Link from "next/link";
import { getAddress, type Hex } from "viem";
import { parseAiIntent } from "../../lib/sentinel-core";
import {
  assemble,
  json,
  type DraftAddresses,
} from "../../lib/product-compiler";
import {
  examples,
  fromIntent,
  pools,
  executeOrder,
  type SimOrder,
} from "../../lib/product-session";
import { useSession } from "../product/SessionProvider";
import { useProduct } from "../product/ProductShell";
import { inspectExecutionPool } from "../../lib/workstation-live";
import { run004 } from "../../lib/run004-evidence";
import { DEPLOYED_CONTRACTS } from "../../lib/workstation-deployment";
import type { StrategyDirection } from "../../lib/sentinel-types";
const WalletOperations = dynamic(() =>
  import("./LiveWorkstation").then((m) => m.LiveWorkstation),
);
export function BuilderView({ addresses: g }: { addresses: DraftAddresses }) {
  const { state, update } = useSession();
  const d = state.draft.poolId === pools[0].id && state.draft.pair === pools[0].address
    ? { ...state.draft, pair:g.pair } : state.draft;
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) =>
    update((s) => ({ ...s, draft: { ...s.draft, parsed: "", [k]: v } }));
  const {
    direction,
    amount,
    slices,
    days,
    useYield,
    external,
    skip,
    drop,
    gas,
    intent,
    pair,
  } = d;
  const pool = pools.find((p) => p.id === d.poolId) ?? pools[0];
  const config = assemble(
    d,
    g,
    pool,
  );
  const { draft, issue, econ, impact, token, output, qty, sell } = config;
  const { wallet, source } = useProduct();
  const [offline, showOffline] = useState(false),
    [feedback, say] = useState("");
  const identity = [wallet.account, wallet.network, pair, direction].join("/");
  const [observation, observe] = useState({ key: "", detail: "" });
  async function inspect() {
    try {
      if (!wallet.account) throw Error("请先连接 Base 测试网钱包");
      const result = await inspectExecutionPool(
        wallet.account,
        getAddress(pair),
        getAddress(g.vault),
        getAddress(g.dex),
        getAddress(sell ? g.asset : g.cash),
        getAddress(sell ? g.cash : g.asset),
      );
      observe({ key: identity, detail: result });
    } catch (e) {
      observe({
        key: identity,
        detail: "未核验 · " + (e instanceof Error ? e.message : "读取失败"),
      });
    }
  }
  function changeDirection(value: StrategyDirection) {
    if (value === direction) return;
    update((s) => ({
      ...s,
      draft: {
        ...s.draft,
        direction: value,
        amount: value === "DISTRIBUTE" ? "0.12" : "120",
        useYield: false,
        parsed: "",
      },
    }));
    say("");
  }
  function apply() {
    const result = parseAiIntent(intent);
    if (result.blocked) {
      say(result.reason);
      return;
    }
    update((s) => ({ ...s, draft: fromIntent(s.draft, result, intent) }));
    say(result.summary);
  }
  const parsed =
    d.parsed && d.intent === d.parsed ? parseAiIntent(d.parsed) : null;
  function modelOrder(): SimOrder {
    const modelOnly = pool.id === "base-alpha" && pair === pool.address;
    if (
      (!draft && !modelOnly) ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isInteger(slices) ||
      slices < 2 ||
      slices > 1000 ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > 365 ||
      !Number.isFinite(d.impactCap) ||
      d.impactCap <= 0 ||
      d.impactCap > 1 ||
      (modelOnly &&
        (!Number.isFinite(gas) ||
          gas < 0 ||
          drop <= 0 ||
          drop > 100 ||
          (useYield &&
            (!Number.isInteger(d.hotSlices) ||
              d.hotSlices < 1 ||
              d.hotSlices >= slices)))) ||
      (sell && !impact.capSatisfied)
    )
      throw Error(issue || "拆单冲击超过上限或参数无效");
    const balance = sell ? state.sim.safeBalances : state.sim.walletBalances;
    if ((balance[token] ?? 0) < qty) throw Error("模拟投入余额不足");
    return {
      amount: qty,
      approvals: [false, false, false],
      strategy: {
        id: 0,
        owner: sell ? "treasury" : "personal",
        direction,
        pair: pool.pair,
        inSym: token,
        outSym: output,
        status: "ACTIVE",
        lasnaState: "CROSS_CHAIN_ACTIVE",
        perExec: econ.perExec,
        spentTotal: 0,
        slicesDone: 0,
        slicesTotal: slices,
        intervalHours: days * 24,
        nextExecText: "等待下期",
        hotSlices: econ.hotSlices,
        hotBuffer: econ.hotAmt,
        idleCost: econ.idleAmt,
        idleEst: econ.idleAmt,
        boughtOut: 0,
        maxImpactCapPct: d.impactCap,
        modelGuard: { external, drop },
        signals: ["撤池 " + drop + "%"],
        watchedSourceBadges: preview.map((row) => row[0]),
        corePolicyHash: draft?.policyHash as Hex,
        crossChainBundleHash: draft?.crossChainBundleHash as Hex,
        savedExecutionLossUsd: 0,
        smallTicket: econ.smallTicketWarning,
        gasFrictionPct: econ.frictionPct.toFixed(2),
        pausedAtMs: null,
        alertText: null,
        guardEvents: [],
        createdBlock: 18420950,
      },
    };
  }
  function submitModel() {
    try {
      const order = modelOrder();
      update((s) => ({
        ...s,
        sim: sell ? { ...s.sim, proposal: order } : executeOrder(s.sim, order),
      }));
      say(
        sell
          ? "模拟 Safe 提案已冻结，等待两位角色批准。"
          : "模拟策略已进入金库。",
      );
    } catch (e) {
      say(e instanceof Error ? e.message : "建单失败");
    }
  }
  const preview = [
    ["Base · 执行池", "Sync / Swap", "本地池深复核始终启用"],
    ...(external
      ? [["Unichain · 受控源池", "Sync", `储备下降 ${drop}% → 暂停`]]
      : []),
    ...(useYield
      ? [["Base · 生息池", "UtilizationUpdated", "利用率 90% → 撤回热缓冲"]]
      : []),
    ...(skip
      ? [["Base · 软告警源", "VestingReleased", "同版本软跳过，保留监听"]]
      : []),
  ];
  return (
    <>
      <div className="cp-title">
        <div>
          <small>Base Sepolia · 离线配置</small>
          <h1>创建受保护策略</h1>
        </div>
      </div>
      <div className="cp-segments" aria-label="资金方向">
        {(["ACCUMULATE", "DISTRIBUTE"] as const).map((d) => (
          <button
            key={d}
            aria-pressed={direction === d}
            onClick={() => changeDirection(d)}
          >
            {d === "ACCUMULATE"
              ? "分批建仓 · Buy DCA"
              : "DAO / 国库防砸盘出货 · Sell"}
          </button>
        ))}
      </div>
      <div className="cp-builder">
        <div className="cp-box">
          <h2>{sell ? "出货计划" : "建仓计划"}</h2>
          <label>
            用自然语言填写规则
            <div className="cp-inline">
              <input
                value={intent}
                onChange={(e) => set("intent", e.target.value)}
                placeholder="例如：3000 U 稳健买 ETH，分批监控撤池"
              />
              <button onClick={apply}>编译意图</button>
            </div>
          </label>
          <div className="cp-actions">
            {examples.map((e, i) => (
              <button key={e} onClick={() => set("intent", e)}>
                示例 {i + 1}
              </button>
            ))}
          </div>
          {parsed && !parsed.blocked && (
            <p>
              用户明确：{Object.values(parsed.explicitFields).join(" · ")}
              <br />
              系统补齐：
              {Object.entries(parsed.inferredDefaults)
                .map(([k, v]) => k + " " + v)
                .join(" · ")}
            </p>
          )}
          {feedback && <p role="status">{feedback}</p>}
          <div className="cp-fields">
            <label>
              总投入（{token}）
              <input
                type="number"
                min="0"
                value={amount}
                onChange={(e) => set("amount", e.target.value)}
              />
            </label>
            <label>
              期数
              <input
                type="number"
                min="2"
                max="1000"
                value={slices}
                onChange={(e) => set("slices", Number(e.target.value))}
              />
            </label>
            <label>
              间隔（天）
              <input
                type="number"
                min="1"
                max="365"
                value={days}
                onChange={(e) => set("days", Number(e.target.value))}
              />
            </label>
          </div>
          <p>
            执行池：{pool.pair} · <Link href="/sentinel">从池库选择</Link>
          </p>
          <label>
            {sell ? "单期冲击上限 (%)" : "热桶预留期数"}
            <input
              type="number"
              min={sell ? 0.1 : 1}
              step={sell ? 0.1 : 1}
              value={sell ? d.impactCap : d.hotSlices}
              onChange={(e) =>
                sell
                  ? set("impactCap", +e.target.value)
                  : set("hotSlices", +e.target.value)
              }
            />
          </label>
          <h3>保护规则</h3>
          <label>
            双边撤池阈值 · {drop}%
            <input
              type="range"
              min="0.01"
              max="100"
              step="0.01"
              value={drop}
              onChange={(e) => set("drop", Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={external}
              onChange={(e) => set("external", e.target.checked)}
            />{" "}
            监控 Unichain 源池撤储
          </label>
          <label>
            <input
              type="checkbox"
              checked={useYield}
              disabled={sell}
              onChange={(e) => set("useYield", e.target.checked)}
            />{" "}
            生息防挤兑 · 利用率 90% 自动撤回
          </label>
          <label>
            <input
              type="checkbox"
              checked={skip}
              onChange={(e) => set("skip", e.target.checked)}
            />{" "}
            临时告警软跳过 · 默认每小时 3 次
          </label>
          <p>滚动预算由 Router owner 管理（0–16）。</p>
          <details>
            <summary>高级技术参数</summary>
            <label>
              执行 Pair 地址
              <input
                value={pair}
                onChange={(e) => set("pair", e.target.value)}
              />
            </label>
            <label>
              Gas 上限（Gwei）
              <input
                type="number"
                min="0"
                step="0.1"
                value={gas}
                onChange={(e) => set("gas", Number(e.target.value))}
              />
            </label>
            <small>
              策略 ID 由创建回执分配。规范化参数与 MCP 共用白盒校验。
            </small>
            {(
              ["reference0", "reference1", "anchorBlock", "baseBlock"] as const
            ).map((k, i) => (
              <label key={k}>
                {
                  [
                    "源池参考储备 0（raw）",
                    "源池参考储备 1（raw）",
                    "源链观察起始区块",
                    "Base 观察起始区块",
                  ][i]
                }
                <input value={d[k]} onChange={(e) => set(k, e.target.value)} />
              </label>
            ))}
            <pre>{draft ? json(draft) : issue}</pre>
          </details>
        </div>
        <aside className="cp-box cp-preview">
          <small>策略配置预览</small>
          <h2>{sell ? "国库分批出货" : "分批买入 mWETH"}</h2>
          <strong>
            {Number.isFinite(econ.perExec)
              ? econ.perExec.toLocaleString()
              : "—"}{" "}
            {token} / 期
          </strong>
          {sell && (
            <p>
              Proof-of-Non-Dumping · 按示例储备估算，单期价格冲击{" "}
              {impact.perSliceImpactPct.toFixed(2)}%。卖出需要风险资产为 token0
              的池；Run 004 默认执行池用于买入。
            </p>
          )}
          <h3>
            {sell ? "出货决策 · 恒定乘积模型" : "双桶与全周期成本 · 估算"}
          </h3>
          <dl className="decision-table">
            {(sell
              ? [
                  ["一次卖出冲击", impact.oneShotImpactPct.toFixed(3) + "%"],
                  ["拆单平均冲击", impact.perSliceImpactPct.toFixed(3) + "%"],
                  [
                    "执行 Gas / 协议费",
                    "$" +
                      impact.execGasUsd.toFixed(3) +
                      " / $" +
                      impact.protocolFeeUsd.toFixed(3),
                  ],
                  [
                    "拆单净到手 / 相对一次净差额",
                    "$" +
                      impact.slicedNetUsd.toFixed(3) +
                      " / $" +
                      impact.netAdvantageUsd.toFixed(3),
                  ],
                  [
                    "建议期数",
                    impact.recommendedSlices == null
                      ? "1000 期内无法满足"
                      : impact.recommendedSlices + " 期",
                  ],
                ]
              : [
                  [
                    "热桶 / 生息桶",
                    econ.hotAmt.toFixed(2) +
                      " / " +
                      econ.idleAmt.toFixed(2) +
                      " " +
                      token,
                  ],
                  [
                    "协议费 / DEX 费",
                    "$" +
                      econ.totalProtocolFeeUsd.toFixed(3) +
                      " / $" +
                      econ.totalDexFeeUsd.toFixed(3),
                  ],
                  ["执行 Gas", "$" + econ.totalExecGasUsd.toFixed(3)],
                  [
                    "生息毛收益 / 绩效费",
                    "$" +
                      econ.grossYieldUsd.toFixed(3) +
                      " / $" +
                      econ.performanceFeeUsd.toFixed(3),
                  ],
                  ["生息存取 Gas", "$" + econ.yieldOpsGasUsd.toFixed(3)],
                  [
                    "净生息",
                    !useYield
                      ? "纯托管"
                      : econ.yieldSuboptimal
                        ? "建议降级纯托管"
                        : "模型支持入池",
                  ],
                ]
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <small>
            {sell
              ? "按所选池预设储备，各期之间恢复深度，含 0.3% DEX 费。"
              : "模型年化 6.5%，盈利收取 10% 绩效费，Gas 按草案估算。"}
          </small>
          <h3>观察源与响应</h3>
          {preview.map(([name, event, action]) => (
            <div className="cp-preview-rule" key={name}>
              <b>{name}</b>
              <small>
                {event} · {action}
              </small>
            </div>
          ))}
          {source === "run004" && (
            <p>
              相同来源链、合约及事件过滤器才可复用订阅。Run 004 已清理{" "}
              {run004.terminal?.clearedFilters}/
              {run004.terminal?.dynamicFilters} 项；新建前须重读引用与基准。
            </p>
          )}
          <p className="cp-notice">
            {DEPLOYED_CONTRACTS.ready
              ? "注册表已登记"
              : "V2.2 写入锁定 · 3/3 finalized 门禁尚未满足"}
          </p>
          <button
            className="cp-primary"
            disabled={!draft}
            onClick={() => showOffline(true)}
          >
            预演这份草案
          </button>
          <div className="cp-box">
            <b>建单核验</b>
            <p>
              用户指令：
              {parsed && !parsed.blocked ? "已解析" : "手动草案或待解析"}
              <br />
              参数格式：{draft ? "可编码" : "待修正"}
              <br />
              执行池：
              {observation.key === identity
                ? observation.detail
                : "尚未链上核验"}
            </p>
            <button onClick={inspect}>只读核验执行池</button>
            <ol className="wallet-steps">
              {["授权投入", "创建策略", "绑定观察源", "核对回执"].map(
                (name, i) => (
                  <li key={name}>
                    <small>0{i + 1}</small> {name}
                  </li>
                ),
              )}
            </ol>
            {source === "wallet" ? <>
              {(external || skip) && <button onClick={async () => {
                try {
                  const query = new URLSearchParams();
                  if (external) query.set("external","1");
                  if (skip) query.set("skip","1");
                  const response = await fetch("/api/publication-anchors?"+query, {cache:"no-store"});
                  if (!response.ok) throw Error("读取观察基准失败");
                  const { reference0, reference1, anchorBlock, baseBlock } = await response.json();
                  update(s => s.draft.external === external && s.draft.skip === skip
                    ? {...s, draft:{...s.draft, reference0, reference1, anchorBlock, baseBlock}} : s);
                  say("已读取观察基准，请核对本次配置。");
                } catch(e) { say(e instanceof Error ? e.message : "读取失败"); }
              }}>读取已确认观察基准</button>}
              <PublishConfigured config={config} vault={g.vault}/>
              {DEPLOYED_CONTRACTS.ready && <details><summary>高级钱包操作与历史领取</summary><WalletOperations/></details>}
            </> : <Link href="/create?source=wallet">用钱包发布当前配置 →</Link>}
          </div>
          {draft && (
            <details>
              <summary>双哈希与 MCP 载荷</summary>
              <code>corePolicyHash {String(draft.policyHash)}</code>
              <code>
                crossChainBundleHash {String(draft.crossChainBundleHash)}
              </code>
              <pre>
                {draft.mcp
                  ? json(draft.mcp)
                  : "请先补全高级参数中的源区块与参考储备。"}
              </pre>
            </details>
          )}
          {source === "sim" && (
            <div className="cp-box">
              <h3>{sell ? "模拟 Safe · 2/3 审批" : "个人模拟钱包"}</h3>
              <p>
                可用{" "}
                {(sell ? state.sim.safeBalances : state.sim.walletBalances)[
                  token
                ] ?? 0}{" "}
                {token}
              </p>
              <button
                disabled={sell && !!state.sim.proposal}
                onClick={submitModel}
              >
                {sell ? "提交模拟 Safe 提案" : "创建模拟策略"}
              </button>
              {state.sim.proposal && (
                <>
                  <p>
                    待执行提案：{state.sim.proposal.amount}{" "}
                    {state.sim.proposal.strategy.inSym} /{" "}
                    {state.sim.proposal.strategy.slicesTotal} 期
                  </p>
                  {["提案人", "风控席", "财务席"].map((r, i) => (
                    <button
                      key={r}
                      disabled={state.sim.proposal!.approvals[i]}
                      onClick={() =>
                        update((s) => ({
                          ...s,
                          sim: {
                            ...s.sim,
                            proposal: s.sim.proposal && {
                              ...s.sim.proposal,
                              approvals: s.sim.proposal.approvals.map(
                                (v, j) => v || i === j,
                              ),
                            },
                          },
                        }))
                      }
                    >
                      {r}确认
                    </button>
                  ))}
                  <button
                    disabled={
                      state.sim.proposal.approvals.filter(Boolean).length < 2
                    }
                    onClick={() => {
                      try {
                        update((s) =>
                          s.sim.proposal
                            ? { ...s, sim: executeOrder(s.sim, s.sim.proposal) }
                            : s,
                        );
                      } catch (e) {
                        say(String(e));
                      }
                    }}
                  >
                    执行已批准提案
                  </button>
                  <button
                    onClick={() =>
                      update((s) => ({
                        ...s,
                        sim: { ...s.sim, proposal: null },
                      }))
                    }
                  >
                    撤销提案
                  </button>
                </>
              )}
              {state.sim.disclosure && (
                <>
                  <p>{state.sim.disclosure}</p>
                  <button
                    onClick={() =>
                      navigator.clipboard.writeText(state.sim.disclosure).then(
                        () => say("披露已复制"),
                        () => say("请选中披露文字复制"),
                      )
                    }
                  >
                    复制阳光披露
                  </button>
                </>
              )}
              <Link href="/strategies">查看模拟金库 →</Link>
            </div>
          )}
          {issue && <p role="alert">{issue}</p>}
          {offline && draft && (
            <div role="status">
              <b>离线预演 · 参数校验通过</b>
              <p>
                授权投入 → 创建策略 →
                绑定观察源。尚需固定源链区块与参考储备，签名和订阅均未发生。
              </p>
              <code>{String(draft.policyHash)}</code>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
