const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../.test-build/src/lib/sentinel-core");
const {
  INITIAL_POOLS,
  INITIAL_LEDGER,
  INITIAL_STRATEGIES,
} = require("../.test-build/src/lib/initial-data");
const {
  DEPLOYED_CONTRACTS, resolveDeployment,
} = require("../.test-build/src/lib/workstation-deployment");
const cases = require("../../contracts/test/fixtures/sentinel-vectors.json");
const pool = INITIAL_POOLS[0];
test("distribution debits the sold asset and preserves quote balances", () => {
  const [input, output] = core.fundingAssets(pool, "DISTRIBUTE");
  assert.deepEqual([input, output], ["mWETH", "mUSDC"]);
  assert.deepEqual(core.debitFunding({ mWETH: 4, mUSDC: 10 }, input, 3), {
    mWETH: 1,
    mUSDC: 10,
  });
  assert.throws(() => core.debitFunding({ mUSDC: 10000 }, input, 1));
});
test("workstation hashes match bundle oracle vectors and ignore Base and disabled sources", () => {
  const kinds = [
    "DEX_RESERVE_SYNC",
    "DEX_WHALE_SWAP",
    "PEG_DEVIATION",
    "TOKEN_SUPPLY_UNLOCK",
    "YIELD_UTILIZATION",
  ];
  for (const v of cases) {
    const sources = v.sources
      .map((s) => ({
        enabled: true,
        chainId: Number(s.originChainId),
        kind: kinds[s.sourceKind],
        sourceContract: s.sourceContract,
        thresholdRaw: BigInt(s.threshold),
        action: ["", "L1_SOFT_SKIP", "L2_PAUSE_VAULT", "L3_PAUSE_AND_RECALL"][
          s.guardAction
        ],
      }))
      .reverse();
    const inactive = [
      { ...sources[0], enabled: false },
      { ...sources[0], chainId: 84532 },
    ];
    assert.equal(
      core.computeCrossChainBundleHash(v.core, [...inactive, ...sources]),
      v.hash,
    );
    assert.equal(core.computeCrossChainBundleHash(v.core, inactive), v.core);
  }
});
test("small tickets remain eligible and inspection gates explain both restricted pool modes", () => {
  const econ = core.calcBuilderEconomics({
    direction: "DISTRIBUTE",
    inSym: "mWETH",
    amount: 0.1,
    slices: 2,
    intervalDays: 2,
    yieldRequested: true,
    hotSlicesRequested: 1,
    gasGwei: 1,
  });
  assert.ok(econ.smallTicketWarning);
  assert.equal(econ.yieldOn, false);
  assert.equal(core.poolGate(pool), null);
  assert.match(core.poolGate({ ...pool, mode: "READ_ONLY" }), /只读/);
  assert.match(core.poolGate({ ...pool, mode: "PENDING_INSPECT" }), /检查/);
});
test("sealed archive ledger uses full receipt coordinates and has no actionable session strategy", () => {
  assert.ok(INITIAL_LEDGER.length > 0);
  assert.ok(
    INITIAL_LEDGER.every(
      (r) =>
        r.provenance === "ARCHIVE_RUN003" &&
        /\d+:0x[0-9a-fA-F]{64}:(?:\d+|TX_GROUP)/.test(r.coordinate),
    ),
  );
  assert.ok(
    INITIAL_STRATEGIES.every((s) => !s.alertText?.includes("实盘归档策略")),
  );
  assert.notEqual(
    DEPLOYED_CONTRACTS.strategyVaultV2,
    require("../../evidence/deployments.json").baseSepolia.strategyVault,
  );
});

test("live adapter verifies bindings, submits exact approval, extracts created ID and resumes binding",async(t)=>{
  const {encodeEventTopics,encodeAbiParameters,decodeFunctionData,getAddress,zeroAddress}=require("viem");
  const clientModule=require("../.test-build/src/lib/client");
  const {liveOperation}=require("../.test-build/src/lib/workstation-live");
  const {compileV2,computePolicyHash}=require("../.test-build/src/core/domain/policy");
  const {networks}=require("../.test-build/src/lib/network");
  const abi=require("../../contracts/artifacts-v2/StrategyVaultV2.abi.json");
  const vectors=require("../../contracts/artifacts-v2/policy-vectors.json");
  const raw=vectors.cases.find(v=>v.name==="escrow").policy;
  const deposit=2000000000n,policy=compileV2(raw,deposit),account=getAddress(raw.tokenOut);
  const address=n=>getAddress("0x"+n.toString(16).padStart(40,"0"));
  const v=address(501),r=address(502),sentinel=address(503);
  const old={...DEPLOYED_CONTRACTS};
  Object.assign(DEPLOYED_CONTRACTS,{ready:true,strategyVaultV2:v,sentinelSignalRouter:r,lasnaCrossChainGuardian:sentinel});
  t.after(()=>Object.assign(DEPLOYED_CONTRACTS,old));
  const hash="0x"+"42".repeat(32);
  const core=computePolicyHash(policy,networks.baseSepolia.chainId,v);
  const event=abi.find(e=>e.type==="event" && e.name==="StrategyCreated");
  const rest=event.inputs.filter(i=>!i.indexed);
  const log={address:v,topics:encodeEventTopics({abi:[event],eventName:event.name,args:{id:7n,owner:account,pair:policy.pair}}),
    data:encodeAbiParameters(rest,[core,rest[1].components.map(()=>0n)])};
  const calls=[],reads={registry:r,vault:v,sentinel,token0:policy.tokenIn,token1:policy.tokenOut,dexFor:policy.adapter,
    smallThreshold:deposit+1n,activationFeeWei:9n,balanceOf:deposit,allowance:0n,getStrategyParams:policy};
  t.mock.method(clientModule,"clients",()=>({verify:async()=>{},publicClient:{
    readContract:async({functionName})=>reads[functionName],getTransactionReceipt:async()=>({logs:[log]})},
    send:async(to,abi,name,args)=>{calls.push({to,name,args});return hash},
    sendPrepared:async(tx)=>{const d=decodeFunctionData({abi,data:tx.data});calls.push({to:tx.to,name:d.functionName,args:d.args,value:tx.value});return hash}}));
  const args=[account,"approve","7",JSON.stringify(raw),String(deposit),JSON.stringify(cases[0].sources)];
  await liveOperation(...args);assert.deepEqual(calls[0],{to:policy.tokenIn,name:"approve",args:[v,deposit]});
  args[1]="create";await assert.rejects(liveOperation(...args),/授权/);
  reads.allowance=deposit;assert.equal((await liveOperation(...args)).id,"7");assert.equal(calls[1].value,9n);
  args[1]="bind";await liveOperation(...args);assert.equal(calls[2].to,r);assert.equal(calls[2].args[0],7n);
  for(const name of ["cancelStrategy","withdrawFunds","claimRawYieldShares"]){
    await liveOperation(account,name,"103","","","");
    assert.deepEqual(calls.at(-1),{to:v,name,args:[103n]});
  }
  reads.registry=zeroAddress;await assert.rejects(liveOperation(...args),/绑定/);
});

test("both Lasna identities must match the finalized evidence before signing is enabled", () => {
  const addr = n => "0x" + String(n).padStart(40, "0");
  const evidence = { status: "FINALIZED_LIVE", vault: addr(1), router: addr(2),
    primaryGuardian: addr(3), sentinel: addr(4), rounds: [] };
  const registry = { baseSepolia: { sentinelVault: addr(1), sentinelSignalRouter: addr(2) },
    reactiveLasna: { primaryGuardian: addr(3), crossChainSentinelReactive: addr(4) } };
  assert.equal(resolveDeployment(registry, evidence).ready, true);
  for (const field of ["primaryGuardian", "crossChainSentinelReactive"]) {
    for (const invalid of [undefined, addr(0), addr(9)]) {
      const lasna = { ...registry.reactiveLasna, [field]: invalid };
      const locked = resolveDeployment({ ...registry, reactiveLasna: lasna }, evidence);
      assert.equal(locked.ready, false, field);
      assert.equal(locked.baseScanWriteUrl, undefined);
      assert.equal(locked.routerWriteUrl, undefined);
      assert.equal(locked.proxyWriteUrl, undefined);
    }
  }
});

test("the active registry release must match the snapshot even if all four addresses match",()=>{
 const addr=i=>"0x"+String(i).padStart(40,"0");
 const registry={v22Release:{runId:"run-004b"},baseSepolia:{sentinelVault:addr(1),sentinelSignalRouter:addr(2)},reactiveLasna:{primaryGuardian:addr(3),crossChainSentinelReactive:addr(4)}};
 const evidence={status:"FINALIZED_LIVE",vault:addr(1),router:addr(2),primaryGuardian:addr(3),sentinel:addr(4),rounds:[]};
 assert.equal(resolveDeployment(registry,evidence).ready,false);
 assert.equal(resolveDeployment(registry,{...evidence,runId:"run-004b"}).ready,true);
 assert.equal(resolveDeployment(registry,{...evidence,runId:"run-004b",status:"PARTIAL_LIVE"}).ready,false);
});

test("publication confirmation requires a matching finalized Lasna version, commitment and strategy-owned filters", async t => {
  const {getAddress, zeroHash} = require("viem");
  const {checkSentinelAttachment} = require("../.test-build/src/lib/workstation-live");
  const client = require("../.test-build/src/lib/client");
  const rpc = require("../.test-build/src/core/adapters/rpc");
  const account = getAddress("0x" + "11".repeat(20));
  const v = getAddress("0x" + "22".repeat(20)), r = getAddress("0x" + "33".repeat(20));
  const s = getAddress("0x" + "44".repeat(20));
  const old = {...DEPLOYED_CONTRACTS};
  Object.assign(DEPLOYED_CONTRACTS,{ready:true,strategyVaultV2:v,sentinelSignalRouter:r,lasnaCrossChainGuardian:s});
  t.after(()=>Object.assign(DEPLOYED_CONTRACTS,old));
  const commitment = "0x" + "12".repeat(32);
  const values = {registry:r,vault:v,sentinel:s,getVaultHealthSnapshot:{account:{owner:account,version:2,status:1}},commitments:commitment,
    latestVersion:2,attachedCommitment:commitment,ownedRefs:1n};
  const publicClient = {
    getBlock:async ({blockTag})=>{assert.equal(blockTag,"finalized");return {number:99n}},
    readContract:async ({functionName,blockNumber})=>{
      if (!["registry","vault","sentinel"].includes(functionName)) assert.equal(blockNumber,99n);
      return values[functionName];
    }
  };
  t.mock.method(client,"clients",()=>({verify:async()=>{},publicClient}));
  t.mock.method(rpc,"client",()=>({...publicClient,getChainId:async()=>require("../.test-build/src/lib/network").networks.reactiveLasna.chainId}));
  const sources=[{sourceContract:v,sourceKind:0,originChainId:1301n}];
  const active=async()=>(await checkSentinelAttachment(account,7n,sources)).active;
  assert.equal(await active(),true);
  for(const [field,value] of [["ownedRefs",0n],["latestVersion",1],["attachedCommitment",zeroHash]]) {
    const original=values[field]; values[field]=value;
    assert.equal(await active(),false); values[field]=original;
  }
  values.getVaultHealthSnapshot.account.status=3;
  await assert.rejects(active,/ACTIVE/);
});
