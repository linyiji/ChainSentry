import { client, creditAbi } from "./rpc";
import type { Address } from "viem";
import guardianAbi from "../../lib/abis/StrategyGuardianReactive";
import { guardian, networks } from "../../lib/network";
export async function lasnaState() {
  const c = client(
    process.env[networks.reactiveLasna.rpcEnv] || "https://lasna-rpc.rnk.dev",
  );
  if ((await c.getChainId()) !== networks.reactiveLasna.chainId)
    throw Error("RPC chain");
  const blockNumber = await c.getBlockNumber();
  const opts = { address: guardian, abi: guardianAbi, blockNumber } as const;
  const [
    id,
    version,
    pending,
    dynamicSubscriptions,
    debt,
    credit,
    monitored,
    nativeBalance,
    seq,
    riskRequestId,
    active,
    header,
  ] = await Promise.all([
    c.readContract({ ...opts, functionName: "activeStrategyId" }),
    c.readContract({ ...opts, functionName: "activeConfigVersion" }),
    c.readContract({ ...opts, functionName: "pendingRiskPause" }),
    c.readContract({ ...opts, functionName: "isCronSubscribed" }),
    c
      .readContract({
        address: networks.reactiveLasna.systemContract as Address,
        abi: creditAbi,
        functionName: "debt",
        args: [guardian],
        blockNumber,
      })
      .catch(() => null),
    c
      .readContract({
        address: networks.reactiveLasna.systemContract as Address,
        abi: creditAbi,
        functionName: "reserves",
        args: [guardian],
        blockNumber,
      })
      .catch(() => null),
    c.readContract({ ...opts, functionName: "monitoredEventsCount" }),
    c.getBalance({ address: guardian, blockNumber }).catch(() => null),
    c.readContract({ ...opts, functionName: "lastAppliedControlSeq" }),
    c.readContract({ ...opts, functionName: "riskRequestId" }),
    c.readContract({ ...opts, functionName: "isStrategyActive" }),
    c.getBlock({ blockNumber }),
  ]);
  return {
    available: true,
    observation: {
      dataSource: "ONCHAIN_LIVE",
      chainId: networks.reactiveLasna.chainId,
      blockNumber: String(blockNumber),
      timestamp: String(header.timestamp),
      available: true,
    },
    dataSource: "ONCHAIN_LIVE",
    chainId: networks.reactiveLasna.chainId,
    timestamp: header.timestamp,
    known: credit !== null && debt !== null,
    nativeBalance,
    seq,
    riskRequestId,
    active,
    credit,
    monitored,
    blockNumber,
    id,
    version,
    pending,
    dynamicSubscriptions,
    debt,
  };
}

// Contract-stored specifications at the same block as the state read. Installation history is separate evidence.
export async function readFilterSpecs(blockNumber:bigint){
  const c=client(process.env[networks.reactiveLasna.rpcEnv]||"https://lasna-rpc.rnk.dev");
  if(await c.getChainId()!==networks.reactiveLasna.chainId)throw Error("RPC chain");
  return Promise.all((["controlSubSpec","cronSubSpec","pairSyncSubSpec","pairSwapSubSpec"] as const).map(async name=>{
    const [chainId,target,topic0,topic1,topic2,topic3]=await c.readContract({address:guardian,abi:guardianAbi,functionName:name,blockNumber});
    return {name,chainId,target,topic0,topic1,topic2,topic3};
  }));
}
