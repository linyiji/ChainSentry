import type { Address, PublicClient } from "viem";
import { readV2Base, readV2Lasna } from "../adapters/v2";
import { dualChainState } from "../domain/dualChainState";
// Addresses must come from the caller's verified deployment, independently of the Run 003 addresses.
export async function observeV2(
  id: bigint,
  pair: Address,
  base: { client: PublicClient; vault: Address },
  lasna: { client: PublicClient; guardian: Address },
) {
  const [b, l] = await Promise.all([
    readV2Base(base.client, base.vault, id).catch(() => null),
    readV2Lasna(lasna.client, lasna.guardian, pair, id).catch(() => null),
  ]);
  const view = dualChainState(
    b
      ? {
          id: String(id),
          version: String(b.account.version),
          seq: String(b.account.seq),
          status: b.account.status,
          debt: b.callbackTank.debt?.toString() ?? null,
        }
      : null,
    l
      ? {
          id: String(id),
          version: String(l.member.version),
          seq: String(l.member.seq),
          pending: false,
          riskRequestId: "",
          active:
            l.member.active &&
            l.member.pair.toLowerCase() === pair.toLowerCase(),
          dynamicSubscriptions: l.physical.every(Boolean),
          debt: l.systemTank.debt?.toString() ?? null,
          credit: l.systemTank.reserves?.toString() ?? null,
          nativeBalance: String(l.systemTank.nativeBalance),
        }
      : null,
  );
  return { base: b, lasna: l, ...view };
}
