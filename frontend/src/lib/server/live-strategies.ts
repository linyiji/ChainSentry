import {
  getAbiItem,
  getAddress,
  zeroAddress,
  zeroHash,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import vaultAbi from "../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import { routerAbi, sentinelAbi } from "../sentinel-abi";
import { checkedClient } from "../strategy-api";
import { DEPLOYED_CONTRACTS } from "../workstation-deployment";
import type { LiveStrategy, LiveStrategies } from "../api-contracts";
import { ServiceError } from "./response";

const statuses = [
  "NONE",
  "ACTIVE",
  "PAUSED_USER",
  "PAUSED_RISK",
  "PAUSED_EXECUTION_ERROR",
  "COMPLETED",
  "CANCELLED",
] as const;
type Client = Awaited<ReturnType<typeof checkedClient>>;
type Health = {
  account: {
    owner: Address;
    version: number;
    executions: number;
    status: number;
    startBlock: bigint;
  };
  hotBufferInRaw: bigint;
  idleShares: bigint;
  claimableOutRaw: bigint;
};
const boundEvent = getAbiItem({ abi: routerAbi, name: "SourcesBound" });
type Sources = NonNullable<Awaited<ReturnType<typeof readBinding>>>;
const bindings = new Map<string, Sources>();

async function readBinding(
  base: Client,
  router: Address,
  id: bigint,
  version: number,
  commitment: Hex,
  start: bigint,
  end: bigint,
) {
  // A binding is write-once per strategy version. Locate its exact block even on a 200-block RPC.
  let lo = start,
    hi = end;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const value = await base.readContract({
      address: router,
      abi: routerAbi,
      functionName: "commitments",
      args: [id, version],
      blockNumber: mid,
    });
    if (value === commitment) hi = mid;
    else lo = mid + 1n;
  }
  const logs = await base.getLogs({
    address: router,
    event: boundEvent,
    args: { id, version },
    fromBlock: lo,
    toBlock: lo,
    strict: true,
  });
  return logs.find((log) => log.args.commitment === commitment)?.args.sources;
}

export async function referencesArmed(
  base: Client,
  lasna: Client,
  router: Address,
  shard: Address,
  id: bigint,
  version: number,
  commitment: Hex,
  start: bigint,
  end: bigint,
  height: bigint,
) {
  const at = { address: shard, abi: sentinelAbi, blockNumber: height } as const;
  const [v, c] = await Promise.all([
    lasna.readContract({ ...at, functionName: "latestVersion", args: [id] }),
    lasna.readContract({
      ...at,
      functionName: "attachedCommitment",
      args: [id],
    }),
  ]);
  if (v !== version || c !== commitment || c === zeroHash) return false;
  return verifyOwnedRefs(
    base,
    lasna,
    router,
    shard,
    id,
    version,
    commitment,
    start,
    end,
    height,
  );
}
export async function verifyOwnedRefs(
  base: Client,
  lasna: Client,
  router: Address,
  shard: Address,
  id: bigint,
  version: number,
  commitment: Hex,
  start: bigint,
  end: bigint,
  height: bigint,
) {
  const at = { address: shard, abi: sentinelAbi, blockNumber: height } as const;
  const key = [router, id, version, commitment].join("/");
  const sources =
    bindings.get(key) ??
    (await readBinding(base, router, id, version, commitment, start, end));
  if (!sources?.length) return null;
  if (!bindings.has(key) && bindings.size >= 100)
    bindings.delete(bindings.keys().next().value!);
  bindings.set(key, sources);
  const counts = await Promise.all(
    sources.map(async (source) => {
      const topic = await lasna.readContract({
        ...at,
        functionName: "topic",
        args: [source],
      });
      return lasna.readContract({
        ...at,
        functionName: "ownedRefs",
        args: [id, source.originChainId, source.sourceContract, topic],
      });
    }),
  );
  return counts.every((count) => count > 0n);
}

export async function discoverStrategies(
  limit = 20,
  connect = checkedClient,
  deployment = DEPLOYED_CONTRACTS,
): Promise<LiveStrategies> {
  const {
    strategyVaultV2: vault,
    sentinelSignalRouter: router,
    lasnaCrossChainGuardian: shard,
  } = deployment;
  if (!deployment.ready || !vault || !router || !shard)
    throw new ServiceError(
      "ERR_SIGNING_LOCKED",
      "No finalized deployment registered",
    );
  const [base, lasna] = await Promise.all([
    connect("baseSepolia"),
    connect("reactiveLasna").catch(() => null),
  ]);
  const [head, lasnaBlock] = await Promise.all([
    base.getBlock({ blockTag: "latest" }),
    lasna?.getBlockNumber().catch(() => null) ?? null,
  ]);
  const opts = {
    address: vault,
    abi: vaultAbi as Abi,
    blockNumber: head.number,
  } as const;
  const total = (await base.readContract({
    ...opts,
    functionName: "nextId",
  })) as bigint;
  const count = Number(total < BigInt(limit) ? total : BigInt(limit));
  const row = async (id: bigint): Promise<LiveStrategy | null> => {
    const args = [id] as const;
    const [h, p] = await Promise.all([
      base.readContract({
        ...opts,
        functionName: "getVaultHealthSnapshot",
        args,
      }) as Promise<Health>,
      base.readContract({
        ...opts,
        functionName: "getStrategyParams",
        args,
      }) as Promise<{ pair: Address; tokenIn: Address; tokenOut: Address }>,
    ]);
    // The vault skips IDs whose execution slot is already full.
    if (h.account.owner === zeroAddress && h.account.status === 0) return null;
    if (
      h.account.owner === zeroAddress ||
      !statuses[h.account.status] ||
      !h.account.status
    )
      throw Error("Invalid vault strategy");
    const version = h.account.version;
    const commitment = await base.readContract({
      address: router,
      abi: routerAbi,
      functionName: "commitments",
      args: [id, version],
      blockNumber: head.number,
    });
    const lasnaArmed =
      h.account.status !== 1 || commitment === zeroHash
        ? false
        : lasna && lasnaBlock !== null
          ? await referencesArmed(
              base,
              lasna,
              router,
              shard,
              id,
              version,
              commitment,
              h.account.startBlock,
              head.number,
              lasnaBlock,
            ).catch(() => null)
          : null;
    return {
      id: String(id),
      owner: getAddress(h.account.owner),
      status: statuses[h.account.status],
      version,
      executions: h.account.executions,
      hotBufferInRaw: String(h.hotBufferInRaw),
      idleShares: String(h.idleShares),
      claimableOutRaw: String(h.claimableOutRaw),
      pair: p.pair,
      tokenIn: p.tokenIn,
      tokenOut: p.tokenOut,
      commitment,
      lasnaArmed,
      observedBlock: String(head.number),
    };
  };
  const strategies: LiveStrategy[] = [];
  for (let offset = 0; offset < count; offset += 4)
    strategies.push(
      ...(
        await Promise.all(
          Array.from({ length: Math.min(4, count - offset) }, (_, i) =>
            row(total - BigInt(offset + i)),
          ),
        )
      ).filter((r): r is LiveStrategy => r !== null),
    );
  return {
    dataSource: "ONCHAIN_LIVE",
    vault,
    router,
    shard,
    observedBlock: String(head.number),
    observedTimestamp: Number(head.timestamp),
    lasnaObservedBlock: lasnaBlock?.toString() ?? null,
    nextId: String(total),
    strategies,
  };
}
