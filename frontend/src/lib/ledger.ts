export * from "../core/domain/statement";
import { buildLedger as fromArchive } from "../core/domain/statement";
import { archiveInput } from "../core/adapters/run003Reader";
export const buildLedger = (sell: boolean) => fromArchive(sell, archiveInput);
export const books = [buildLedger(false), buildLedger(true)];
export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
