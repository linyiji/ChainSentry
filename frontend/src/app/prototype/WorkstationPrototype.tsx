"use client";
import { Localized, Locale, LocaleSwitch, useLanguage } from "./locale";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DifferentialDemo } from "./DifferentialDemo";
import { AgentInfrastructure, DeploymentReview } from "./PublishPanels";
import type { DeploymentTerms } from "./publication";
import {
  Inspector,
  TechnicalComparison,
  GasEvidence,
  DeploymentMatrix,
  Custody,
} from "./Forensics";
import { Comparison } from "./Comparison";
import { select } from "./model";
import { LegacyGuardDemo } from "./LegacyGuardDemo";
import { LocalPriceOrders } from "./LocalPriceOrders";
import { Builder, Sources } from "./Builder";
import { Simulation, SimProof } from "./Simulation";
import { Registry, Sentinel } from "./Registry";
import { Statements, Archive } from "./Statements";
import { Wallet, Safety } from "./Drawers";
import { useWalletAccount } from "./WalletAccount";
import { networks } from "../../lib/network";
import { callApi } from "../../lib/api-client";
import { ActiveRelease } from "./ActiveRelease";
import { LiveStrategies } from "./LiveStrategies";
import { Live } from "./Live";
import { target, roleAddress, roleName, useSession, update } from "./model";
const sections = [
  {
    title: "资产管理",
    items: [
      ["overview", "金库总览", "◫"],
      ["strategies", "策略管理", "≡"],
      ["create", "创建策略", "＋"],
    ],
  },
  {
    title: "跨链保护",
    items: [
      ["pools", "观察池库", "⊞"],
      ["sentinel", "跨链哨兵", "⌁"],
    ],
  },
  {
    title: "分析与验证",
    items: [
      ["drill", "压力演练", "∿"],
      ["ledger", "资金账单", "▤"],
    ],
  },
];
const views = sections.flatMap((g) => g.items);
const sources = {
  run004b: "Run 004B · 已终局实证",
  onchain: "Live Base Sepolia（公网实时策略）",
  run004: "Run 004 · 历史实证",
  wallet: "我的钱包 · 模拟",
  run003: "Run 003 历史归档",
  sim: "交互沙盒 · 模拟",
};
type Source = keyof typeof sources;
type Overlay = "wallet" | "proof" | "safety" | null;
function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <Localized>
      {
        <dialog
          ref={ref}
          className="ws-drawer"
          aria-label={title}
          onCancel={close}
          onClick={(e) => {
            if (e.target === ref.current) close();
          }}
        >
          <div>
            <header>
              <h2>{title}</h2>
              <button onClick={close} aria-label="关闭抽屉">
                ×
              </button>
            </header>
            {children}
          </div>
        </dialog>
      }
    </Localized>
  );
}

export function WorkstationPrototype() {
  const [lang, setLanguage] = useLanguage();
  const s = useSession(),
    [view, go] = useState("overview"),
    [idx, choose] = useState(0),
    [arc, chooseArc] = useState(0),
    [review, setReview] = useState<DeploymentTerms | null>(null),
    [overlay, open] = useState<Overlay>(null);
  const wallet = useWalletAccount();
  const [publicSource, setPublicSource] = useState<
    "run004b" | "run004" | "onchain"
  >("run004b");
  useEffect(() => {
    document.title =
      lang === "en"
        ? "Strategy Workstation · ChainSentry"
        : "策略工作台 · ChainSentry";
  }, [lang]);
  const [demo, setDemo] = useState(false);
  const [testnet, setTestnet] = useState(false);
  const [walletError, setWalletError] = useState("");
  const pane = useRef<HTMLElement>(null),
    group = sections.find((g) => g.items.some((x) => x[0] === view))!,
    title = views.find((x) => x[0] === view)![1];
  const modelView = ["create", "pools", "drill"].includes(view),
    currentSource = modelView
      ? "sim"
      : s.source === "run004"
        ? publicSource === "onchain" &&
          !["overview", "strategies"].includes(view)
          ? "run004b"
          : publicSource
        : s.source;
  useEffect(() => {
    try {
      if (new URLSearchParams(location.search).get("workspace") === "legacy") {
        queueMicrotask(() => go("drill"));
        return;
      }
      if (
        new URLSearchParams(location.search).get("workspace") === "create" &&
        location.hash.includes("anvil=")
      ) {
        queueMicrotask(() => go("create"));
        return;
      }
      const pairedView =
        sessionStorage.getItem("chainsentry.workspace.local-pair") &&
        sessionStorage.getItem("chainsentry.workspace.last-view");
      if (pairedView === "strategies") queueMicrotask(() => go("strategies"));
      const saved = sessionStorage.getItem("chainsentry.workspace.review");
      if (saved) {
        const terms = JSON.parse(saved);
        queueMicrotask(() => {
          go("create");
          setReview(terms);
        });
      }
    } catch {
      /* Session storage may be unavailable in offline HTML. */
    }
  }, []);
  function closeReview() {
    sessionStorage.removeItem("chainsentry.workspace.review");
    setReview(null);
  }
  function navigate(v: string) {
    setDemo(false);
    if (sessionStorage.getItem("chainsentry.workspace.local-pair"))
      sessionStorage.setItem("chainsentry.workspace.last-view", v);
    closeReview();
    go(v);
    open(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function context(source: Source) {
    closeReview();
    if (source === "onchain" && !["overview", "strategies"].includes(view))
      navigate("overview");
    if (source === "onchain" || source === "run004b" || source === "run004") {
      setPublicSource(source);
      update((t) => ({ ...t, source: "run004" }));
    } else update((t) => ({ ...t, source }));
  }
  const comparison =
    view === "overview" ? (
      <Comparison
        proof={() => open("proof")}
        selected={
          currentSource === "run004"
            ? String(idx + 1)
            : currentSource === "run003"
              ? String(arc)
              : String(target(s, currentSource === "wallet")?.id)
        }
        go={navigate}
        pick={(i, id) => {
          if (currentSource === "run004") choose(i);
          else if (currentSource === "run003") chooseArc(i);
          else select(Number(id));
        }}
      />
    ) : null;
  const live = (v: string) => (
    <Live
      comparison={v === "overview" ? comparison : null}
      view={v}
      idx={idx}
      choose={choose}
      open={open}
      navigate={navigate}
    />
  );
  const archive = (v: string) => (
    <Archive
      comparison={v === "overview" ? comparison : null}
      view={v}
      idx={arc}
      choose={chooseArc}
      go={navigate}
      proof={() => open("proof")}
    />
  );
  function inspect(terms: DeploymentTerms) {
    sessionStorage.setItem(
      "chainsentry.workspace.attempt",
      crypto.randomUUID(),
    );
    sessionStorage.setItem(
      "chainsentry.workspace.review",
      JSON.stringify(terms, (_, v) => (typeof v === "bigint" ? String(v) : v)),
    );
    setReview(terms);
    window.scrollTo(0, 0);
  }
  function openDemo() {
    setTestnet(false);
    navigate("drill");
    setDemo(true);
  }
  function content() {
    if (view === "drill" && demo && !testnet)
      return <DifferentialDemo close={() => navigate("drill")} />;
    if (view === "create")
      return (
        <Builder review={inspect} go={navigate} wallet={() => open("wallet")} />
      );
    if (
      currentSource === "onchain" &&
      (view === "overview" || view === "strategies")
    )
      return <LiveStrategies />;
    if (
      (currentSource === "onchain" || currentSource === "run004b") &&
      ["overview", "strategies", "sentinel", "ledger"].includes(view)
    )
      return <ActiveRelease view={view} />;
    if (view === "pools") return <Registry go={navigate} />;
    if (view === "ledger")
      return <Statements go={navigate} live={live("ledger")} />;
    if (currentSource === "run003")
      return (
        <>
          {archive(view)}
          {view === "sentinel" && (
            <button onClick={() => context("sim")}>
              切到沙盒调整监听与水箱 →
            </button>
          )}
        </>
      );
    if (currentSource === "run004")
      return (
        <>
          {live(view)}
          {view === "sentinel" && <Sources readonly />}
        </>
      );
    if (view === "sentinel") return <Sentinel />;
    return (
      <Simulation
        review={inspect}
        comparison={comparison}
        key={view + currentSource}
        view={view}
        go={navigate}
        wallet={currentSource === "wallet"}
        proof={() => open("proof")}
        connect={() => open("wallet")}
      />
    );
  }
  return (
    <Locale.Provider value={lang}>
      <Localized>
        {
          <div className="ws-proto">
            <header className="ws-top">
              <div className="ws-brand">
                <span className="ws-logo" aria-hidden="true">
                  ◈
                </span>
                ChainSentry
              </div>
              <div className="ws-tools">
                <LocaleSwitch lang={lang} set={setLanguage} />
                <span className="ws-crumb">
                  工作台 <i>/</i> {group.title}
                </span>
                <label className="ws-source">
                  <i />
                  <select
                    aria-label="全局数据源"
                    value={currentSource}
                    disabled={modelView}
                    onChange={(e) => context(e.target.value as Source)}
                  >
                    {Object.entries(sources).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <select
                  aria-label="钱包模式"
                  value={testnet ? "live" : "sandbox"}
                  onChange={(e) => {
                    setDemo(false);
                    setTestnet(e.target.value === "live");
                    if (e.target.value === "live" && !modelView)
                      context("onchain");
                  }}
                >
                  <option value="sandbox">沙盒模拟</option>
                  <option value="live">Base Sepolia 测试网</option>
                </select>
                {testnet ? (
                  <button
                    onClick={async () => {
                      try {
                        setWalletError("");
                        await wallet.connect();
                        await window.ethereum?.request({
                          method: "wallet_switchEthereumChain",
                          params: [
                            {
                              chainId:
                                "0x" +
                                networks.baseSepolia.chainId.toString(16),
                            },
                          ],
                        });
                        await wallet.refresh();
                      } catch {
                        setWalletError("请在钱包中切换至 Base Sepolia");
                      }
                    }}
                  >
                    {wallet.identity.address || "连接测试钱包"}
                  </button>
                ) : (
                  <button onClick={() => open("wallet")}>
                    {s.walletConnected
                      ? roleName(s.walletRole) +
                        " · " +
                        roleAddress(s.walletRole) +
                        " · 模拟"
                      : "连接钱包 · 模拟"}
                  </button>
                )}
                {testnet && wallet.identity.address && (
                  <button
                    onClick={async () => {
                      try {
                        if (!wallet.identity.address) return;
                        const b = await callApi("/api/faucet", {
                          recipient: wallet.identity.address,
                        });
                        setWalletError("领水交易 " + b.txHash);
                      } catch (e) {
                        setWalletError(
                          e instanceof Error ? e.message : "领水请求失败",
                        );
                      }
                    }}
                  >
                    领取测试 mUSDC
                  </button>
                )}
                {testnet && (walletError || wallet.identity.notice) && (
                  <small role="status">
                    {walletError || wallet.identity.notice}
                  </small>
                )}
              </div>
            </header>
            <aside className="ws-rail">
              <nav aria-label="工作区菜单">
                {sections.map((g) => (
                  <section key={g.title}>
                    <small>{g.title}</small>
                    {g.items.map(([id, name, icon]) => (
                      <button
                        key={id}
                        aria-current={view === id ? "page" : undefined}
                        onClick={() => navigate(id)}
                      >
                        <i aria-hidden="true">{icon}</i>
                        {name}
                      </button>
                    ))}
                  </section>
                ))}
              </nav>
              <button className="ws-lock" onClick={() => open("safety")}>
                <i /> 签名与资金安全 <span>›</span>
              </button>
            </aside>
            <main ref={pane} className="ws-main">
              <div className="ws-inner">
                <div className="ws-heading">
                  <div>
                    <small>
                      {review
                        ? lang === "en"
                          ? "Deployment review"
                          : "部署检核"
                        : view === "create"
                          ? "模拟账户 · 本地建单"
                          : view === "pools"
                            ? "沙盒 · 模型池目录"
                            : sources[currentSource]}
                    </small>
                    <h1>{review ? "实际投入" : title}</h1>
                  </div>
                  {!review &&
                    (view === "overview" || view === "strategies") && (
                      <button
                        className="ws-primary"
                        onClick={() => navigate("create")}
                      >
                        ＋ 创建策略
                      </button>
                    )}
                </div>
                {!testnet && !review && !demo && view === "drill" && (
                  <LegacyGuardDemo />
                )}
                {!testnet &&
                  !review &&
                  !demo &&
                  (view === "drill" ||
                    (view === "overview" &&
                      ["sim", "wallet"].includes(currentSource))) && (
                    <div className="ws-demo-entry">
                      <div>
                        <strong>
                          {lang === "en"
                            ? "Run 005 differential fan-out"
                            : "Run 005 双策略对照"}
                        </strong>
                        <small>
                          {lang === "en"
                            ? "One 22% drain · Two thresholds · Local sandbox"
                            : "同池撤池 22% · 两条阈值 · 本地沙盒"}
                        </small>
                      </div>
                      <button className="ws-primary" onClick={openDemo}>
                        {lang === "en"
                          ? "Play sandbox demo"
                          : "一键体验沙盒演示"}{" "}
                        →
                      </button>
                    </div>
                  )}
                {!review &&
                  view === "sentinel" &&
                  currentSource === "run004" && (
                    <div className="ws-stack">
                      <Inspector />
                      <TechnicalComparison />
                      <GasEvidence />
                      <DeploymentMatrix />
                    </div>
                  )}
                {!review &&
                  view === "sentinel" &&
                  !["run004", "run004b", "onchain"].includes(currentSource) && (
                    <button onClick={() => context("run004")}>
                      Run 004 ·{" "}
                      {lang === "en"
                        ? "Open public event inspector"
                        : "查看公网事件解码器"}{" "}
                      →
                    </button>
                  )}
                {!review &&
                  (view === "create" ||
                    (view === "strategies" &&
                      ["sim", "wallet"].includes(currentSource))) && (
                    <LocalPriceOrders
                      view={view}
                      manage={() => navigate("strategies")}
                    />
                  )}
                {!review && view === "strategies" && <Custody />}
                {review ? (
                  <DeploymentReview
                    terms={review}
                    onSandbox={openDemo}
                    testnet={testnet}
                    account={
                      wallet.identity.chain === networks.baseSepolia.chainId
                        ? wallet.identity.address
                        : undefined
                    }
                    back={closeReview}
                  />
                ) : (
                  content()
                )}
                {!review &&
                  view === "sentinel" &&
                  currentSource === "run004b" && <TechnicalComparison />}
                {!review && view === "sentinel" && <AgentInfrastructure />}
              </div>
            </main>
            {overlay && (
              <Dialog
                title={
                  {
                    wallet: "我的钱包",
                    proof: "策略凭证",
                    safety: "签名与资金安全",
                  }[overlay]
                }
                close={() => open(null)}
              >
                {overlay === "wallet" ? (
                  <Wallet go={navigate} connected={() => open(null)} />
                ) : overlay === "safety" ? (
                  <Safety />
                ) : currentSource === "run004b" ||
                  currentSource === "onchain" ? (
                  <ActiveRelease view="sentinel" />
                ) : currentSource === "run004" ? (
                  live("proof")
                ) : currentSource === "run003" ? (
                  archive("proof")
                ) : (
                  <SimProof x={target(s, currentSource === "wallet")} />
                )}
              </Dialog>
            )}
          </div>
        }
      </Localized>
    </Locale.Provider>
  );
}
