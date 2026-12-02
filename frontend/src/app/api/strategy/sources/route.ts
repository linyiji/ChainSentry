import { getAddress, parseAbi } from "viem";
import { checkedClient, endpoints, json } from "../../../../lib/strategy-api";
import { networks } from "../../../../lib/network";
import { decodeSources } from "../../../../lib/workstation-live";
export async function POST(request: Request) {
  try {
    const { sources } = await request.json();
    if (!Array.isArray(sources) || sources.length < 1 || sources.length > 4)
      return json({ error: "Select one to four sources" }, 400);
    const anchored = await Promise.all(
      sources.map(async (s) => {
        const name = (
          Object.keys(endpoints) as (keyof typeof endpoints)[]
        ).find(
          (key) =>
            networks[key].chainId === Number(s.originChainId) &&
            key !== "reactiveLasna",
        );
        if (!name) throw Error("Unsupported origin");
        const address = getAddress(s.sourceContract),
          c = await checkedClient(name);
        const blockNumber = await c.getBlockNumber();
        if (!(await c.getCode({ address, blockNumber })))
          throw Error("Missing source");
        const reserves =
          s.sourceKind === 0 || s.sourceKind === 2
            ? await c.readContract({
                address,
                blockNumber,
                abi: parseAbi([
                  "function getReserves() view returns(uint112,uint112)",
                ]),
                functionName: "getReserves",
              })
            : [0n, 0n];
        return {
          ...s,
          sourceContract: address,
          startAfterBlock: blockNumber,
          reference0: reserves[0],
          reference1: reserves[1],
        };
      }),
    );
    return json({ sources: decodeSources(anchored) });
  } catch {
    return json({ error: "Source validation or RPC read failed" }, 422);
  }
}
