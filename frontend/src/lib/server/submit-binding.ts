import { encodeFunctionData, type Address, type Hex } from "viem";
import { sentinelAbi } from "../sentinel-abi";
import { signAndSubmit, type OnlineSigner } from "./sign-transaction";
import type { WatchedSourceSpec } from "../../core/domain/sentinel";
import {
  withLock,
  type BackendCoordinationStore,
  type Lease,
  type BindingRecord,
} from "./coordination-store";
import { ServiceError, type AuditFields } from "./response";

export async function submitBinding(
  store: BackendCoordinationStore,
  key: string,
  guard: Lease,
  signer: OnlineSigner,
  shard: Address,
  args: readonly [bigint, number, Hex, readonly WatchedSourceSpec[]],
  audit: AuditFields,
) {
  const { account, c } = signer,
    signerKey = "cs:v22:lock:signer:lasna:" + account.address;
  let record = await store.getIdempotency(key);
  if (!record || record.state === "FAILED") {
    record = await withLock(store, signerKey, 30000, async (signerLease) => {
      const existing = await store.getIdempotency(key);
      if (existing && existing.state !== "FAILED") return existing;
      const data = encodeFunctionData({
        abi: sentinelAbi,
        functionName: "attach",
        args,
      });
      return signAndSubmit(
        store,
        signerLease,
        key,
        signer,
        shard,
        data,
        (pending) => {
          audit.nonce = pending.nonce;
          audit.lasnaTxHash = pending.hash;
        },
      );
    });
  } else if (record.state === "IN_PROGRESS" && record.raw) {
    const visible = await c
      .getTransaction({ hash: record.hash })
      .catch(() => null);
    if (!visible)
      await c
        .sendRawTransaction({ serializedTransaction: record.raw })
        .catch(() => undefined);
  }
  audit.lasnaTxHash = record.hash;
  audit.nonce = record.nonce;
  const receipt = await c
    .waitForTransactionReceipt({ hash: record.hash, timeout: 20000 })
    .catch(() => null);
  if (!receipt) return { pending: true, record };
  if (receipt.status !== "success") {
    await store.setIdempotency(
      key,
      { state: "FAILED", hash: record.hash, nonce: record.nonce },
      guard,
    );
    throw new ServiceError("ERR_TRANSACTION_REVERTED", "Lasna attach reverted");
  }
  return { pending: false, record };
}
