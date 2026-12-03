const test = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = "../.test-build/src";
const { Strategies, ArchivePortfolio } = require(
  root + "/components/product/Portfolio",
);
const { Sentinel } = require(root + "/components/product/Sentinel");
const { BuilderView } = require(root + "/components/workstation/BuilderView");
const { ChainSentryWorkstation } = require(
  root + "/components/workstation/ChainSentryWorkstation",
);
const { sourceValue } = require(root + "/components/product/ProductShell");
const { resolveDeployment } = require(root + "/lib/workstation-deployment");
const run = require("../src/frozen/evidence/run-004/summary.json");
const render = (component, props) =>
  renderToStaticMarkup(createElement(component, props));
test("portfolio aggregates the closed run and exposes all three independent strategy outcomes", () => {
  const html = render(Strategies);
  assert.match(html, /360.00 mUSDC/);
  assert.equal((html.match(/已领回 120.00 mUSDC/g) || []).length, 3);
  for (const value of [
    "1–2 秒",
    "34 / 66",
    "67",
    "3 → 3",
    "1 → 1",
    "三方零欠款",
  ])
    assert.ok(html.includes(value), value);
  assert(!html.includes("$2,024.20"));
  assert(!html.includes("ARCHIVE_RUN003"));
  const archive = render(ArchivePortfolio);
  assert.match(archive, /\$10.00/);
  assert(!archive.includes("360.00 mUSDC"));
});
test("offline creation renders a normalized protected draft without an execution button", (t) => {
  const verified =
    require("../src/frozen/evidence/run-004/verified-deployment.json").runtime;
  const addr = (n) => verified.find((r) => r.label === n).address;
  const props = {
    addresses: Object.fromEntries(
      [
        "pair",
        "cash",
        "asset",
        "dex",
        "yieldPool",
        "softSource",
        "vault",
        "external",
      ].map((k) => [k, addr(k === "external" ? "RehearsalPool" : k)]),
    ),
  };
  const { DEPLOYED_CONTRACTS } = require(root + "/lib/workstation-deployment");
  const originalReady = DEPLOYED_CONTRACTS.ready;
  t.after(() => { DEPLOYED_CONTRACTS.ready = originalReady; });
  for (const ready of [false, true]) {
    DEPLOYED_CONTRACTS.ready = ready;
    const html = render(BuilderView, props);
    for (const value of [
      "Buy DCA",
      "Sell",
      "高级技术参数",
      ready ? "注册表已登记" : "V2.2 写入锁定",
      "OFFLINE_DRAFT",
      "预演这份草案",
    ])
      assert.ok(html.includes(value), value);
    assert.doesNotMatch(html, /高级钱包操作与历史领取/);
  }
});
test("sentinel distinguishes shared infrastructure, sample windows and deployment vs service costs", () => {
  const html = render(Sentinel);
  for (const value of [
    "Primary Guardian",
    "Sentinel shard",
    "8/8",
    "4/4",
    "155",
    "部署费",
    "服务净扣款",
    "0.000023",
    "1.67",
  ])
    assert.ok(html.includes(value), value);
  assert(!html.includes("-640"));
  assert(!html.includes("模拟钱包"));
});
test("sandbox starts with no single-shock outcome and no public or archived accounting", () => {
  const html = render(ChainSentryWorkstation);
  for (const value of [
    "重置沙盒",
    "巨鲸砸盘",
    "L1 闪崩",
    "92%",
    "本次冲击对比",
    "milestone-track",
  ])
    assert.ok(html.includes(value), value);
  for (const value of [
    "69024036",
    "0.7394475",
    "ARCHIVE_RUN003",
    "155 笔",
    "$10.00",
  ])
    assert(!html.includes(value), value);
});
test("changing product source cannot override a partial-live four-identity deployment lock", () => {
  const registry = {
    baseSepolia: { sentinelVault: run.vault, sentinelSignalRouter: run.router },
    reactiveLasna: {
      crossChainSentinelReactive: run.sentinel,
      primaryGuardian: run.primaryGuardian,
    },
  };
  for (const s of ["wallet", "run003", "run004", null, "unexpected"]) {
    assert.equal(
      sourceValue(s),
      ["wallet", "run003"].includes(s) ? s : "run004",
    );
    const d = resolveDeployment(registry, run);
    assert.equal(d.ready, false);
    assert.equal(d.baseScanWriteUrl, undefined);
  }
});

test("wallet listing pins owner, token units and claimable amounts to one Base block", async (t) => {
  const { ownerStrategyPage } = require(root + "/lib/workstation-live");
  const clients = require(root + "/lib/client");
  const owner = "0x0000000000000000000000000000000000000011";
  let actualOwner = owner;
  const reads = [];
  t.mock.method(clients, "clients", () => ({
    verify: async () => {},
    publicClient: {
      readContract: async (request) => {
        reads.push(request);
        const result = {
          getOwnerStrategiesPage: [[27n], 13n],
          getVaultHealthSnapshot: {
            account: { owner: actualOwner, status: 6 },
            hotBufferInRaw: 1000001n,
            claimableInRaw: 999999n,
            idleShares: 5000000000000000001n,
          },
          getStrategyParams: { tokenIn: owner, pair: run.vault },
          decimals: 6,
          symbol: "mUSDC",
        };
        return result[request.functionName];
      },
    },
  }));
  const page = await ownerStrategyPage(owner, run.vault, 123n, 12n);
  assert.deepEqual(reads[0].args, [owner, 12n, 12n]);
  assert.ok(reads.every((r) => r.blockNumber === 123n));
  assert.deepEqual(page.strategies[0], {
    id: "27",
    status: 6,
    pair: run.vault,
    symbol: "mUSDC",
    hot: "1.000001",
    claimable: "0.999999",
    shares: "5000000000000000001",
  });
  actualOwner = run.vault;
  await assert.rejects(ownerStrategyPage(owner, run.vault, 123n), /所有者/);
});

const {parseAiIntent,calcTreasuryDistribution}=require(root+"/lib/sentinel-core");
const {initialSession,createSessionStore,executeOrder,pools,examples}=require(root+"/lib/product-session");
const {assemble,builderAddresses}=require(root+"/lib/product-compiler");
test("intent preserves explicit amounts, counts, cadence and thresholds, and rejects off-chain liquidation",()=>{
 for(const [input,days] of [["每天",1],["每2天",2],["每周",7]]){const r=parseAiIntent("120.125 USDC 分 12 期，"+input+"买一次，撤池 15%");assert.equal(r.blocked,false);assert.deepEqual([r.plan.amountText,r.plan.slices,r.plan.intervalDays,r.plan.dropPct],["120.125",12,days,15]);assert.ok(r.explicitFields["金额"]);assert.ok(r.inferredDefaults["Gas 上限"]);assert(!("期数" in r.inferredDefaults));}
 assert.equal(parseAiIntent("120 USDC 分 12 期，每天买一次").plan.amount,120);assert.ok(parseAiIntent(examples[3]).blocked);assert.ok(parseAiIntent("跌10%卖出已购代币").blocked);assert.ok(parseAiIntent("120 USDC 分 2.5 期").blocked);
});
test("session restores source, selected pool, 180 draft, notices and completed rehearsal across mounts",()=>{
 let content=null;const storage={getItem:()=>content,setItem:(_,v)=>content=v};const a=createSessionStore();a.update(s=>({...s,source:"sim",draft:{...s.draft,amount:"180",poolId:pools[1].id},sim:{...s.sim,notifications:["赎回"],illiquid:true}}),storage);const b=createSessionStore();b.hydrate(storage);assert.deepEqual(b.get(),a.get());assert.equal(b.get().draft.amount,"180");assert.equal(initialSession.source,"run004");
});
test("registry format, reference snapshots and actual RPC pool verification are separate",async t=>{
 const d=initialSession.draft;const compiled=assemble(d);assert.ok(compiled.draft.policyHash);assert.equal(compiled.draft.mcp,null);
 const complete=assemble({...d,reference0:"120",reference1:"3000",baseBlock:"123",anchorBlock:"456"});assert.equal(complete.draft.mcp.watchedSources.length,2);assert.equal(complete.draft.policyHash,compiled.draft.policyHash);
 const {inspectExecutionPool}=require(root+"/lib/workstation-live"),clients=require(root+"/lib/client"),g=builderAddresses;
 let wrong=true;const reads=[];t.mock.method(clients,"clients",()=>({verify:async()=>{},publicClient:{getBlock:async()=>({number:15n,timestamp:30n}),getBalance:async()=>0n,readContract:async q=>{reads.push(q.blockNumber);return {token0:g.cash,token1:g.asset,getReserves:[1n,2n],symbol:"X",decimals:6,balanceOf:0n,dexFor:wrong?g.vault:g.dex}[q.functionName];}}}));
 await assert.rejects(inspectExecutionPool(g.cash,g.pair,g.vault,g.dex,g.cash,g.asset),/适配器/);wrong=false;assert.match(await inspectExecutionPool(g.cash,g.pair,g.vault,g.dex,g.cash,g.asset),/#15/);assert.ok(reads.every(b=>b===15n));
});
test("Safe execution uses frozen order, two approvals and debits only the sold token",()=>{
 const sim=initialSession.sim, strategy={...sim.strategies[0],owner:"treasury",inSym:"mWETH",outSym:"mUSDC",direction:"DISTRIBUTE"};const order={strategy,amount:.12,approvals:[true,false,false]};assert.throws(()=>executeOrder(sim,order),/两位/);const next=executeOrder(sim,{...order,approvals:[true,false,true]});assert.equal(next.safeBalances.mWETH,24.88);assert.deepEqual(next.walletBalances,sim.walletBalances);assert.match(next.disclosure,/0.12 mWETH/);assert.equal(next.ledger[0].provenance,"SIMULATED_SESSION");
});
test("equal-quantity constant-product quotes compare both net proceeds and include their gas costs",()=>{
 const x=calcTreasuryDistribution({pool:pools[0],amount:1,slices:5,hours:12,impactCapPct:1});
 assert.equal(x.netAdvantageUsd,x.slicedNetUsd-x.oneShotNetUsd);assert(x.oneShotNetUsd<x.oneShotOutUsd);assert(x.perSliceImpactPct>x.oneShotImpactPct);
});
test("a simulated reserve drain has zero execution spend and no comparable AMM quote",()=>{
 const {simulatedInterception}=require(root+"/lib/product-session");const s=initialSession.sim.strategies[0];
 assert.deepEqual(simulatedInterception(s,false),{spent:0,fee:0,savedExecutionLossUsd:null,isolatedPrincipalUsd:1900});
 assert.equal(simulatedInterception(s,true).isolatedPrincipalUsd,null);
});

test("wallet publication uses the builder's normalized policy and only exposes bindings with complete anchors",()=>{
  const {assemble,builderAddresses}=require(root+"/lib/product-compiler");
  const {initialDraft}=require(root+"/lib/product-session");
  const pending=assemble(initialDraft);
  assert.ok(pending.compiled);
  assert.equal(pending.binding,undefined);
  const result=assemble({...initialDraft,amount:"122.123456",slices:7,drop:23,
    reference0:"123456789",reference1:"987654321",anchorBlock:"123",baseBlock:"456"});
  assert.equal(result.issue,"");
  assert.equal(result.compiled.rules.maxTotalSpend,122123456n);
  assert.equal(result.compiled.rules.maxExecutions,7);
  assert.equal(result.compiled.rules.maxReserveDropBps,2300);
  assert.equal(result.compiled.pair.toLowerCase(),builderAddresses.pair.toLowerCase());
  assert.equal(result.binding.find(s=>s.sourceKind===0).startAfterBlock,123n);
  assert.equal(result.binding.find(s=>s.sourceKind===3).startAfterBlock,456n);
});
