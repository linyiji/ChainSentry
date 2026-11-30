import { Localized } from "./locale";
import { AIBadge } from "./PublishPanels";
import { actionNames, readableAmount } from "./trade-context";
import { assist } from "../../lib/ai-assist";
import { useState } from "react";
import { networks } from "../../lib/network";
import {
  poolGate,
  formatUsd,
  tokenPriceUsd,
  TOKEN_PRICES_USD,
} from "../../lib/sentinel-core";
import { recordSim } from "../../lib/product-session";
import type { PoolSpec, WatchedSourceSpec } from "../../lib/sentinel-types";
import {
  patchDraft,
  poolList,
  quote,
  toggleSource,
  update,
  useSession,
} from "./model";
import { Sources, Hash } from "./Builder";
const chains = [
  ["Base Sepolia", networks.baseSepolia.chainId],
  ["Ethereum Sepolia", networks.ethereumSepolia.chainId],
  ["Unichain Sepolia", networks.unichainSepolia.chainId],
] as const;
export function Registry({ go }: { go: (v: string) => void }) {
  const s = useSession(),
    [filter, F] = useState("ALL"),
    [byChain, setByChain] = useState(false),
    [msg, M] = useState("");
  const [form, set] = useState({
    chainId: chains[0][1] as number,
    address: "",
    sym0: "mUSDC",
    sym1: "mWETH",
    r0: "100000",
    r1: "100",
  });
  function register() {
    try {
      const { chainId, sym0, sym1 } = form,
        address = form.address.trim(),
        r0 = Number(form.r0),
        r1 = Number(form.r1);
      if (
        !/^0x[0-9a-fA-F]{40}$/.test(address) ||
        /^0x0{40}$/i.test(address) ||
        sym0 === sym1 ||
        ![r0, r1].every((v) => Number.isFinite(v) && v > 0)
      )
        throw Error("请填写完整合约地址、不同代币与正数储备。");
      if (
        poolList(s).some(
          (p) =>
            p.chainId === chainId &&
            p.address.toLowerCase() === address.toLowerCase(),
        ) ||
        s.watchedSources.some(
          (y) =>
            y.chainId === chainId &&
            y.sourceContract.toLowerCase() === address.toLowerCase(),
        )
      )
        throw Error("此链与地址已有记录。");
      const p: PoolSpec = {
        id: "custom-" + chainId + "-" + address.toLowerCase(),
        pair: sym0 + " / " + sym1,
        chainId,
        chainLabel: chains.find((y) => y[1] === chainId)![0],
        sym0,
        sym1,
        r0,
        r1,
        address,
        tokenGroup: "ETH",
        badgeLabel: "待模拟检查",
        mode: "PENDING_INSPECT",
        watched: false,
      };
      update((t) => ({ ...t, customPools: [p, ...t.customPools] }));
      M("已登记，等待模型检查。");
      F("ALL");
    } catch (e) {
      M(String(e));
    }
  }
  function watch(p: PoolSpec) {
    const id =
      (
        {
          "l1-eth-deep": "src-l1-deep",
          "unichain-shadow": "src-unichain-shadow",
        } as Record<string, string>
      )[p.id] ?? p.id;
    try {
      if (s.watchedSources.some((x) => x.id === id)) toggleSource(id);
      else if (p.id.startsWith("custom-")) {
        if (
          p.chainId !== chains[0][1] &&
          s.watchedSources.filter(
            (x) => x.enabled && x.chainId !== chains[0][1],
          ).length >= 4
        )
          throw Error("外部观察源已达 4 个");
        const rule: WatchedSourceSpec = {
          id,
          name: p.pair,
          chainId: p.chainId,
          chainBadge: p.chainLabel,
          chainClass:
            p.chainId === chains[0][1]
              ? "base"
              : p.chainId === chains[1][1]
                ? "l1"
                : "unichain",
          sourceContract: p.address.toLowerCase() as `0x${string}`,
          kind: "DEX_RESERVE_SYNC",
          thresholdRaw: 2000n,
          thresholdLabel: "储备回撤 ≥ 20%",
          action: "L2_PAUSE_VAULT",
          causalSummary: "模拟观察池储备下降时请求暂停。",
          enabled: true,
        };
        update((t) => ({ ...t, watchedSources: [...t.watchedSources, rule] }));
      } else
        update((t) => ({
          ...t,
          poolWatch: { ...t.poolWatch, [id]: !(t.poolWatch[id] ?? p.watched) },
        }));
      M("");
    } catch (e) {
      M(String(e));
    }
  }
  const all = poolList(s),
    filtered = all.filter((p) => filter === "ALL" || p.mode === filter);
  const groups = byChain
    ? chains.map(([title, id]) => ({
        title,
        pools: filtered.filter((p) => p.chainId === id),
        rules: s.watchedSources.filter(
          (x) =>
            ["src-l1-peg", "src-base-yield"].includes(x.id) && x.chainId === id,
        ),
      }))
    : ["稳定币锚定与 ERC-4626 生息", "主流蓝筹流动性", "高波动生态与浅池"].map(
        (title, i) => ({
          title,
          pools: filtered.filter(
            (p) =>
              i ===
              (p.id.startsWith("custom-") || ["ALPHA", "AERO"].includes(p.sym1)
                ? 2
                : 1),
          ),
          rules:
            i === 0
              ? s.watchedSources.filter((x) =>
                  ["src-l1-peg", "src-base-yield"].includes(x.id),
                )
              : [],
        }),
      );
  return (
    <Localized>
      {
        <>
          <div className="ws-tabs">
            {["按资产与稳定币", "按公链生态"].map((v, i) => (
              <button
                key={v}
                aria-pressed={byChain === !!i}
                onClick={() => setByChain(!!i)}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="ws-tabs">
            {[
              ["ALL", "全部"],
              ["DEPLOYABLE", "可部署执行池"],
              ["READ_ONLY", "跨链只读观察源"],
            ].map(([k, l]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => F(k)}>
                {l}
              </button>
            ))}
          </div>
          <details className="ws-panel">
            <summary>＋ 添加自定义观察池</summary>
            <form
              className="ws-fields ws-form"
              onSubmit={(e) => {
                e.preventDefault();
                register();
              }}
            >
              <label>
                来源网络
                <select
                  value={form.chainId}
                  onChange={(e) => set({ ...form, chainId: +e.target.value })}
                >
                  {chains.map(([l, k]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                池合约地址
                <input
                  value={form.address}
                  onChange={(e) => set({ ...form, address: e.target.value })}
                />
              </label>
              {(["sym0", "sym1"] as const).map((k, i) => (
                <label key={k}>
                  代币 {i}
                  <select
                    value={form[k]}
                    onChange={(e) => set({ ...form, [k]: e.target.value })}
                  >
                    {Object.keys(TOKEN_PRICES_USD).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              ))}
              {(["r0", "r1"] as const).map((k, i) => (
                <label key={k}>
                  储备 {i}
                  <input
                    type="number"
                    value={form[k]}
                    onChange={(e) => set({ ...form, [k]: e.target.value })}
                  />
                </label>
              ))}
              <button>登记模型池</button>
            </form>
          </details>
          {msg && <p role="status">{msg}</p>}
          {groups.map((group) => {
            const rules = filter === "DEPLOYABLE" ? [] : group.rules;
            if (!group.pools.length && !rules.length) return null;
            const deep = group.pools.find((p) => p.id === "run004-pair"),
              ratio = deep
                ? assist.diagnosePoolMarket(deep, all, s.watchedSources)
                    .peerRatio
                : null;
            return (
              <section className="ws-stack" key={group.title}>
                <header>
                  <h2>{group.title}</h2>
                  <small>
                    {group.pools.length} 个 AMM 池 · {rules.length} 个专用观察源{" "}
                    {ratio ? " · 外链同资产深度 " + ratio.toFixed(1) + "×" : ""}
                    {group.title.startsWith("稳定币")
                      ? " · 储备与锚定健康度：未采样"
                      : ""}
                    {group.title.includes("浅池") ? " · 浅池高滑点保护区" : ""}
                  </small>
                </header>
                <div className="ws-catalog">
                  {rules.map((x) => (
                    <article key={x.id} className="ws-panel">
                      <small>{x.chainBadge} · 模型观察源</small>
                      <h2>{x.name}</h2>
                      <p>
                        {x.thresholdLabel} · {actionNames[x.action]}
                      </p>
                      <details>
                        <summary>技术明细</summary>
                        <code>
                          {x.sourceContract} · {x.kind} · {x.action}
                        </code>
                      </details>
                      <details>
                        <summary>
                          <AIBadge /> 行情与池深速诊
                        </summary>
                        <p>
                          {x.kind === "YIELD_UTILIZATION"
                            ? "模型年化 6.5%，利用率达到 90% 时请求撤回。"
                            : "锚定偏离超过 1.2% 时请求暂停与撤回。"}{" "}
                          当前储备、锚价和可成交滑点尚无采样。
                        </p>
                      </details>
                      <button
                        aria-pressed={x.enabled}
                        onClick={() => {
                          try {
                            toggleSource(x.id);
                            M("");
                          } catch (e) {
                            M(String(e));
                          }
                        }}
                      >
                        {x.enabled ? "卸载观察" : "挂载观察"}
                      </button>
                    </article>
                  ))}
                  {group.pools.map((p) => {
                    const diagnosis = assist.diagnosePoolMarket(
                        p,
                        all,
                        s.watchedSources,
                      ),
                      impact = diagnosis.impacts[1].pct;
                    const rule = s.watchedSources.find(
                      (y) =>
                        y.id === p.id ||
                        (p.id === "l1-eth-deep" && y.id === "src-l1-deep") ||
                        (p.id === "unichain-shadow" &&
                          y.id === "src-unichain-shadow"),
                    );
                    return (
                      <section className="ws-panel" key={p.id}>
                        <small>{p.chainLabel} · 模型</small>
                        <h2>{p.pair}</h2>
                        <p>
                          {p.badgeLabel} · {p.mode}
                        </p>
                        <details>
                          <summary>技术明细 · 池地址</summary>
                          <code>{p.address}</code>
                        </details>
                        <p>
                          储备 {p.r0.toLocaleString()} {p.sym0} /{" "}
                          {p.r1.toLocaleString()} {p.sym1}
                          <br />
                          估值{" "}
                          {formatUsd(
                            p.r0 * tokenPriceUsd(p.sym0) +
                              p.r1 * tokenPriceUsd(p.sym1),
                          )}{" "}
                          · 现价 {(p.r0 / p.r1).toFixed(2)} {p.sym0}
                          <br />
                          $10,000 单笔冲击 {impact.toFixed(2)}
                          %（恒定乘积模型，含 DEX 费）
                        </p>
                        <details>
                          <summary>
                            <AIBadge /> 行情与池深速诊
                          </summary>
                          <p>
                            模型深度评级 {diagnosis.grade} ·{" "}
                            {diagnosis.impacts
                              .map(
                                (x) =>
                                  "$" +
                                  x.usd.toLocaleString() +
                                  " 冲击 " +
                                  x.pct.toFixed(2) +
                                  "%",
                              )
                              .join(" / ")}
                          </p>
                          <p>
                            {diagnosis.peerRatio
                              ? "同资产外链池深度为本池 " +
                                diagnosis.peerRatio.toFixed(2) +
                                " 倍，较浅一侧对相同卖单更敏感。"
                              : "目录内缺少同资产跨链参照池。"}
                          </p>
                          {diagnosis.recommendation && (
                            <button
                              onClick={() => {
                                const r = diagnosis.recommendation!;
                                update((t) => ({
                                  ...t,
                                  draft: { ...t.draft, ...r },
                                  signals: t.signals.map((x) =>
                                    x.id === "drop"
                                      ? { ...x, enabled: true, val: r.drop }
                                      : x,
                                  ),
                                }));
                                go("create");
                              }}
                            >
                              套用推荐参数去建单 →
                            </button>
                          )}
                        </details>
                        <small>{poolGate(p)}</small>
                        {p.mode === "PENDING_INSPECT" ? (
                          <button
                            onClick={() =>
                              update((t) => ({
                                ...t,
                                customPools: t.customPools.map((y) => {
                                  if (y.id !== p.id) return y;
                                  const allowed =
                                    y.chainId === chains[0][1] &&
                                    y.sym0 === "mUSDC" &&
                                    ["mWETH", "ALPHA"].includes(y.sym1);
                                  return {
                                    ...y,
                                    mode: allowed ? "DEPLOYABLE" : "READ_ONLY",
                                    badgeLabel: allowed
                                      ? "模拟执行池"
                                      : "模拟观察源",
                                  };
                                }),
                              }))
                            }
                          >
                            执行模拟链上池检查
                          </button>
                        ) : p.mode === "DEPLOYABLE" ? (
                          <button
                            onClick={() => {
                              patchDraft({ poolId: p.id, pair: p.address });
                              go("create");
                            }}
                          >
                            选为执行池建单 →
                          </button>
                        ) : (
                          <button
                            aria-pressed={
                              rule?.enabled ?? s.poolWatch[p.id] ?? p.watched
                            }
                            onClick={() => watch(p)}
                          >
                            {(rule?.enabled ?? s.poolWatch[p.id] ?? p.watched)
                              ? "卸载"
                              : "挂载"}
                            {rule || p.id.startsWith("custom-")
                              ? "跨链观察"
                              : "目录关注（仅有缩写地址）"}
                          </button>
                        )}
                      </section>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      }
    </Localized>
  );
}
export function Sentinel() {
  const s = useSession();
  let hash;
  try {
    hash = quote(s).bundle;
  } catch {
    /* draft invalid */
  }
  return (
    <Localized>
      {
        <>
          <section className="ws-panel">
            <h2>策略保护路径</h2>
            <div className="ws-topology">
              <b>源链 · 池事件</b>
              <b>Lasna · 监听与派发</b>
              <b>Base · 金库复核</b>
            </div>
          </section>
          <Sources />
          <section className="ws-panel">
            <details>
              <summary>技术明细 / 链上指纹</summary>
              <Hash label="当前草案的外部观察承诺" value={hash} />
            </details>
          </section>
          <section className="ws-panel">
            <h2>服务水箱</h2>
            <p>模拟运维预算独立于策略本金。补给先清债，余额转入储备。</p>
            {s.sim.tanks.map((t, i) => {
              const unit = i === 0 ? "ETH" : "lREACT";
              return (
                <div className="ws-rule" key={i}>
                  <div>
                    <b>
                      {
                        [
                          "Base Callback Proxy",
                          "Lasna Primary Guardian",
                          "Lasna Sentinel",
                        ][i]
                      }
                    </b>
                    <small>
                      储备 {readableAmount(t.reserve, unit)} · 欠费{" "}
                      {readableAmount(t.debt, unit)}
                    </small>
                    <details>
                      <summary>技术明细</summary>
                      <code>{JSON.stringify(t)}</code>
                    </details>
                  </div>
                  <button
                    onClick={() =>
                      update((st) => {
                        const old = st.sim.tanks[i],
                          paid = Math.min(0.05, old.debt);
                        const tanks = st.sim.tanks.map((v, k) =>
                          k === i
                            ? {
                                debt: old.debt - paid,
                                reserve: old.reserve + 0.05 - paid,
                              }
                            : v,
                        );
                        return {
                          ...st,
                          sim: recordSim(
                            { ...st.sim, tanks },
                            "运维",
                            "水箱补给 · " +
                              ["Base Proxy", "Primary", "Sentinel"][i],
                            "0.05 " + unit + " · 清债 " + paid,
                          ),
                        };
                      })
                    }
                  >
                    模拟补给 0.05 {unit}
                  </button>
                </div>
              );
            })}
          </section>
        </>
      }
    </Localized>
  );
}
