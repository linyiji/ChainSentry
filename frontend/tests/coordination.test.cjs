const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  InMemoryStore,
  UpstashRedisStore,
} = require("../.test-build/src/lib/server/coordination-store");
const {
  blockingReasons,
} = require("../.test-build/src/lib/server/signing-health");
test("sliding window counts concurrent requests and expires at boundary", async (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const s = new InMemoryStore();
  assert.deepEqual(
    await Promise.all([1, 2, 3, 4].map(() => s.checkRateLimit("ip", 3, 60))),
    [0, 0, 0, 60],
  );
  now = 60000;
  assert.equal(await s.checkRateLimit("ip", 3, 60), 0);
});
test("expired worker cannot release or overwrite a successor's record", async (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const s = new InMemoryStore(),
    a = await s.acquireLock("lock", 30);
  now = 31;
  const b = await s.acquireLock("lock", 30);
  await s.releaseLock("lock", a.token);
  assert.equal(await s.acquireLock("lock", 30), null);
  const value = { state: "IN_PROGRESS", hash: "0x12", nonce: 4, raw: "0x03" };
  await assert.rejects(() => s.setIdempotency("strategy", value, a), {
    code: "ERR_LOCK_BUSY",
  });
  await s.setIdempotency("strategy", value, b, "journal");
  assert.deepEqual(await s.getIdempotency("journal"), value);
});
test("Upstash REST sends atomic sliding-window, token lock and fenced journal operations", async (t) => {
  const calls = [];
  let results = ["PONG", 8, "OK", 0, 1, JSON.stringify({ nonce: 1 }), 1];
  t.mock.method(global, "fetch", async (u, opts) => {
    calls.push(JSON.parse(opts.body));
    assert.equal(opts.headers.Authorization, "Bearer test");
    return Response.json({ result: results.shift() });
  });
  const s = new UpstashRedisStore("https://unit.invalid", "test");
  await s.ping();
  assert.equal(await s.checkRateLimit("ip", 3, 86400), 8);
  const lease = await s.acquireLock("signer", 30000);
  await assert.rejects(() => s.setIdempotency("k", {}, lease), {
    code: "ERR_LOCK_BUSY",
  });
  await s.setIdempotency("k", { nonce: 1 }, lease, "j");
  assert.deepEqual(await s.getIdempotency("k"), { nonce: 1 });
  await s.releaseLock("signer", lease.token);
  assert.deepEqual(calls[2], ["SET", "signer", lease.token, "NX", "PX", 30000]);
  assert.match(calls[1][1], /ZREMRANGEBYSCORE/);
  assert.deepEqual(calls[4].slice(2, 7), [3, "signer", "k", "j", lease.token]);
  assert.match(calls[6][1], /GET.*DEL/);
});
test("Upstash outage fails closed without a memory fallback", async (t) => {
  t.mock.method(global, "fetch", async () =>
    Response.json({ error: "down" }, { status: 503 }),
  );
  await assert.rejects(
    () => new UpstashRedisStore("https://unit.invalid", "test").ping(),
    { code: "ERR_RATE_LIMITER_UNAVAILABLE" },
  );
});
test("production faucet rejects a missing distributed guard before any RPC or key lookup", async () => {
  const keys = [
      "NODE_ENV",
      "UPSTASH_REDIS_REST_URL",
      "UPSTASH_REDIS_REST_TOKEN",
    ],
    saved = keys.map((k) => process.env[k]);
  try {
    process.env.NODE_ENV = "production";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const res = await require("../.test-build/src/app/api/faucet/route").POST(
      new Request("http://localhost", { method: "POST", body: "{}" }),
    );
    assert.equal(res.status, 503);
    const b = await res.json();
    assert.equal(b.error.code, "ERR_RATE_LIMITER_UNAVAILABLE");
    assert.ok(b.meta.requestId);
  } finally {
    keys.forEach((k, i) =>
      saved[i] === undefined
        ? delete process.env[k]
        : (process.env[k] = saved[i]),
    );
  }
});
test("500k Primary blocks an otherwise healthy release", () => {
  const c = { ok: true, contracts: [] },
    r = {
      callbackGasLimit: 500000,
      expectedCallbackGasLimit: 500000,
      operatorMatchesEnv: true,
      debtWei: "0",
      reserveWei: "1000000000000000000",
    };
  const h = {
    releaseStatus: "FINALIZED_LIVE",
    coordinationStore: { available: true, productionReady: true },
    chains: { baseSepolia: c, unichainSepolia: c, reactiveLasna: c },
    lasnaContracts: {
      primaryGuardian: { ...r, expectedCallbackGasLimit: 750000 },
      crossChainSentinel: r,
    },
  };
  assert.deepEqual(blockingReasons(h, true, true), [
    "PRIMARY_CALLBACK_ALLOWANCE_500000_LT_750000",
  ]);
  h.lasnaContracts.primaryGuardian.callbackGasLimit = 750000;
  assert.deepEqual(blockingReasons(h, true, true), []);
});

test("faucet enforces one recipient and three IP claims across requests", async (t) => {
  const coord = require("../.test-build/src/lib/server/coordination-store"),
    signers = require("../.test-build/src/lib/testnet-operator"),
    { POST } = require("../.test-build/src/app/api/faucet/route");
  const store = new InMemoryStore();
  t.mock.method(coord, "coordinationStore", () => store);
  const address = (i) => "0x" + String(i).padStart(40, "0");
  const previous = process.env.BASE_FAUCET_TOKEN;
  process.env.BASE_FAUCET_TOKEN = address(8);
  t.after(() => {
    if (previous === undefined) delete process.env.BASE_FAUCET_TOKEN;
    else process.env.BASE_FAUCET_TOKEN = previous;
  });
  let nonce = 0;
  t.mock.method(signers, "operator", async () => ({
    account: { address: address(2) },
    c: {
      readContract: async ({ functionName }) =>
        functionName === "symbol" ? "mUSDC" : 6,
      getTransactionCount: async () => nonce,
      estimateGas: async () => 45000n,
      sendRawTransaction: async () => {
        nonce++;
      },
    },
    wallet: {
      prepareTransactionRequest: async (x) => x,
      signTransaction: async () => "0x0" + (nonce + 1),
    },
  }));
  const mint = (i) =>
    POST(
      new Request("http://local", {
        method: "POST",
        body: JSON.stringify({ recipient: address(i) }),
      }),
    );
  const first = await mint(1);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).data.amountUnits, "500000000");
  assert.equal((await mint(1)).status, 429);
  assert.equal((await mint(3)).status, 200);
  const r = await mint(4);
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("retry-after")) > 0);
  assert.equal(nonce, 2);
});
