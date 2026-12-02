const test = require("node:test");
const assert = require("node:assert/strict");
const {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  zeroHash,
  keccak256,
} = require("viem");
const root = "../.test-build/src";
const release = require(
  root + "/lib/workstation-deployment",
).DEPLOYED_CONTRACTS;
const api = require(root + "/lib/strategy-api");
const signers = require(root + "/lib/testnet-operator");
const { routerAbi } = require(root + "/lib/sentinel-abi");
const { POST } = require(root + "/app/api/sentinel/bind-lasna/route");
const vaultAbi = require("../src/frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json");
const addr = (n) => getAddress("0x" + n.toString(16).padStart(40, "0"));
const hash = (n) => "0x" + n.toString(16).padStart(64, "0");
function log(abi, name, address, values) {
  const event = abi.find((x) => x.type === "event" && x.name === name);
  const fields = event.inputs.filter((x) => !x.indexed);
  return {
    address,
    topics: encodeEventTopics({ abi, eventName: name, args: values }),
    data: encodeAbiParameters(
      fields,
      fields.map((f) => values[f.name]),
    ),
  };
}
async function scenario(t, mode = "success") {
  const vault = addr(1),
    router = addr(2),
    shard = addr(3),
    primary = addr(4),
    user = addr(5),
    delegate = addr(6),
    id = 7n,
    core = hash(8),
    commitment = hash(9);
  const original = { ...release };
  Object.assign(release, {
    ready: true,
    strategyVaultV2: vault,
    sentinelSignalRouter: router,
    lasnaCrossChainGuardian: shard,
    primaryGuardian: primary,
  });
  t.after(() => Object.assign(release, original));
  const coordinator = require(root + "/lib/server/coordination-store");
  const store = new coordinator.InMemoryStore();
  t.mock.method(coordinator, "coordinationStore", () => store);
  t.mock.method(
    require(root + "/lib/server/signing-health"),
    "enforceSigning",
    async () => ({ signingAllowed: true }),
  );
  const prev = process.env.LASNA_ATTACH_OPERATOR_ADDRESS;
  process.env.LASNA_ATTACH_OPERATOR_ADDRESS = delegate;
  t.after(() => {
    if (prev === undefined) delete process.env.LASNA_ATTACH_OPERATOR_ADDRESS;
    else process.env.LASNA_ATTACH_OPERATOR_ADDRESS = prev;
  });
  const source = {
    originChainId: 1301n,
    sourceContract: addr(10),
    sourceKind: 0,
    guardAction: 2,
    threshold: 1500n,
    reference0: 100n,
    reference1: 100n,
    vesting: false,
    startAfterBlock: 11n,
  };
  const fields = vaultAbi
    .find((x) => x.name === "StrategyCreated")
    .inputs.find((x) => x.name === "meta").components;
  const meta = Object.fromEntries(fields.map((f) => [f.name, 0n]));
  const created = {
    status: "success",
    from: user,
    to: vault,
    blockNumber: 20n,
    logs: [
      log(vaultAbi, "StrategyCreated", vault, {
        id,
        owner: user,
        pair: addr(11),
        policyHash: core,
        meta,
      }),
    ],
  };
  const bound = {
    status: "success",
    from: user,
    to: router,
    blockNumber: 21n,
    logs: [
      log(routerAbi, "SourcesBound", router, {
        id,
        version: 1,
        core,
        bundle: hash(12),
        commitment,
        sources: [source],
      }),
    ],
  };
  let finalized = 20n,
    attached = false,
    writes = 0;
  t.mock.method(api, "checkedClient", async () => ({
    getTransactionReceipt: async ({ hash: h }) =>
      h === hash(1) ? created : bound,
    getBlockNumber: async () => 25n,
    getBlock: async () => ({ number: finalized }),
    readContract: async ({ functionName: f }) =>
      f === "commitments"
        ? commitment
        : { account: { owner: user, status: 1, version: 1 } },
  }));
  const c = {
    readContract: async ({ functionName: f, address }) =>
      ({
        owner: user,
        attachOperator:
          mode === "wrong-operator" && address === primary
            ? addr(19)
            : delegate,
        vault,
        router,
        latestVersion: attached ? 1 : 0,
        attachedCommitment: attached ? commitment : zeroHash,
        debt: mode === "debt" ? 1n : 0n,
        reserves: 10n ** 19n,
        callbackGas: address === shard ? 500000n : 750000n,
        topic: 42n,
        ownedRefs: 1n,
      })[f],
    getTransactionCount: async () => 0,
    estimateGas: async () => 50000n,
    getTransaction: async () => null,
    sendRawTransaction: async () => {
      writes++;
      if (mode === "lost-ack" && writes === 1) throw Error("timeout");
      attached = true;
      return keccak256("0x1234");
    },
    waitForTransactionReceipt: async () => ({ status: "success" }),
    getLogs: async () => [{ args: { commitment }, transactionHash: hash(3) }],
  };
  t.mock.method(signers, "operator", async () => ({
    c,
    account: { address: delegate },
    wallet: {
      prepareTransactionRequest: async (tx) => tx,
      signTransaction: async (tx) => {
        assert.equal(tx.to, shard);
        assert.equal(tx.gas, 60000n);
        return "0x1234";
      },
    },
  }));
  const call = () =>
    POST(
      new Request("http://local", {
        method: "POST",
        body: JSON.stringify({
          strategyId: "7",
          owner: user,
          policyVersion: 1,
          policyCommitment: core,
          createTxHash: hash(1),
          bindSourcesTxHash: hash(2),
        }),
      }),
    );
  assert.equal((await call()).status, 409);
  assert.equal(writes, 0);
  finalized = 22n;
  bound.to = addr(99);
  assert.equal((await call()).status, 400);
  assert.equal(writes, 0);
  bound.to = router;
  if (mode === "lock") {
    await store.acquireLock("cs:v22:lock:signer:lasna:" + delegate, 30000);
    const r = await call();
    assert.equal(r.status, 423);
    assert.equal((await r.json()).error.code, "ERR_LOCK_BUSY");
    assert.equal(writes, 0);
    return;
  }
  if (mode === "wrong-operator" || mode === "debt") {
    const r = await call();
    assert.equal(r.status, 503);
    assert.equal(
      (await r.json()).error.code,
      mode === "debt" ? "ERR_RSC_DEBT_UNPAID" : "ERR_OPERATOR_MISMATCH",
    );
    assert.equal(writes, 0);
    return;
  }
  if (mode === "concurrent") {
    const rs = await Promise.all([call(), call()]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 423]);
    assert.equal(writes, 1);
    return;
  }
  if (mode === "lost-ack") {
    const r = await call();
    assert.equal(r.status, 503);
    const retry = await call();
    assert.equal(retry.status, 200);
    assert.equal(
      (await retry.json()).data.lasnaExecution.sentinelTxHash,
      keccak256("0x1234"),
    );
    assert.equal(writes, 2);
    return;
  }
  const response = await call();
  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).data.lasnaExecution.sentinelTxHash,
    keccak256("0x1234"),
  );
  assert.equal(writes, 1);
  const before = process.env.LASNA_SENTINEL_DEPLOYMENT_BLOCK;
  process.env.LASNA_SENTINEL_DEPLOYMENT_BLOCK = "1";
  try {
    const retry = await call();
    assert.equal((await retry.json()).data.bindingStatus, "ALREADY_ARMED");
    assert.equal(writes, 1);
  } finally {
    if (before === undefined)
      delete process.env.LASNA_SENTINEL_DEPLOYMENT_BLOCK;
    else process.env.LASNA_SENTINEL_DEPLOYMENT_BLOCK = before;
  }
}
for (const mode of [
  "success",
  "wrong-operator",
  "debt",
  "lock",
  "concurrent",
  "lost-ack",
])
  test("relay " + mode, (t) => scenario(t, mode));
