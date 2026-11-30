import { client, creditAbi } from "./rpc";
import { type Address, isAddress, zeroHash, type Hex } from "viem";
import vaultAbi from "../../lib/abis/StrategyVault";
import poolAbi from "../../lib/abis/TestAMMPair";
import erc from "../../lib/abis/MockERC20";
import { vault, pair, usd, weth, networks } from "../../lib/network";
export async function baseState(
  account: string | null,
  requestedId?: Hex,
  c = client(
    process.env[networks.baseSepolia.rpcEnv] || "https://sepolia.base.org",
  ),
) {
  if ((await c.getChainId()) !== networks.baseSepolia.chainId)
    throw Error("RPC chain");
  const blockNumber = await c.getBlockNumber();
  const v = { address: vault, abi: vaultAbi, blockNumber } as const;
  const p = { address: pair, abi: poolAbi, blockNumber } as const;
  const [id, reserves, supply, debt, credit, header, seq, maxCronTriggers] =
    await Promise.all([
      requestedId ?? c.readContract({ ...v, functionName: "currentId" }),
      c.readContract({ ...p, functionName: "getReserves" }),
      c.readContract({ ...p, functionName: "totalSupply" }),
      c
        .readContract({
          address: networks.baseSepolia.callbackProxy as Address,
          abi: creditAbi,
          functionName: "debt",
          args: [vault],
          blockNumber,
        })
        .catch(() => null),
      c
        .readContract({
          address: networks.baseSepolia.callbackProxy as Address,
          abi: creditAbi,
          functionName: "reserves",
          args: [vault],
          blockNumber,
        })
        .catch(() => null),
      c.getBlock({ blockNumber }),
      c.readContract({ ...v, functionName: "controlSeq" }),
      c.readContract({ ...v, functionName: "maxCronTriggers" }),
    ]);
  const addr = account && isAddress(account) ? (account as Address) : null;
  const [strategy, wallet, nativeBalance] = await Promise.all([
    id !== zeroHash
      ? c.readContract({ ...v, functionName: "getStrategy", args: [id] })
      : null,
    addr
      ? Promise.all([
          ...[usd, weth, pair].map((address) =>
            c.readContract({
              address,
              abi: erc,
              functionName: "balanceOf",
              args: [addr],
              blockNumber,
            }),
          ),
          c.getBalance({ address: addr, blockNumber }),
          c.readContract({
            address: usd,
            abi: erc,
            functionName: "allowance",
            args: [addr, vault],
            blockNumber,
          }),
        ]).then(([usd, weth, lp, eth, allowance]) => ({
          usd,
          weth,
          lp,
          eth,
          allowance,
          address: addr,
        }))
      : null,
    c.getBalance({ address: vault, blockNumber }).catch(() => null),
  ]);
  return {
    nativeBalance,
    available: true,
    observation: {
      dataSource: "ONCHAIN_LIVE",
      chainId: networks.baseSepolia.chainId,
      blockNumber: String(blockNumber),
      timestamp: String(header.timestamp),
      available: true,
    },
    dataSource: "ONCHAIN_LIVE",
    chainId: networks.baseSepolia.chainId,
    timestamp: header.timestamp,
    known: credit !== null && debt !== null,
    seq,
    maxCronTriggers,
    blockNumber,
    id,
    reserves,
    supply,
    debt,
    credit,
    strategy,
    wallet,
  };
}
