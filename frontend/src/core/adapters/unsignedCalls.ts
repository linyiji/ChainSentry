import {
  encodeFunctionData,
  erc20Abi,
  parseAbi,
  isAddress,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import v1 from "../../lib/abis/StrategyVault";
import v2 from "../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import { networks, vault, guardian } from "../../lib/network";
export type Version = "V1" | "V2.1";
export type Action =
  | "approve"
  | "createAndActivateStrategy"
  | "createStrategy"
  | "topUpStrategy"
  | "pauseStrategy"
  | "resumeStrategy"
  | "cancelStrategy"
  | "withdrawFunds"
  | "claimRawYieldShares";
export function unsignedCall(
  version: Version,
  to: Address,
  action: Action,
  args: readonly unknown[],
  value = 0n,
) {
  const shared = [
    "approve",
    "pauseStrategy",
    "resumeStrategy",
    "cancelStrategy",
    "withdrawFunds",
  ];
  const allowed =
    version === "V1"
      ? [...shared, "createAndActivateStrategy"]
      : version === "V2.1"
        ? [...shared, "createStrategy", "topUpStrategy", "claimRawYieldShares"]
        : [];
  if (!allowed.includes(action))
    throw Error("Unsupported action for " + version);
  if (
    !isAddress(to) ||
    to === zeroAddress ||
    value < 0n ||
    (value !== 0n && action !== "createStrategy")
  )
    throw Error("Invalid destination or value");
  const abi: Abi =
    action === "approve" ? erc20Abi : version === "V1" ? v1 : (v2 as Abi);
  if (!abi.some((f) => f.type === "function" && f.name === action))
    throw Error("Unsupported action for " + version);
  return {
    chainId: networks.baseSepolia.chainId,
    to,
    value,
    data: encodeFunctionData({ abi, functionName: action, args }) as Hex,
    description: version + " " + action,
  };
}

export function prepareFuelDeposit(
  version: Version,
  side: "base" | "lasna",
  value: bigint,
  deployment?: { registry: Address; guardian: Address },
) {
  const net = side === "base" ? networks.baseSepolia : networks.reactiveLasna;
  const to = (
    side === "base"
      ? networks.baseSepolia.callbackProxy
      : networks.reactiveLasna.systemContract
  ) as Address;
  const payer =
    version === "V1"
      ? side === "base"
        ? vault
        : guardian
      : side === "base"
        ? deployment?.registry
        : deployment?.guardian;
  if (!payer || !isAddress(payer) || payer === zeroAddress || value <= 0n)
    throw Error("Missing payer deployment or positive deposit");
  return {
    chainId: net.chainId,
    to,
    value,
    data: encodeFunctionData({
      abi: parseAbi(["function depositTo(address payer) payable"]),
      functionName: "depositTo",
      args: [payer],
    }),
    description: version + " depositTo(" + payer + ")",
    warnings: [
      "Verify payer and re-read debt and reserves after confirmation.",
    ],
  };
}
