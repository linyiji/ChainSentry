import { getAddress, isAddress, zeroAddress } from "viem";
import { compileV2, computePolicyHash } from "../core/domain/policy";
import { client } from "../core/adapters/rpc";
import { networks } from "./network";

export const endpoints = {
  ethereumSepolia: "https://ethereum-sepolia-rpc.publicnode.com",
  baseSepolia: "https://sepolia.base.org",
  unichainSepolia: "https://unichain-sepolia-rpc.publicnode.com",
  reactiveLasna: "https://lasna-rpc.rnk.dev",
};
export async function checkedClient(name: keyof typeof endpoints) {
  const chain = networks[name];
  const rpc = client(
    (name === "reactiveLasna" && process.env.REACTIVE_LASNA_RPC_URL) ||
      process.env[chain.rpcEnv] ||
      endpoints[name],
  );
  if ((await rpc.getChainId()) !== chain.chainId)
    throw Error("RPC chain mismatch");
  return rpc;
}
export function json(data: unknown, status = 200) {
  return new Response(
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    },
  );
}
export function compileDraft(input: {
  policy: unknown;
  depositRaw: string;
  vault: string;
  chainId: number;
}) {
  if (
    !isAddress(input.vault) ||
    input.vault === zeroAddress ||
    !Number.isSafeInteger(input.chainId) ||
    input.chainId <= 0 ||
    typeof input.depositRaw !== "string" ||
    !/^[1-9][0-9]{0,77}$/.test(input.depositRaw)
  )
    throw Error("Invalid compilation domain or deposit");
  const deposit = BigInt(input.depositRaw);
  const policy = compileV2(input.policy, deposit);
  const vault = getAddress(input.vault);
  return {
    policy,
    depositRaw: input.depositRaw,
    vault,
    chainId: input.chainId,
    policyHash: computePolicyHash(policy, input.chainId, vault),
  };
}
