import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { finalize, validate } from "./run004-finalize.mjs";
const addr = (i) => "0x" + i.toString(16).padStart(40, "0"),
  hash = (i) => "0x" + String(i).padStart(64, "0");
function fixture() {
  const cfg = {
    policy: { pair: addr(8) },
    router: addr(1),
    vault: addr(2),
    primaryGuardian: addr(3),
    sentinel: addr(4),
    originPool: addr(5),
    originVesting: addr(6),
  };
  cfg.rounds = ["A", "B", "C"].map((branch, i) => ({
    branch,
    label: "round-" + i,
    id: String(i + 1),
    version: 1,
    source: addr(5),
    sources: [{ originChainId: 1301, sourceContract: addr(5) }],
  }));
  const a = {
    ...cfg,
    dataSource: "ONCHAIN_LIVE",
    rounds: cfg.rounds.map((r) => ({
      ...r,
      complete: true,
      hops: [1, 2, 3].map((chain, i) => ({ chain, tx: hash(i) })),
      receipts: [1, 2, 3].map((chain, i) => ({
        chain,
        receipt: {
          status: "success",
          transactionHash: hash(i),
          blockHash: hash(7),
        },
      })),
    })),
  };
  const end = {
    ...cfg,
    dataSource: "ONCHAIN_LIVE",
    strategies: cfg.rounds.map((r) => ({ ...r, status: 6 })),
    filters: [
      ...[0, 1, 2, 4].map((kind) => ({
        kind,
        target: cfg.policy.pair,
        active: kind === 4,
      })),
      { kind: 3, target: addr(5), active: false },
      { shard: cfg.sentinel, chain: 1301, target: addr(5), count: "0" },
    ],
    payers: [cfg.router, cfg.primaryGuardian, cfg.sentinel].map((payer) => ({
      payer,
      debt: "0",
      blockNumber: "100",
    })),
  };
  return { cfg, a, end };
}
test("unlock refuses simulated, incomplete, unconfirmed and indebted evidence", () => {
  for (const mutate of [
    (f) => (f.a.dataSource = "SIMULATED"),
    (f) => (f.a.rounds[0].complete = false),
    (f) => f.a.rounds[1].receipts.pop(),
    (f) => (f.end.payers[1].debt = "1"),
    (f) => f.end.payers.pop(),
    (f) => f.a.rounds.pop(),
  ]) {
    const f = fixture();
    mutate(f);
    assert.throws(() => validate(f.cfg, f.a, f.end));
  }
});
test("finalize dry-run leaves registry and snapshot untouched; apply publishes reviewed fields", async () => {
  const { cfg, a, end } = fixture(),
    dir = fs.mkdtempSync(path.join(tmpdir(), "run004-unlock-"));
  const create = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const registry = path.join(dir, "evidence/deployments.json"),
    snapshot = path.join(dir, "frontend/src/frozen/evidence/deployments.json");
  const verify = async () => {},
    sync = () => fs.copyFileSync(registry, snapshot);
  try {
    create(registry, '{"baseSepolia":{"strategyVault":"sealed"}}');
    create(snapshot, "archived");
    create(
      path.join(dir, "README.md"),
      "<!-- run004-status-start -->pending<!-- run004-status-end -->",
    );
    const old = fs.readFileSync(registry, "utf8");
    const proposed = await finalize(dir, cfg, a, end, { verify, sync });
    assert.equal(proposed.applied, false);
    assert.equal(fs.readFileSync(registry, "utf8"), old);
    assert.equal(fs.readFileSync(snapshot, "utf8"), "archived");
    await assert.rejects(
      finalize(dir, cfg, a, end, {
        apply: true,
        verify,
        sync: () => {
          throw Error("sync failed");
        },
      }),
    );
    assert.equal(fs.readFileSync(registry, "utf8"), old);
    const live = await finalize(dir, cfg, a, end, {
      apply: true,
      verify,
      sync,
    });
    assert.equal(live.registry.baseSepolia.strategyVault, "sealed");
    assert.equal(live.registry.baseSepolia.sentinelVault, cfg.vault);
    assert.deepEqual(fs.readFileSync(registry), fs.readFileSync(snapshot));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function roundBFixture() {
  const f = fixture();
  for (const item of [f.cfg, f.a, f.end]) item.runId = "run-004b";
  f.a.schema = 1;
  for (const r of f.a.rounds) {
    const route = [r.branch === "A" ? 1301 : 84532, 5318007, 84532];
    r.hops.forEach((h, i) => {
      h.chain = route[i];
      r.receipts[i].chain = route[i];
    });
    Object.assign(r, {
      shard: f.cfg.sentinel,
      chainDeltaSeconds: 1,
      observedDeltaMs: 0,
    });
  }
  const runtime = ["vault", "router", "sentinel", "primaryGuardian"].map(
    (label, i) => ({
      chainId: i < 2 ? 84532 : 5318007,
      label,
      address: f.cfg[label],
      codeHash: hash(8),
      byteSize: 200,
      block: "10",
      blockHash: hash(10),
    }),
  );
  return { ...f, verified: { ...f.cfg, dataSource: "ONCHAIN_LIVE", runtime } };
}
test("004B rejects every mismatched identity, a legacy close, a missing hop and a partial branch", () => {
  for (const role of ["vault", "router", "sentinel", "primaryGuardian"]) {
    const f = roundBFixture();
    f.end[role] = addr(99);
    assert.throws(() => validate(f.cfg, f.a, f.end), /mismatch/);
  }
  for (const mutate of [
    (f) => delete f.a.runId,
    (f) => delete f.end.runId,
    (f) => f.a.rounds[0].receipts.pop(),
    (f) => (f.a.rounds[2].complete = false),
  ]) {
    const f = roundBFixture();
    mutate(f);
    assert.throws(() => validate(f.cfg, f.a, f.end));
  }
});
test("004B dry-run and publication bind all four identities; failed sync restores the entire snapshot tree", async () => {
  const f = roundBFixture(),
    dir = fs.mkdtempSync(path.join(tmpdir(), "release-004b-"));
  const file = (k) => path.join(dir, k);
  const put = (k, v) => {
    fs.mkdirSync(path.dirname(file(k)), { recursive: true });
    fs.writeFileSync(file(k), typeof v === "string" ? v : JSON.stringify(v));
  };
  const reg = "evidence/deployments.json",
    fr = "frontend/src/frozen/evidence/",
    current = fr + "current.json",
    e = "evidence/run-004b/";
  const heads = Object.fromEntries(
    [1301, 84532, 5318007].map((id) => [id, { number: 50, hash: hash(50) }]),
  );
  const options = { verify: async () => {} };
  try {
    put(reg, {});
    put(current, "legacy");
    put(fr + "deployments.json", "legacy");
    put(
      "README.md",
      "<!-- run004-status-start -->pending<!-- run004-status-end -->",
    );
    put(e + "verified-deployment.json", f.verified);
    put(e + "finalized-close.json", { ...f.end, blockTag: "finalized", heads });
    put(e + "cost-ledger.json", {
      ...f.end,
      status: "FINAL",
      payers: f.end.payers.map((p) => ({
        ...p,
        depositPrincipalWei: "0",
        closing: { netCreditWei: "0" },
      })),
      wallets: [1301, 84532, 5318007, 84532].map((chainId) => ({
        chainId,
        closingBlock: 50,
        unattributedDeltaWei: "0",
      })),
      transactions: [{}],
      claims: f.cfg.rounds,
    });
    const dry = () => finalize(dir, f.cfg, f.a, f.end, options);
    f.verified.runtime[3].address = addr(88);
    put(e + "verified-deployment.json", f.verified);
    await assert.rejects(dry(), /identity/);
    f.verified.runtime[3].address = f.cfg.primaryGuardian;
    put(e + "verified-deployment.json", f.verified);
    assert.equal((await dry()).applied, false);
    assert.equal(fs.readFileSync(file(reg), "utf8"), "{}");
    assert.equal(fs.readFileSync(file(current), "utf8"), "legacy");
    const apply = (sync) =>
      finalize(dir, f.cfg, f.a, f.end, { ...options, apply: true, sync });
    await assert.rejects(
      apply(() => {
        put(current, "partial");
        put(fr + "unexpected.json", "partial");
        throw Error("disk full");
      }),
      /disk full/,
    );
    assert.equal(fs.existsSync(file(fr + "unexpected.json")), false);
    assert.equal(fs.readFileSync(file(current), "utf8"), "legacy");
    assert.equal(fs.readFileSync(file(reg), "utf8"), "{}");
    const result = await apply(() => {
      fs.copyFileSync(file(reg), file(fr + "deployments.json"));
      put(current, { ...f.cfg, status: "FINALIZED_LIVE" });
    });
    assert.equal(
      result.registry.reactiveLasna.primaryGuardian,
      f.cfg.primaryGuardian,
    );
    assert.deepEqual(
      JSON.parse(fs.readFileSync(file(fr + "deployments.json"))),
      result.registry,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
