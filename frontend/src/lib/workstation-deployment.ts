import { getAddress, isAddress, zeroAddress } from "viem";
import deployments from "../frozen/evidence/deployments.json";
import { networks } from "./network";
import current from "../frozen/evidence/current.json";
import type { RunEvidence } from "./run004-evidence";

type Registry = Record<string, Record<string, string>>;
function address(value?: string) {
  return value && isAddress(value) && value !== zeroAddress ? getAddress(value) : undefined;
}
export function resolveDeployment(registry: Registry, evidence: RunEvidence = current as RunEvidence) {
  const base = registry.baseSepolia, lasna = registry.reactiveLasna, uni = registry.unichainSepolia;
  const vault = address(base?.sentinelVault), router = address(base?.sentinelSignalRouter);
  const sentinel = address(lasna?.crossChainSentinelReactive);
  const primary = address(lasna?.primaryGuardian);
  const sameDeployment = Boolean(vault && router && sentinel && primary) && evidence.status === "FINALIZED_LIVE" &&
    address(evidence.vault) === vault && address(evidence.router) === router &&
    address(evidence.sentinel) === sentinel && address(evidence.primaryGuardian) === primary;
  const ready = sameDeployment && (registry.v22Release?.runId ?? "run-004") === (evidence.runId ?? "run-004");
  const baseWrite = (target?: string) => ready && target ? networks.baseSepolia.explorerAddressUrl + target + "#writeContract" : undefined;
  return {
    ready, strategyVaultV2: vault, sentinelSignalRouter: router, lasnaCrossChainGuardian: sentinel,
    primaryGuardian: ready ? primary : undefined,
    rehearsalPool: address(uni?.rehearsalPool), rehearsalVesting: address(uni?.rehearsalVesting),
    lasnaSystemContract: networks.reactiveLasna.systemContract,
    baseScanWriteUrl: baseWrite(vault), routerWriteUrl: baseWrite(router),
    proxyWriteUrl: baseWrite(networks.baseSepolia.callbackProxy),
  };
}
export const DEPLOYED_CONTRACTS = resolveDeployment(deployments);
