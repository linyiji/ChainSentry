import {
  createWalletClient,
  defineChain,
  http,
  isHex,
  size,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { networks } from "./network";
import { checkedClient, endpoints } from "./strategy-api";

export async function operator(name: "baseSepolia" | "reactiveLasna") {
  const key =
    name === "baseSepolia"
      ? process.env.FAUCET_MINTER_KEY
      : process.env.LASNA_ATTACH_OPERATOR_KEY;
  if (!key || !isHex(key) || size(key) !== 32)
    throw Error("Signer unavailable");
  const account = privateKeyToAccount(key as Hex);
  if (
    process.env.FAUCET_MINTER_KEY?.toLowerCase() ===
      process.env.LASNA_ATTACH_OPERATOR_KEY?.toLowerCase() ||
    process.env.DEPLOYER_OWNER_KEY
  )
    throw Error("Online signing roles are not isolated");
  if (
    name === "baseSepolia" &&
    account.address.toLowerCase() ===
      process.env.LASNA_ATTACH_OPERATOR_ADDRESS?.toLowerCase()
  )
    throw Error("Faucet signer overlaps Lasna operator");
  if (
    name === "reactiveLasna" &&
    account.address.toLowerCase() !==
      process.env.LASNA_ATTACH_OPERATOR_ADDRESS?.toLowerCase()
  )
    throw Error("Configured operator mismatch");
  const config = networks[name];
  const url =
    (name === "reactiveLasna" && process.env.REACTIVE_LASNA_RPC_URL) ||
    process.env[config.rpcEnv] ||
    endpoints[name];
  const chain = defineChain({
    id: config.chainId,
    name,
    nativeCurrency: {
      name,
      symbol: name === "baseSepolia" ? "ETH" : "lREACT",
      decimals: 18,
    },
    rpcUrls: { default: { http: [url] } },
  });
  return {
    c: await checkedClient(name),
    account,
    wallet: createWalletClient({
      account,
      chain,
      transport: http(url, { retryCount: 0, timeout: 8000 }),
    }),
  };
}
