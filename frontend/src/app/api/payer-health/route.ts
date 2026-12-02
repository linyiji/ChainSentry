import { getAddress, formatEther } from "viem";
import { client, creditAbi } from "../../../core/adapters/rpc";
import { networks } from "../../../lib/network";
import observed from "../../../frozen/evidence/current.json";
export const dynamic = "force-dynamic";
export async function GET() {
  const rows = await Promise.all(
    [networks.baseSepolia, networks.reactiveLasna].map(async (chain) => {
      const base = "callbackProxy" in chain,
        provider = getAddress(
          base ? chain.callbackProxy : chain.systemContract,
        );
      const names = base
        ? [["Base Router", observed.router]]
        : [
            ["Primary Guardian", observed.primaryGuardian],
            ["Sentinel shard", observed.sentinel],
          ];
      const c = client(
        process.env[chain.rpcEnv] ||
          (base ? "https://sepolia.base.org" : "https://lasna-rpc.rnk.dev"),
      );
      const unknown = (
        name: string | undefined,
        payer: string | undefined,
      ) => ({ name, payer, chainId: chain.chainId, known: false });
      try {
        if ((await c.getChainId()) !== chain.chainId)
          throw Error("chain mismatch");
        const block = await c.getBlock({ blockTag: "finalized" });
        return await Promise.all(
          names.map(async ([name, payer]) => {
            try {
              const address = getAddress(payer!),
                ro = {
                  address: provider,
                  abi: creditAbi,
                  args: [address],
                  blockNumber: block.number,
                } as const;
              const [balance, reserves, debt] = await Promise.all([
                c.getBalance({ address, blockNumber: block.number }),
                c.readContract({ ...ro, functionName: "reserves" }),
                c.readContract({ ...ro, functionName: "debt" }),
              ]);
              return {
                name,
                payer,
                chainId: chain.chainId,
                block: String(block.number),
                timestamp: String(block.timestamp),
                known: true,
                balance: formatEther(balance),
                reserves: formatEther(reserves),
                debt: formatEther(debt),
                unit: base ? "ETH" : "lREACT",
              };
            } catch {
              return unknown(name, payer);
            }
          }),
        );
      } catch {
        return names.map(([name, payer]) => unknown(name, payer));
      }
    }),
  );
  return Response.json(
    { dataSource: "ONCHAIN_LIVE", rows: rows.flat() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
