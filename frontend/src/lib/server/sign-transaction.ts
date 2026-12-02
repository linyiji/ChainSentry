import { keccak256, type Address, type Hex } from "viem";
import type { operator } from "../testnet-operator";
import type {
  BackendCoordinationStore,
  Lease,
  BindingRecord,
} from "./coordination-store";
import { ServiceError } from "./response";
export type OnlineSigner = Awaited<ReturnType<typeof operator>>;
// The signer lease fences both records in one Redis operation. A successor can
// replay the same signed bytes even if the first worker never received an RPC acknowledgement.
export async function signAndSubmit(
  store: BackendCoordinationStore,
  lease: Lease,
  recordKey: string,
  signer: OnlineSigner,
  to: Address,
  data: Hex,
  onSigned: (record: BindingRecord) => void,
) {
  const { c, wallet, account } = signer,
    journalKey = lease.key + ":journal";
  const previous = await store.getIdempotency(journalKey);
  const nonce = await c.getTransactionCount({
    address: account.address,
    blockTag: "pending",
  });
  if (previous && previous.nonce >= nonce) {
    if (previous.raw)
      await c
        .sendRawTransaction({ serializedTransaction: previous.raw })
        .catch(() => undefined);
    throw new ServiceError(
      "ERR_LOCK_BUSY",
      "Waiting for previous signed nonce",
      2,
    );
  }
  const estimate = await c.estimateGas({ account: account.address, to, data });
  const prepared = await wallet.prepareTransactionRequest({
    account,
    to,
    data,
    nonce,
    gas: (estimate * 120n + 99n) / 100n,
  });
  const raw = await wallet.signTransaction(prepared);
  const pending: BindingRecord = {
    state: "IN_PROGRESS",
    hash: keccak256(raw),
    raw,
    nonce,
  };
  await store.setIdempotency(recordKey, pending, lease, journalKey);
  onSigned(pending);
  await c.sendRawTransaction({ serializedTransaction: raw });
  return pending;
}
