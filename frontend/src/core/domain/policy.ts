import {
  encodeAbiParameters,
  keccak256,
  stringToHex,
  isAddress,
  zeroAddress,
  zeroHash,
  type Address,
  type Abi,
  type AbiFunction,
  type AbiParameter,
} from "viem";
import abi from "../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import { parameters, type Form } from "../../lib/ruleSchema";
const tuple = (abi as Abi).find(
  (f): f is AbiFunction =>
    f.type === "function" && f.name === "computePolicyHash",
)!.inputs[0];
function normalize(field: AbiParameter, value: unknown): unknown {
  if (field.type === "tuple" && "components" in field) {
    if (!value || typeof value !== "object")
      throw Error("Missing policy tuple");
    return Object.fromEntries(
      field.components.map((c) => [
        c.name,
        normalize(c, (value as Record<string, unknown>)[c.name!]),
      ]),
    );
  }
  if (field.type === "address" && typeof value === "string" && isAddress(value))
    return value;
  if (
    field.type === "bytes32" &&
    typeof value === "string" &&
    /^0x[0-9a-f]{64}$/i.test(value)
  )
    return value;
  if (field.type === "bool" && typeof value === "boolean") return value;
  if (
    /^uint\d+$/.test(field.type) &&
    (typeof value === "bigint" ||
      (typeof value === "number" && Number.isSafeInteger(value)) ||
      typeof value === "string") &&
    /^\d+$/.test(String(value))
  ) {
    const n = BigInt(value),
      bits = Number(field.type.slice(4));
    if (n < 1n << BigInt(bits)) return bits <= 48 ? Number(n) : n;
  }
  throw Error("Invalid " + field.name + " (" + field.type + ")");
}
export function compileV1(form: Form, maxCronTriggers: bigint) {
  const rules = parameters(form);
  if (BigInt(rules.maxExecutions) > maxCronTriggers)
    throw RangeError("maxExecutions exceeds maxCronTriggers");
  return rules;
}
export function computePolicyHash(
  policy: unknown,
  chainId: number,
  vault: Address,
) {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, tuple],
      [
        keccak256(stringToHex("StrategyGuardian.V2.1")),
        BigInt(chainId),
        vault,
        normalize(tuple, policy),
      ],
    ),
  );
}
type Rules = ReturnType<typeof parameters>;
export interface Policy {
  rules: Rules;
  tokenIn: Address;
  tokenOut: Address;
  rollingWindowBlocks: number;
  maxPoolImpactBps: number;
  effectiveFeeBps: number;
  limitsVersion: number;
  pair: Address;
  adapter: Address;
  yieldAdapter: Address;
  hotBufferSlices: number;
  yieldPerformanceFeeBps: number;
  maxNetSellRaw: bigint;
  maxGasPriceWei: bigint;
  maxCronTriggers: number;
  partnerId: string;
  partnerShareBps: number;
}
export function compileV2(input: unknown, depositRaw: bigint) {
  const p = normalize(tuple, input) as Policy,
    r = p.rules;
  if (
    p.rollingWindowBlocks !== 40 ||
    p.maxPoolImpactBps < 1 ||
    p.maxPoolImpactBps > 100 ||
    p.effectiveFeeBps !== 10 ||
    p.limitsVersion !== 1 ||
    depositRaw < 1000n ||
    r.amountPerExecution < 1000n ||
    r.maxTotalSpend < r.amountPerExecution ||
    !r.maxExecutions ||
    !r.maxReserveDropBps ||
    r.maxReserveDropBps > 10000 ||
    r.slippageBps > 1000 ||
    !r.maxConsecutiveFailures ||
    !r.maxReferenceAge ||
    r.maxReferenceAge > 2592000 ||
    !r.maxMonitoredEvents ||
    !p.maxCronTriggers ||
    p.maxCronTriggers > 10000 ||
    p.yieldPerformanceFeeBps > 1500 ||
    p.partnerShareBps > 10000 ||
    (p.partnerId === zeroHash && p.partnerShareBps !== 0) ||
    [p.tokenIn, p.tokenOut, p.adapter, p.pair].includes(zeroAddress) ||
    p.tokenIn.toLowerCase() === p.tokenOut.toLowerCase()
  )
    throw RangeError("Policy outside V2.1 limits");
  return p;
}

// Free text is an optional description of the structured action, never executable instructions.
export function assertStructuredIntent(intent?: string) {
  if (intent === undefined) return;
  if (
    !/^(?:ACCUMULATE|DISTRIBUTE|DCA|定投|定期买入|scheduled purchase|liquidity-aware DCA|池深守护定投)$/iu.test(
      intent.trim(),
    )
  )
    throw Error(
      "UNSUPPORTED_INTENT: use a structured DCA policy; off-chain triggers and automatic selling are unsupported",
    );
}

export type Direction = "ACCUMULATE" | "DISTRIBUTE";
export interface PairRoute {
  pair: Address;
  token0: Address;
  token1: Address;
  riskAsset: Address;
  yieldAsset?: Address;
}
// Both directions follow the frozen adapter's token0 -> token1 orientation.
export function directionalPolicy(
  policy: Policy,
  direction: Direction,
  route: PairRoute,
) {
  const eq = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();
  if (
    !eq(
      route.riskAsset,
      direction === "ACCUMULATE" ? policy.tokenOut : policy.tokenIn,
    )
  )
    throw Error("PAIR_DIRECTION_MISMATCH: check the designated risk asset");
  if (
    !eq(route.pair, policy.pair) ||
    !eq(route.token0, policy.tokenIn) ||
    !eq(route.token1, policy.tokenOut)
  )
    throw Error(
      "PAIR_DIRECTION_MISMATCH: choose a pool whose token0 is the funding asset",
    );
  if (
    direction === "DISTRIBUTE" &&
    (!route.yieldAsset || !eq(route.yieldAsset, policy.tokenIn))
  )
    return {
      ...policy,
      yieldAdapter: zeroAddress,
      hotBufferSlices: 0,
      yieldPerformanceFeeBps: 0,
    };
  return policy;
}
