"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { formatEther, getAddress, type Address } from "viem";
import { networks } from "../../lib/network";

import { sourceValue, type Source } from "../../lib/product-session";
import { useSession } from "./SessionProvider";
import { Assistant } from "./Assistant";
export { sourceValue };
interface Wallet {
  account?: Address;
  network?: number;
  eth?: string;
  block?: string;
  error?: string;
}
const Context = createContext<{
  source: Source;
  wallet: Wallet;
  connect: () => void;
  refresh: () => void;
}>({
  source: "run004",
  wallet: {},
  connect: () => {},
  refresh: () => {},
});
export const useProduct = () => useContext(Context);
const routes = [
  ["/strategies", "金库与策略"],
  ["/create", "创建策略"],
  ["/sentinel", "观察池库与哨兵"],
  ["/simulate", "压力演练与账单"],
];

export function ProductShell({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    params = useSearchParams(),
    router = useRouter();
  const { state, update } = useSession();
  const explicit = params.get("source");
  const source = explicit ? sourceValue(explicit) : state.source;
  const [assistant, setAssistant] = useState(false);
  useEffect(() => {
    if (explicit && source !== state.source) update((s) => ({ ...s, source }));
  }, [explicit, source, state.source, update]);
  const [wallet, setWallet] = useState<Wallet>({});
  const sequence = useRef(0);
  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  const read = useCallback(async (request = false) => {
    const id = ++sequence.current,
      provider = window.ethereum;
    const apply = (value: Wallet) => {
      if (id === sequence.current) setWallet(value);
    };
    if (!provider) {
      apply(request ? { error: "未检测到浏览器钱包。" } : {});
      return;
    }
    let next: Wallet = {};
    try {
      const accounts = await provider.request({
        method: request ? "eth_requestAccounts" : "eth_accounts",
      });
      const network = Number(await provider.request({ method: "eth_chainId" }));
      next = {
        account: accounts[0] ? getAddress(accounts[0]) : undefined,
        network,
      };
      apply(next);
      if (!next.account || network !== networks.baseSepolia.chainId) return;
      const block = await provider.request({ method: "eth_blockNumber" });
      const balance = await provider.request({
        method: "eth_getBalance",
        params: [next.account, block],
      });
      apply({
        ...next,
        eth: formatEther(BigInt(balance)),
        block: BigInt(block).toString(),
      });
    } catch {
      apply({ ...next, error: "钱包读取未完成，可重试连接或刷新。" });
    }
  }, []);
  useEffect(() => {
    const changed = () => {
      setWallet({});
      void read();
    };
    void read();
    const p = window.ethereum;
    p?.on?.("accountsChanged", changed);
    p?.on?.("chainChanged", changed);
    return () => {
      invalidate();
      p?.removeListener?.("accountsChanged", changed);
      p?.removeListener?.("chainChanged", changed);
    };
  }, [read, invalidate]);
  return (
    <Context.Provider
      value={{
        source,
        wallet,
        connect: () => void read(true),
        refresh: () => void read(),
      }}
    >
      <div className="cs-workstation cp">
        <header className="cp-shell">
          <Link className="cp-logo" href="/strategies">
            <i aria-hidden="true">◈</i>ChainSentry
          </Link>
          <nav aria-label="产品导航">
            {routes.map(([url, label]) => (
              <Link
                key={url}
                href={url}
                aria-current={path === url ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="cp-tools">
            <button onClick={() => setAssistant(true)}>✧ AI 策略助手</button>
            {
              <select
                aria-label="数据来源"
                value={source}
                onChange={(e) => {
                  const value = sourceValue(e.target.value);
                  update((s) => ({ ...s, source: value }));
                  router.replace(path + "?source=" + value);
                }}
              >
                <option value="run004">公网实盘 (Run 004)</option>
                <option value="sim">交互工作台（模拟）</option>
                <option value="wallet">{path === "/create" ? "我的钱包 · 策略发布" : "我的钱包（只读）"}</option>
                <option value="run003">历史归档 (Run 003)</option>
              </select>
            }
            <button
              className="cp-wallet"
              onClick={() => void read(!wallet.account)}
              title={wallet.account ?? "连接只读钱包"}
            >
              {wallet.network === networks.baseSepolia.chainId
                ? "Base Sepolia"
                : wallet.network
                  ? "链 " + wallet.network
                  : "钱包未连接"}{" "}
              ·{" "}
              {wallet.account
                ? wallet.account.slice(0, 6) + "…" + wallet.account.slice(-4)
                : "连接"}
            </button>
          </div>
        </header>
        {wallet.error && (
          <p role="status" className="cp-status">
            {wallet.error}
          </p>
        )}
        {assistant && (
          <Assistant
            close={() => setAssistant(false)}
            sandbox={path === "/simulate"}
          />
        )}
        <main className="cp-main">{children}</main>
      </div>
    </Context.Provider>
  );
}
