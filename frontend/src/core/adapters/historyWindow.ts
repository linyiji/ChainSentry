// Bound each eth_getLogs request separately from the journal's observation window.
const PAGE_BLOCKS = 1500n;
const RPC_SPAN = 190n;
export async function readHistoryPage<T>(
  toBlock: bigint,
  readLogs: (from: bigint, to: bigint) => Promise<T[]>,
  readTime: (block: bigint) => Promise<bigint>,
) {
  const fromBlock = toBlock >= PAGE_BLOCKS ? toBlock - PAGE_BLOCKS + 1n : 0n;
  const chunks: Promise<T[]>[] = [];
  for (let from = fromBlock; from <= toBlock; from += RPC_SPAN) {
    const end = from + RPC_SPAN - 1n;
    chunks.push(readLogs(from, end < toBlock ? end : toBlock));
  }
  const [pages, fromTimestamp, toTimestamp] = await Promise.all([
    Promise.all(chunks),
    readTime(fromBlock),
    readTime(toBlock),
  ]);
  return { fromBlock, toBlock, fromTimestamp, toTimestamp, logs: pages.flat() };
}
