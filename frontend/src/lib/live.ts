import "server-only";
import {
  decodeFunctionData,
  toFunctionSelector,
  keccak256,
  encodeAbiParameters,
  type Hex,
  isAddress,
  type Address,
} from "viem";
import { readHistoryPage } from "../core/adapters/historyWindow";
import { client } from "../core/adapters/rpc";
import vaultAbi from "./abis/StrategyVault";
import { vault, networks } from "./network";
export { baseState } from "../core/adapters/baseReader";
export { lasnaState } from "../core/adapters/lasnaReader";
export async function history(end?: string) {
  const c = client(
    process.env[networks.baseSepolia.rpcEnv] || "https://sepolia.base.org",
  );
  if ((await c.getChainId()) !== networks.baseSepolia.chainId)
    throw Error("RPC chain");
  const toBlock =
    end && /^\d+$/.test(end) ? BigInt(end) : await c.getBlockNumber();
  const { fromBlock, fromTimestamp, toTimestamp, logs } = await readHistoryPage(
    toBlock,
    (fromBlock, toBlock) => c.getContractEvents({ address: vault, abi: vaultAbi, fromBlock, toBlock, strict: true }),
    async (blockNumber) => (await c.getBlock({ blockNumber })).timestamp,
  );
  const times = new Map(
    await Promise.all(
      [...new Set(logs.map((e) => e.blockNumber))].map(
        async (n) =>
          [
            n,
            Number((await c.getBlock({ blockNumber: n })).timestamp),
          ] as const,
      ),
    ),
  );
  const records = [];
  const versions = new Map<string, bigint>();
  for (const e of logs.sort(
    (a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex,
  )) {
    if (e.eventName === "StrategyControl")
      versions.set(e.args.strategyId, e.args.configVersion);
    const args: Record<string, unknown> = { ...e.args };
    if (e.eventName === "CallbackIgnored") {
      try {
        const id = e.args.id;
        const tx = await c.getTransaction({ hash: e.transactionHash });
        const version =
          versions.get(id) ??
          (
            await c.readContract({
              address: vault,
              abi: vaultAbi,
              functionName: "getStrategy",
              args: [id],
              blockNumber: e.blockNumber - 1n,
            })
          ).configVersion;
        for (const kind of ["onCronTick", "onRiskAlert"] as const) {
          const fn = vaultAbi.find(
            (f) => f.type === "function" && f.name === kind,
          )!;
          if (fn.type !== "function") continue;
          const selector = toFunctionSelector(fn).slice(2),
            offset = tx.input.indexOf(selector),
            risk = kind === "onRiskAlert";
          if (offset < 0) continue;
          const payload = ("0x" +
            tx.input.slice(offset, offset + 8 + fn.inputs.length * 64)) as Hex;
          const { args: a } = decodeFunctionData({ abi: [fn], data: payload });
          if (
            typeof a[0] !== "string" ||
            !isAddress(a[0]) ||
            typeof a[2] !== "bigint"
          )
            continue;
          const [chain, source, index] = a.slice(-3) as bigint[];
          const key = keccak256(
            encodeAbiParameters(
              [
                { type: "address" },
                { type: "uint256" },
                { type: "uint256" },
                { type: "uint256" },
                { type: "uint8" },
              ],
              [a[0], chain, source, index, risk ? 2 : 1],
            ),
          );
          if (a[1] === id && key === e.args.callbackId) {
            args.stale = a[2] < version;
            args.requestVersion = a[2];
            args.vaultVersion = version;
            break;
          }
        }
      } catch {
        /* A provider without historical state can still return the original ignored event. */
      }
    }
    if (
      [
        "StrategyExecuted",
        "StrategyPaused",
        "RiskAlert",
        "StrategyControl",
        "CallbackIgnored",
        "StrategyExecutionFailed",
        "FundsWithdrawn",
      ].includes(e.eventName)
    )
      records.push({
        dataSource: "ONCHAIN_LIVE",
        chainId: networks.baseSepolia.chainId,
        available: true,
        time: times.get(e.blockNumber),
        name: e.eventName,
        args,
        hash: e.transactionHash,
        block: e.blockNumber,
        index: e.logIndex,
      });
  }
  return {
    dataSource: "ONCHAIN_LIVE",
    chainId: networks.baseSepolia.chainId,
    fromBlock,
    toBlock,
    fromTimestamp,
    toTimestamp,
    records,
  };
}
