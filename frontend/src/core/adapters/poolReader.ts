import { parseAbi, type Address } from "viem";
import { client } from "./rpc";
import { networks } from "../../lib/network";
const abi = parseAbi([
  "function getReserves() view returns(uint112,uint112)",
  "function token1() view returns(address)",
  "function decimals() view returns(uint8)",
]);
export async function readPool(pair: Address, chainId: number) {
  const urls: Record<number, string> = {
    1:
      process.env.ETHEREUM_MAINNET_RPC_URL ||
      "https://ethereum-rpc.publicnode.com",
    8453: process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org",
    [networks.baseSepolia.chainId]:
      process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  };
  if (!urls[chainId]) throw Error("Unsupported pool network");
  const rpc = client(urls[chainId]);
  if ((await rpc.getChainId()) !== chainId)
    throw Error("Pool RPC chain mismatch");
  const block = await rpc.getBlock();
  const options = { address: pair, abi, blockNumber: block.number } as const;
  const [reserves, token] = await Promise.all([
    rpc.readContract({ ...options, functionName: "getReserves" }),
    rpc.readContract({ ...options, functionName: "token1" }),
  ]);
  const decimals = await rpc.readContract({
    ...options,
    address: token,
    functionName: "decimals",
  });
  return {
    reserve0: reserves[0],
    reserve1: reserves[1],
    decimals,
    blockNumber: String(block.number),
    timestamp: String(block.timestamp),
  };
}
