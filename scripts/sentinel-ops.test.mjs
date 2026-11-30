import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import {
  operate,
  commitment,
  signalKey,
  verifyAnchor,
} from "./sentinel-ops.mjs";
const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { getAddress, encodeAbiParameters, keccak256 } = require("viem");
const networks = JSON.parse(
  fs.readFileSync(new URL("../config/networks.json", import.meta.url)),
);
const base = networks.baseSepolia.chainId,
  lasna = networks.reactiveLasna.chainId,
  origin = networks.ethereumSepolia.chainId;
const address = (n) => getAddress("0x" + n.toString(16).padStart(40, "0"));
const [V, R, G, A, B, P, O] = [1, 2, 3, 4, 5, 6, 7].map(address);
const core = "0x" + "03".repeat(32);
const source = {
  originChainId: BigInt(origin),
  sourceContract: P,
  sourceKind: 0,
  guardAction: 2,
  threshold: 2000n,
  reference0: 100n,
  reference1: 200n,
  vesting: false,
  startAfterBlock: 12n,
};
const expected = commitment(core, [source]);
const signal = {
  strategyId: 5n,
  version: 2,
  bundle: expected,
  source,
  originBlock: 99n,
  originTx: 123n,
  originIndex: 1n,
  observedValue: 2000n,
};
const shardAbi = JSON.parse(
  fs.readFileSync(
    new URL(
      "../contracts/out/CrossChainSentinelReactive.sol/CrossChainSentinelReactive.json",
      import.meta.url,
    ),
  ),
).abi;
const payloadHash = keccak256(
  encodeAbiParameters(
    [shardAbi.find((i) => i.name === "retry").inputs[0]],
    [signal],
  ),
);
function fixture() {
  const conf = {
    operator: O,
    router: R,
    vault: V,
    primaryGuardian: G,
    baseFrom: 1,
    lasnaFrom: 1,
    allowedSources: { [origin]: [P] },
    reserveTargetWei: { base: "25", lasna: "10" },
  };
  const state = {
    version: 0,
    closed: 0,
    applied: false,
    active: true,
    x: 100n,
    anchorHead: 40n,
  };
  const events = {
    SentinelAuthorization: [{ args: { shard: A } }, { args: { shard: B } }],
    SourcesBound: [
      {
        args: {
          id: 5n,
          version: 2,
          core,
          bundle: core,
          commitment: expected,
          sources: [source],
        },
      },
    ],
    Dispatch: [{ args: { signal, payloadHash }, blockNumber: 20n }],
    SignalCoordinate: [],
    CrossChainGuardTriggered: [],
    RetryRequested: [],
  };
  const actions = [];
  const client = (chain) => ({
    getChainId: async () => chain,
    getBlock: async ({ blockTag, blockNumber }) => ({
      number: blockNumber ?? ((chain === origin || chain === networks.unichainSepolia.chainId) ? state.anchorHead : 100n),
      timestamp: blockNumber === 20n ? 10n : 1000n,
      hash: core,
    }),
    getLogs: async ({ address, event }) =>
      event.name === "Dispatch" && address !== B ? [] : events[event.name],
    getCode: async () => "0x1234",
    getBalance: async ({ blockNumber }) => {
      assert.equal(blockNumber, 100n);
      return 5n;
    },
    readContract: async ({
      functionName: f,
      address: target,
      args,
      blockNumber,
    }) => {
      if (f === "getReserves") {
        assert.equal(blockNumber, source.startAfterBlock);
        return [state.x, 200n];
      }
      if (f === "reserves" || f === "debt") {
        assert.equal(blockNumber, 100n);
        return f === "reserves" ? 8n : 3n;
      }
      const vals = {
        vault: V,
        registry: R,
        router: R,
        destination: BigInt(base),
        _CALLBACK_SENDER: G,
        _SERVICE_PROVIDER: networks.baseSepolia.callbackProxy,
        sentinel: A,
        authorizedSentinels: true,
        getVaultHealthSnapshot: {
          account: { status: state.active ? 1 : 3, version: 2 },
        },
        commitments: expected,
        topic: 1337n,
        owner: O,
        closedVersion: state.closed,
        latestVersion: target === B ? state.version : 0,
        attachedCommitment: expected,
        refCount: target === A ? 4n : 0n,
        ownedRefs: 0n,
        applied: state.applied,
      };
      assert.ok(f in vals, f);
      return vals[f];
    },
  });
  const run = (cmd) =>
    operate(cmd, conf, client, async (shard, name, args) => {
      actions.push({ shard, name, args });
      if (name === "attach") state.version = args[1];
      else state.applied = true;
      return { shard, name, mode: "confirmed" };
    });
  return { state, events, actions, client, run };
}

test("sync-attach reconstructs current version, selects shard B, and reruns idempotently", async () => {
  const f = fixture();
  await f.run("sync-attach");
  assert.deepEqual(f.actions, [
    { shard: B, name: "attach", args: [5n, 2, core, [source]] },
  ]);
  assert.equal((await f.run("sync-attach"))[0].alreadyAttached, B);
  assert.equal(f.actions.length, 1);
});
test("spoofed reserves, unseen sources and future anchors cannot spend service funds", async () => {
  const f = fixture();
  f.state.x = 101n;
  assert.match((await f.run("sync-attach"))[0].error, /mismatch/);
  f.state.anchorHead = 11n;
  assert.match((await f.run("sync-attach"))[0].error, /finalized/);
  await assert.rejects(verifyAnchor(source, f.client(origin), []), /approved/);
  assert.equal(f.actions.length, 0);
});
test("sync-retry correlates both Base events, respects in-flight delay and drops stale versions", async () => {
  const f = fixture(),
    key = signalKey(R, signal);
  f.events.SignalCoordinate.push({
    transactionHash: core,
    logIndex: 3,
    args: { key },
  });
  f.events.CrossChainGuardTriggered.push({
    transactionHash: core,
    logIndex: 4,
  });
  assert.deepEqual(await f.run("sync-retry"), []);
  f.events.SignalCoordinate = [];
  f.events.RetryRequested.push({ args: { payloadHash }, blockNumber: 99n });
  assert.equal((await f.run("sync-retry"))[0].inFlight, true);
  f.events.RetryRequested = [];
  f.state.active = false;
  assert.deepEqual(await f.run("sync-retry"), []);
  f.state.active = true;
  await f.run("sync-retry");
  assert.deepEqual(f.actions, [{ shard: B, name: "retry", args: [signal] }]);
  assert.deepEqual(await f.run("sync-retry"), []);
});
test("check-payers pins each side and computes debt plus reserve deficit for every authorized shard", async () => {
  const f = fixture(),
    rows = await f.run("check-payers");
  assert.deepEqual(
    rows.map((r) => r.payer),
    [R, G, A, B],
  );
  assert.deepEqual(
    rows.map((r) => r.value),
    [20n, 5n, 5n, 5n],
  );
  for (const row of rows) {
    assert.equal(row.nativeBalance, 5n);
    assert.ok(row.command.includes("'depositTo(address)' " + row.payer));
  }
  assert.equal(f.actions.length, 0);
});

test("Unichain origin verifies pinned reserves and rejects unsupported origins", async () => {
  const f = fixture();
  const uni = networks.unichainSepolia.chainId;
  const s = { ...source, originChainId: BigInt(uni) };
  await verifyAnchor(s, f.client(uni), [P]);
  await assert.rejects(verifyAnchor({...s, reference1: 9n}, f.client(uni), [P]), /mismatch/);
  await assert.rejects(verifyAnchor({...s, startAfterBlock: 41n}, f.client(uni), [P]), /finalized/);
  await assert.rejects(verifyAnchor(s, {...f.client(uni), getCode: async () => "0x"}, [P]), /no source code/);
  await assert.rejects(verifyAnchor({...s, originChainId: 421614n}, f.client(421614), [P]), /unsupported live origin/);
});
