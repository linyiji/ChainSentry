import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { decodeFunctionData, keccak256 } from "viem";
const read = (file) =>
  JSON.parse(fs.readFileSync(new URL(file, import.meta.url)));
const vectors = read("../../contracts/artifacts-v2/policy-vectors.json");
const optIn = vectors.cases.find((c) => c.name === "optIn");
const vault = vectors.vault,
  owner = "0x0000000000000000000000000000000000000001",
  id = "0x" + "ab".repeat(32);
const client = new Client({ name: "guardian-integration", version: "1" });
before(async () => {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
      cwd: "/",
    }),
  );
});
after(() => client.close());
async function call(name, args) {
  const r = await client.callTool({
    name: "guardian_" + name,
    arguments: args,
  });
  assert.ok(!r.isError, JSON.stringify(r.content));
  const meta = name === "prepare_transaction" ? r._meta : r.structuredContent;
  assert.ok(meta.dataSource);
  assert.ok(meta.protocolVersion);
  assert.ok(Array.isArray(meta.observations));
  return r.structuredContent;
}
const draft = {
  protocolVersion: "V2.1",
  chainId: vectors.chainId,
  vault,
  policy: optIn.policy,
  depositRaw: "2000000000",
};
const y = {
  periods: 20,
  hotBufferSlices: 2,
  orderRaw: "1000",
  intervalSeconds: "86400",
  apyBps: "50",
  performanceFeeBps: "1000",
  depositGasRaw: "90000000",
  redeemGasRaw: "50000000",
};
test("discover exact interfaces, read all resources and get both prompts", async () => {
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name).sort(),
    [
      "scan_pool",
      "compile_policy",
      "get_strategy_state",
      "get_audit_statement",
      "prepare_transaction",
    ]
      .map((s) => "guardian_" + s)
      .sort(),
  );
  const uris = (await client.listResources()).resources
    .map((r) => r.uri)
    .sort();
  assert.deepEqual(
    uris,
    [
      "guardian://proofs/run003/path-a",
      "guardian://proofs/run003/path-b",
      "guardian://contracts/v2.1/manifest",
      "guardian://specs/safety-boundaries",
    ].sort(),
  );
  for (const uri of uris) {
    const r = JSON.parse((await client.readResource({ uri })).contents[0].text);
    if (uri.endsWith("manifest")) assert.equal(r.vectors.cases.length, 4);
    if (uri.endsWith("path-a"))
      assert.ok(
        r.trace.findings.some((f) => f.verdict === "SEQUENCED_NOT_CARRIED"),
      );
    if (uri.endsWith("path-b")) assert.equal(r.incident.latencySeconds, 1);
  }
  const prompts = (await client.listPrompts()).prompts
    .map((p) => p.name)
    .sort();
  assert.deepEqual(prompts, [
    "morning_safety_briefing",
    "pre_trade_risk_check",
  ]);
  for (const name of prompts)
    assert.ok(
      (
        await client.getPrompt({
          name,
          arguments: name.startsWith("morning")
            ? { path: "RUN003_PATH_A" }
            : {},
        })
      ).messages[0].content.text.length > 30,
    );
});
test("frozen opt-in policy and estimated yield downgrade", async () => {
  const r = await call("compile_policy", { ...draft, yield: y });
  assert.equal(
    r.policyHash,
    "0xb1e6b0064685de32f7d8f0c49b77021e9c540cf734cba9ef18f26e38ed38c83c",
  );
  assert.equal(r.forecast.recommendation, "PURE_ESCROW");
  assert.equal(r.forecast.dataSource, "ESTIMATED");
  for (const intent of ["按推文情绪建仓", "跌破就自动割肉卖币"]) {
    const e = await client.callTool({
      name: "guardian_compile_policy",
      arguments: { ...draft, intent },
    });
    assert.equal(e.isError, true);
    assert.match(e.content[0].text, /UNSUPPORTED_INTENT/);
  }
});
test("archive and snapshot scans retain sources and impact conventions", async () => {
  const a = await call("scan_pool", {});
  assert.equal(a.dataSource, "ARCHIVE_RUN003");
  assert.ok(
    BigInt(a.metrics.averageFill2pct) > BigInt(a.metrics.postTradeSpot2pct),
  );
  const b = await call("scan_pool", {
    mode: "SNAPSHOT",
    pair: vault,
    snapshot: {
      reserve0: "1000000",
      reserve1: "2000000",
      decimals: 6,
      coordinate: { chainId: 84532, blockNumber: "7", timestamp: null },
    },
    yield: y,
  });
  assert.equal(b.dataSource, "SIMULATED");
  assert.equal(b.yield.recommendation, "PURE_ESCROW");
});
test("archive B three distinct hops and A no forwarding or debit; all formats", async () => {
  for (const path of ["RUN003_PATH_A", "RUN003_PATH_B"]) {
    const j = await call("get_audit_statement", { path });
    assert.equal(j.incident.protectedRaw, "10000000");
    assert.equal(j.incident.protectedDisplay, "10.00 mUSDC");
    if (path.endsWith("B")) {
      assert.equal(j.incident.latencySeconds, 1);
      assert.deepEqual(
        j.incident.hops.map((h) => h.chain),
        ["Base", "Lasna", "Base"],
      );
      assert.equal(new Set(j.incident.hops.map((h) => h.hash)).size, 3);
    } else {
      assert.ok(j.incident.evidence.proven);
      assert.ok(j.incident.evidence.inferred);
      assert.equal(j.incident.debitRaw, "0");
      assert.equal(j.incident.feeRaw, "0");
    }
    assert.ok(
      (await call("get_audit_statement", { path, format: "CSV" })).csv.includes(
        "principalDeltaRaw",
      ),
    );
    assert.equal(
      (await call("get_audit_statement", { path, format: "MORNING_BRIEFING" }))
        .brief.protectedRaw,
      "10000000",
    );
    const st = await call("get_strategy_state", { mode: path });
    assert.ok(st.filterEvidence.events.length >= 3);
    assert.ok(st.filterEvidence.events.every((e) => e.tuple.length === 6));
    assert.equal(
      st.tanks.lasna.debt,
      path.endsWith("B") ? "9890900000000000" : "0",
    );
  }
});
test("V2.1 chain timeout, pending, degraded and distinct bucket semantics", async () => {
  const base = {
    id: "1",
    seq: "2",
    version: "1",
    status: 1,
    debt: "0",
    credit: "1",
    hotBufferInRaw: "4",
    idleShares: "12",
    idlePrincipalCostRaw: "12",
    estimatedIdleAssetsRaw: "13",
    estimateKnown: false,
    claimableInRaw: "0",
    claimableOutRaw: "0",
    coordinate: { chainId: 84532, blockNumber: "9", timestamp: "15" },
  };
  const lasna = {
    id: "1",
    seq: "1",
    version: "1",
    pending: false,
    riskRequestId: "",
    active: true,
    dynamicSubscriptions: true,
    debt: "0",
    credit: "1",
    nativeBalance: "0",
    coordinate: { chainId: 5318007, blockNumber: "5", timestamp: null },
  };
  const ready = await call("get_strategy_state", {
    mode: "SIMULATED",
    snapshot: { base: { ...base, status: 3 }, lasna },
    reanchor: {
      vault,
      pausedAt: "5",
      reserve0: "99",
      reserve1: "88",
      floor0: "2",
      floor1: "4",
      netSell: "1",
      maxNetSell: "5",
    },
  });
  assert.equal(ready.reanchor.proposal.data.slice(0, 10), "0xe2bff5e6");
  for (const [l, expected] of [
    [null, "UNKNOWN"],
    [lasna, "SUBSCRIPTION_PENDING"],
    [{ ...lasna, pending: true, riskRequestId: id }, "PAUSE_PENDING"],
    [{ ...lasna, debt: "1" }, "MONITORING_DEGRADED"],
  ]) {
    const r = await call("get_strategy_state", {
      mode: "SIMULATED",
      snapshot: { base, lasna: l },
    });
    assert.equal(r.dual.monitoring, expected);
    assert.equal(r.dual.baseState, 1);
    assert.equal(r.base.claimableInRaw, "0");
    assert.equal(r.base.estimatedIdleAssetsRaw, null);
  }
});
test("unsigned historical claim, top-up and raw shares decode through their frozen ABI", async () => {
  const snap = {
    strategyId: id,
    vault,
    owner,
    status: 6,
    remainingTokenIn: "9",
    claimableTokenOut: "0",
  };
  const tx = await call("prepare_transaction", {
    action: "withdrawFunds",
    protocolVersion: "V1",
    vault,
    strategyId: id,
    owner,
    claimSnapshot: snap,
  });
  const abi = [
    {
      type: "function",
      name: "withdrawFunds",
      inputs: [{ type: "bytes32" }],
      outputs: [],
      stateMutability: "nonpayable",
    },
  ];
  assert.deepEqual(decodeFunctionData({ abi, data: tx.data }).args, [id]);
  assert.equal(tx.value, "0");
  const v2 = read("../../contracts/artifacts-v2/StrategyVaultV2.abi.json");
  for (const [action, args, extra] of [
    ["topUpStrategy", [7n, 25n], { amount: "25" }],
    [
      "claimRawYieldShares",
      [7n],
      {
        owner,
        claimSnapshot: {
          ...snap,
          strategyId: "7",
          remainingTokenIn: "0",
          idleShares: "12",
        },
      },
    ],
  ]) {
    const r = await call("prepare_transaction", {
      action,
      protocolVersion: "V2.1",
      vault,
      strategyId: "7",
      ...extra,
    });
    assert.deepEqual(decodeFunctionData({ abi: v2, data: r.data }), {
      functionName: action,
      args,
    });
  }
  const err = await client.callTool({
    name: "guardian_prepare_transaction",
    arguments: {
      action: "withdrawFunds",
      protocolVersion: "V1",
      vault,
      strategyId: id,
      owner,
      claimSnapshot: { ...snap, remainingTokenIn: "0" },
    },
  });
  assert.equal(err.isError, true);
});

test("V1 compiles 14 normalized fields and enforces the supplied Cron limit before create", async () => {
  const form = {
    amountPerExecution: "10",
    maxTotalSpend: "20",
    maxExecutions: "2",
    minInterval: "120",
    minReserve0Floor: "1",
    minReserve1Floor: "1",
    maxReserveDropBps: "2000",
    slippageBps: "100",
    maxReferenceAge: "3600",
    maxConsecutiveFailures: "2",
    maxWhaleSellAmount: "1",
    maxWhaleBuyAmount: "1",
    pauseOnWhaleBuy: false,
    maxMonitoredEvents: "20",
  };
  const create = { protocolVersion: "V1", vault, form, maxCronTriggers: "2" };
  const compiled = await call("compile_policy", create);
  const tx = await call("prepare_transaction", {
    protocolVersion: "V1",
    vault,
    action: "create",
    create,
  });
  assert.equal(Object.keys(compiled.normalized).length, 14);
  assert.equal(compiled.policyHash, keccak256(tx.data));
  assert.deepEqual(
    Object.keys(tx).sort(),
    [
      "chainId",
      "to",
      "value",
      "data",
      "policyHash",
      "description",
      "warnings",
    ].sort(),
  );
  const err = await client.callTool({
    name: "guardian_compile_policy",
    arguments: { ...create, maxCronTriggers: "1" },
  });
  assert.equal(err.isError, true);
  assert.match(err.content[0].text, /exceeds maxCronTriggers/);
});

test("compile an independent distribution, inspect archived fuel and prepare payer credit", async () => {
  const p = draft.policy;
  const route = {
    pair: p.pair,
    token0: p.tokenIn,
    token1: p.tokenOut,
    riskAsset: p.tokenIn,
  };
  const r = await call("compile_policy", {
    ...draft,
    direction: "DISTRIBUTE",
    route,
  });
  assert.equal(r.normalized.hotBufferSlices, 0);
  assert.equal(r.direction, "DISTRIBUTE");
  const state = await call("get_strategy_state", {
    mode: "RUN003_PATH_B",
    fuelPerCycle: { base: "1", lasna: "1000" },
  });
  assert.equal(state.runway.lasna.health, "DEBT_STARVED");
  const tx = await call("prepare_transaction", {
    protocolVersion: "V1",
    action: "depositTo",
    side: "lasna",
    amount: "50000000000000000",
  });
  assert.equal(tx.chainId, 5318007);
  assert.equal(tx.value, "50000000000000000");
});

test("MCP canonicalizes external sources and preserves three Solidity bundle vectors", async () => {
  const cases = read("../../contracts/test/fixtures/sentinel-vectors.json");
  for (const v of cases) {
    const result = await call("compile_policy", { ...draft, watchedSources: [...v.sources].reverse() });
    assert.equal(result.policyHash, v.core);
    assert.equal(result.crossChainBundleHash, v.hash);
  }
  assert.equal((await call("compile_policy", draft)).crossChainBundleHash, optIn.hash);
  const duplicate = cases[0].sources[0];
  const r = await client.callTool({name:"guardian_compile_policy", arguments: {...draft, watchedSources:[duplicate,duplicate]}});
  assert.ok(r.isError);
});

test("compile_policy accepts the registered Unichain origin", async () => {
  const originChainId = String(read("../../config/networks.json").unichainSepolia.chainId);
  const source = read("../../contracts/test/fixtures/sentinel-vectors.json")[0].sources[0];
  const result = await call("compile_policy", { ...draft, watchedSources: [{ ...source, originChainId }] });
  assert.equal(result.policyHash, optIn.hash);
  assert.notEqual(result.crossChainBundleHash, optIn.hash);
});
