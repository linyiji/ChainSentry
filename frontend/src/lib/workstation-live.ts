import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  erc20Abi,
  getAddress,
  formatUnits,
  parseAbi,
  parseEventLogs,
  parseEther,
  type Abi,
  type Address,
  type EIP1193Provider,
} from "viem";
import { clients } from "./client";
import { networks, guardian } from "./network";
import { DEPLOYED_CONTRACTS as deployment } from "./workstation-deployment";
import { compileV2, computePolicyHash } from "../core/domain/policy";
import {
  normalizeWatchedSources,
  computeCrossChainBundleHash,
  type WatchedSourceSpec,
} from "../core/domain/sentinel";
import vaultArtifact from "../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import { prepareFuelDeposit } from "../core/adapters/unsignedCalls";

const vaultAbi = vaultArtifact as Abi;
const pairAbi = parseAbi([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function getReserves() view returns(uint112,uint112)",
]);
const routerAbi = parseAbi([
  "function vault() view returns(address)",
  "function sentinel() view returns(address)",
  "function bindSources(uint256 id,(uint256 originChainId,address sourceContract,uint8 sourceKind,uint8 guardAction,uint256 threshold,uint112 reference0,uint112 reference1,bool vesting,uint64 startAfterBlock)[] sources)",
]);
const lookup = parseAbi([
  "function registry() view returns(address)",
  "function dexFor(address pair) view returns(address)",
  "function activationFeeWei() view returns(uint256)",
  "function smallThreshold() view returns(uint256)",
]);

export async function inspectWalletPool(account: Address, pair: Address) {
  const { publicClient: c, verify } = clients(account);
  await verify();
  const block = await c.getBlock();
  const options = {
    address: pair,
    abi: pairAbi,
    blockNumber: block.number,
  } as const;
  const [token0, token1, reserves, eth] = await Promise.all([
    c.readContract({ ...options, functionName: "token0" }),
    c.readContract({ ...options, functionName: "token1" }),
    c.readContract({ ...options, functionName: "getReserves" }),
    c.getBalance({ address: account, blockNumber: block.number }),
  ]);
  const tokens = await Promise.all(
    [token0, token1].map(async (address, i) => {
      const t = { address, abi: erc20Abi, blockNumber: block.number } as const;
      const [symbol, decimals, balance] = await Promise.all([
        c.readContract({ ...t, functionName: "symbol" }),
        c.readContract({ ...t, functionName: "decimals" }),
        c.readContract({ ...t, functionName: "balanceOf", args: [account] }),
      ]);
      return {
        address,
        symbol,
        decimals,
        balance: formatUnits(balance, decimals),
        reserve: formatUnits(reserves[i], decimals),
      };
    }),
  );
  return {
    dataSource: "ONCHAIN_LIVE",
    chainId: networks.baseSepolia.chainId,
    block: block.number.toString(),
    timestamp: block.timestamp.toString(),
    account,
    ETH: formatUnits(eth, 18),
    tokens,
  };
}

export function decodeSources(input: unknown): WatchedSourceSpec[] {
  if (!Array.isArray(input)) throw Error("watchedSources must be an array");
  return normalizeWatchedSources(
    input.map((s) => {
      if (
        !s ||
        typeof s !== "object" ||
        (s.vesting !== undefined && typeof s.vesting !== "boolean")
      )
        throw Error("Invalid source");
      if (!Object.values(networks).some(n => "liveOrigin" in n && n.liveOrigin && BigInt(n.chainId) === BigInt(s.originChainId)))
        throw Error("Unsupported live Lasna origin");
      return {
        originChainId: BigInt(s.originChainId),
        sourceContract: getAddress(s.sourceContract),
        sourceKind: s.sourceKind,
        guardAction: s.guardAction,
        threshold: BigInt(s.threshold),
        reference0: BigInt(s.reference0 ?? 0),
        reference1: BigInt(s.reference1 ?? 0),
        startAfterBlock: BigInt(s.startAfterBlock),
        vesting: s.vesting ?? false,
      };
    }),
  );
}

export async function verifyDeployment(account: Address, onSubmitted?: (hash: `0x${string}`) => void) {
  const v = deployment.strategyVaultV2,
    r = deployment.sentinelSignalRouter,
    s = deployment.lasnaCrossChainGuardian;
  if (!deployment.ready || !v || !r || !s)
    throw Error("部署清单尚未登记 V2.2 Vault、Router 与 Sentinel。");
  const connection = clients(account, onSubmitted);
  await connection.verify();
  const c = connection.publicClient;
  const [registry, target, sentinel] = await Promise.all([
    c.readContract({ address: v, abi: lookup, functionName: "registry" }),
    c.readContract({ address: r, abi: routerAbi, functionName: "vault" }),
    c.readContract({ address: r, abi: routerAbi, functionName: "sentinel" }),
  ]);
  if (
    getAddress(registry) !== r ||
    getAddress(target) !== v ||
    getAddress(sentinel) !== s
  )
    throw Error("链上绑定与部署记录不匹配");
  return { ...connection, v, r, s };
}

export async function liveOperation(
  account: Address,
  action:
    | "approve"
    | "create"
    | "bind"
    | "cancelStrategy"
    | "withdrawFunds"
    | "claimRawYieldShares",
  id: string,
  draft: string,
  amount: string,
  sourcesText: string,
  onSubmitted?: (hash: `0x${string}`) => void,
) {
  const {
    v,
    r,
    publicClient: c,
    send,
    sendPrepared,
  } = await verifyDeployment(account, onSubmitted);
  if (
    action === "cancelStrategy" ||
    action === "withdrawFunds" ||
    action === "claimRawYieldShares"
  )
    return { hash: await send(v, vaultAbi, action, [BigInt(id)]) };
  const deposit = BigInt(amount),
    policy = compileV2(JSON.parse(draft), deposit);
  const sources = decodeSources(JSON.parse(sourcesText));
  const policyHash = computePolicyHash(policy, networks.baseSepolia.chainId, v);
  const bundle = computeCrossChainBundleHash(policyHash, sources);
  if (action === "bind") {
    const strategyId = BigInt(id);
    if (!sources.length) throw Error("未选择观察源");
    const existing = await c.readContract({
      address: v,
      abi: vaultAbi,
      functionName: "getStrategyParams",
      args: [strategyId],
    });
    if (
      computePolicyHash(existing, networks.baseSepolia.chainId, v) !==
      policyHash
    )
      throw Error("策略参数与链上记录不匹配");
    return {
      hash: await send(r, routerAbi, "bindSources", [strategyId, sources]),
      bundle,
      note: "Base 已绑定。Lasna 所有者仍需 attach 同一版本并核验订阅。",
    };
  }
  const [input, output, dex, minimum, fee, balance, allowance] =
    await Promise.all([
      c.readContract({
        address: policy.pair,
        abi: pairAbi,
        functionName: "token0",
      }),
      c.readContract({
        address: policy.pair,
        abi: pairAbi,
        functionName: "token1",
      }),
      c.readContract({
        address: v,
        abi: lookup,
        functionName: "dexFor",
        args: [policy.pair],
      }),
      c.readContract({
        address: v,
        abi: lookup,
        functionName: "smallThreshold",
      }),
      c.readContract({
        address: v,
        abi: lookup,
        functionName: "activationFeeWei",
      }),
      c.readContract({
        address: policy.tokenIn,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account],
      }),
      c.readContract({
        address: policy.tokenIn,
        abi: erc20Abi,
        functionName: "allowance",
        args: [account, v],
      }),
    ]);
  if (
    getAddress(input) !== getAddress(policy.tokenIn) ||
    getAddress(output) !== getAddress(policy.tokenOut) ||
    getAddress(dex) !== getAddress(policy.adapter)
  )
    throw Error("池方向或 DEX 授权不匹配");
  if (balance < deposit) throw Error("投入代币余额不足");
  if (action === "approve")
    return allowance === deposit
      ? { note: "额度充足，可以建仓。", bundle }
      : { hash: await send(input, erc20Abi, "approve", [v, deposit]), bundle };
  if (allowance !== deposit) throw Error("请先确认本次投入的精确限额授权");
  const { unsignedCall } = await import("../core/adapters/unsignedCalls");
  const hash = await sendPrepared(
    unsignedCall(
      "V2.1",
      v,
      "createStrategy",
      [policy, deposit],
      deposit < minimum ? fee : 0n,
    ),
    vaultAbi,
  );
  const receipt = await c.getTransactionReceipt({ hash });
  return { hash, id: createdId(receipt, v, account, policyHash), bundle };
}

export function createdId(receipt: import("viem").TransactionReceipt, v: Address, account: Address, policyHash: string) {
  const log = parseEventLogs({
    abi: vaultAbi,
    eventName: "StrategyCreated",
    logs: receipt.logs.filter((l) => getAddress(l.address) === v),
  })[0];
  const fields = log?.args as
    | { id?: bigint; owner?: Address; policyHash?: string }
    | undefined;
  if (
    fields?.id == null ||
    fields.owner?.toLowerCase() !== account.toLowerCase() ||
    fields.policyHash !== policyHash
  )
    throw Error(
      "已确认建仓交易 " + receipt.transactionHash + "；请核验 StrategyCreated 后继续绑定",
    );
  return fields.id.toString();
}

export async function refuel(
  provider: EIP1193Provider,
  account: Address,
  amount: string,
  target: "V1" | "Sentinel",
) {
  if (target === "Sentinel" && !deployment.ready) {
    throw Error("V2.2 公开部署尚未登记完整");
  }
  const chain = defineChain({
    id: networks.reactiveLasna.chainId,
    name: "Reactive Lasna",
    nativeCurrency: { name: "Lasna REACT", symbol: "lREACT", decimals: 18 },
    rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev"] } },
  });
  const transport = custom(provider),
    wallet = createWalletClient({ transport, account, chain }),
    c = createPublicClient({ transport, chain });
  if ((await c.getChainId()) !== networks.reactiveLasna.chainId)
    throw Error("请先在钱包切换至 Lasna");
  if ((await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase())
    throw Error("钱包账户已变更");
  const payer = target === "V1" ? guardian : deployment.lasnaCrossChainGuardian;
  if (!payer) throw Error("尚未登记 Sentinel");
  const tx = prepareFuelDeposit(
    target === "V1" ? "V1" : "V2.1",
    "lasna",
    parseEther(amount),
    { guardian: payer, registry: deployment.sentinelSignalRouter ?? payer },
  );
  if (!(await c.getCode({ address: tx.to })))
    throw Error("System Contract 缺少代码");
  await c.call({ account, to: tx.to, value: tx.value, data: tx.data });
  const hash = await wallet.sendTransaction({
    account,
    chain,
    to: tx.to,
    value: tx.value,
    data: tx.data,
  });
  if ((await c.waitForTransactionReceipt({ hash })).status !== "success")
    throw Error("充值失败 " + hash);
  return { hash, payer };
}

// The frozen Vault always funds from token0. Read the approved adapter and token
// ordering before building a proposal for either direction.
export async function draftFromPool(
  account: Address,
  address: Address,
  deposit: bigint,
  slices: number,
  interval: number,
  direction: "ACCUMULATE" | "DISTRIBUTE",
  riskAsset: Address,
) {
  const { v, publicClient: c } = await verifyDeployment(account);
  const [pool, dex] = await Promise.all([
    inspectWalletPool(account, address),
    c.readContract({
      address: v,
      abi: lookup,
      functionName: "dexFor",
      args: [address],
    }),
  ]);
  const [input, output] = pool.tokens;
  if (
    getAddress(direction === "DISTRIBUTE" ? input.address : output.address) !==
    riskAsset
  )
    throw Error(
      "所选方向与实际 token0/token1 不匹配；卖出需要以风险资产为 token0 的池。",
    );
  if (
    !Number.isSafeInteger(slices) ||
    slices < 1 ||
    slices > 10000 ||
    !Number.isSafeInteger(interval) ||
    interval < 0
  )
    throw Error("期数或间隔无效");
  const { default: vectors } = await import(
    "../frozen/contracts/artifacts-v2/policy-vectors.json"
  );
  const preset = vectors.cases.find((v) => v.name === "escrow")!.policy;
  const policy = {
    ...preset,
    pair: address,
    adapter: dex,
    tokenIn: input.address,
    tokenOut: output.address,
    maxCronTriggers: slices,
    rules: {
      ...preset.rules,
      maxExecutions: slices,
      minInterval: interval,
      maxTotalSpend: String(deposit),
      amountPerExecution: String(deposit / BigInt(slices)),
    },
  };
  compileV2(policy, deposit);
  return policy;
}

// Read access uses the observed deployment independently of the signing registry.
export async function ownerStrategyPage(account: Address, vault: Address, block: bigint, cursor = 0n) {
  const { publicClient: c, verify } = clients(account);
  await verify();
  const options = { address: vault, abi: vaultAbi, blockNumber: block };
  const [ids, next] = await c.readContract({ ...options, functionName: "getOwnerStrategiesPage",
    args: [account, cursor, 12n] }) as [bigint[], bigint];
  const strategies = await Promise.all(ids.map(async id => {
    const health = await c.readContract({ ...options, functionName: "getVaultHealthSnapshot", args: [id] }) as {
      account: {owner: Address; status: number}; hotBufferInRaw: bigint; claimableInRaw: bigint; idleShares: bigint;
    };
    if (getAddress(health.account.owner) !== getAddress(account)) throw Error("策略所有者不匹配");
    const p = await c.readContract({ ...options, functionName:"getStrategyParams", args:[id] }) as {tokenIn: Address; pair: Address};
    const [symbol, decimals] = await Promise.all([
      c.readContract({address:p.tokenIn,abi:erc20Abi,functionName:"symbol",blockNumber:block}),
      c.readContract({address:p.tokenIn,abi:erc20Abi,functionName:"decimals",blockNumber:block})
    ]);
    return {id:String(id), status:health.account.status, pair:p.pair, symbol,
      hot:formatUnits(health.hotBufferInRaw,decimals), claimable:formatUnits(health.claimableInRaw,decimals), shares:String(health.idleShares)};
  }));
  return {strategies, next, more:ids.length === 12};
}

export async function inspectExecutionPool(account:Address,pair:Address,vault:Address,expectedDex:Address,input:Address,output:Address){
  const snap=await inspectWalletPool(account,pair);
  const dex=await clients(account).publicClient.readContract({address:vault,abi:lookup,functionName:"dexFor",args:[pair],blockNumber:BigInt(snap.block)});
  if(getAddress(dex)!==expectedDex || getAddress(snap.tokens[0].address)!==input || getAddress(snap.tokens[1].address)!==output || snap.tokens.some(t=>Number(t.reserve)<=0)) throw Error("适配器、资金方向或储备与执行要求不符");
  return "执行池链上已核验 · Base #"+snap.block+" · "+snap.tokens[0].symbol+" → "+snap.tokens[1].symbol+" · 可用 "+snap.tokens[0].balance;
}

export async function checkSentinelAttachment(account: Address, id: bigint, sources: WatchedSourceSpec[]) {
  const { publicClient: base, v, r, s } = await verifyDeployment(account);
  const block = (await base.getBlock({blockTag:"finalized"})).number;
  const health = await base.readContract({address:v, abi:vaultAbi, functionName:"getVaultHealthSnapshot", args:[id], blockNumber:block}) as {account:{owner:Address;version:number;status:number}};
  if (getAddress(health.account.owner) !== account || health.account.status !== 1) throw Error("策略尚未在已确认区块处于 ACTIVE");
  const commitment = await base.readContract({address:r, abi:parseAbi(["function commitments(uint256,uint32) view returns(bytes32)"]), functionName:"commitments", args:[id,health.account.version], blockNumber:block});
  const { client } = await import("../core/adapters/rpc");
  const lasna = client("https://lasna-rpc.rnk.dev");
  if (await lasna.getChainId() !== networks.reactiveLasna.chainId) throw Error("Lasna 网络不匹配");
  const height = (await lasna.getBlock({blockTag:"finalized"})).number;
  const opts = {address:s, blockNumber:height, abi:parseAbi([
    "function latestVersion(uint256) view returns(uint32)",
    "function attachedCommitment(uint256) view returns(bytes32)",
    "function ownedRefs(uint256,uint256,address,uint256) view returns(uint256)"
  ])} as const;
  const { keccak256, toBytes, zeroHash } = await import("viem");
  const [version, attached, refs] = await Promise.all([
    lasna.readContract({...opts,functionName:"latestVersion",args:[id]}),
    lasna.readContract({...opts,functionName:"attachedCommitment",args:[id]}),
    Promise.all(sources.map(source=>{
      const event = ["Sync(uint112,uint112)","Swap(address,uint256,uint256,uint256,uint256,address)","Sync(uint112,uint112)",source.vesting ? "VestingReleased(address,uint256)" : "Transfer(address,address,uint256)","UtilizationUpdated(uint16)"][source.sourceKind];
      return lasna.readContract({...opts,functionName:"ownedRefs",args:[id,source.originChainId,source.sourceContract,BigInt(keccak256(toBytes(event)))]});
    }))
  ]);
  return {active: sources.length > 0 && version === health.account.version && commitment !== zeroHash && attached === commitment && refs.every(n=>n>0n), base:block, lasna:height};
}
