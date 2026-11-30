export type DataSource =
  | "ONCHAIN_LIVE"
  | "ARCHIVE_RUN003"
  | "ESTIMATED"
  | "SIMULATED";
export type Observation = {
  dataSource: DataSource;
  chainId: number;
  blockNumber: string | null;
  timestamp: string | null;
  available: boolean;
};
export type Coordinate = {
  chainId: number;
  hash: string;
  index: number;
  block: string | number;
};
export const logKey = (e: Pick<Coordinate, "chainId" | "hash" | "index">) =>
  [e.chainId, e.hash.toLowerCase(), e.index].join(":");
export function byChain<T extends Coordinate>(events: readonly T[]) {
  const chains = new Map<number, T[]>(),
    seen = new Set<string>();
  let incomplete = 0;
  for (const e of events) {
    if (
      !Number.isSafeInteger(e.chainId) ||
      e.chainId <= 0 ||
      !/^0x[0-9a-f]{64}$/i.test(e.hash) ||
      !Number.isSafeInteger(e.index) ||
      e.index < 0 ||
      !/^\d+$/.test(String(e.block))
    ) {
      incomplete++;
      continue;
    }
    const key = logKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    const bucket = chains.get(e.chainId) ?? [];
    bucket.push(e);
    chains.set(e.chainId, bucket);
  }
  for (const rows of chains.values())
    rows.sort((a, b) =>
      BigInt(a.block) < BigInt(b.block)
        ? -1
        : BigInt(a.block) > BigInt(b.block)
          ? 1
          : a.index - b.index,
    );
  return { chains, incomplete };
}
export const pathA = {
  proven: [
    "归档追踪显示撤池日志未转发；后续 Cron 在 Base 池深检查处被拦截。",
    "The archived trace records no delivery of the drain log. A subsequent Cron hit the Base depth guard.",
  ],
  traceFile: "drain-reactive-trace.json",
  sequencingVerdict: "SEQUENCED_NOT_CARRIED",
  inferred: [
    "同期服务欠费是可能原因，回执未证明因果。",
    "Contemporaneous service debt is a possible explanation. The receipts do not establish causation.",
  ],
} as const;
export function morningBrief(
  strategyId: string,
  observations: Observation[],
  protectedRaw: bigint | null,
  path: "A" | "B" | null,
) {
  return {
    schemaVersion: 1,
    strategyId,
    observations,
    protectedRaw: protectedRaw?.toString() ?? null,
    evidence: path === "A" ? pathA : null,
  };
}
