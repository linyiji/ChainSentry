import { receipts, run, event, receipt } from "../../lib/archive";
import { networks, usd, weth, vault } from "../../lib/network";
import { byChain } from "../domain/ledger";
export function readRun003() {
  return {
    dataSource: "ARCHIVE_RUN003" as const,
    window: run.window,
    ...byChain(
      receipts.flatMap((r) =>
        r.events.map((e) => ({
          ...e,
          time: r.timestamp,
          block: r.block,
          hash: r.hash,
          chainId: networks.baseSepolia.chainId,
        })),
      ),
    ),
  };
}

export const archiveInput = {
  receipts,
  run,
  event,
  receipt,
  usd,
  weth,
  vault,
  baseChain: networks.baseSepolia.chainId,
  lasnaChain: networks.reactiveLasna.chainId,
};
