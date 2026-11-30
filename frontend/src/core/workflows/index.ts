import { computeCrossChainBundleHash, normalizeWatchedSources, type WatchedSourceSpec } from "../domain/sentinel";
import { keccak256, type Address } from "viem";
import { compileV1, compileV2, computePolicyHash } from "../domain/policy";
import {
  evaluateFuelRunway,
  executionEconomics,
  yieldBreakEven,
  type CostInputs,
  type YieldInputs,
} from "../domain/economics";
import { unsignedCall } from "../adapters/unsignedCalls";
import type { Form } from "../../lib/ruleSchema";
import { networks } from "../../lib/network";
import {
  evaluateAutoReanchor,
  type ReanchorMarket,
  dualChainState,
  type BaseTrack,
  type MonitorTrack,
} from "../domain/dualChainState";
export { scanPool } from "../domain/poolMath";
import { morningBrief } from "../domain/ledger";
import {
  buildLedger,
  windowStatement,
  type Statement,
} from "../domain/statement";
import { archiveInput } from "../adapters/run003Reader";
import type { EventRow } from "../../lib/archive";
export { observeV2 } from "./observeV2";
export function settleAndReport(
  input:
    | Statement
    | { archivePath: "A" | "B" }
    | { id: string; records: EventRow[]; fromBlock: string; toBlock: string },
) {
  const statement =
    "archivePath" in input
      ? buildLedger(input.archivePath === "B", archiveInput)
      : "records" in input
        ? windowStatement(input.id, input.records, {
            fromBlock: input.fromBlock,
            toBlock: input.toBlock,
          })
        : input;
  const book: Statement = statement;
  return {
    statement: book,
    brief: {
      ...morningBrief(
        book.id,
        book.observations,
        book.protected,
        book.live ? null : book.sell ? "B" : "A",
      ),
      dataSource: book.dataSource,
      fills: book.rows.filter((r) => r.tag === "EXECUTED").length,
      protocolFeesRaw: book.rows
        .reduce((total, r) => total + r.fee, 0n)
        .toString(),
      observedIdleCycles: book.idle,
      averageEntry: book.avg,
    },
  };
}
export function observeStrategy(
  base: BaseTrack | null,
  lasna: MonitorTrack | null,
) {
  return dualChainState(base, lasna);
}
export async function observeChains(
  base: () => Promise<BaseTrack | null>,
  lasna: () => Promise<MonitorTrack | null>,
) {
  const [b, l] = await Promise.all([
    base().catch(() => null),
    lasna().catch(() => null),
  ]);
  return { base: b, lasna: l, ...observeStrategy(b, l) };
}
type Draft =
  | { version: "V1"; form: Form; maxCronTriggers: bigint }
  | {
      version: "V2.1";
      policy: unknown;
      chainId?: number;
      watchedSources?: WatchedSourceSpec[];
      depositRaw: bigint;
      activationFeeWei: bigint;
      cost?: CostInputs;
      yield?: YieldInputs;
    };
export function compilePolicyAndPrepare(draft: Draft, vault: Address) {
  if (draft.version === "V1") {
    const rules = compileV1(draft.form, draft.maxCronTriggers);
    const transaction = unsignedCall("V1", vault, "createAndActivateStrategy", [
      rules,
    ]);
    return { rules, hash: keccak256(transaction.data), transaction };
  }
  const policy = compileV2(draft.policy, draft.depositRaw);
  const cost =
    draft.cost &&
    executionEconomics({
      ...draft.cost,
      grossRaw: policy.rules.amountPerExecution,
      maxGasPriceWei: policy.maxGasPriceWei,
      feeBps: BigInt(policy.effectiveFeeBps),
      partnerShareBps: BigInt(policy.partnerShareBps),
    });
  const forecast =
    draft.yield &&
    yieldBreakEven({
      ...draft.yield,
      hotBufferSlices: policy.hotBufferSlices,
      orderRaw: policy.rules.amountPerExecution,
      performanceFeeBps: BigInt(policy.yieldPerformanceFeeBps),
    });
  const hash = computePolicyHash(policy, draft.chainId ?? networks.baseSepolia.chainId, vault);
  return {
    policy,
    hash,
    watchedSources: normalizeWatchedSources(draft.watchedSources ?? []),
    crossChainBundleHash: computeCrossChainBundleHash(hash, draft.watchedSources ?? []),
    cost,
    forecast,
    transaction:
      cost && (!cost.gasAllowed || !cost.costAllowed)
        ? null
        : unsignedCall(
            "V2.1",
            vault,
            "createStrategy",
            [policy, draft.depositRaw],
            draft.activationFeeWei,
          ),
  };
}
export function canClaim(
  s: {
    owner: string;
    status: number;
    remainingTokenIn: string;
    claimableTokenOut: string;
  } | null,
  owner?: string,
) {
  return (
    !!s &&
    !!owner &&
    s.owner.toLowerCase() === owner.toLowerCase() &&
    [5, 6].includes(s.status) &&
    (BigInt(s.remainingTokenIn) > 0n || BigInt(s.claimableTokenOut) > 0n)
  );
}
export function checkpointKey(
  owner: string,
  vault: string,
  idOrPolicy: string,
) {
  return ["guardian", networks.baseSepolia.chainId, vault, owner, idOrPolicy]
    .join(":")
    .toLowerCase();
}

export function reanchorProposal(
  id: bigint,
  vault: Address,
  status: number,
  market: ReanchorMarket,
) {
  const evaluation = evaluateAutoReanchor(status, market);
  return {
    ...evaluation,
    proposal: evaluation.autoReanchorReady
      ? unsignedCall("V2.1", vault, "resumeStrategy", [id])
      : null,
  };
}
type ObservedFuel = {
  known: boolean;
  nativeBalance?: string | bigint | null;
  reserves: string | bigint | null;
  debt: string | bigint | null;
};
export function fuelRunways(
  tanks: { base: ObservedFuel; lasna: ObservedFuel },
  rates?: { base: bigint; lasna: bigint },
) {
  const read = (side: "base" | "lasna") => {
    const tank = tanks[side];
    const raw = (v: string | bigint | null | undefined) =>
      v == null ? null : BigInt(v);
    return evaluateFuelRunway(
      {
        known: tank.known,
        nativeBalance: raw(tank.nativeBalance),
        reserves: raw(tank.reserves),
        debt: raw(tank.debt),
      },
      rates?.[side] ?? null,
    );
  };
  const base = read("base"),
    lasna = read("lasna");
  const cycles =
    base.cycles === 0n || lasna.cycles === 0n
      ? 0n
      : base.cycles === null || lasna.cycles === null
        ? null
        : base.cycles < lasna.cycles
          ? base.cycles
          : lasna.cycles;
  return { dataSource: "ESTIMATED", base, lasna, cycles };
}
