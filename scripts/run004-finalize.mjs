#!/usr/bin/env node
import { runId } from "./run004-paths.mjs";
import { assertIdentities, deploymentRows } from "./run004-release.mjs";
import { projectRun004 } from "../frontend/scripts/run004-summary.mjs";
import { manifest } from "./run004-accounting.mjs";
import { tmpdir } from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { ABI, B, L, U, eq, controlled } from "./run004-operator.mjs";
import { chains, client, viem, json, networks } from "./run004-rpc.mjs";
import { assess } from "./run004-benchmark.mjs";
import { operate, readPayer } from "./sentinel-ops.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const abi = [
  ...ABI.shard,
  ...ABI.vault,
  ...ABI.router,
  ...ABI.guardian,
  ...ABI.pool,
  ...ABI.vesting,
  ...ABI.yield,
];
function must(ok, message) {
  if (!ok) throw Error(message);
}
export function validate(cfg, archive, end) {
  must(
    cfg.dataSource !== "SIMULATED" &&
      archive.dataSource === "ONCHAIN_LIVE" &&
      end.dataSource === "ONCHAIN_LIVE",
    "live evidence required",
  );
  assertIdentities(cfg, archive);
  assertIdentities(cfg, end);
  for (const k of ["router", "vault", "primaryGuardian"])
    must(eq(archive[k], cfg[k]), "deployment mismatch: " + k);
  for (const k of ["router", "vault"])
    must(eq(end[k], cfg[k]), "terminal manifest mismatch");
  const labels = new Set(archive.rounds.map((r) => r.label));
  must(
    labels.size === archive.rounds.length &&
      cfg.rounds.length === labels.size &&
      new Set(cfg.rounds.map((r) => r.label)).size === labels.size &&
      cfg.rounds.every((r) => labels.has(r.label)),
    "required round set mismatch",
  );
  for (const branch of ["A", "B", "C"])
    must(
      cfg.rounds.some((r) => r.branch === branch),
      "missing branch " + branch,
    );
  const flags = [];
  for (const r of archive.rounds) {
    const planned = cfg.rounds.find((x) => x.label === r.label);
    must(
      r.complete &&
        !r.failure &&
        r.branch === planned.branch &&
        eq(r.id, planned.id) &&
        eq(r.version, planned.version) &&
        eq(r.source, planned.source),
      "incomplete or mismatched round " + r.label,
    );
    must(
      r.hops?.length === 3 &&
        r.receipts?.length >= 3 &&
        r.hops.every((h) =>
          r.receipts.some(
            (x) =>
              x.chain === h.chain &&
              eq(x.receipt.transactionHash, h.tx) &&
              x.receipt.status === "success" &&
              x.receipt.blockHash,
          ),
        ),
      "missing successful hop receipt",
    );
    must(
      end.strategies.some(
        (s) =>
          eq(s.id, r.id) &&
          eq(s.version, r.version) &&
          [5, 6].includes(s.status),
      ),
      "missing terminal strategy",
    );
    if (r.fallback || r.retries?.length)
      flags.push({ label: r.label, retries: r.retries, fallback: r.fallback });
  }
  const expected = new Set(
    [
      cfg.router,
      cfg.primaryGuardian,
      cfg.sentinel,
      ...cfg.rounds.map((r) => r.shard ?? cfg.sentinel),
    ].map((x) => x.toLowerCase()),
  );
  for (const addr of expected)
    must(
      end.payers.some((p) => eq(p.payer, addr)),
      "missing terminal payer " + addr,
    );
  must(
    end.payers.every(
      (p) => BigInt(p.debt) === 0n && BigInt(p.blockNumber) > 0n,
    ),
    "terminal debt",
  );
  for (const r of cfg.rounds) {
    for (const kind of [0, 1, 2, 4])
      must(
        end.filters.some(
          (f) => f.kind === kind && eq(f.target, cfg.policy.pair),
        ),
        "missing primary filter " + kind,
      );
    if (r.branch === "B")
      must(
        end.filters.some((f) => f.kind === 3 && eq(f.target, r.source)),
        "missing yield filter",
      );
    must(r.sources?.length, "missing bound source plan");
    for (const s of r.sources)
      must(
        end.filters.some(
          (f) =>
            eq(f.shard, r.shard ?? cfg.sentinel) &&
            eq(f.chain, s.originChainId) &&
            eq(f.target, s.sourceContract),
        ),
        "missing sentinel filter",
      );
  }
  must(
    end.filters?.length &&
      end.filters.every((f) =>
        f.kind === 4
          ? f.active === true
          : f.kind !== undefined
            ? f.active === false
            : BigInt(f.count) === 0n,
      ),
    "open dynamic filter",
  );
  return flags;
}
async function confirm(cfg, a, end, identities, close) {
  const clients = Object.fromEntries(
    chains.map((entry) => [
      entry[0].chainId,
      client(entry, undefined, { canonical: true }),
    ]),
  );
  const heights = {};
  for (const [id, c] of Object.entries(clients)) {
    must((await c.getChainId()) === Number(id), "chain mismatch");
    heights[id] = (await c.getBlock({ blockTag: "finalized" })).number;
  }
  for (const row of identities) {
    const c = clients[row.chainId],
      n = BigInt(row.block);
    must(
      n <= heights[row.chainId] &&
        (await c.getBlock({ blockNumber: n })).hash === row.blockHash,
      "unfinalized runtime",
    );
    const code = await c.getCode({ address: row.address, blockNumber: n });
    must(
      code &&
        viem.keccak256(code) === row.codeHash &&
        (code.length - 2) / 2 === row.byteSize,
      "runtime mismatch",
    );
  }
  if (runId(cfg) === "run-004b") {
    for (const [id, head] of Object.entries(close.heads)) {
      const n = BigInt(head.number);
      must(
        n <= heights[id] &&
          eq((await clients[id].getBlock({ blockNumber: n })).hash, head.hash),
        "orphaned close",
      );
    }
    const pinned = await manifest(
      cfg,
      clients,
      Object.fromEntries(
        Object.entries(close.heads).map(([id, head]) => [
          id,
          { ...head, number: BigInt(head.number) },
        ]),
      ),
    );
    for (const row of identities)
      must(
        pinned.runtime.some(
          (r) => r.label === row.label && r.codeHash === row.codeHash,
        ),
        "closing deployment changed",
      );
    const targets = [
      [
        cfg.primaryGuardian,
        networks.baseSepolia.primaryGuardianCallbackGasLimit,
      ],
      [cfg.sentinel, networks.baseSepolia.defaultCallbackGasLimit],
    ];
    for (const [address, limit] of targets) {
      must(
        (await clients[L].readContract({
          address,
          abi: viem.parseAbi(["function callbackGas() view returns(uint64)"]),
          functionName: "callbackGas",
          blockNumber: heights[L],
        })) === BigInt(limit),
        "callbackGas mismatch",
      );
    }
  }
  for (const r of a.rounds) {
    const logs = [];
    for (const entry of r.receipts) {
      const c = clients[entry.chain],
        old = entry.receipt,
        actual = await c.getTransactionReceipt({ hash: old.transactionHash });
      must(
        actual.status === "success" &&
          actual.blockHash === old.blockHash &&
          actual.blockNumber <= heights[entry.chain],
        "receipt not finalized/canonical",
      );
      for (const l of actual.logs) {
        let d;
        try {
          d = viem.decodeEventLog({ abi, ...l });
        } catch {
          continue;
        }
        logs.push({
          chain: entry.chain,
          address: l.address,
          name: d.eventName,
          args: d.args,
          tx: l.transactionHash,
          index: l.logIndex,
          block: String(l.blockNumber),
          blockHash: l.blockHash,
        });
      }
    }
    const planned = cfg.rounds.find((x) => x.label === r.label);
    const verified = assess(cfg, planned, logs);
    must(
      verified.complete &&
        verified.hops.every(
          (h, i) =>
            eq(h.tx, r.hops[i].tx) &&
            h.index === r.hops[i].index &&
            h.chain === r.hops[i].chain,
        ),
      "canonical branch proof incomplete",
    );
    for (const [idx, blocks] of [
      [0, r.startBlocks],
      [1, r.endBlocks],
    ]) {
      const n = BigInt(blocks[1]);
      must(n <= heights[B], "unfinalized state");
      const h = await clients[B].readContract({
        address: cfg.vault,
        abi: ABI.vault,
        functionName: "getVaultHealthSnapshot",
        args: [BigInt(r.id)],
        blockNumber: n,
      });
      must(
        h.account.status === (idx && r.branch === "A" ? 3 : 1) &&
          eq(h.account.version, r.version),
        "canonical strategy state mismatch",
      );
      if (r.branch === "C") {
        const nonce = await clients[B].getTransactionCount({
          address: h.account.owner,
          blockNumber: n,
        });
        must(
          nonce === r.ownerNonceBefore && nonce === r.ownerNonceAfter,
          "owner nonce changed",
        );
        const count = await clients[L].readContract({
          address: r.shard ?? cfg.sentinel,
          abi: ABI.shard,
          functionName: "ownedRefs",
          args: [
            BigInt(r.id),
            BigInt(B),
            r.source,
            BigInt(viem.toEventSelector("Sync(uint112,uint112)")),
          ],
          blockNumber: BigInt(blocks[2]),
        });
        must(
          count > 0n && eq(count, r.refsBefore) && eq(count, r.refsAfter),
          "watch evidence mismatch",
        );
      }
    }
  }
  const current = await operate("check-payers", cfg, (id) => clients[id]);
  for (const p of current) {
    const t = end.payers.find(
      (x) =>
        eq(x.payer, p.payer) &&
        x.chainId === p.chainId &&
        eq(x.provider, p.provider),
    );
    must(
      t && BigInt(t.blockNumber) <= heights[p.chainId] && p.debt === 0n,
      "payer coverage/finality/debt mismatch",
    );
    const reading = await readPayer(
      clients[p.chainId],
      p.chainId,
      p.payer,
      p.provider,
      BigInt(t.blockNumber),
      0n,
    );
    must(
      reading.debt === 0n &&
        eq(reading.reserves, t.reserves) &&
        eq(reading.nativeBalance, t.nativeBalance),
      "payer snapshot mismatch",
    );
  }
  must(
    eq(
      await clients[B].readContract({
        address: cfg.router,
        abi: ABI.router,
        functionName: "sentinel",
      }),
      cfg.sentinel,
    ),
    "initial shard mismatch",
  );
  for (const [name, addr] of [
    ["RehearsalPool", cfg.originPool],
    ["RehearsalVesting", cfg.originVesting],
  ])
    await controlled({ clients }, U, addr, name, "TriggerL1ShockRehearsal.s");
  const h = BigInt(end.filterBlock);
  must(h <= heights[L], "terminal filters not finalized");
  for (const f of end.filters) {
    const active =
      f.kind === undefined
        ? await clients[L].readContract({
            address: f.shard,
            abi: ABI.shard,
            functionName: "refCount",
            args: [BigInt(f.chain), f.target, BigInt(f.topic)],
            blockNumber: h,
          })
        : (
            await clients[L].readContract({
              address: cfg.primaryGuardian,
              abi: ABI.guardian,
              functionName: "getSubscriptionFilter",
              args: [f.target, f.kind],
              blockNumber: h,
            })
          )[2];
    must(
      active === (f.kind === 4 ? true : f.kind === undefined ? 0n : false),
      "terminal filter mismatch",
    );
  }
  for (const r of cfg.rounds) {
    for (const source of r.sources) {
      const shard = r.shard ?? cfg.sentinel,
        topic = await clients[L].readContract({
          address: shard,
          abi: ABI.shard,
          functionName: "topic",
          args: [source],
          blockNumber: h,
        });
      must(
        (await clients[L].readContract({
          address: shard,
          abi: ABI.shard,
          functionName: "refCount",
          args: [BigInt(source.originChainId), source.sourceContract, topic],
          blockNumber: h,
        })) === 0n,
        "bound physical refcount not zero",
      );
    }
  }
  for (const r of cfg.rounds) {
    const h = await clients[B].readContract({
      address: cfg.vault,
      abi: ABI.vault,
      functionName: "getVaultHealthSnapshot",
      args: [BigInt(r.id)],
      blockNumber: heights[B],
    });
    must(
      [5, 6].includes(h.account.status) &&
        !h.idleShares &&
        !h.claimableInRaw &&
        !h.claimableOutRaw,
      "unsettled strategy",
    );
  }
}
export async function finalize(
  dir,
  cfg,
  a,
  end,
  { apply = false, verify = confirm, sync } = {},
) {
  const flags = validate(cfg, a, end);
  const id = runId(cfg),
    evidenceDir = path.join(dir, "evidence", id);
  const rows =
    id === "run-004b"
      ? deploymentRows(
          cfg,
          JSON.parse(
            fs.readFileSync(path.join(evidenceDir, "verified-deployment.json")),
          ),
        )
      : [];
  let close, ledger;
  if (id === "run-004b") {
    const load = (name) =>
      JSON.parse(fs.readFileSync(path.join(evidenceDir, name + ".json")));
    close = load("finalized-close");
    ledger = load("cost-ledger");
    assertIdentities(cfg, close);
    assertIdentities(cfg, ledger);
    must(
      close.dataSource === "ONCHAIN_LIVE" && close.blockTag === "finalized",
      "missing finalized close",
    );
    for (const key of ["filterBlock", "filters", "payers", "strategies"])
      assert.deepEqual(close[key], end[key]);
    must(
      [B, L, U].every(
        (chain) => close.heads?.[chain]?.hash && close.heads[chain].number,
      ),
      "missing finalized heads",
    );
    must(
      ledger.dataSource === "ONCHAIN_LIVE" &&
        ledger.status === "FINAL" &&
        ledger.wallets?.length === 4 &&
        ledger.wallets.every(
          (w) =>
            w.unattributedDeltaWei === "0" &&
            eq(w.closingBlock, close.heads[w.chainId]?.number),
        ) &&
        ledger.transactions?.length &&
        cfg.rounds.every((r) => ledger.claims?.some((c) => eq(c.id, r.id))),
      "incomplete run ledger",
    );
  }
  await verify(cfg, a, end, rows, close);
  const file = path.join(dir, "evidence/deployments.json"),
    before = fs.readFileSync(file),
    registry = JSON.parse(before);
  const set = (network, fields) => {
    registry[network] ??= {};
    for (const [k, v] of Object.entries(fields)) {
      const addr = viem.getAddress(v);
      must(
        !registry[network][k] || eq(registry[network][k], addr),
        "existing live address conflict",
      );
      registry[network][k] = addr;
    }
  };
  set("baseSepolia", {
    sentinelVault: cfg.vault,
    sentinelSignalRouter: cfg.router,
  });
  set("reactiveLasna", {
    crossChainSentinelReactive: cfg.sentinel,
    primaryGuardian: cfg.primaryGuardian,
  });
  set("unichainSepolia", {
    rehearsalPool: cfg.originPool,
    rehearsalVesting: cfg.originVesting,
  });
  registry.v22Release = { runId: id };
  if (id === "run-004b") {
    const verified = JSON.parse(
      fs.readFileSync(path.join(evidenceDir, "verified-deployment.json")),
    );
    const projected = projectRun004(a, networks, {
      registry,
      verified,
      ledger,
      close,
    });
    must(
      projected.status === "FINALIZED_LIVE",
      "proposed deployment projection remains locked",
    );
    assertIdentities(cfg, { ...projected, runId: id });
  }
  if (apply) {
    const snapshot = path.join(
      dir,
      "frontend/src/frozen/evidence/deployments.json",
    );
    const readme = path.join(dir, "README.md"),
      priorPage = fs.readFileSync(readme, "utf8");
    const marker =
      /<!-- run004-status-start -->[\s\S]*?<!-- run004-status-end -->/;
    must(marker.test(priorPage), "missing README evidence marker");
    const page = priorPage.replace(
      marker,
      `<!-- run004-status-start -->\n**Live testnet verified.** ${a.rounds.length} required rounds passed. [Raw receipts](evidence/${id}/benchmark-raw.json) · [Latency and polling control](docs/${id}/BENCHMARK.md).\n<!-- run004-status-end -->`,
    );
    const fd = fs.openSync(file + ".lock", "wx");
    const frozen = path.join(dir, "frontend/src/frozen"),
      backup = fs.mkdtempSync(path.join(tmpdir(), "guardian-release-"));
    try {
      fs.cpSync(frozen, path.join(backup, "frozen"), { recursive: true });
      assert.deepEqual(fs.readFileSync(file), before);
      fs.writeFileSync(file + ".tmp", json(registry) + "\n");
      fs.renameSync(file + ".tmp", file);
      try {
        fs.writeFileSync(readme, page);
        (
          sync ??
          (() =>
            execFileSync(
              process.execPath,
              [path.join(dir, "frontend/scripts/frozen-inputs.mjs")],
              { stdio: "inherit" },
            ))
        )();
        if (id === "run-004b") {
          const current = JSON.parse(
            fs.readFileSync(path.join(frozen, "evidence/current.json")),
          );
          assertIdentities(cfg, current);
          must(current.status === "FINALIZED_LIVE", "current snapshot locked");
          assert.deepEqual(JSON.parse(fs.readFileSync(snapshot)), registry);
        }
      } catch (e) {
        fs.writeFileSync(readme, priorPage);
        fs.writeFileSync(file, before);
        fs.rmSync(frozen, { recursive: true, force: true });
        fs.cpSync(path.join(backup, "frozen"), frozen, { recursive: true });
        throw e;
      }
    } finally {
      fs.rmSync(backup, { force: true, recursive: true });
      fs.closeSync(fd);
      fs.unlinkSync(file + ".lock");
    }
  }
  return { applied: apply, flags, registry };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [file, flag, ...extra] = process.argv.slice(2);
  must(
    file && (!flag || flag === "--apply") && !extra.length,
    "usage: run004-finalize.mjs config [--apply]",
  );
  const load = (p) => JSON.parse(fs.readFileSync(p)),
    cfg = load(file);
  console.log(
    json(
      await finalize(
        root,
        cfg,
        load(path.join(root, "evidence", runId(cfg), "benchmark-raw.json")),
        load(
          runId(cfg) === "run-004b"
            ? path.join(root, "evidence", runId(cfg), "terminal.json")
            : cfg.terminalPath,
        ),
        { apply: flag === "--apply" },
      ),
    ),
  );
}
