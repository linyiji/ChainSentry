import { erc20Abi, getAddress, parseAbi } from "viem";
import { checkedClient, compileDraft } from "../../../../lib/strategy-api";
import { DEPLOYED_CONTRACTS as deployment } from "../../../../lib/workstation-deployment";
import { networks } from "../../../../lib/network";
import { unsignedCall } from "../../../../core/adapters/unsignedCalls";

import type {
  PrepareRequest,
  PrepareResult,
} from "../../../../lib/api-contracts";
import { reply, failure, ServiceError } from "../../../../lib/server/response";
import { enforceSigning } from "../../../../lib/server/signing-health";
const abi = parseAbi([
  "function smallThreshold() view returns(uint256)",
  "function activationFeeWei() view returns(uint256)",
  "function dexFor(address) view returns(address)",
  "function registry() view returns(address)",
]);
export async function POST(request: Request) {
  const id = crypto.randomUUID();
  try {
    await enforceSigning();
  } catch (e) {
    return failure(id, e);
  }
  const vault = deployment.strategyVaultV2;
  if (!vault || !deployment.ready)
    return failure(
      id,
      new ServiceError("ERR_SIGNING_LOCKED", "Public signing locked"),
    );
  let account, draft;
  try {
    const body: PrepareRequest = await request.json();
    account = getAddress(body.owner);
    draft = compileDraft({
      policy: body.normalizedPolicy,
      depositRaw:
        body.depositRaw ?? String(body.normalizedPolicy.rules.maxTotalSpend),
      chainId: networks.baseSepolia.chainId,
      vault,
    });
    if (body.policyCommitment !== draft.policyHash)
      throw new ServiceError(
        "ERR_COMMITMENT_MISMATCH",
        "Preview fingerprint mismatch",
      );
  } catch (e) {
    return failure(
      id,
      e instanceof ServiceError
        ? e
        : new ServiceError("ERR_INVALID_INPUT", "Invalid policy or owner"),
    );
  }
  try {
    const c = await checkedClient("baseSepolia");
    const blockNumber = await c.getBlockNumber();
    const { policy } = draft;
    const amount = BigInt(draft.depositRaw);
    const token = {
      address: policy.tokenIn,
      abi: erc20Abi,
      blockNumber,
    } as const;
    const config = { address: vault, abi, blockNumber } as const;
    const pairAbi = parseAbi([
      "function token0() view returns(address)",
      "function token1() view returns(address)",
    ]);
    const [balance, allowance, minimum, fee, dex, router, input, output] =
      await Promise.all([
        c.readContract({
          ...token,
          functionName: "balanceOf",
          args: [account],
        }),
        c.readContract({
          ...token,
          functionName: "allowance",
          args: [account, vault],
        }),
        c.readContract({ ...config, functionName: "smallThreshold" }),
        c.readContract({ ...config, functionName: "activationFeeWei" }),
        c.readContract({
          ...config,
          functionName: "dexFor",
          args: [policy.pair],
        }),
        c.readContract({ ...config, functionName: "registry" }),
        c.readContract({
          address: policy.pair,
          abi: pairAbi,
          functionName: "token0",
          blockNumber,
        }),
        c.readContract({
          address: policy.pair,
          abi: pairAbi,
          functionName: "token1",
          blockNumber,
        }),
      ]);
    if (
      getAddress(dex) !== getAddress(policy.adapter) ||
      getAddress(router) !== deployment.sentinelSignalRouter ||
      getAddress(input) !== getAddress(policy.tokenIn) ||
      getAddress(output) !== getAddress(policy.tokenOut) ||
      balance < amount
    )
      return failure(
        id,
        new ServiceError(
          "ERR_CONTRACT_MISMATCH",
          "Invalid route or insufficient funds",
        ),
      );
    const create = unsignedCall(
      "V2.1",
      vault,
      "createStrategy",
      [policy, amount],
      amount < minimum ? fee : 0n,
    );
    const approve =
      allowance < amount
        ? unsignedCall("V2.1", policy.tokenIn, "approve", [vault, amount])
        : null;
    const transaction = approve ?? create;
    const gas = await c.estimateGas({
      account,
      to: transaction.to,
      value: transaction.value,
      data: transaction.data,
    });
    const wire = (tx: typeof create) => ({ ...tx, value: String(tx.value) });
    return reply<PrepareResult>(id, {
      tokenBalanceUnits: String(balance),
      currentAllowanceUnits: String(allowance),
      needsApproval: !!approve,
      approveTx: approve ? wire(approve) : null,
      createStrategyTx: wire(create),
      bindSourcesTxTemplate: {
        to: deployment.sentinelSignalRouter!,
        functionName: "bindSources",
      },
      transaction: wire(transaction),
      estimatedGas: String(gas),
      blockNumber: String(blockNumber),
      policyCommitment: draft.policyHash,
    });
  } catch {
    return failure(
      id,
      new ServiceError(
        "ERR_RPC_UNAVAILABLE",
        "RPC read or gas estimation failed",
      ),
    );
  }
}
