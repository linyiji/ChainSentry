import {
  getAddress,
  isHash,
  parseAbi,
  parseEventLogs,
  zeroAddress,
  zeroHash,
  type Abi,
  type Address,
} from "viem";
import { checkedClient } from "../../../../../lib/strategy-api";
import { DEPLOYED_CONTRACTS as d } from "../../../../../lib/workstation-deployment";
import { routerAbi, sentinelAbi } from "../../../../../lib/sentinel-abi";
import { networks } from "../../../../../lib/network";
import current from "../../../../../frozen/evidence/current.json";
import abi from "../../../../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import {
  StrategyLifecycleStage as Stage,
  type StatusRequest,
} from "../../../../../lib/api-contracts";
import {
  reply,
  failure,
  ServiceError,
} from "../../../../../lib/server/response";
import { verifyOwnedRefs } from "../../../../../lib/server/live-strategies";
import { creditAbi } from "../../../../../core/adapters/rpc";
const poolAbi = parseAbi([
  "function getReserves() view returns(uint112,uint112)",
]);
export const dynamic = "force-dynamic";
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  const owner = new URL(req.url).searchParams.get("owner");
  const { id }: Pick<StatusRequest, "id"> = await context.params,
    bindHash = new URL(req.url).searchParams.get("bindHash");
  if (
    !/^[1-9][0-9]{0,77}$/.test(id) ||
    BigInt(id) >= 2n ** 256n ||
    (bindHash && !isHash(bindHash))
  )
    return failure(
      requestId,
      new ServiceError("ERR_INVALID_INPUT", "Invalid ID or hash"),
    );
  const vault = d.strategyVaultV2 || getAddress(current.vault),
    router = d.sentinelSignalRouter || getAddress(current.router);
  const shard = d.lasnaCrossChainGuardian || getAddress(current.sentinel),
    args = [BigInt(id)] as const;
  try {
    const base = await checkedClient("baseSepolia"),
      blockNumber = await base.getBlockNumber();
    const [health, policy] = await Promise.all(
      ["getVaultHealthSnapshot", "getStrategyParams"].map((functionName) =>
        base.readContract({
          address: vault,
          abi: abi as Abi,
          functionName,
          args,
          blockNumber,
        }),
      ),
    );
    const { account } = health as {
      account: {
        owner: Address;
        version: number;
        status: number;
        startBlock: bigint;
        r0: bigint;
        r1: bigint;
      };
    };
    if (account.owner === zeroAddress)
      return failure(
        requestId,
        new ServiceError("ERR_NOT_FOUND", "Unknown strategy"),
      );
    if (owner && owner.toLowerCase() !== account.owner.toLowerCase())
      return failure(
        requestId,
        new ServiceError("ERR_CONTRACT_MISMATCH", "Strategy owner mismatch"),
      );
    const commitment = await base.readContract({
      address: router,
      abi: routerAbi,
      functionName: "commitments",
      args: [args[0], account.version],
      blockNumber,
    });
    const pools: {
      chainId: number;
      address: Address;
      baseline?: readonly [bigint, bigint];
    }[] = [
      {
        chainId: networks.baseSepolia.chainId,
        address: (policy as { pair: Address }).pair,
        baseline: [account.r0, account.r1],
      },
    ];
    if (bindHash && isHash(bindHash)) {
      const receipt = await base.getTransactionReceipt({ hash: bindHash });
      const event = parseEventLogs({
        abi: routerAbi,
        eventName: "SourcesBound",
        logs: receipt.logs.filter((l) => getAddress(l.address) === router),
      }).find(
        (l) =>
          l.args.id === args[0] &&
          l.args.version === account.version &&
          l.args.commitment === commitment,
      );
      if (!event)
        return failure(
          requestId,
          new ServiceError(
            "ERR_COMMITMENT_MISMATCH",
            "Binding receipt mismatch",
          ),
        );
      for (const s of event.args.sources)
        if ([0, 1, 2].includes(s.sourceKind))
          pools.push({
            chainId: Number(s.originChainId),
            address: s.sourceContract,
            baseline: [s.reference0, s.reference1],
          });
    }
    const reserves = await Promise.all(
      pools.map(async (p) => {
        try {
          const c =
            p.chainId === networks.baseSepolia.chainId
              ? base
              : p.chainId === networks.unichainSepolia.chainId
                ? await checkedClient("unichainSepolia")
                : p.chainId === networks.ethereumSepolia.chainId
                  ? await checkedClient("ethereumSepolia")
                  : undefined;
          if (!c) throw Error();
          const height = c === base ? blockNumber : await c.getBlockNumber();
          const reserves = await c.readContract({
            address: p.address,
            abi: poolAbi,
            functionName: "getReserves",
            blockNumber: height,
          });
          const b = p.baseline;
          return {
            ...p,
            height,
            reserves,
            changeBps:
              b && b[0] && b[1]
                ? reserves.map((v, i) => ((v - b[i]) * 10000n) / b[i])
                : null,
          };
        } catch {
          return { ...p, reserves: null };
        }
      }),
    );
    let lasna = null;
    try {
      const c = await checkedClient("reactiveLasna"),
        height = await c.getBlockNumber(),
        target = {
          address: shard,
          abi: sentinelAbi,
          blockNumber: height,
          args,
        } as const;
      const [version, attached, debt, primaryDebt] = await Promise.all([
        c.readContract({ ...target, functionName: "latestVersion" }),
        c.readContract({ ...target, functionName: "attachedCommitment" }),
        ...[shard, getAddress(current.primaryGuardian)].map((address) =>
          c.readContract({
            address: getAddress(networks.reactiveLasna.systemContract),
            abi: creditAbi,
            functionName: "debt",
            args: [address],
            blockNumber: height,
          }),
        ),
      ]);
      const ownsRefs =
        account.status === 1 &&
        commitment !== zeroHash &&
        account.version === version &&
        attached === commitment
          ? await verifyOwnedRefs(
              base,
              c,
              router,
              shard,
              args[0],
              account.version,
              commitment,
              account.startBlock,
              blockNumber,
              height,
            )
          : false;
      lasna =
        ownsRefs === null
          ? null
          : {
              height,
              version,
              attached,
              matched:
                debt === 0n &&
                primaryDebt === 0n &&
                account.status === 1 &&
                commitment !== zeroHash &&
                account.version === version &&
                ownsRefs,
            };
    } catch {
      /* Base snapshot stays available. */
    }
    return reply(requestId, {
      stage:
        account.status === 3
          ? Stage.PAUSED_RISK
          : account.status !== 1
            ? null
            : lasna?.matched
              ? Stage.CROSS_CHAIN_ARMED
              : commitment === zeroHash
                ? Stage.CREATED_UNBOUND
                : Stage.SOURCES_BOUND_PENDING_LASNA,
      transactions: bindHash ? [bindHash] : [],
      id,
      vault,
      router,
      shard,
      blockNumber,
      health,
      reserves,
      lasna,
      commitment,
    });
  } catch {
    return failure(
      requestId,
      new ServiceError("ERR_RPC_UNAVAILABLE", "Base RPC unavailable"),
    );
  }
}
