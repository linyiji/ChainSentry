const { test } = require("node:test");
const assert = require("node:assert/strict");
const { zeroAddress, zeroHash } = require("viem");
const api = require("../.test-build/src/lib/strategy-api");
const { GET } = require("../.test-build/src/app/api/strategies/live/route");
const {
  discoverStrategies,
} = require("../.test-build/src/lib/server/live-strategies");
const {
  DEPLOYED_CONTRACTS,
} = require("../.test-build/src/lib/workstation-deployment");
const { Locale } = require("../.test-build/src/app/prototype/locale");
const {
  ActiveRelease,
} = require("../.test-build/src/app/prototype/ActiveRelease");
const {
  LivePublication,
} = require("../.test-build/src/app/prototype/LivePublication");
const {
  TestnetStatus,
} = require("../.test-build/src/app/prototype/TestnetStatus");
const React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server");
const commitment = "0x" + "ef".repeat(32);
const address = DEPLOYED_CONTRACTS.strategyVaultV2;
const query = (suffix = "") =>
  GET(new Request("https://localhost/api/strategies/live" + suffix));
function fixture({
  total = 1n,
  hole,
  active = false,
  offline = false,
  refs = 1n,
  version = 1,
  attached = commitment,
} = {}) {
  const observed = [];
  const base = {
    getBlock: async () => ({ number: 100n, timestamp: 1234n }),
    getLogs: async (q) => {
      assert.equal(q.fromBlock, 95n);
      assert.equal(q.toBlock, 95n);
      return [
        {
          args: {
            commitment,
            sources: [{ originChainId: 1n, sourceContract: address }],
          },
        },
      ];
    },
    readContract: async ({ functionName, args, blockNumber }) => {
      if (functionName === "commitments")
        return blockNumber >= 95n ? commitment : zeroHash;
      assert.equal(blockNumber, 100n);
      if (functionName === "nextId") return total;
      if (functionName === "getStrategyParams")
        return { pair: address, tokenIn: address, tokenOut: address };
      assert.equal(functionName, "getVaultHealthSnapshot");
      observed.push(args[0]);
      return {
        account: {
          owner: args[0] === hole ? zeroAddress : address,
          status: args[0] === hole ? 0 : active ? 1 : 6,
          version: 1,
          executions: 2,
          startBlock: 90n,
        },
        hotBufferInRaw: 999999999999999999999n,
        idleShares: 11n,
        claimableOutRaw: 9n,
      };
    },
  };
  const lasna = {
    getBlockNumber: async () => 200n,
    readContract: async ({ functionName, blockNumber }) => {
      assert.equal(blockNumber, 200n);
      return {
        latestVersion: version,
        attachedCommitment: attached,
        ownedRefs: refs,
        topic: 123n,
      }[functionName];
    },
  };
  return {
    observed,
    connect: async (name) => {
      if (name === "baseSepolia") return base;
      if (offline) throw Error("unavailable");
      return lasna;
    },
  };
}
test("live endpoint reads the 20 latest IDs including nextId, skips empty slots and preserves token precision", async (t) => {
  const f = fixture({ total: 26n, hole: 24n });
  t.mock.method(api, "checkedClient", f.connect);
  const response = await query();
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { ok, data, meta } = await response.json();
  assert.ok(ok && meta.requestId);
  assert.equal(f.observed.length, 20);
  assert.equal(data.strategies.length, 19);
  assert.deepEqual(
    data.strategies.map((s) => s.id),
    Array.from({ length: 20 }, (_, i) => String(26 - i)).filter(
      (id) => id !== "24",
    ),
  );
  assert.equal(data.strategies[0].hotBufferInRaw, "999999999999999999999");
  assert.equal(data.strategies[0].status, "CANCELLED");
  assert.equal(data.observedBlock, "100");
  assert.equal(data.lasnaObservedBlock, "200");
  assert.equal(data.strategies[0].lasnaArmed, false);
});
test("empty vault and invalid limits do not scan arbitrary IDs", async (t) => {
  const f = fixture({ total: 0n });
  t.mock.method(api, "checkedClient", f.connect);
  for (const v of ["0", "21", "-1", "1.5"])
    assert.equal((await query("?limit=" + v)).status, 400);
  assert.deepEqual(
    (await (await query("?limit=1")).json()).data.strategies,
    [],
  );
  assert.deepEqual(f.observed, []);
});
test("discovery requires finalized registry identities and reports Base read failure", async (t) => {
  await assert.rejects(
    discoverStrategies(1, async () => assert.fail(), {
      ...DEPLOYED_CONTRACTS,
      ready: false,
    }),
    { code: "ERR_SIGNING_LOCKED" },
  );
  t.mock.method(api, "checkedClient", async () => {
    throw Error("timeout");
  });
  const response = await query();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "ERR_RPC_UNAVAILABLE");
});
test("active strategy monitoring requires its own references, matching version and matching commitment", async () => {
  for (const [over, expected] of [
    [{}, true],
    [{ refs: 0n }, false],
    [{ attached: zeroHash }, false],
    [{ version: 2 }, false],
    [{ offline: true }, null],
  ]) {
    const f = fixture({ active: true, ...over });
    const d = await discoverStrategies(1, f.connect);
    assert.equal(d.strategies[0].lasnaArmed, expected);
    assert.equal(d.strategies[0].status, "ACTIVE");
  }
});
const renderEN = (component, props) =>
  renderToStaticMarkup(
    React.createElement(
      Locale.Provider,
      { value: "en" },
      React.createElement(component, props),
    ),
  );
test("current evidence views display the same finalized 004B accounts, explorer links and settlement", () => {
  const current = require("../src/frozen/evidence/current.json");
  const sentinel = renderEN(ActiveRelease, { view: "sentinel" }),
    ledger = renderEN(ActiveRelease, { view: "ledger" });
  for (const html of [sentinel, ledger]) {
    assert.match(html, /FINALIZED_LIVE/);
    assert.match(html, /3\/3/);
    assert.match(html, /204/);
    assert.match(html, /0 wei/);
    assert.doesNotMatch(html, /PARTIAL_LIVE|[\u3400-\u9fff]/);
  }
  for (const address of [
    current.vault,
    current.router,
    current.sentinel,
    current.primaryGuardian,
  ])
    assert.ok(sentinel.includes(address));
  for (const r of current.rounds)
    for (const hop of r.hops) assert.ok(sentinel.includes(hop.url));
});
test("English wallet publication, status and paired source labels render without untranslated copy", () => {
  const steps = renderEN(LivePublication, {
    terms: {
      compiledRequest: JSON.stringify({
        arguments: {
          policy: { yieldAdapter: zeroAddress },
          watchedSources: [
            { originChainId: "1", sourceKind: 0 },
            { originChainId: "2", sourceKind: 0 },
          ],
        },
      }),
    },
    health: { signingAllowed: true },
    setHealth() {},
  });
  assert.match(steps, /Approve exact token amount/);
  assert.match(steps, /Bind monitored sources on Base/);
  assert.match(steps, /Activate Lasna monitoring/);
  assert.match(steps, /ws-source-inputs/);
  assert.equal((steps.match(/<label>/g) || []).length, 3);
  assert.doesNotMatch(steps, /[\u3400-\u9fff]/);
  assert.doesNotMatch(
    renderEN(TestnetStatus, { initialId: "4" }),
    /[\u3400-\u9fff]/,
  );
});
