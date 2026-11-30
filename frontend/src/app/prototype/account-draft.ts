import { pools } from "../../lib/product-session";
import type { Address } from "viem";
export const defaultDraft = {
  amount: "120",
  slices: "12",
  days: "1",
  pool: pools[0].id,
  side: "买入",
  drop: "20",
};
type Draft = typeof defaultDraft;
export type SavedDraft = { draft: Draft; savedAt: string };
const key = (address: Address) =>
  "chainsentry.prototype.draft.v1." + address.toLowerCase();
export function loadDraft(address?: Address): SavedDraft | undefined {
  if (!address) return;
  try {
    const raw = localStorage.getItem(key(address));
    if (!raw) return;
    const record = JSON.parse(raw);
    if (
      typeof record.savedAt === "string" &&
      Object.keys(defaultDraft).every(
        (k) => typeof record.draft?.[k] === "string",
      ) &&
      pools.some((p) => p.id === record.draft.pool)
    )
      return record;
  } catch {
    /* A local draft is optional. */
  }
}
export function storeDraft(address: Address, draft: Draft): SavedDraft {
  const record = { draft: { ...draft }, savedAt: new Date().toISOString() };
  localStorage.setItem(key(address), JSON.stringify(record));
  return record;
}
