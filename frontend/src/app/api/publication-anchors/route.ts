import { getAddress, parseAbi } from "viem";
import { client } from "../../../core/adapters/rpc";
import { networks } from "../../../lib/network";
import runtime from "../../../frozen/evidence/execution-contracts.json";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const result = {
      reference0: "",
      reference1: "",
      anchorBlock: "",
      baseBlock: "",
    };
    if (query.has("external")) {
      const net = networks.unichainSepolia;
      const pair = runtime.find(
        (x) => x.chainId === net.chainId && x.label === "RehearsalPool",
      );
      if (!pair) throw Error("当前部署缺少已核验源池");
      const c = client(
        process.env[net.rpcEnv] ||
          "https://unichain-sepolia-rpc.publicnode.com",
      );
      if ((await c.getChainId()) !== net.chainId) throw Error("源链不匹配");
      const block = await c.getBlock({ blockTag: "finalized" });
      const [a, b] = await c.readContract({
        address: getAddress(pair.address),
        abi: parseAbi(["function getReserves() view returns(uint112,uint112)"]),
        functionName: "getReserves",
        blockNumber: block.number,
      });
      if (!a || !b) throw Error("源池储备为空");
      Object.assign(result, {
        reference0: String(a),
        reference1: String(b),
        anchorBlock: String(block.number),
      });
    }
    if (query.has("skip")) {
      const net = networks.baseSepolia;
      const c = client(process.env[net.rpcEnv] || "https://sepolia.base.org");
      if ((await c.getChainId()) !== net.chainId) throw Error("执行链不匹配");
      result.baseBlock = String(
        (await c.getBlock({ blockTag: "finalized" })).number,
      );
    }
    return Response.json(result);
  } catch {
    return Response.json(
      { error: "无法读取已确认的观察基准，请重试。" },
      { status: 503 },
    );
  }
}
