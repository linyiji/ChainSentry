// Continue observing the ORIGINAL armed window after the public recall landed.
// No signer or transaction transport. The interrupted record remains independently auditable.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { assess, receipts, render } from "./run004-benchmark.mjs";
import { ABI, B, eq } from "./run004-operator.mjs";
import { chains, client, json, viem } from "./run004-rpc.mjs";
import { sameRun } from "./run004-paths.mjs";

const [configPath, label] = process.argv.slice(2);
assert(configPath && /^[a-zA-Z0-9_-]+$/.test(label), "supply run config and recall label");
const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file));
const cfg = read(configPath);
assert.equal(cfg.runId, "run-004b");
assert.equal(cfg.dataSource, "ONCHAIN_LIVE");
const dir = path.join(root, "evidence", cfg.runId);
const file = path.join(dir, "benchmark-raw.json");
const report = path.join(root, "docs", cfg.runId, "BENCHMARK.md");
const atomic = (name, text) => {
  fs.writeFileSync(name + ".tmp", text);
  fs.renameSync(name + ".tmp", name);
};
const lock = fs.openSync(file + ".lock", "wx");
try {
  const archive = read(file);
  sameRun(cfg, archive);
  const row = archive.rounds.find(r => r.label === label);
  const plan = cfg.rounds.find(r => r.label === label);
  assert(row && plan && !row.complete && row.branch === "B" && plan.branch === "B");
  for (const key of ["id", "version", "source", "shard"]) assert(eq(plan[key], row[key]));
  assert(row.failure && row.before.status === 1 && eq(row.before.version, plan.version));
  assert(cfg.allowedSources[B].some(a => eq(a, row.source)));
  const stop = Date.parse(row.armedAt) + plan.timeoutMs;
  assert(Date.now() < stop, "original window expired");
  const backup = path.join(dir, "observer-interruptions", label + ".json");
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  if (!fs.existsSync(backup)) fs.writeFileSync(backup, json(row) + "\n", { flag: "wx" });
  const original = read(backup);
  assert.deepEqual(original.before, row.before);
  assert.deepEqual(original.startBlocks, row.startBlocks);
  assert.equal(original.armedAt, row.armedAt);
  const coords = e => [e.chain, e.tx, e.index].join(":");
  const originalEvents = new Map(original.events.map(e => [coords(e), e]));
  for (const [name, address] of [
    ["UtilizationUpdated", row.source], ["YieldRecallRequested", cfg.primaryGuardian],
    ["YieldRecallApplied", cfg.router], ["YieldRedeemed", cfg.vault],
  ]) assert(original.events.some(e => e.name === name && eq(e.address, address)),
    "original observer did not see " + name);
  row.captureInterruptions ??= [];
  row.captureInterruptions.push({
    resumedAt: new Date().toISOString(), failure: row.failure,
    endBlocks: [...row.endBlocks],
    interruptedRecord: "observer-interruptions/" + label + ".json",
    mode: "READ_ONLY_RECEIPT_CONTINUATION",
  });
  const save = () => {
    atomic(file, json(archive) + "\n");
    atomic(report, render(archive.rounds, cfg.runId));
  };
  save();
  const clients = chains.map(e => client(e, cfg.rpcEnv?.[e[0].chainId]));
  await Promise.all(clients.map(async (c, i) => assert.equal(await c.getChainId(), chains[i][0].chainId)));
  const addresses = [[], [cfg.vault, cfg.router, row.source], [row.shard, cfg.primaryGuardian]];
  const known = new Map(row.events.map(e => [coords(e), e.blockHash]));
  const abi = [...ABI.shard, ...ABI.vault, ...ABI.router, ...ABI.guardian, ...ABI.yield];
  async function advance(i) {
    const c = clients[i], [network, , , , explorer] = chains[i];
    const head = await c.getBlockNumber();
    for (let from = BigInt(row.endBlocks[i]) + 1n; from <= head;) {
      const to = from + 399n < head ? from + 399n : head;
      const logs = await c.getLogs({ address: addresses[i], fromBlock: from, toBlock: to });
      for (const log of logs) {
        let decoded;
        try { decoded = viem.decodeEventLog({ abi, ...log }); } catch { continue; }
        assert(!log.removed);
        const hash = log.transactionHash;
        const key = [network.chainId, hash, log.logIndex].join(":");
        if (known.has(key)) { assert.equal(known.get(key), log.blockHash); continue; }
        const block = await c.getBlock({ blockNumber: log.blockNumber });
        assert.equal(block.hash, log.blockHash);
        row.events.push({
          chain: network.chainId, address: log.address, name: decoded.eventName,
          args: decoded.args, tx: hash, index: log.logIndex, block: String(log.blockNumber),
          blockHash: block.hash, timestamp: Number(block.timestamp), seenMs: null,
          readAtUtc: new Date().toISOString(), url: explorer + hash, topics: log.topics, data: log.data,
        });
        known.set(key, log.blockHash);
      }
      row.endBlocks[i] = String(to);
      from = to + 1n;
    }
  }
  const state = async n => {
    const h = await clients[1].readContract({ address: cfg.vault, abi: ABI.vault,
      functionName: "getVaultHealthSnapshot", args: [BigInt(row.id)], blockNumber: BigInt(n) });
    return { block: String(n), status: h.account.status, version: h.account.version,
      seq: String(h.account.seq), hot: String(h.hotBufferInRaw), spent: String(h.account.spent), owner: h.account.owner };
  };
  assert.deepEqual(await state(row.startBlocks[1]), row.before);
  while (Date.now() < stop) {
    try {
      const polls = await Promise.allSettled([advance(1), advance(2)]);
      for (const poll of polls) if (poll.status === "rejected") throw poll.reason;
    } catch (err) {
      if (!/transport failed|invalid RPC response|RPC -320|429|timeout/i.test(String(err))) throw err;
      await sleep(5000);
      continue;
    }
    const outcome = assess(cfg, plan, row.events);
    if (outcome.complete) {
      // End-to-end observer latency must come exclusively from the original process.
      for (const hop of outcome.hops) {
        const event = originalEvents.get(coords(hop));
        assert(event && Number.isFinite(event.seenMs));
      }
      const after = await state(row.endBlocks[1]);
      assert.equal(after.status, 1);
      assert(eq(after.version, plan.version) && eq(after.seq, row.before.seq));
      assert(BigInt(after.spent) > BigInt(row.before.spent));
      assert(BigInt(outcome.netRedeemedRaw) > 0n);
      await receipts(row, clients);
      Object.assign(row, outcome, { after, grossSpentDeltaRaw: String(BigInt(after.spent)-BigInt(row.before.spent)) });
      delete row.failure;
      save();
      console.log(label, "same-version public fill", outcome.nextCycle, outcome.nextSlice);
      break;
    }
    save();
    await sleep(8000);
  }
  assert(row.complete, "original observation window expired without the subsequent fill");
} finally {
  fs.closeSync(lock);
  fs.unlinkSync(file + ".lock");
}
