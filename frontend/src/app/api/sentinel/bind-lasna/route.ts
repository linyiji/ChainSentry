import {
  getAddress,
  isHash,
  parseAbiItem,
  parseEventLogs,
  type Abi,
  type Hex,
} from "viem";
import vaultAbi from "../../../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import { DEPLOYED_CONTRACTS as d } from "../../../../lib/workstation-deployment";
import { checkedClient } from "../../../../lib/strategy-api";
import { operator } from "../../../../lib/testnet-operator";
import { routerAbi, sentinelAbi } from "../../../../lib/sentinel-abi";
import { creditAbi } from "../../../../core/adapters/rpc";
import { networks } from "../../../../lib/network";

import {
  type BindRequest,
  type BindResult,
  StrategyLifecycleStage as Stage,
} from "../../../../lib/api-contracts";
import {
  coordinationStore,
  clientIp,
  limit,
  withLock,
} from "../../../../lib/server/coordination-store";
import { audited, ServiceError, reply } from "../../../../lib/server/response";
import {
  enforceSigning,
  minimum,
  reserveMinimum,
} from "../../../../lib/server/signing-health";
import { submitBinding } from "../../../../lib/server/submit-binding";
export async function POST(request: Request) {
  return audited("/api/sentinel/bind-lasna", async (requestId, audit) => {
    const store = coordinationStore();
    await limit(store, "bind:ip:" + clientIp(request), 40, 60);
    let body: BindRequest;
    try {
      body = await request.json();
      body.owner = getAddress(body.owner);
      if (
        typeof body.strategyId !== "string" ||
        !/^\d{1,78}$/.test(body.strategyId) ||
        BigInt(body.strategyId) <= 0n ||
        BigInt(body.strategyId) >= 2n ** 256n ||
        !isHash(body.createTxHash) ||
        !isHash(body.bindSourcesTxHash) ||
        !isHash(body.policyCommitment) ||
        !Number.isInteger(body.policyVersion) ||
        body.policyVersion < 1 ||
        body.policyVersion > 0xffffffff
      )
        throw Error();
    } catch {
      throw new ServiceError(
        "ERR_INVALID_INPUT",
        "Invalid strategy or receipts",
      );
    }
    const { createTxHash: createHash, bindSourcesTxHash: bindHash } = body,
      id = BigInt(body.strategyId);
    audit.strategyId = String(id);
    audit.policyVersion = body.policyVersion;
    audit.baseTxHash = bindHash;
    await limit(store, "bind:strategy:" + body.owner + ":" + id, 20, 60);
    const vault = d.strategyVaultV2,
      router = d.sentinelSignalRouter,
      shard = d.lasnaCrossChainGuardian;
    if (!d.ready || !vault || !router || !shard || !d.primaryGuardian)
      throw new ServiceError("ERR_SIGNING_LOCKED", "Public release locked");
    const base = await checkedClient("baseSepolia");
    const [created, bound, final, head] = await Promise.all([
      base.getTransactionReceipt({ hash: createHash }).catch(() => null),
      base.getTransactionReceipt({ hash: bindHash }).catch(() => null),
      base.getBlock({ blockTag: "finalized" }),
      base.getBlockNumber(),
    ]);
    const last =
      created && bound
        ? created.blockNumber > bound.blockNumber
          ? created.blockNumber
          : bound.blockNumber
        : head;
    const confirmations = Number(head - last + 1n);
    if (
      !bound ||
      !created ||
      last > final.number ||
      BigInt(confirmations) < minimum("MIN_BASE_CONFIRMATIONS", 2n)
    )
      throw new ServiceError(
        "ERR_RECEIPT_NOT_FINALIZED",
        "Awaiting Base finality",
        3,
      );
    if (
      created.status !== "success" ||
      bound.status !== "success" ||
      created.to?.toLowerCase() !== vault.toLowerCase() ||
      bound.to?.toLowerCase() !== router.toLowerCase() ||
      getAddress(created.from) !== body.owner ||
      getAddress(bound.from) !== body.owner
    )
      throw new ServiceError(
        "ERR_CONTRACT_MISMATCH",
        "Receipt contract or sender mismatch",
      );
    const event = parseEventLogs({
      abi: vaultAbi as Abi,
      eventName: "StrategyCreated",
      logs: created.logs.filter((l) => getAddress(l.address) === vault),
    })
      .map(
        (l) =>
          l.args as unknown as { id: bigint; owner: string; policyHash: Hex },
      )
      .find((e) => e.id === id);
    const binding = parseEventLogs({
      abi: routerAbi,
      eventName: "SourcesBound",
      logs: bound.logs.filter((l) => getAddress(l.address) === router),
    }).find((l) => l.args.id === id)?.args;

    if (
      !event ||
      !binding ||
      event.policyHash !== binding.core ||
      binding.core !== body.policyCommitment ||
      binding.version !== body.policyVersion ||
      getAddress(event.owner) !== body.owner
    )
      throw new ServiceError(
        "ERR_COMMITMENT_MISMATCH",
        "Policy, version or owner mismatch",
      );
    const signer = await operator("reactiveLasna").catch(() => {
      throw new ServiceError(
        "ERR_OPERATOR_MISMATCH",
        "Lasna signer unavailable",
      );
    });
    const { c, account } = signer;
    audit.operator = account.address;
    const key = [
      "cs:v22:bind:idemp",
      networks.reactiveLasna.chainId,
      vault,
      id,
      binding.version,
    ].join(":");
    return withLock(store, key + ":lock", 90000, async (lease) => {
      const target = { address: shard, abi: sentinelAbi } as const;
      const [
        owner,
        delegate,
        linkedVault,
        linkedRouter,
        canonical,
        active,
        currentVersion,
        commitment,
      ] = await Promise.all([
        c.readContract({ ...target, functionName: "owner" }),
        c.readContract({ ...target, functionName: "attachOperator" }),
        c.readContract({ ...target, functionName: "vault" }),
        c.readContract({ ...target, functionName: "router" }),
        base.readContract({
          address: router,
          abi: routerAbi,
          functionName: "commitments",
          args: [id, binding.version],
        }),
        base.readContract({
          address: vault,
          abi: vaultAbi as Abi,
          functionName: "getVaultHealthSnapshot",
          args: [id],
        }),
        c.readContract({
          ...target,
          functionName: "latestVersion",
          args: [id],
        }),
        c.readContract({
          ...target,
          functionName: "attachedCommitment",
          args: [id],
        }),
      ]);
      const health = (
        active as {
          account: { owner: string; version: number; status: number };
        }
      ).account;
      if (
        health.status !== 1 ||
        health.version !== binding.version ||
        getAddress(health.owner) !== getAddress(event.owner) ||
        canonical !== binding.commitment ||
        getAddress(linkedVault) !== vault ||
        getAddress(linkedRouter) !== router
      )
        throw new ServiceError(
          "ERR_COMMITMENT_MISMATCH",
          "Active deployment or strategy differs from the Base receipt",
        );

      if (
        owner === account.address ||
        delegate !== account.address ||
        account.address.toLowerCase() !==
          process.env.LASNA_ATTACH_OPERATOR_ADDRESS?.toLowerCase()
      )
        throw new ServiceError(
          "ERR_OPERATOR_MISMATCH",
          "Unexpected Lasna operator",
        );
      for (const payer of [shard, d.primaryGuardian!]) {
        const target = { address: payer, abi: sentinelAbi } as const;
        const credit = {
          address: getAddress(networks.reactiveLasna.systemContract),
          abi: creditAbi,
          args: [payer],
        } as const;
        const [delegate, gas, debt, reserve] = await Promise.all([
          c
            .readContract({ ...target, functionName: "attachOperator" })
            .catch(() => null),
          c.readContract({ ...target, functionName: "callbackGas" }),
          c.readContract({ ...credit, functionName: "debt" }),
          c.readContract({ ...credit, functionName: "reserves" }),
        ]);
        if (delegate !== account.address)
          throw new ServiceError(
            "ERR_OPERATOR_MISMATCH",
            "Attach operator mismatch",
          );
        const primary = payer !== shard;
        if (
          gas <
          minimum(
            primary
              ? "EXPECTED_PRIMARY_CALLBACK_GAS"
              : "EXPECTED_SENTINEL_CALLBACK_GAS",
            BigInt(
              primary
                ? networks.baseSepolia.primaryGuardianCallbackGasLimit
                : networks.baseSepolia.defaultCallbackGasLimit,
            ),
          )
        )
          throw new ServiceError(
            primary ? "ERR_PRIMARY_ALLOWANCE_TOO_LOW" : "ERR_SIGNING_LOCKED",
            "Callback allowance too low",
          );
        if (debt !== 0n || reserve < reserveMinimum())
          throw new ServiceError(
            "ERR_RSC_DEBT_UNPAID",
            "Reactive funding insufficient",
          );
      }
      const already =
        currentVersion === binding.version && commitment === canonical;
      if (currentVersion >= binding.version && !already)
        throw new ServiceError(
          "ERR_COMMITMENT_MISMATCH",
          "Conflicting Lasna commitment",
        );
      const existing = await store.getIdempotency(key);
      let hash = existing?.hash,
        nonce = existing?.nonce;
      function result(status: BindResult["bindingStatus"]) {
        const pending = status === "IN_PROGRESS";
        audit.status = status;
        audit.lasnaTxHash = hash;
        return reply<BindResult>(
          requestId,
          {
            stage: pending
              ? Stage.SOURCES_BOUND_PENDING_LASNA
              : Stage.CROSS_CHAIN_ARMED,
            bindingStatus: status,
            idempotentHit: already || !!existing,
            strategyId: String(id),
            policyVersion: body.policyVersion,
            baseVerification: {
              vaultAddress: vault!,
              confirmations,
              verifiedPolicyCommitment: body.policyCommitment,
            },
            lasnaExecution: {
              operator: account.address,
              sentinelTxHash: hash ?? null,
              primaryTxHash: null,
              reactscanUrls: hash
                ? [networks.reactiveLasna.explorerTxUrl + hash]
                : [],
            },
          },
          pending ? 202 : 200,
        );
      }
      if (!already) {
        await enforceSigning();
        const submission = await submitBinding(
          store,
          key,
          lease,
          signer,
          shard,
          [id, binding.version, binding.core, binding.sources],
          audit,
        );
        hash = submission.record.hash;
        nonce = submission.record.nonce;
        if (submission.pending) return result("IN_PROGRESS");
      }
      if (
        (await c.readContract({
          ...target,
          functionName: "latestVersion",
          args: [id],
        })) !== binding.version ||
        (await c.readContract({
          ...target,
          functionName: "attachedCommitment",
          args: [id],
        })) !== canonical
      )
        throw new ServiceError(
          "ERR_COMMITMENT_MISMATCH",
          "Lasna postcondition mismatch",
        );
      for (const s of binding.sources) {
        const topic = await c.readContract({
          ...target,
          functionName: "topic",
          args: [s],
        });
        if (
          !(await c.readContract({
            ...target,
            functionName: "ownedRefs",
            args: [id, s.originChainId, s.sourceContract, topic],
          }))
        )
          throw new ServiceError(
            "ERR_RPC_UNAVAILABLE",
            "Subscription not confirmed",
          );
      }
      if (already && hash && existing?.state !== "CONFIRMED") {
        const receipt = await c
          .getTransactionReceipt({ hash })
          .catch(() => null);
        const attached =
          receipt?.status === "success" &&
          parseEventLogs({
            abi: sentinelAbi,
            eventName: "Attached",
            logs: receipt.logs.filter((l) => getAddress(l.address) === shard),
          }).some(
            (l) =>
              l.args.id === id &&
              l.args.version === binding.version &&
              l.args.commitment === canonical,
          );
        if (!attached) {
          hash = undefined;
          nonce = undefined;
        }
      }
      if (!hash) {
        const start = process.env.LASNA_SENTINEL_DEPLOYMENT_BLOCK;
        if (!start || !/^[0-9]+$/.test(start))
          throw new ServiceError(
            "ERR_RPC_UNAVAILABLE",
            "Missing deployment block for receipt recovery",
          );
        const logs = await c.getLogs({
          address: shard,
          fromBlock: BigInt(start),
          toBlock: "latest",
          event: parseAbiItem(
            "event Attached(uint256 indexed id,uint32 indexed version,bytes32 commitment)",
          ),
          args: { id, version: binding.version },
        });
        hash = logs.find(
          (log) => log.args.commitment === canonical,
        )?.transactionHash;
        if (!hash) throw Error();
        nonce = (await c.getTransaction({ hash })).nonce;
      }

      await store.setIdempotency(
        key,
        { state: "CONFIRMED", hash, nonce: nonce! },
        lease,
      );
      return result(already ? "ALREADY_ARMED" : "CONFIRMED");
    });
  });
}
