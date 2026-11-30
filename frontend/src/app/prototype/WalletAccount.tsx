"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatEther, getAddress, type Address } from "viem";
import { networks } from "../../lib/network";
import { ownerStrategyPage } from "../../lib/workstation-live";
import run004 from "../../frozen/evidence/run-004/summary.json";

const consentKey = "chainsentry.prototype.wallet-session.v1";
function remember(enabled: boolean) {
  try {
    if (enabled) sessionStorage.setItem(consentKey, "1");
    else sessionStorage.removeItem(consentKey);
  } catch {
    /* Storage is optional for a connection. */
  }
}
type Identity = {
  address?: Address;
  chain?: number;
  block?: string;
  eth?: string;
  busy?: boolean;
  notice?: string;
};
export function useWalletAccount() {
  const [identity, setIdentity] = useState<Identity>({});
  const active = useRef(false),
    generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const disconnect = useCallback(() => {
    generation.current++;
    active.current = false;
    remember(false);
    setIdentity({});
  }, []);
  const read = useCallback(
    async (prompt: boolean) => {
      if (!prompt && !active.current) return;
      const provider = window.ethereum,
        ticket = ++generation.current;
      if (!provider) {
        setIdentity({
          notice:
            "未检测到浏览器钱包。请在已启用钱包扩展的浏览器或钱包内置浏览器中打开此页。",
        });
        return;
      }
      setIdentity((old) => ({ ...old, busy: true, notice: undefined }));
      let next: Identity = {};
      const publish = (value: Identity) => {
        if (ticket === generation.current) setIdentity(value);
      };
      try {
        const addresses = await provider.request({
          method: prompt ? "eth_requestAccounts" : "eth_accounts",
        });
        if (ticket !== generation.current) return;
        if (!addresses.length) {
          disconnect();
          return;
        }
        next = { address: getAddress(addresses[0]) };
        active.current = true;
        remember(true);
        next.chain = Number(await provider.request({ method: "eth_chainId" }));
        if (ticket !== generation.current) return;
        if (next.chain !== networks.baseSepolia.chainId) {
          publish(next);
          return;
        }
        publish({ ...next, busy: true });
        const block = await provider.request({ method: "eth_blockNumber" });
        const raw = await provider.request({
          method: "eth_getBalance",
          params: [next.address!, block],
        });
        publish({
          ...next,
          block: BigInt(block).toString(),
          eth: formatEther(BigInt(raw)),
        });
      } catch (error) {
        if (ticket !== generation.current) return;
        if (!next.address) {
          active.current = false;
          remember(false);
        }
        const rejected = (error as { code?: number })?.code === 4001;
        publish({
          ...next,
          notice: rejected
            ? "已取消钱包连接，可随时重试。"
            : next.address
              ? "账户已连接，链上读数暂不可用。"
              : "钱包连接失败，请检查钱包后重试。",
        });
      }
    },
    [disconnect],
  );
  useEffect(() => {
    const provider = window.ethereum;
    function changed() {
      if (active.current) {
        setIdentity({ busy: true });
        void read(false);
      }
    }
    function chainChanged() {
      if (active.current) {
        setIdentity((old) => ({ address: old.address, busy: true }));
        void read(false);
      }
    }
    const restore = () => {
      try {
        if (sessionStorage.getItem(consentKey) === "1") {
          active.current = true;
          void read(false);
        }
      } catch {
        /* user may connect manually */
      }
    };
    restore();
    provider?.on?.("accountsChanged", changed);
    provider?.on?.("chainChanged", chainChanged);
    provider?.on?.("disconnect", disconnect);
    return () => {
      invalidate();
      provider?.removeListener?.("accountsChanged", changed);
      provider?.removeListener?.("chainChanged", chainChanged);
      provider?.removeListener?.("disconnect", disconnect);
    };
  }, [read, disconnect, invalidate]);
  return {
    identity,
    connect: () => read(true),
    refresh: () => read(false),
    disconnect,
  };
}
export type WalletAccount = ReturnType<typeof useWalletAccount>;
export function AccountPanel({ wallet }: { wallet: WalletAccount }) {
  const { identity: i } = wallet;
  if (!i.address)
    return (
      <section className="ws-panel">
        <h2>连接钱包账户</h2>
        <p>
          授权公开地址后即可查看 Base Sepolia
          余额，并在此浏览器按钱包保存和取回草案。
        </p>
        <button
          className="ws-primary"
          onClick={wallet.connect}
          disabled={i.busy}
        >
          {i.busy ? "等待钱包…" : "连接浏览器钱包"}
        </button>
        {i.notice && <p role="status">{i.notice}</p>}
      </section>
    );
  return (
    <section className="ws-panel ws-account">
      <small>已连接的钱包账户</small>
      <h2>{i.address}</h2>
      <div className="ws-data-row">
        <b>当前网络</b>
        <span>
          {i.chain === networks.baseSepolia.chainId
            ? "Base Sepolia"
            : i.chain
              ? "Chain " + i.chain
              : "待读取"}
        </span>
      </div>
      <div className="ws-data-row">
        <b>Base Sepolia ETH</b>
        <span>
          {i.eth ?? "待读取"}
          {i.eth != null ? " ETH" : ""}
        </span>
      </div>
      {i.block && <p>读取区块 #{i.block}</p>}
      {i.chain !== undefined && i.chain !== networks.baseSepolia.chainId && (
        <p>草案仍归此地址。请在钱包中切换至 Base Sepolia 查看余额与策略。</p>
      )}
      {i.notice && <p role="status">{i.notice}</p>}
      <div className="ws-actions">
        <button disabled={i.busy} onClick={wallet.refresh}>
          {i.busy ? "读取中…" : "刷新读数"}
        </button>
        <button onClick={wallet.disconnect}>断开本站连接</button>
      </div>
    </section>
  );
}
type Page = Awaited<ReturnType<typeof ownerStrategyPage>>;
export function OwnerStrategies({
  address,
  block,
}: {
  address: Address;
  block: string;
}) {
  const [items, setItems] = useState<Page["strategies"]>([]),
    [next, setNext] = useState(0n),
    [status, setStatus] = useState<
      "idle" | "loading" | "done" | "more" | "error"
    >("idle");
  async function load() {
    setStatus("loading");
    try {
      const page = await ownerStrategyPage(
        address,
        getAddress(run004.vault),
        BigInt(block),
        next,
      );
      setItems((v) => [...v, ...page.strategies]);
      setNext(page.next);
      setStatus(page.more ? "more" : "done");
    } catch {
      setStatus("error");
    }
  }
  return (
    <section className="ws-panel">
      <h2>名下的链上策略</h2>
      <p>按当前地址查询 Run 004 Base 金库 · 区块 #{block}</p>
      {items.map((s) => (
        <div className="ws-data-row" key={s.id}>
          <b>策略 #{s.id}</b>
          <span>
            {[
              "未建仓",
              "运行中",
              "用户暂停",
              "风险暂停",
              "异常暂停",
              "已完成",
              "已取消",
            ][s.status] ?? "未知状态"}
          </span>
          <span>
            热桶 {s.hot} {s.symbol} · 可领 {s.claimable} {s.symbol}
          </span>
        </div>
      ))}
      {status === "done" && items.length === 0 && (
        <p>此地址在该金库没有策略。</p>
      )}
      {status === "error" && <p>未取得该区块的策略读数。</p>}
      {status !== "done" && (
        <button onClick={load} disabled={status === "loading"}>
          {
            {
              idle: "读取我的策略",
              more: "读取下一页",
              loading: "读取中…",
              error: "重试",
            }[status]
          }
        </button>
      )}
    </section>
  );
}
