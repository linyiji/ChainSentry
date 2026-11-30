#!/usr/bin/env node
import { readFileSync } from "node:fs";
import {
  ABI,
  B,
  U,
  controlled,
  eq,
  operator,
  until,
} from "./run004-operator.mjs";
import { viem } from "./run004-rpc.mjs";
const [file, label] = process.argv.slice(2),
  cfg = JSON.parse(readFileSync(file)),
  r = cfg.rounds.find((x) => x.label === label);
if (!r) throw Error("unknown round");
const op = await operator(cfg,()=>"branch"+r.branch),
  id = BigInt(r.id),
  h = await op.health(r),
  duration = r.timeoutMs ?? cfg.timeoutMs ?? 120000;
if (h.account.status !== 1 || h.account.version !== r.version)
  throw Error("inactive or stale round");
const allowed = (chain, address) => {
  if (!cfg.allowedSources[chain]?.some((a) => eq(a, address)))
    throw Error("unapproved stimulus source");
};
allowed(r.branch === "A" ? U : B, r.source);
const base = op.clients[B],
  start = await base.getBlockNumber();
const scans = new Map();
async function keyLogs(address, abi, name, block = start) {
  const key = [address, name, block].join(":"),
    scan = scans.get(key) ?? { cursor: block, logs: [] };
  scans.set(key, scan);
  const head = await base.getBlockNumber(),
    event = abi.find((e) => e.type === "event" && e.name === name);
  while (scan.cursor <= head) {
    const to = scan.cursor + 99n < head ? scan.cursor + 99n : head;
    scan.logs.push(
      ...(await base.getLogs({
        address,
        event,
        fromBlock: scan.cursor,
        toBlock: to,
      })),
    );
    scan.cursor = to + 1n;
  }
  return scan.logs;
}
async function fixture(chain, address, name, fn, args) {
  await controlled(op, chain, address, name, "TriggerL1ShockRehearsal.s");
  return op.send(
    chain,
    address,
    name === "RehearsalPool" ? ABI.pool : ABI.vesting,
    fn,
    args,
  );
}
if (r.branch === "A") {
  const isDrain = (r.originEvent ?? "Sync") === "Sync";
  const receipt = isDrain
    ? await fixture(U, r.source, "RehearsalPool", "drain", [])
    : await fixture(U, r.source, "RehearsalVesting", "release", [
        BigInt(r.releaseRaw ?? 1),
      ]);
  if (isDrain) {
    const block = await op.clients[U].getBlock({
      blockNumber: receipt.blockNumber,
    });
    const sync = await op.clients[U].getLogs({
      address: r.source,
      event: ABI.pool.find((x) => x.name === "Sync"),
      blockHash: block.hash,
    });
    if (
      sync.length !== 1 ||
      sync[0].transactionHash !== receipt.transactionHash
    )
      throw Error("drain reserve change not isolated in its block");
  }
} else if (r.branch === "B") {
  await controlled(op, B, r.source, "MockERC4626YieldVault");
  const tx = await op.send(B, r.source, ABI.yield, "configureLiquidity", [
    viem.maxUint256,
    9200,
    false,
  ]);
  await until(
    async () =>
      (
        await keyLogs(
          cfg.router,
          ABI.router,
          "YieldRecallApplied",
          tx.blockNumber,
        )
      ).some((e) => eq(e.args.adapter, r.source)) &&
      (
        await keyLogs(cfg.vault, ABI.vault, "YieldRedeemed", tx.blockNumber)
      ).some((e) => e.args.id === id && e.args.assets > e.args.fee),
    duration,
  );
  await op.bridge("/slot", { id: r.id });
  await until(async () => {
    const now = await op.health(r);
    return (
      now.account.status === 1 &&
      now.account.version === r.version &&
      now.account.spent > h.account.spent
    );
  }, duration);
} else if (r.branch === "C") {
  if (eq(h.account.owner, cfg.operator))
    throw Error("dedicated strategy owner required");
  allowed(B, r.softSource);
  await fixture(B, r.source, "RehearsalPool", "transientDrain", []);
  await until(
    async () =>
      (await keyLogs(cfg.router, ABI.router, "LocalRiskCleared")).some(
        (e) => e.args.id === id,
      ),
    duration,
  );
  const cap = Number(
    await op.read(B, cfg.router, ABI.router, "maxSoftSkipsPerHour"),
  );
  if (cap < 1) throw Error("budget must permit at least one soft skip");
  for (let attempt = 0; attempt <= cap; attempt++) {
    const tx = await fixture(B, r.softSource, "RehearsalVesting", "release", [
      BigInt(r.releaseRaw ?? 1),
    ]);
    await until(
      async () =>
        (
          await keyLogs(
            cfg.router,
            ABI.router,
            "CrossChainGuardTriggered",
            tx.blockNumber,
          )
        ).some(
          (e) =>
            e.args.strategyId === id &&
            e.args.guardAction === 1 &&
            eq(e.args.sourceContract, r.softSource),
        ),
      duration,
    );
    await op.bridge("/slot", { id: r.id });
    const result = await until(async () => {
      for (const name of ["SoftSkipBudgetReached", "ExternalTickSkipped"])
        if (
          (await keyLogs(cfg.router, ABI.router, name, tx.blockNumber)).some(
            (e) => (e.args.id ?? e.args.strategyId) === id,
          )
        )
          return name;
    }, duration);
    if (result === "SoftSkipBudgetReached") break;
    if (attempt === cap) throw Error("rolling budget never reached");
  }
} else throw Error("unknown branch");
