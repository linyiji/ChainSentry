import {
  decodeEventLog,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import manifest from "../../frozen/contracts/artifacts-v2/manifest.json";
import vaultAbi from "../../frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json";
import guardianAbi from "../../frozen/contracts/artifacts-v2/PoolGuardianReactiveV2.abi.json";
import registryAbi from "../../frozen/contracts/artifacts-v2/PoolRiskRegistry.abi.json";
import { networks } from "../../lib/network";
const contracts = {
  StrategyVaultV2: vaultAbi,
  PoolGuardianReactiveV2: guardianAbi,
  PoolRiskRegistry: registryAbi,
};
export function decodeV2Log(
  name: keyof typeof contracts,
  log: { data: Hex; topics: [Hex, ...Hex[]] },
) {
  const topic = log.topics[0].toLowerCase();
  if (
    !(Object.values(manifest.runtime[name].events) as string[]).includes(topic)
  )
    throw Error("Unknown event");
  return decodeEventLog({ abi: contracts[name] as Abi, ...log, strict: true });
}
type Tank = {
  known: boolean;
  reserves: bigint;
  debt: bigint;
  nativeBalance: bigint;
  provider: Address;
  payer: Address;
};
const tank = (t: Tank) => ({
  ...t,
  reserves: t.known ? t.reserves : null,
  debt: t.known ? t.debt : null,
});
type VaultSnapshot = {
  account: { owner: Address; status: number; seq: bigint; version: number };
  hotBufferInRaw: bigint;
  idleShares: bigint;
  idlePrincipalCostRaw: bigint;
  estimatedIdleAssetsRaw: bigint;
  estimateKnown: boolean;
  yieldRecalled: boolean;
  claimableInRaw: bigint;
  claimableOutRaw: bigint;
  callbackTank: Tank;
  chain: bigint;
  atBlock: bigint;
  atTime: bigint;
};
export function vaultSnapshot(s: VaultSnapshot) {
  return {
    ...s,
    callbackTank: tank(s.callbackTank),
    estimatedIdleAssetsRaw: s.estimateKnown ? s.estimatedIdleAssetsRaw : null,
    observation: {
      dataSource: "ONCHAIN_LIVE" as const,
      chainId: Number(s.chain),
      blockNumber: String(s.atBlock),
      timestamp: String(s.atTime),
      available: true,
    },
  };
}
export async function readV2Base(
  client: PublicClient,
  address: Address,
  id: bigint,
) {
  if ((await client.getChainId()) !== networks.baseSepolia.chainId)
    throw Error("Base chain mismatch");
  return vaultSnapshot(
    (await client.readContract({
      address,
      abi: vaultAbi as Abi,
      functionName: "getVaultHealthSnapshot",
      args: [id],
    })) as VaultSnapshot,
  );
}
type GuardianSnapshot = {
  member: { seq: bigint; version: number; active: boolean; pair: Address };
  physical: readonly boolean[];
  activeCount: bigint;
  systemTank: Tank;
  chain: bigint;
  atBlock: bigint;
  atTime: bigint;
};
export async function readV2Lasna(
  client: PublicClient,
  address: Address,
  pair: Address,
  id: bigint,
) {
  if ((await client.getChainId()) !== networks.reactiveLasna.chainId)
    throw Error("Lasna chain mismatch");
  const s = (await client.readContract({
    address,
    abi: guardianAbi as Abi,
    functionName: "getPoolMonitorSnapshot",
    args: [pair, id],
  })) as GuardianSnapshot;
  return {
    ...s,
    systemTank: tank(s.systemTank),
    observation: {
      dataSource: "ONCHAIN_LIVE" as const,
      chainId: Number(s.chain),
      blockNumber: String(s.atBlock),
      timestamp: String(s.atTime),
      available: true,
    },
  };
}
