"use client";
import { Localized, Locale, LocaleSwitch, useLanguage } from "./locale";

import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { Builder, Sources } from "./Builder";
import { Simulation, SimProof } from "./Simulation";
import { Registry, Sentinel } from "./Registry";
import { Statements, Archive } from "./Statements";
import { Wallet, Safety } from "./Drawers";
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
  run004: "Run 004 公网实证",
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
  const pane = useRef<HTMLElement>(null),
    group = sections.find((g) => g.items.some((x) => x[0] === view))!,
    title = views.find((x) => x[0] === view)![1];
  const modelView = ["create", "pools", "drill"].includes(view),
    currentSource = modelView ? "sim" : s.source;
  function navigate(v: string) {
    setReview(null);
    go(v);
    open(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function context(source: Source) {
    setReview(null);
    update((t) => ({ ...t, source }));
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
    setReview(terms);
    window.scrollTo(0, 0);
  }
  function content() {
    if (view === "create")
      return (
        <Builder review={inspect} go={navigate} wallet={() => open("wallet")} />
      );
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
                <button onClick={() => open("wallet")}>
                  {s.walletConnected
                    ? roleName(s.walletRole) +
                      " · " +
                      roleAddress(s.walletRole) +
                      " · 模拟"
                    : "连接钱包 · 模拟"}
                </button>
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
                <i /> V2.2 写入锁定 <span>›</span>
              </button>
            </aside>
            <main ref={pane} className="ws-main">
              <div className="ws-inner">
                <div className="ws-heading">
                  <div>
                    <small>
                      {view === "create"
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
                  currentSource !== "run004" && (
                    <button onClick={() => context("run004")}>
                      Run 004 ·{" "}
                      {lang === "en"
                        ? "Open public event inspector"
                        : "查看公网事件解码器"}{" "}
                      →
                    </button>
                  )}
                {!review && view === "strategies" && <Custody />}
                {review ? (
                  <DeploymentReview
                    terms={review}
                    back={() => setReview(null)}
                  />
                ) : (
                  content()
                )}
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
