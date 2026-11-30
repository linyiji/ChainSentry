import { createPublicClient, http, isAddress, parseAbi } from "viem";
export const dynamic = "force-dynamic";
const abi = parseAbi([
  "function getReserves() view returns(uint112,uint112,uint32)",
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function symbol() view returns(string)",
  "function decimals() view returns(uint8)",
]);
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams,
    address = q.get("pair"),
    network = q.get("network");
  if (
    !address ||
    !isAddress(address) ||
    !["base", "ethereum"].includes(network ?? "")
  )
    return Response.json({ error: "invalid_pair" }, { status: 400 });
  const isBase = network === "base",
    c = createPublicClient({
      transport: http(
        isBase
          ? process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org"
          : process.env.ETHEREUM_MAINNET_RPC_URL ||
              "https://ethereum-rpc.publicnode.com",
        { timeout: 8000, retryCount: 0 },
      ),
    });
  try {
    if ((await c.getChainId()) !== (isBase ? 8453 : 1)) throw Error();
    const blockNumber = await c.getBlockNumber(),
      opt = { address, abi, blockNumber } as const;
    const [res, t0, t1] = await Promise.all([
      c.readContract({ ...opt, functionName: "getReserves" }),
      c.readContract({ ...opt, functionName: "token0" }),
      c.readContract({ ...opt, functionName: "token1" }),
    ]);
    if (!res[0] || !res[1] || t0 === t1) throw Error();
    const tokens = await Promise.all(
      [t0, t1].map(async (address) => {
        const [symbol, decimals] = await Promise.all([
          c
            .readContract({ ...opt, address, functionName: "symbol" })
            .catch(() => address.slice(0, 10) + "…"),
          c.readContract({ ...opt, address, functionName: "decimals" }),
        ]);
        return { symbol: symbol.slice(0, 24), decimals };
      }),
    );
    return Response.json({
      address,
      dataSource: "ONCHAIN_LIVE",
      available: true,
      chainId: isBase ? 8453 : 1,
      timestamp: String((await c.getBlock({ blockNumber })).timestamp),
      block: String(blockNumber),
      reserves: res.slice(0, 2).map(String),
      tokens,
    });
  } catch {
    return Response.json({ error: "pair_unavailable" }, { status: 422 });
  }
}
