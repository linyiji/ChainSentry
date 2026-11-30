#!/usr/bin/env node
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  ABI,
  B,
  U,
  L,
  operator,
  eq,
  until,
  controlled,
} from "./run004-operator.mjs";
import { json, viem } from "./run004-rpc.mjs";
import { operate } from "./sentinel-ops.mjs";
import { runId } from "./run004-paths.mjs";
const [file, cmd, label] = process.argv.slice(2),
  cfg = JSON.parse(fs.readFileSync(file));
if (!["prepare", "sequence", "cleanup"].includes(cmd))
  throw Error(
    "usage: run004-prepare.mjs config prepare|sequence [label] | cleanup",
  );
if (cfg.dataSource !== "SIMULATED" && runId(cfg) === "run-004b") {
  const expected = fileURLToPath(
    new URL("../evidence/run-004b/terminal.json", import.meta.url),
  );
  if (path.resolve(cfg.terminalPath) !== expected)
    throw Error("004B requires its own terminalPath");
}
const op = await operator(cfg,()=>cmd==="cleanup"?"cleanup":"funding"),
  write = (path, obj) => {
    fs.writeFileSync(path + ".tmp", json(obj) + "\n", { mode: 0o600 });
    fs.renameSync(path + ".tmp", path);
  };
const sync = () =>
  operate(
    "sync-attach",
    cfg,
    (id) => op.clients[id],
    async (shard, name, args) => ({
      mode: "confirmed",
      shard,
      name,
      tx: (await op.send(L, shard, ABI.shard, name, args)).transactionHash,
    }),
  );
const params = (r) => ({
  ...cfg.policy,
  yieldAdapter: r.branch === "B" ? r.source : viem.zeroAddress,
  hotBufferSlices: r.branch === "B" ? 2 : 0,
  yieldPerformanceFeeBps: r.branch === "B" ? 1000 : 0,
});
async function prepare(r) {
  const owner = r.branch === "C" ? cfg.strategyOwner : cfg.operator,
    p = params(r),
    amount = BigInt(cfg.depositRaw);
  if (r.branch === "C" && (!owner || eq(owner, cfg.operator)))
    throw Error("C needs dedicated owner");
  await op.send(L, cfg.primaryGuardian, ABI.guardian, "initCron");
  await op.send(L, cfg.primaryGuardian, ABI.guardian, "provisionPool", [
    p.pair,
  ]);
  if (r.branch === "B") {
    if (await op.read(B, cfg.vault, ABI.vault, "yieldRecalled", [r.source]))
      throw Error("fresh yield adapter required");
    await op.send(L, cfg.primaryGuardian, ABI.guardian, "provisionYield", [
      r.source,
      true,
    ]);
  }
  if (r.branch === "C") {
    const cap = await op.read(B, cfg.router, ABI.router, "maxSoftSkipsPerHour");
    if (cfg.originalSoftCap === undefined) {
      cfg.originalSoftCap = cap;
      write(file, cfg);
    }
    if (cap !== 1)
      await op.send(B, cfg.router, ABI.router, "setMaxSoftSkipsPerHour", [1]);
  }
  if (!r.id) {
    if (r.branch === "C") {
      const available = await op.clients[B].getBalance({ address: owner }),
        target = viem.parseEther("0.003");
      if (available < target)
        await op.send(B, owner, [], null, [], cfg.operator, target - available);
    }
    const bal = await op.read(B, p.tokenIn, ABI.token, "balanceOf", [owner]);
    if (bal < amount) {
      await controlled(op, B, p.tokenIn, "MockERC20");
      await op.send(B, p.tokenIn, ABI.token, "mint", [owner, amount - bal]);
    }
    await op.send(
      B,
      p.tokenIn,
      ABI.token,
      "approve",
      [cfg.vault, amount],
      owner,
    );
    const receipt = await op.send(
      B,
      cfg.vault,
      ABI.vault,
      "createStrategy",
      [p, amount],
      owner,
      BigInt(cfg.activationFeeWei ?? 0),
    );
    const [created] = viem.parseEventLogs({
      abi: ABI.vault,
      eventName: "StrategyCreated",
      logs: receipt.logs,
    });
    r.id = String(created.args.id);
    r.version = 1;
    r.createTx = receipt.transactionHash;
    write(file, cfg);
  }
  const h = await op.health(r);
  if (
    !eq(h.account.owner, owner) ||
    h.account.status !== 1 ||
    h.account.version !== r.version
  )
    throw Error("unexpected strategy state");
  await op.bridge("/advance-finality", {});
  if (!r.sources) {
    const specs =
      r.branch === "A"
        ? [[U, r.source, r.originEvent === "VestingReleased" ? 3 : 0, 2]]
        : r.branch === "B"
          ? [[B, r.source, 4, 1]]
          : [
              [B, r.source, 0, 2],
              [B, r.softSource, 3, 1],
            ];
    const sources = [];
    for (const [chain, address, kind, action] of specs) {
      if (!cfg.allowedSources[chain]?.some((a) => eq(a, address)))
        throw Error("unapproved source");
      const block = await op.clients[chain].getBlock({ blockTag: "finalized" });
      const refs =
        kind === 0
          ? await op.read(
              chain,
              address,
              ABI.pool,
              "getReserves",
              [],
              block.number,
            )
          : [0n, 0n];
      sources.push({
        originChainId: chain,
        sourceContract: address,
        sourceKind: kind,
        guardAction: action,
        threshold: kind === 0 ? 2000 : kind === 4 ? 10000 : 1,
        reference0: refs[0],
        reference1: refs[1],
        startAfterBlock: block.number,
        vesting: kind === 3,
      });
    }
    r.sources = sources.sort(
      (a, b) =>
        a.originChainId - b.originChainId ||
        a.sourceContract
          .toLowerCase()
          .localeCompare(b.sourceContract.toLowerCase()) ||
        a.sourceKind - b.sourceKind,
    );
    write(file, cfg);
  }
  if (
    (await op.read(B, cfg.router, ABI.router, "commitments", [
      BigInt(r.id),
      r.version,
    ])) === viem.zeroHash
  )
    await op.send(
      B,
      cfg.router,
      ABI.router,
      "bindSources",
      [BigInt(r.id), r.sources],
      owner,
    );
  await op.bridge("/advance-finality", {});
  await until(
    async () => {
      const rows = await sync(),
        row = rows.find((x) => eq(x.id, r.id) && eq(x.version, r.version));
      if (row?.error) throw Error(row.error);
      if (!row) return false;
      r.shard = row.alreadyAttached ?? row.shard;
      return !!r.shard;
    },
    cfg.timeoutMs ?? 120000,
    op.sim ? 50 : 3000,
  );
  write(file, cfg);
}
if (cmd !== "cleanup") {
  const rounds = cfg.rounds.filter((r) => !label || r.label === label);
  if (!rounds.length) throw Error("unknown round");
  for (const r of rounds) {
    await prepare(r);
    if (cmd === "sequence") {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "run004-round-config-"));
      try {
        const active = path.join(dir, "active.json");
        write(active, { ...cfg, rounds: [r] });
        const script = (name) => fileURLToPath(new URL(name, import.meta.url));
        execFileSync(
          process.execPath,
          [
            script("run004-benchmark.mjs"),
            active,
            "--driver",
            script("run004-driver.mjs"),
          ],
          { stdio: "inherit" },
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
} else {
  const terminal = {
    runId: runId(cfg),
    sentinel: cfg.sentinel,
    primaryGuardian: cfg.primaryGuardian,
    dataSource: op.sim ? "SIMULATED" : "ONCHAIN_LIVE",
    router: cfg.router,
    vault: cfg.vault,
    strategies: [],
    filters: [],
  };
  for (const r of cfg.rounds) {
    const id = BigInt(r.id),
      h = await op.health(r),
      owner = h.account.owner;
    if (![5, 6].includes(h.account.status))
      await op.send(B, cfg.vault, ABI.vault, "cancelStrategy", [id], owner);
    const claimable = await op.health(r);
    const claim =
      claimable.claimableInRaw ||
      claimable.claimableOutRaw ||
      claimable.idleShares
        ? await op.send(B, cfg.vault, ABI.vault, "withdrawFunds", [id], owner)
        : null;
    const decoded = (claim?.logs ?? [])
      .filter((log) => eq(log.address, cfg.vault))
      .flatMap((log) => {
        try {
          const result = viem.decodeEventLog({ abi: ABI.vault, ...log });
          return result.eventName === "FundsClaimed" ? [result.args] : [];
        } catch {
          return [];
        }
      });
    const reported = decoded.find((x) => eq(x.id, id) && eq(x.owner, owner));
    const final = await op.health(r);
    if (final.claimableInRaw || final.claimableOutRaw || final.idleShares)
      throw Error("unsettled strategy " + id);
    terminal.strategies.push({
      id: r.id,
      version: r.version,
      status: final.account.status,
      ...(reported
        ? {
            claimTx: claim.transactionHash,
            claimedInputRaw: reported.principalAndYield,
            claimedOutputRaw: reported.output,
          }
        : {}),
      idleShares: final.idleShares,
      claimableInRaw: final.claimableInRaw,
      claimableOutRaw: final.claimableOutRaw,
    });
  }
  await until(
    async () => {
      const height = await op.clients[L].getBlockNumber(),
        filters = [];
      const check = async (target, kind) => {
        const [, , active] = await op.read(
          L,
          cfg.primaryGuardian,
          ABI.guardian,
          "getSubscriptionFilter",
          [target, kind],
          height,
        );
        filters.push({ target, kind, active });
        return active;
      };
      for (const kind of [0, 1, 2, 4])
        if ((await check(cfg.policy.pair, kind)) !== (kind === 4)) return false;
      for (const r of cfg.rounds) {
        if (r.branch === "B" && (await check(r.source, 3))) return false;
        for (const s of r.sources) {
          const shard = r.shard ?? cfg.sentinel,
            topic = await op.read(L, shard, ABI.shard, "topic", [s], height);
          const count = await op.read(
            L,
            shard,
            ABI.shard,
            "refCount",
            [BigInt(s.originChainId), s.sourceContract, topic],
            height,
          );
          filters.push({
            shard,
            topic,
            chain: s.originChainId,
            target: s.sourceContract,
            count,
          });
          if (count !== 0n) return false;
        }
      }
      terminal.filterBlock = height;
      terminal.filters = filters;
      return true;
    },
    cfg.timeoutMs ?? 120000,
    op.sim ? 100 : 3000,
  );
  if (
    cfg.originalSoftCap !== undefined &&
    (await op.read(B, cfg.router, ABI.router, "maxSoftSkipsPerHour")) !==
      cfg.originalSoftCap
  )
    await op.send(B, cfg.router, ABI.router, "setMaxSoftSkipsPerHour", [
      cfg.originalSoftCap,
    ]);
  terminal.payers = await operate("check-payers", cfg, (id) => op.clients[id]);
  if (terminal.payers.some((p) => p.debt !== 0n))
    throw Error("outstanding service debt");
  write(cfg.terminalPath, terminal);
}
