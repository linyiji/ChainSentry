// Run after forge build from any working directory. Reuses the workspace viem installation.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../frontend/package.json", import.meta.url));
const { keccak256, encodeAbiParameters, toBytes, toEventSelector, toFunctionSelector } = require("viem");
const output = new URL("./", import.meta.url);
const artifact = (file,name) => JSON.parse(fs.readFileSync(new URL("../out/"+file+".sol/"+name+".json",output)));
const write = (name,value) => fs.writeFileSync(new URL(name,output),JSON.stringify(value,null,2)+"\n");
const names = {StrategyVaultV2:"StrategyVaultV2", PoolRiskRegistry:"PoolRiskRegistry", PoolGuardianReactiveV2:"PoolGuardianReactiveV2", IdleYieldManager:"IdleYieldManager", MockERC4626YieldVault:"MockERC4626YieldVault",UniswapV2Adapter:"UniswapV2Adapter",ExecutionControlLib:"ExecutionControlLib",BucketAccounting:"YieldBuckets",PolicyStore:"StrategyTypesV2"};
const interfaces={IYieldAdapter:"IYieldAdapter",IDexAdapter:"UniswapV2Adapter",ISafeStrategyModule:"Extensions",ISignalAdapter:"Extensions",IBatchExecutor:"Extensions"};
for(const [name,file] of Object.entries(interfaces))write(name+".abi.json",artifact(file,name).abi);
const runtime = {};
for (const [name,file] of Object.entries(names)) {
    const a = artifact(file,name);
    write(name+".abi.json",a.abi);
    runtime[name] = {abi:name+".abi.json",runtimeBytes:(a.deployedBytecode.object.length-2)/2,linkedLibraries:a.deployedBytecode.linkReferences,events:Object.fromEntries(a.abi.filter(e=>e.type==="event").map(e=>[e.name,toEventSelector(e)])),functions:Object.fromEntries(a.abi.filter(e=>e.type==="function").map(e=>[e.name,toFunctionSelector(e)]))};
    if (runtime[name].runtimeBytes>24576) throw Error(name+" exceeds EIP-170");
}
const types = fs.readFileSync(new URL("../src/v2/types/StrategyTypesV2.sol",output),"utf8");
function enumTable(name) {return Object.fromEntries(types.match(new RegExp("enum "+name+"\\s*\\{([^}]+)\\}"))[1].split(",").map((s,i)=>[s.trim(),i]));}
const domain="StrategyGuardian.V2.1";
write("manifest.json",{schema:"4.1",dataSource:"SIMULATED",deployment:null,compiler:"0.8.29",evm:"cancun",optimizerRuns:200,policyDomain:domain,interfaces:Object.keys(interfaces),policyVectors:"policy-vectors.json",status:enumTable("Status"),reason:enumTable("Reason"),runtime});
const addr=n=>"0x"+n.toString(16).padStart(40,"0");
const chainId=31337, vault=addr(1234);
const tuple=artifact("StrategyVaultV2","StrategyVaultV2").abi.find(e=>e.name==="computePolicyHash").inputs[0];
const base={rules:{amountPerExecution:"100000000",maxTotalSpend:"2000000000",maxExecutions:20,minInterval:0,minReserve0Floor:"1",minReserve1Floor:"1",maxReserveDropBps:2000,slippageBps:100,maxReferenceAge:10000,maxConsecutiveFailures:3,maxWhaleSellAmount:"1000000000000000000",maxWhaleBuyAmount:"1000000000000000000",pauseOnWhaleBuy:false,maxMonitoredEvents:100},tokenIn:addr(1),tokenOut:addr(2),rollingWindowBlocks:40,maxPoolImpactBps:100,effectiveFeeBps:10,limitsVersion:1,pair:addr(3),adapter:addr(4),yieldAdapter:addr(0),hotBufferSlices:0,yieldPerformanceFeeBps:0,maxNetSellRaw:"2000000000000000000",maxGasPriceWei:"1000000000",maxCronTriggers:50,partnerId:"0x"+"00".repeat(32),partnerShareBps:0};
const cases=[];
for(const [name,changes] of Object.entries({escrow:{},optIn:{yieldAdapter:addr(5),hotBufferSlices:2,yieldPerformanceFeeBps:1000},largePartner:{maxGasPriceWei:String((1n<<96n)-1n),partnerId:"0x"+"ab".repeat(32),partnerShareBps:2500},singleField:{hotBufferSlices:1}})){
    const policy={...base,...changes};
    const encoded=encodeAbiParameters([{type:"bytes32"},{type:"uint256"},{type:"address"},tuple],[keccak256(toBytes(domain)),BigInt(chainId),vault,policy]);
    cases.push({name,policy,encoded,hash:keccak256(encoded)});
}
write("policy-vectors.json",{domain,chainId,vault,abiTuple:tuple,cases});
