import {
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseAbiParameters,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";

import { networks } from "../../lib/network";

export interface WatchedSourceSpec {
  originChainId: bigint;
  sourceContract: Address;
  sourceKind: number;
  guardAction: number;
  threshold: bigint;
  reference0: bigint;
  reference1: bigint;
  vesting: boolean;
  startAfterBlock: bigint;
}

type BundleSource = Pick<
  WatchedSourceSpec,
  | "originChainId"
  | "sourceContract"
  | "sourceKind"
  | "threshold"
  | "guardAction"
>;
function compareSources(a: BundleSource, b: BundleSource) {
  if (a.originChainId !== b.originChainId)
    return a.originChainId < b.originChainId ? -1 : 1;
  return (
    a.sourceContract
      .toLowerCase()
      .localeCompare(b.sourceContract.toLowerCase()) ||
    a.sourceKind - b.sourceKind
  );
}

export function normalizeWatchedSources(input: readonly WatchedSourceSpec[]) {
  if (input.length > 4)
    throw Error("At most four watched sources per strategy");
  const seen = new Set<string>();
  return input
    .map((s) => {
      const sourceContract = getAddress(s.sourceContract.toLowerCase());
      const anchored = s.sourceKind === 0 || s.sourceKind === 2;
      if (
        s.originChainId >= 2n ** 256n ||
        s.threshold >= 2n ** 256n ||
        s.reference0 >= 2n ** 112n ||
        s.reference1 >= 2n ** 112n ||
        s.startAfterBlock < 0n ||
        s.startAfterBlock >= 2n ** 64n ||
        sourceContract === zeroAddress ||
        s.originChainId <= 0n ||
        s.threshold <= 0n ||
        !Number.isInteger(s.sourceKind) ||
        s.sourceKind < 0 ||
        s.sourceKind > 4 ||
        !Number.isInteger(s.guardAction) ||
        s.guardAction < 1 ||
        s.guardAction > 3 ||
        (s.vesting && s.sourceKind !== 3) ||
        (anchored
          ? s.reference0 <= 0n || s.reference1 <= 0n
          : s.reference0 !== 0n || s.reference1 !== 0n) ||
        ((s.sourceKind === 0 || s.sourceKind === 4) && s.threshold > 10000n)
      )
        throw Error("Invalid watched source");
      const key = [s.originChainId, sourceContract, s.sourceKind].join(":");
      if (seen.has(key)) throw Error("Duplicate watched source");
      seen.add(key);
      return { ...s, sourceContract };
    })
    .sort(compareSources);
}

export function computeCrossChainBundleHash(
  core: Hex,
  input: readonly BundleSource[],
) {
  const external = input
    .filter((s) => s.originChainId !== BigInt(networks.baseSepolia.chainId))
    .sort(compareSources);
  if (!external.length) return core;
  const hashes = external.map((s) =>
    keccak256(
      encodeAbiParameters(
        parseAbiParameters("uint256,address,uint8,uint256,uint8"),
        [
          s.originChainId,
          getAddress(s.sourceContract.toLowerCase()),
          s.sourceKind,
          s.threshold,
          s.guardAction,
        ],
      ),
    ),
  );
  const sourcesHash = keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32[]"), [hashes]),
  );
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32,bytes32"), [
      core,
      sourcesHash,
    ]),
  );
}
