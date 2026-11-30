const test = require("node:test");
const assert = require("node:assert/strict");
const networks = require("../src/frozen/config/networks.json");
const { resolveDeployment } = require("../.test-build/src/lib/workstation-deployment");

const pending = { status: "PENDING", rounds: [] };
test("Run 004 snapshot distinguishes missing, archival and simulated evidence from public rounds", async () => {
  const { projectRun004 } = await import("../scripts/run004-summary.mjs");
  for (const dataSource of ["ARCHIVE_RUN003", "SIMULATED_SESSION", "SIMULATED", undefined]) {
    assert.deepEqual(projectRun004({ dataSource, rounds: [{}] }, networks), pending);
  }
  assert.deepEqual(projectRun004(undefined, networks), pending);
});

test("Run 004 projects branch cohorts, signed percentiles and chain-specific three-hop links", async () => {
  const { projectRun004 } = await import("../scripts/run004-summary.mjs");
  const hash = "0x" + "ab".repeat(32);
  const { unichainSepolia: uni, reactiveLasna: lasna, baseSepolia: base } = networks;
  function round(branch, label, seconds) {
    const origin = branch === "A" ? uni : base;
    return { label, branch, complete: true, chainDeltaSeconds: seconds, observedDeltaMs: seconds + 10,
      hops: [origin, lasna, base].map(net => ({ chain: net.chainId, tx: hash })) };
  }
  const rounds = [round("A", "a1", 9), round("A", "a2", -1), { branch: "A", label: "timeout", complete: false }, round("C", "c1", 0)];
  const raw = { schema: 1, dataSource: "ONCHAIN_LIVE", rounds };
  const actual = projectRun004(raw, networks);
  assert.deepEqual(actual.branches.map(b => [b.attempted, b.completed]), [[3, 2], [0, 0], [1, 1]]);
  assert.deepEqual(actual.branches[0].blockSeconds, [-1, 9, 9]);
  assert.deepEqual(actual.branches[0].observerMs, [9, 19, 19]);
  assert.deepEqual(actual.branches[1].observerMs, [null, null, null]);
  assert.deepEqual(actual.rounds[0].hops.map(h => h.url), ["https://unichain-sepolia.blockscout.com/tx/", lasna.explorerTxUrl, base.explorerTxUrl].map(url => url + hash));
  assert.equal(actual.rounds[3].hops[0].url, base.explorerTxUrl + hash);
  rounds[0].hops.reverse();
  assert.throws(() => projectRun004(raw, networks), /Invalid Run 004 hop/);
});

test("finalizer registry shape unlocks the matching vault and three payers without borrowing Run 003 addresses", () => {
  const addr = n => "0x" + String(n).padStart(40, "0");
  const registry = { baseSepolia: { sentinelVault: addr(1), sentinelSignalRouter: addr(2) },
    reactiveLasna: { strategyGuardian: addr(9) }, unichainSepolia: { rehearsalPool: addr(3), rehearsalVesting: addr(4) } };
  const archive = { status: "FINALIZED_LIVE", vault: addr(1), router: addr(2), primaryGuardian: addr(5), sentinel: addr(6), rounds: [] };
  const gated = resolveDeployment(registry, archive);
  assert.equal(gated.ready, false);
  assert.equal(gated.baseScanWriteUrl, undefined);
  assert.equal(gated.proxyWriteUrl, undefined);
  registry.reactiveLasna.crossChainSentinelReactive = addr(6);
  registry.reactiveLasna.primaryGuardian = addr(5);
  const live = resolveDeployment(registry, archive);
  assert.equal(live.ready, true);
  assert.equal(live.primaryGuardian, addr(5));
  assert.equal(live.rehearsalPool, addr(3));
  assert.equal(live.rehearsalVesting, addr(4));
  for (const [url, address] of [[live.baseScanWriteUrl, addr(1)], [live.routerWriteUrl, addr(2)], [live.proxyWriteUrl, networks.baseSepolia.callbackProxy]]) {
    assert.equal(url, networks.baseSepolia.explorerAddressUrl + address + "#writeContract");
  }
  assert.equal(resolveDeployment(registry, { ...archive, router: addr(7) }).primaryGuardian, undefined);
});

test("partial deployment cannot request a wallet signature for a V2.2 payer", async t => {
  const { DEPLOYED_CONTRACTS } = require("../.test-build/src/lib/workstation-deployment");
  const { refuel, verifyDeployment } = require("../.test-build/src/lib/workstation-live");
  const old = { ...DEPLOYED_CONTRACTS };
  const address = "0x" + "11".repeat(20);
  Object.assign(DEPLOYED_CONTRACTS, { ready: false, strategyVaultV2: address, sentinelSignalRouter: address, lasnaCrossChainGuardian: address });
  t.after(() => Object.assign(DEPLOYED_CONTRACTS, old));
  const provider = { request() { assert.fail("gate must run before wallet access"); } };
  await assert.rejects(verifyDeployment(address), /尚未登记/);
  await assert.rejects(refuel(provider, address, "0.01", "Sentinel"), /尚未登记完整/);
});

test("partial public receipts render with isolated replay, closing balances and locked registry", async () => {
  const { projectRun004 } = await import("../scripts/run004-summary.mjs");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { createElement } = require("react");
  const { Run004Evidence } = require("../.test-build/src/components/workstation/Run004Evidence");
  const hash = "0x" + "ab".repeat(32), address = "0x" + "11".repeat(20);
  const { unichainSepolia: uni, reactiveLasna: lasna, baseSepolia: base } = networks;
  const hops = origin => [origin, lasna, base].map(n => ({ chain: n.chainId, tx: hash }));
  const archive = { schema: 1, dataSource: "ONCHAIN_LIVE", vault: address, router: address, primaryGuardian: address, rounds: [
    { branch: "A", shard: address, label: "a", complete: true, hops: hops(uni), chainDeltaSeconds: 4, observedDeltaMs: 321 },
    { branch: "B", label: "b", failedTicketDeliveries: ["branch-b-slot34-callback.json"], complete: false,
      partialProof: { state: { status: 1 }, netRedeemedRaw: "100000000", sameVersionFillObserved: false } },
    { branch: "C", id: "3", label: "c", ownerNonceBefore: 3, ownerNonceAfter: 3, refsBefore: "1", refsAfter: "1",
      partialProof: { hops: hops(base), blockDeltaSeconds: 7, observerDeltaMs: 876, softSkipCycles: [], softSkipBudgetReached: false },
      events: ["LocalRiskCleared", "ExternalTickSkipped"].map(name => ({ chain: base.chainId, tx: hash, name, address, args: { strategyId: "3", cycle: "35" } })) }
  ] };
  const registry = { baseSepolia: { sentinelVault: address, sentinelSignalRouter: address },
    reactiveLasna: { crossChainSentinelReactive: address, primaryGuardian: address } };
  const opts = { registry, verified: { dataSource: archive.dataSource, runtime: ["sentinel", "primaryGuardian"].map(label => ({ label, address, chainId: lasna.chainId })) },
    failures: [{ branch: "B", cycle: 34, dataSource: archive.dataSource, state: "CALLBACK_FAILURE", delivery: { transactionHash: hash, blockNumber: 10, gasUsed: 1 } }],
    diagnostic: [hash, "| 500,000 | 1 | true | false |", "| 600,000 | 2 | false | true |", "| 750,000 | 2 | false | true |"].join("\n"),
    close: { dataSource: archive.dataSource, blockTag: "finalized", payers: [1,2,3].map(i => ({ chainId: i, provider: "provider"+i, payer: "payer"+i, debt: "0", blockNumber: i })),
      filters: [{ count: "0" }, { active: false }, { kind: 4, active: true }], filterBlock: 99, branchCOwnerClosingNonce: 5 },
    ledger: { dataSource: archive.dataSource, status: "FINAL", wallets: [uni,lasna,base].map(n => ({ chainId: n.chainId, address, openingWei: "91", closingWei: "81", transactionFeesWei: "10" })),
      payers: [{ payer: address, depositPrincipalWei: "17", closing: { netCreditWei: "13" } }],
      attemptedRoundUnitEconomics: [{ label: "a", complete: true, costsByChain: { [base.chainId]: { totalWei: "19" } } }] } };
  const evidence = projectRun004(archive, networks, opts);
  assert.equal(evidence.status, "PARTIAL_LIVE");
  assert.equal(resolveDeployment(registry, evidence).ready, false);
  const html = renderToStaticMarkup(createElement(Run004Evidence, { evidence, proof: true }));
  for (const value of ["PARTIAL_LIVE", "4 秒", "7 秒", "LocalRiskCleared", "ExternalTickSkipped",
    "3 → 3", "1 → 1", "无需重绑", "100.00 mUSDC", "ACTIVE", "周期 35", "未观察到同版本后续 DCA 成交", "未确认 SoftSkipBudgetReached",
    "CallbackFailure", "SIMULATED", "500,000 gas · 回调失败", "600,000 gas · 成交", "750,000 gas · 成交", "3/3 finalized",
    "V2.2 实盘签名保持锁定", "debt == 0 @ 3", "已清零 2/2", "永久 Control", "收盘 nonce 5",
    "期初 91 → 期末 81", "手续费 10", "押金本金 17", "留存净额度 13", "三跳边际成本", "19 wei",
    ...evidence.rounds.flatMap(r => r.hops.map(h => h.url))]) assert.ok(html.includes(value), value);
  const green = { ...archive, rounds: archive.rounds.map(r => ({
    ...r, complete: true, hops: hops(r.branch === "A" ? uni : base), chainDeltaSeconds: 2, observedDeltaMs: 3
  })) };
  assert.equal(projectRun004(green, networks).status, "PARTIAL_LIVE");
  assert.equal(projectRun004(green, networks, opts).status, "FINALIZED_LIVE");
});

test("a reserve-drop headline follows the matching guard log and keeps missing balances unknown", async () => {
  const { projectRun004 } = await import("../scripts/run004-summary.mjs");
  const tx = "0x" + "aa".repeat(32);
  const addr = "0x" + "ab".repeat(20);
  const route = [networks.unichainSepolia, networks.reactiveLasna, networks.baseSepolia];
  const hops = route.map((n, i) => ({ chain: n.chainId, index: 2, block: String(i + 10), tx }));
  const event = { name: "CrossChainGuardTriggered", chain: route[2].chainId, address: addr, tx, index: 2,
    args: { strategyId: "8", sourceKind: 0, originChainId: String(route[0].chainId),
      originBlockNumber: hops[0].block, sourceContract: addr, observedValue: "1750" } };
  const round = { id: "8", branch: "A", label: "test", source: addr, hops, events: [event], before: { hot: "0" } };
  const archive = { dataSource: "ONCHAIN_LIVE", schema: 1, router: addr, rounds: [round] };
  const read = () => projectRun004(archive, networks).rounds[0];
  assert.equal(read().reserveDropBps, "1750");
  assert.equal(read().hotBeforeRaw, "0");
  assert.equal(read().hotAfterRaw, undefined);
  event.index++;
  assert.equal(read().reserveDropBps, undefined);
});
