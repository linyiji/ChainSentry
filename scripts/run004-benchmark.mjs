import { runId, sameRun } from "./run004-paths.mjs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
// Arms a read-only observer before each external, operator-controlled stimulus.
import { spawn } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  unlinkSync,
  openSync,
  closeSync,
} from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { chains, client, json, viem } from "./run004-rpc.mjs";
import { signalKey } from "./sentinel-ops.mjs";

const [UNI, BASE, LASNA] = chains.map(([n]) => n.chainId);
const read = (path) => JSON.parse(readFileSync(path));
const artifact = (file, name = file) =>
  read(new URL(`../contracts/out/${file}.sol/${name}.json`, import.meta.url))
    .abi;
const shardAbi = artifact("CrossChainSentinelReactive"),
  vaultAbi = artifact("SentinelSignalRouter", "SentinelVault");
const abi = [
  ...shardAbi,
  ...vaultAbi,
  ...artifact("SentinelSignalRouter"),
  ...artifact("PoolGuardianReactiveV2"),
  ...viem.parseAbi([
    "event Sync(uint112 reserve0,uint112 reserve1)",
    "event VestingReleased(address indexed beneficiary,uint256 amount)",
    "event UtilizationUpdated(uint16 utilizationBps)",
  ]),
];
const eq = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const sameTx = (x, y) => !!x && !!y && x.chain === y.chain && x.tx === y.tx;
const after = (x, y) =>
  BigInt(x.block) > BigInt(y.block) ||
  (x.block === y.block && x.index > y.index);
const link = (chain, tx) => chains.find(([n]) => n.chainId === chain)[4] + tx;
const byId = (a, id) => eq(a.id ?? a.strategyId, id);
const isMeta = (m, r) =>
  m && eq(m.strategyId, r.id) && eq(m.configVersion, r.version);
const eligible = (e, chain, address, name) =>
  e.chain === chain && eq(e.address, address) && e.name === name;
const quote = (input, x, y) => (input * 997n * y) / (1000n * x + 997n * input);
export function slowControl(before, afterReserves, netInput, guardMs) {
  const [x, y] = before.map(BigInt),
    [a, b] = afterReserves.map(BigInt),
    n = BigInt(netInput);
  if ([x, y, a, b, n].some((v) => v <= 0n) || a >= x || b >= y)
    throw Error("invalid drain comparison inputs");
  const clean = quote(n, x, y),
    drained = quote(n, a, b);
  return {
    dataSource: "SIMULATED",
    sliceAfterShockMs: 3500,
    pollPeriodMs: 8000,
    pollPhase: "just before shock",
    hotInputRaw: n,
    cleanOutRaw: clean,
    slowPollOutRaw: drained,
    outputShortfallRaw: clean - drained,
    outputShortfallBpsNumerator: (clean - drained) * 10000n,
    outputShortfallBpsDenominator: clean,
    guardObservedBeforeModeledSlice: Number.isFinite(guardMs) && guardMs >= 0 && guardMs < 3500,
  };
}

// All decisions join decoded logs from the configured deployed addresses, within one armed round.
export function assess(cfg, r, events) {
  const get = (chain, address, name) =>
    events.filter((e) => eligible(e, chain, address, name));
  const base = (name) => get(BASE, cfg.router, name),
    vault = (name) => get(BASE, cfg.vault, name);
  const shard = (name) => get(LASNA, r.shard ?? cfg.sentinel, name);
  const primary = (name) => get(LASNA, cfg.primaryGuardian, name);
  const controls = vault("StrategyControl").filter((e) => byId(e.args, r.id));
  const fallback = controls.find(
    (e) =>
      eq(e.args.control.version, r.version) &&
      e.args.control.status === 3 &&
      e.args.meta.reasonCode === 1,
  );
  const answer = { complete: false, fallback: fallback?.url, retries: [] };
  const chain = r.branch === "A" ? UNI : BASE;
  const name =
    r.branch === "B" ? "UtilizationUpdated" : (r.originEvent ?? "Sync");
  const origins = get(chain, r.source, name).filter(
    (e) =>
      (!r.originTx || eq(e.tx, r.originTx)) &&
      (name !== "UtilizationUpdated" || Number(e.args.utilizationBps) >= 9000),
  );
  for (const origin of origins) {
    let dispatch,
      destination,
      extra = {};
    if (r.branch === "B") {
      const observed = primary("SourceObserved").find(
        (e) =>
          eq(e.args.transactionHash, origin.tx) &&
          eq(e.args.logIndex, origin.index) &&
          eq(e.args.chainId, BASE) &&
          eq(e.args.emitter, r.source) &&
          eq(e.args.blockHash, origin.blockHash),
      );
      if (!observed) continue;
      const key = observed.args.key;
      dispatch = primary("Dispatch").find(
        (e) => sameTx(e, observed) && e.args.key === key,
      );
      if (
        !dispatch ||
        !primary("YieldRecallRequested").some(
          (e) =>
            sameTx(e, dispatch) &&
            e.args.key === key &&
            eq(e.args.adapter, r.source),
        )
      )
        continue;
      answer.retries = primary("Dispatch")
        .filter((e) => e.args.key === key && !sameTx(e, dispatch))
        .map((e) => e.url);
      destination = base("YieldRecallApplied").find(
        (e) => e.args.messageId === key && eq(e.args.adapter, r.source),
      );
      if (!destination) continue;
      // Follow later receipt pages only through the authenticated predecessor page's source coordinate.
      let redeemReceipt = destination;
      let redeemed;
      const visited = new Set();
      while (redeemReceipt && !visited.has(redeemReceipt.tx)) {
        visited.add(redeemReceipt.tx);
        redeemed = vault("YieldRedeemed").find(
          (e) =>
            sameTx(e, redeemReceipt) &&
            eq(e.args.id, r.id) &&
            eq(e.args.adapter, r.source),
        );
        if (redeemed) break;
        const page = base("YieldRecallPage").find(
          (e) => sameTx(e, redeemReceipt) && eq(e.args.adapter, r.source),
        );
        const seen =
          page &&
          primary("SourceObserved").find(
            (e) =>
              eq(e.args.transactionHash, page.tx) &&
              eq(e.args.logIndex, page.index) &&
              eq(e.args.emitter, cfg.router) &&
              eq(e.args.chainId, BASE),
          );
        const next =
          seen &&
          primary("Dispatch").find(
            (e) => sameTx(e, seen) && e.args.key === seen.args.key,
          );
        redeemReceipt =
          next &&
          base("YieldRecallPage").find(
            (e) =>
              eq(e.args.adapter, r.source) &&
              BigInt(e.args.page) === BigInt(page.args.page) + 1n &&
              after(e, page),
          );
      }
      const executed =
        redeemed &&
        vault("DcaExecuted").find(
          (e) => isMeta(e.args.meta, r) && after(e, redeemed),
        );
      if (
        !redeemed ||
        !executed ||
        controls.some((e) => after(e, origin) && !after(e, executed))
      )
        continue;
      const net = BigInt(redeemed.args.assets) - BigInt(redeemed.args.fee);
      if (net <= 0n || BigInt(executed.args.meta.grossRaw) <= 0n) continue;
      destination = redeemed;
      extra = {
        netRedeemedRaw: net.toString(),
        redeemTx: redeemed.url,
        nextSlice: executed.url,
        nextCycle: String(executed.args.meta.cycleId),
      };
    } else {
      const match = (d) => {
        const s = d.args.signal;
        return (
          eq(s.strategyId, r.id) &&
          eq(s.version, r.version) &&
          BigInt(s.originTx) === BigInt(origin.tx) &&
          eq(s.originIndex, origin.index) &&
          eq(s.originBlock, origin.block) &&
          eq(s.source.originChainId, chain) &&
          eq(s.source.sourceContract, r.source) &&
          s.source.guardAction >= 2
        );
      };
      dispatch = shard("Dispatch").find(match);
      if (!dispatch) continue;
      const s = dispatch.args.signal,
        key = signalKey(cfg.router, s);
      answer.retries = shard("RetryRequested")
        .filter((e) => e.args.payloadHash === dispatch.args.payloadHash)
        .map((e) => e.url);
      if (r.branch === "A") {
        const coord = base("SignalCoordinate").find(
          (e) =>
            e.args.key === key &&
            eq(e.args.version, r.version) &&
            BigInt(e.args.originTx) === BigInt(origin.tx) &&
            eq(e.args.originIndex, origin.index),
        );
        destination = base("CrossChainGuardTriggered").find(
          (e) =>
            sameTx(e, coord) &&
            byId(e.args, r.id) &&
            eq(e.args.sourceContract, r.source) &&
            eq(e.args.originChainId, chain) &&
            eq(e.args.originBlockNumber, origin.block) &&
            e.args.guardAction === s.source.guardAction &&
            e.args.sourceKind === s.source.sourceKind,
        );
        if (
          !destination ||
          !controls.some(
            (e) =>
              sameTx(e, destination) &&
              e.args.control.status === 3 &&
              eq(e.args.control.version, r.version),
          )
        )
          continue;
      } else {
        destination = base("LocalRiskCleared").find(
          (e) => e.args.key === key && byId(e.args, r.id),
        );
        if (!destination) continue;
        const skipped = base("ExternalTickSkipped").filter(
          (e) =>
            byId(e.args, r.id) &&
            eq(e.args.version, r.version) &&
            after(e, destination),
        );
        const exhausted = base("SoftSkipBudgetReached").find(
          (e) => byId(e.args, r.id) && skipped.some((k) => after(e, k)),
        );
        const softCoords = shard("Dispatch")
          .filter((d) => {
            const sig = d.args.signal;
            return (
              sig.source.guardAction === 1 &&
              byId(sig, r.id) &&
              eq(sig.version, r.version)
            );
          })
          .flatMap((d) =>
            base("SignalCoordinate").filter(
              (e) => e.args.key === signalKey(cfg.router, d.args.signal),
            ),
          );
        if (
          !skipped.some((k) =>
            softCoords.some((c) => after(c, destination) && after(k, c)),
          ) ||
          !softCoords.some(
            (c) =>
              skipped.some((k) => after(c, k)) &&
              exhausted &&
              after(exhausted, c),
          )
        )
          continue;
        if (
          !exhausted ||
          controls.some((e) => after(e, origin) && !after(e, exhausted))
        )
          continue;
        extra = {
          skippedCycles: skipped.map((e) => String(e.args.cycle)),
          budgetReached: exhausted.url,
        };
      }
    }
    return {
      ...answer,
      ...extra,
      complete: true,
      hops: [origin, dispatch, destination].map((e) => ({
        chain: e.chain,
        tx: e.tx,
        index: e.index,
        block: e.block,
        url: e.url,
      })),
      originTimestamp: origin.timestamp,
      chainDeltaSeconds: destination.timestamp - origin.timestamp,
      observedDeltaMs: Number.isFinite(destination.seenMs) && Number.isFinite(origin.seenMs)
        ? destination.seenMs - origin.seenMs
        : null,
    };
  }
  return answer;
}

export function summary(rows) {
  return Object.fromEntries(
    ["A", "B", "C"].map((branch) => {
      const cohort = rows.filter((r) => r.branch === branch),
        done = cohort.filter((r) => r.complete);
      function stats(key) {
        const sorted = done
          .map((r) => r[key])
          .filter(Number.isFinite)
          .sort((a, b) => a - b);
        return [0.5, 0.9, 0.95].map(
          (q) => sorted[Math.ceil(sorted.length * q) - 1] ?? null,
        );
      }
      return [
        branch,
        {
          attempted: cohort.length,
          completed: done.length,
          completionRate: cohort.length ? done.length / cohort.length : null,
          blockSeconds: stats("chainDeltaSeconds"),
          observerMs: stats("observedDeltaMs"),
        },
      ];
    }),
  );
}

async function snapshot(c, cfg, r, blockNumber) {
  const h = await c.readContract({
    address: cfg.vault,
    abi: vaultAbi,
    functionName: "getVaultHealthSnapshot",
    args: [BigInt(r.id)],
    blockNumber,
  });
  return {
    block: String(blockNumber),
    status: h.account.status,
    version: h.account.version,
    seq: String(h.account.seq),
    hot: String(h.hotBufferInRaw),
    spent: String(h.account.spent),
    owner: h.account.owner,
  };
}
async function refs(c, cfg, r, blockNumber) {
  return String(
    await c.readContract({
      address: r.shard ?? cfg.sentinel,
      abi: shardAbi,
      functionName: "ownedRefs",
      args: [
        BigInt(r.id),
        BigInt(BASE),
        r.source,
        BigInt(viem.toEventSelector("Sync(uint112,uint112)")),
      ],
      blockNumber,
    }),
  );
}
const pairAbi = viem.parseAbi([
  "function getReserves() view returns(uint112,uint112)",
]);
export async function capture(cfg, r, clients, row, save, drive) {
  const starts = await Promise.all(clients.map((c) => c.getBlockNumber()));
  row.startBlocks = starts.map(String);
  row.before = await snapshot(clients[1], cfg, r, starts[1]);
  if (row.before.status !== 1 || !eq(row.before.version, r.version))
    throw Error("round requires current ACTIVE version");
  if (r.branch === "C") {
    const ownerCode = await clients[1].getCode({
      address: row.before.owner,
      blockNumber: starts[1],
    });
    if (ownerCode && ownerCode !== "0x")
      throw Error("owner nonce proof requires an EOA strategy owner");
    row.ownerNonceBefore = await clients[1].getTransactionCount({
      address: row.before.owner,
      blockNumber: starts[1],
    });
    row.refsBefore = await refs(clients[2], cfg, r, starts[2]);
    if (BigInt(row.refsBefore) === 0n)
      throw Error("missing Base Sync rule before round");
  }
  const addresses = [
    [r.source],
    [cfg.vault, cfg.router, ...(r.branch === "A" ? [] : [r.source])],
    [r.shard ?? cfg.sentinel, cfg.primaryGuardian],
  ];
  const cursors = starts.map((n) => n + 1n);
  const start = performance.now();
  row.armedAt = new Date().toISOString();
  save();
  console.error(
    `ARMED ${r.label} strategy ${r.id} v${r.version} — trigger the controlled round now`,
  );
  let driverError;
  const driver = drive?.(r);
  if (driver)
    driver.catch((e) => {
      driverError = e;
    });
  async function poll(c, i) {
    if (i === 0 && r.branch !== "A") return;
    const head = await c.getBlockNumber();
    while (cursors[i] <= head) {
      const from = cursors[i],
        to = from + 99n < head ? from + 99n : head;
      const logs = await c.getLogs({
        address: [...new Set(addresses[i])],
        fromBlock: from,
        toBlock: to,
      });
      const seenMs = Math.round(performance.now() - start);
      const blocks = new Map();
      for (const l of logs) {
        let d;
        try {
          d = viem.decodeEventLog({ abi, topics: l.topics, data: l.data });
        } catch {
          continue;
        }
        if (l.removed) throw Error("removed log observed");
        if (!blocks.has(l.blockNumber))
          blocks.set(
            l.blockNumber,
            await c.getBlock({ blockNumber: l.blockNumber }),
          );
        const b = blocks.get(l.blockNumber);
        if (b.hash !== l.blockHash) throw Error("noncanonical log");
        const chain = chains[i][0].chainId;
        row.events.push({
          chain,
          address: l.address,
          name: d.eventName,
          args: d.args,
          tx: l.transactionHash,
          index: l.logIndex,
          block: String(l.blockNumber),
          blockHash: b.hash,
          timestamp: Number(b.timestamp),
          seenMs,
          url:
            cfg.dataSource === "SIMULATED"
              ? "#anvil-" + chain + "-" + l.transactionHash
              : link(chain, l.transactionHash),
          topics: l.topics,
          data: l.data,
        });
      }
      cursors[i] = to + 1n;
    }
  }
  do {
    if (driverError) throw driverError;
    const polls = await Promise.allSettled(clients.map(poll));
    for (const p of polls) if (p.status === "rejected") throw p.reason;
    const outcome = assess(cfg, r, row.events);
    Object.assign(
      row,
      { ...outcome, complete: false },
      { endBlocks: cursors.map((n) => String(n - 1n)) },
    );
    if (outcome.complete) {
      row.after = await snapshot(clients[1], cfg, r, cursors[1] - 1n);
      row.grossSpentDeltaRaw = String(
        BigInt(row.after.spent) - BigInt(row.before.spent),
      );
      if (
        !eq(row.after.version, r.version) ||
        row.after.status !== (r.branch === "A" ? 3 : 1)
      )
        throw Error("end-state mismatch");
      if (r.branch !== "A" && row.before.seq !== row.after.seq)
        throw Error("unexpected strategy control sequence change");
      if (r.branch === "C") {
        row.ownerNonceAfter = await clients[1].getTransactionCount({
          address: row.before.owner,
          blockNumber: cursors[1] - 1n,
        });
        if (row.ownerNonceAfter !== row.ownerNonceBefore)
          throw Error(
            "strategy owner sent a Base transaction during the round",
          );
        row.refsAfter = await refs(clients[2], cfg, r, cursors[2] - 1n);
        if (row.refsAfter !== row.refsBefore)
          throw Error("watch count changed");
      }
      if (
        r.branch === "A" &&
        r.netInputRaw &&
        (r.originEvent ?? "Sync") === "Sync"
      ) {
        const originBlock = BigInt(outcome.hops[0].block);
        const readAt = (n) =>
          clients[0].readContract({
            address: r.source,
            abi: pairAbi,
            functionName: "getReserves",
            blockNumber: n,
          });
        let pre = await readAt(originBlock - 1n);
        const sync = row.events.find(
          (e) =>
            e.tx === outcome.hops[0].tx && e.index === outcome.hops[0].index,
        );
        let post = [sync.args.reserve0, sync.args.reserve1];
        if (r.tokenInIndex === 1) {
          pre = [...pre].reverse();
          post.reverse();
        }
        row.control = slowControl(
          pre,
          post,
          r.netInputRaw,
          row.observedDeltaMs,
        );
        row.control.modeledBadFillsAvoided =
          row.control.guardObservedBeforeModeledSlice &&
          row.grossSpentDeltaRaw === "0" &&
          row.control.outputShortfallRaw > 0n
            ? 1
            : null;
        row.control.preBlock = String(originBlock - 1n);
        row.control.reservesBefore = pre.map(String);
        row.control.reservesAfter = post.map(String);
      }
      if (driver) await driver;
      row.complete = true;
      return;
    }
    save();
    await sleep(cfg.pollMs ?? 500);
  } while (
    performance.now() - start <
    (r.timeoutMs ?? cfg.timeoutMs ?? 120000)
  );
  row.failure = "observation window expired";
}

export function render(rows, id = "run-004") {
  const display = (v) => (v === null ? "—" : String(v));
  const s = summary(rows);
  const lines = [
    "# " + id + " benchmark",
    "",
    "Percentiles use nearest rank across completed rounds of the same branch. Completion counts include every armed attempt. Signed block-time deltas include cross-chain clock skew. Observer deltas use first-seen logs on one monotonic clock and include polling and RPC delay.",
    "",
    "| Branch | Completed / attempted | Completion | Block seconds p50 / p90 / p95 | Observer ms p50 / p90 / p95 |",
    "|---|---:|---:|---|---|",
  ];
  for (const [branch, g] of Object.entries(s))
    lines.push(
      `| ${branch} | ${g.completed}/${g.attempted} | ${g.completionRate === null ? "—" : (100 * g.completionRate).toFixed(1) + "%"} | ${g.blockSeconds.map(display).join(" / ")} | ${g.observerMs.map(display).join(" / ")} |`,
    );
  for (const r of rows) {
    lines.push(
      "",
      `## ${r.label} · Branch ${r.branch}`,
      "",
      r.complete
        ? "Matched all branch conditions."
        : (r.failure ?? "Capture in progress."),
      "",
    );
    for (const [i, h] of (r.hops ?? []).entries())
      lines.push(
        `- [Hop ${i + 1} · chain ${h.chain} · block ${h.block} · log ${h.index}](${h.url})`,
      );
    for (const interruption of r.captureInterruptions ?? [])
      lines.push(
        `- Observer interrupted (${interruption.failure}). Read-only collection resumed at ${interruption.resumedAt} within the original window. [Interrupted sample](../../evidence/${id}/${interruption.interruptedRecord}).`,
      );
    for (const url of r.retries ?? []) lines.push(`- [Observed retry](${url})`);
    if (r.fallback)
      lines.push(`- [Base Option A at this strategy version](${r.fallback})`);
    if (!r.complete)
      for (const url of new Set(r.events.map((e) => e.url)))
        lines.push(`- [Observed transaction](${url})`);
    if (r.nextSlice)
      lines.push(
        `- Net redeemed to hot bucket: ${r.netRedeemedRaw} input base units. [Subsequent fill, cycle ${r.nextCycle}](${r.nextSlice}).`,
      );
    if (r.budgetReached)
      lines.push(
        `- Soft skips consumed in cycles ${r.skippedCycles.join(", ")}. [Budget reached](${r.budgetReached}). Watch refs ${r.refsBefore} → ${r.refsAfter}. Base owner nonce ${r.ownerNonceBefore} → ${r.ownerNonceAfter}.`,
      );
    if (r.control) {
      const c = r.control;
      lines.push(
        "",
        `Simulated 8 s poller, slice 3.5 s after drain. Net input ${c.hotInputRaw}, pre-drain quote ${c.cleanOutRaw}, drained quote ${c.slowPollOutRaw}, difference ${c.outputShortfallRaw} output base units. Guard observed ahead of modeled slice: ${c.guardObservedBeforeModeledSlice}. Modeled bad fills avoided: ${c.modeledBadFillsAvoided ?? "unproven"}. Actual Base gross spend change across the armed window: ${r.grossSpentDeltaRaw} input base units. The comparison prices a hypothetical trade in the origin reserve curve. Real Base execution and origin liquidity are independent.`,
      );
    }
  }
  return lines.join("\n") + "\n";
}
export async function receipts(row, clients) {
  row.receipts = [];
  for (const [key, e] of new Map(
    row.events.map((e) => [e.chain + ":" + e.tx, e]),
  )) {
    const c = clients[chains.findIndex(([n]) => n.chainId === e.chain)];
    const receipt = await c.getTransactionReceipt({ hash: e.tx });
    if (receipt.status !== "success" || receipt.blockHash !== e.blockHash)
      throw Error("unconfirmed receipt " + key);
    row.receipts.push({ chain: e.chain, url: e.url, receipt });
  }
}
const root = fileURLToPath(new URL("../", import.meta.url));
async function main() {
  const [, , configPath, flag, executable] = process.argv;
  if (
    !configPath ||
    (flag && (flag !== "--driver" || !executable?.startsWith("/"))) ||
    process.argv.length > 5
  )
    throw Error(
      "usage: node scripts/run004-benchmark.mjs OPERATOR.json [--driver /absolute/operator-program]",
    );
  const cfg = read(process.argv[2]);
  for (const name of ["vault", "router", "primaryGuardian", "sentinel"])
    viem.getAddress(cfg[name]);
  if (!Array.isArray(cfg.rounds) || !cfg.rounds.length)
    throw Error("provide ordered benchmark rounds");
  const clients = chains.map((n) => client(n, cfg.rpcEnv?.[n[0].chainId]));
  for (const [i, c] of clients.entries())
    if ((await c.getChainId()) !== chains[i][0].chainId)
      throw Error("RPC chain ID mismatch");
  const bound = await clients[1].readContract({
    address: cfg.router,
    abi: artifact("SentinelSignalRouter"),
    functionName: "vault",
  });
  if (!eq(bound, cfg.vault)) throw Error("router/vault mismatch");
  const guardianVault = await clients[2].readContract({
    address: cfg.primaryGuardian,
    abi: artifact("PoolGuardianReactiveV2"),
    functionName: "vault",
  });
  if (!eq(guardianVault, cfg.vault))
    throw Error("primary guardian/vault mismatch");
  const simulated = cfg.dataSource === "SIMULATED";
  if (
    simulated &&
    (!resolve(cfg.outputDir).startsWith(resolve(tmpdir()) + "/") ||
      !chains.every(
        ([n]) =>
          new URL(process.env[cfg.rpcEnv[n.chainId]]).hostname === "127.0.0.1",
      ))
  )
    throw Error("local evidence requires temporary output and local nodes");
  const dir = simulated
      ? join(cfg.outputDir, "evidence/")
      : join(root, "evidence", runId(cfg)) + "/",
    docs = simulated
      ? join(cfg.outputDir, "docs/")
      : join(root, "docs", runId(cfg)) + "/",
    file = dir + "benchmark-raw.json",
    md = docs + "BENCHMARK.md";
  mkdirSync(dir, { recursive: true });
  mkdirSync(docs, { recursive: true });
  const lock = file + ".lock",
    fd = openSync(lock, "wx");
  try {
    let archive;
    try {
      archive = read(file);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      archive = {
        runId: runId(cfg),
        sentinel: cfg.sentinel,
        schema: 1,
        dataSource: simulated ? "SIMULATED" : "ONCHAIN_LIVE",
        router: cfg.router,
        vault: cfg.vault,
        primaryGuardian: cfg.primaryGuardian,
        rounds: [],
      };
    }
    sameRun(cfg, archive);
    if (
      archive.schema !== 1 ||
      archive.dataSource !== (simulated ? "SIMULATED" : "ONCHAIN_LIVE") ||
      !(
        runId(cfg) === "run-004b"
          ? ["router", "vault", "sentinel", "primaryGuardian"]
          : ["router", "vault", "primaryGuardian"]
      ).every((k) => eq(archive[k], cfg[k]))
    )
      throw Error("existing archive belongs to another deployment");
    const labels = new Set(archive.rounds.map((r) => r.label));
    for (const r of cfg.rounds) {
      if (
        !/^[a-zA-Z0-9_-]+$/.test(r.label ?? "") ||
        labels.has(r.label) ||
        !["A", "B", "C"].includes(r.branch) ||
        !(BigInt(r.id) > 0n) ||
        !(Number(r.version) > 0)
      )
        throw Error("invalid or reused round label, branch, id or version");
      labels.add(r.label);
      if (
        !Number.isSafeInteger(Number(r.version)) ||
        !Number.isSafeInteger(cfg.pollMs ?? 500) ||
        (cfg.pollMs ?? 500) <= 0 ||
        !Number.isSafeInteger(r.timeoutMs ?? cfg.timeoutMs ?? 120000) ||
        (r.timeoutMs ?? cfg.timeoutMs ?? 120000) <= 0
      )
        throw Error("invalid version or observer timing");
      const shard = r.shard ?? cfg.sentinel;
      const [authorized, router] = await Promise.all([
        clients[1].readContract({
          address: cfg.router,
          abi: artifact("SentinelSignalRouter"),
          functionName: "authorizedSentinels",
          args: [shard],
        }),
        clients[2].readContract({
          address: shard,
          abi: shardAbi,
          functionName: "router",
        }),
      ]);
      if (!authorized || !eq(router, cfg.router))
        throw Error("shard authorization or binding mismatch");
      if (
        !cfg.allowedSources?.[r.branch === "A" ? UNI : BASE]?.some((a) =>
          eq(a, viem.getAddress(r.source)),
        )
      )
        throw Error("source outside configured controlled-source list");
      if (
        r.branch === "A" &&
        !["Sync", "VestingReleased"].includes(r.originEvent ?? "Sync")
      )
        throw Error("invalid controlled shock event");
      if (
        r.branch === "A" &&
        (r.originEvent ?? "Sync") === "Sync" &&
        (!(BigInt(r.netInputRaw) > 0n) || ![0, 1].includes(r.tokenInIndex))
      )
        throw Error("supply netInputRaw and tokenInIndex for modeled slice");
    }
    const save = () => {
      writeFileSync(file + ".tmp", json(archive) + "\n");
      renameSync(file + ".tmp", file);
      writeFileSync(
        md + ".tmp",
        (simulated ? "> SIMULATED · three local Anvil nodes\n\n" : "") +
          render(archive.rounds, runId(cfg)),
      );
      renameSync(md + ".tmp", md);
    };
    for (const r of cfg.rounds) {
      const row = {
        label: r.label,
        branch: r.branch,
        id: String(r.id),
        version: r.version,
        source: r.source,
        shard: r.shard ?? cfg.sentinel,
        complete: false,
        events: [],
      };
      archive.rounds.push(row);
      let child;
      const drive = executable
        ? (round) =>
            new Promise((resolve, reject) => {
              child = spawn(executable, [configPath, round.label], {
                stdio: "inherit",
                shell: false,
                timeout: round.timeoutMs ?? cfg.timeoutMs ?? 120000,
              });
              child.once("error", reject);
              child.once("close", (code) =>
                code === 0
                  ? resolve()
                  : reject(Error("round driver exited " + code)),
              );
            })
        : undefined;
      try {
        await capture(cfg, r, clients, row, save, drive);
      } catch (e) {
        row.failure = e.shortMessage ?? e.message;
        row.complete = false;
      } finally {
        if (child && child.exitCode === null) child.kill();
      }
      try {
        await receipts(row, clients);
      } catch (e) {
        row.failure = e.shortMessage ?? e.message;
        row.complete = false;
      }
      save();
      if (!row.complete) process.exitCode = 1;
    }
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(e.shortMessage ?? e.message);
    process.exitCode = 1;
  });
