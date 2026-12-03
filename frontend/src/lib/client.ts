import {
  createWalletClient,
  decodeFunctionData,
  createPublicClient,
  custom,
  defineChain,
  type EIP1193Provider,
  type Address,
  type Abi,
} from "viem";
import { networks } from "./network";
declare global {
  interface Window {
    ethereum?: EIP1193Provider & {
      on?: (e: string, fn: () => void) => void;
      removeListener?: (e: string, fn: () => void) => void;
    };
  }
}
export function clients(account: Address, onSubmitted?: (hash: `0x${string}`) => void) {
  if (!window.ethereum) throw Error("请安装兼容钱包");
  const transport = custom(window.ethereum);
  const chain = defineChain({
    id: networks.baseSepolia.chainId,
    name: "Base Sepolia",
    nativeCurrency: { symbol: "ETH", name: "Ether", decimals: 18 },
    rpcUrls: { default: { http: ["https://sepolia.base.org"] } },
  });
  const wallet = createWalletClient({ transport, account, chain }),
    publicClient = createPublicClient({ transport, chain });
  async function verify() {
    if ((await wallet.getChainId()) !== chain.id)
      throw Error("请切换至 Base Sepolia " + chain.id);
    const [active] = await wallet.getAddresses();
    if (active?.toLowerCase() !== account.toLowerCase())
      throw Error("钱包账户已更改，请刷新");
  }
  async function send(
    address: Address,
    abi: Abi,
    functionName: string,
    args: readonly unknown[],
  ) {
    await verify();
    const { request } = await publicClient.simulateContract({
      address,
      abi,
      functionName,
      args,
      account,
    });
    const hash = await wallet.writeContract(request);
    onSubmitted?.(hash);
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw Error("交易执行失败 " + hash);
    return hash;
  }
  async function sendPrepared(
    tx: ReturnType<
      typeof import("../core/adapters/unsignedCalls").unsignedCall
    >,
    abi: Abi,
  ) {
    if (tx.chainId !== chain.id) throw Error("Transaction chain mismatch");
    await verify();
    const call = decodeFunctionData({ abi, data: tx.data });
    const { request } = await publicClient.simulateContract({
      address: tx.to,
      abi,
      functionName: call.functionName,
      args: call.args,
      account,
      value: tx.value,
    });
    const hash = await wallet.writeContract(request);
    onSubmitted?.(hash);
    if (
      (await publicClient.waitForTransactionReceipt({ hash })).status !==
      "success"
    )
      throw Error("Transaction reverted " + hash);
    return hash;
  }
  return { wallet, publicClient, send, sendPrepared, verify };
}
export function message(err: unknown) {
  const s = err instanceof Error ? err.message : String(err);
  return /reject|denied|4001/i.test(s)
    ? "用户取消签名"
    : s.split("\n").slice(0, 2).join(" ");
}
export type Base = {
  blockNumber: string;
  id: `0x${string}`;
  reserves: [string, string];
  supply: string;
  credit: string | null;
  debt: string | null;
  seq: string;
  maxCronTriggers: string;
  timestamp: string;
  known: boolean;
  strategy: {
    owner: string;
    status: number;
    configVersion: string;
    successfulExecutions: string;
    totalSpent: string;
    claimableTokenOut: string;
    remainingTokenIn: string;
    baselineReserve0: string;
    baselineReserve1: string;
    config: {
      maxExecutions: number;
      maxReserveDropBps: number;
      maxMonitoredEvents: number;
      maxTotalSpend: string;
      maxWhaleSellAmount: string;
    };
  } | null;
  wallet: {
    address: string;
    usd: string;
    weth: string;
    lp: string;
    eth: string;
    allowance: string;
  } | null;
};
