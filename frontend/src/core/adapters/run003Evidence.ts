import { decodeAbiParameters, type Hex } from "viem";
import { archiveInput } from "./run003Reader";
import completion from "../../frozen/evidence/runs/run-003-full-mvp/completion-subscriptions.json";
import drainTrace from "../../frozen/evidence/runs/run-003-full-mvp/drain-reactive-trace.json";
import { guardian, networks, vault } from "../../lib/network";

import recovery from "../../frozen/evidence/runs/run-003-full-mvp/recovery-unsubscribe-receipt.json";
export { drainTrace };
export function archiveTanks(path: "A" | "B") {
  const { baseChain, lasnaChain, run } = archiveInput;
  const make = (
    chainId: number,
    block: string,
    provider: string,
    payer: string,
    reserves: string,
    debt: string,
    nativeBalance: string | null,
  ) => ({
    chainId,
    blockNumber: block,
    provider,
    payer,
    reserves,
    debt,
    nativeBalance,
    known: true,
    nativeBalanceKnown: nativeBalance !== null,
  });
  if (path === "A") {
    const read = (chain: number, provider: string, payer: string) => {
      const line = run.after.match(
        new RegExp(
          "chain/block " +
            chain +
            " (\\d+)\\s+provider \\S+\\s+payer \\S+\\s+balance/reserves (\\d+) (\\d+)\\s+debt (\\d+)",
        ),
      );
      if (!line) throw Error("Incomplete Run 003 after snapshot");
      return make(chain, line[1], provider, payer, line[3], line[4], line[2]);
    };
    return {
      base: read(baseChain, networks.baseSepolia.callbackProxy, vault),
      lasna: read(lasnaChain, networks.reactiveLasna.systemContract, guardian),
    };
  }
  const read = (
    section: string,
    label: string,
    chain: number,
    provider: string,
    payer: string,
  ) => {
    const number = (field: string) => {
      const m = section.match(new RegExp(field + ":\\s*(\\d+)"));
      if (!m) throw Error("Incomplete Run 003 final snapshot");
      return m[1];
    };
    return make(
      chain,
      number("Observed Block"),
      provider,
      payer,
      number(label + "\\.reserves\\([^)]+\\)"),
      number(label + "\\.debt\\([^)]+\\)"),
      null,
    );
  };
  const [b, l] = run.final.split("[Reactive Lasna");
  return {
    base: read(
      b,
      "Proxy",
      baseChain,
      networks.baseSepolia.callbackProxy,
      vault,
    ),
    lasna: read(
      l,
      "System",
      lasnaChain,
      networks.reactiveLasna.systemContract,
      guardian,
    ),
  };
}
export function archiveFilters(path: "A" | "B") {
  const logs = path === "A" ? recovery.logs : archiveInput.run.sellSystem;
  const events = logs
    .filter((l) => l.data.length === 258 && l.topics.length === 4)
    .map((l) => {
      const topics = decodeAbiParameters(
        [
          { type: "uint256" },
          { type: "uint256" },
          { type: "uint256" },
          { type: "uint256" },
        ],
        l.data as Hex,
      );
      return {
        eventTopic: l.topics[0],
        tuple: [BigInt(l.topics[2]), "0x" + l.topics[3].slice(-40), ...topics],
        blockNumber: BigInt(l.blockNumber),
        txHash: l.transactionHash,
        logIndex: Number(l.logIndex),
      };
    });
  return {
    source:
      path === "A"
        ? "recovery-unsubscribe-receipt.json"
        : "sell-system-logs.json",
    events,
    completion: path === "A" ? completion.data : null,
  };
}
