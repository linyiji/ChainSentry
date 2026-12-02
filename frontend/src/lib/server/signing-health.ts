import {
  getAddress,
  isAddress,
  keccak256,
  parseAbi,
  zeroAddress,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { checkedClient } from "../strategy-api";
import { networks } from "../network";
import { DEPLOYED_CONTRACTS as deployment } from "../workstation-deployment";
import evidence from "../../frozen/evidence/current.json";
import { creditAbi } from "../../core/adapters/rpc";
import type {
  ChainHealth,
  ChainName,
  HealthResult,
  LasnaHealth,
} from "../api-contracts";
import { coordinationStore } from "./coordination-store";
import { ServiceError } from "./response";
const abi = parseAbi([
  "function registry() view returns(address)",
  "function vault() view returns(address)",
  "function router() view returns(address)",
  "function sentinel() view returns(address)",
  "function owner() view returns(address)",
  "function callbackGas() view returns(uint64)",
  "function attachOperator() view returns(address)",
]);
const primary = getAddress(evidence.primaryGuardian),
  sentinel = getAddress(evidence.sentinel),
  vault = getAddress(evidence.vault),
  router = getAddress(evidence.router);
export function minimum(name: string, floor: bigint) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return floor;
  if (!/^\d+$/.test(raw) || BigInt(raw) < floor) throw Error("Invalid " + name);
  return BigInt(raw);
}
function expected(primary: boolean) {
  return minimum(
    primary
      ? "EXPECTED_PRIMARY_CALLBACK_GAS"
      : "EXPECTED_SENTINEL_CALLBACK_GAS",
    BigInt(
      primary
        ? networks.baseSepolia.primaryGuardianCallbackGasLimit
        : networks.baseSepolia.defaultCallbackGasLimit,
    ),
  );
}
function emptyLasna(isPrimary: boolean): LasnaHealth {
  return {
    address: isPrimary ? primary : sentinel,
    callbackGasLimit: null,
    expectedCallbackGasLimit: Number(expected(isPrimary)),
    attachOperator: null,
    operatorMatchesEnv: false,
    debtWei: null,
    reserveWei: null,
    healthy: false,
  };
}
export function blockingReasons(
  h: Pick<
    HealthResult,
    "releaseStatus" | "coordinationStore" | "chains" | "lasnaContracts"
  >,
  registered: boolean,
  signerReady: boolean,
) {
  const reasons: string[] = [];
  if (h.releaseStatus !== "FINALIZED_LIVE")
    reasons.push("RELEASE_STATUS_NOT_FINALIZED_LIVE");
  if (!registered) reasons.push("DEPLOYMENT_REGISTRY_MISMATCH");
  if (!signerReady) reasons.push("OPERATOR_SIGNER_UNAVAILABLE");
  if (
    !h.coordinationStore.available ||
    (process.env.NODE_ENV === "production" &&
      !h.coordinationStore.productionReady)
  )
    reasons.push("DISTRIBUTED_RATE_LIMITER_NOT_CONFIGURED");
  for (const [name, row] of Object.entries(h.chains)) {
    if (!row.ok) reasons.push(name + "_RPC_UNAVAILABLE");
    if (row.contracts.some((c) => !c.codeHash || c.links.some((l) => !l.match)))
      reasons.push(name + "_CONTRACT_MISMATCH");
  }
  for (const [role, row] of Object.entries(h.lasnaContracts)) {
    const name = role === "primaryGuardian" ? "PRIMARY" : "SENTINEL";
    if (
      row.callbackGasLimit === null ||
      row.callbackGasLimit < row.expectedCallbackGasLimit
    )
      reasons.push(
        name +
          "_CALLBACK_ALLOWANCE_" +
          (row.callbackGasLimit ?? "UNKNOWN") +
          "_LT_" +
          row.expectedCallbackGasLimit,
      );
    if (!row.operatorMatchesEnv) reasons.push(name + "_OPERATOR_MISMATCH");
    if (
      row.debtWei !== "0" ||
      row.reserveWei === null ||
      BigInt(row.reserveWei) < reserveMinimum()
    )
      reasons.push(name + "_RSC_FUNDING");
  }
  return reasons;
}
export function reserveMinimum() {
  return process.env.MIN_RSC_RESERVE_WEI
    ? minimum("MIN_RSC_RESERVE_WEI", 1n)
    : 10n ** 18n;
}
export async function signingHealth(): Promise<HealthResult> {
  const lasnaContracts = {
    primaryGuardian: emptyLasna(true),
    crossChainSentinel: emptyLasna(false),
  };
  const operator = process.env.LASNA_ATTACH_OPERATOR_ADDRESS;
  let signerReady = false;
  try {
    const key = process.env.LASNA_ATTACH_OPERATOR_KEY as `0x${string}`;
    signerReady =
      privateKeyToAccount(key).address === getAddress(operator || "") &&
      key.toLowerCase() !== process.env.FAUCET_MINTER_KEY?.toLowerCase() &&
      !process.env.DEPLOYER_OWNER_KEY;
  } catch {}
  const coordination = async (): Promise<HealthResult["coordinationStore"]> => {
    try {
      const s = coordinationStore();
      await s.ping();
      return {
        driver: s.driver,
        available: true,
        productionReady: s.driver === "upstash",
      };
    } catch {
      return {
        driver: "unavailable",
        available: false,
        productionReady: false,
      };
    }
  };
  async function observe(name: ChainName): Promise<ChainHealth> {
    const start = Date.now(),
      row: ChainHealth = {
        chainId: networks[name].chainId,
        ok: false,
        latencyMs: 0,
        blockNumber: null,
        contracts: [],
      };
    try {
      const c = await checkedClient(name),
        blockNumber = await c.getBlockNumber();
      row.ok = true;
      row.blockNumber = String(blockNumber);
      const roles =
        name === "baseSepolia"
          ? { vault, router }
          : name === "reactiveLasna"
            ? { sentinel, primaryGuardian: primary }
            : {};
      row.contracts = await Promise.all(
        Object.entries(roles).map(async ([role, raw]) => {
          const address = raw as Address,
            base = { address, abi, blockNumber } as const;
          const links: Partial<
            Record<"router" | "registry" | "vault" | "sentinel", Address>
          > =
            role === "vault"
              ? { registry: router }
              : role === "router"
                ? { vault, sentinel }
                : role === "sentinel"
                  ? { vault, router }
                  : { vault, registry: router };
          const readLinks = Promise.all(
            Object.entries(links).map(async ([method, target]) => ({
              method,
              match:
                (await c
                  .readContract({
                    ...base,
                    functionName: method as keyof typeof links,
                  })
                  .catch(() => null)) === target,
            })),
          );
          const code = c
            .getCode({ address, blockNumber })
            .catch(() => undefined);
          let gas: bigint | null = null;
          if (name === "reactiveLasna") {
            const target =
              role === "sentinel"
                ? lasnaContracts.crossChainSentinel
                : lasnaContracts.primaryGuardian;
            const credit = {
              address: getAddress(networks.reactiveLasna.systemContract),
              abi: creditAbi,
              args: [address],
              blockNumber,
            } as const;
            const [observedGas, delegate, owner, debt, reserve] =
              await Promise.all([
                c
                  .readContract({ ...base, functionName: "callbackGas" })
                  .catch(() => null),
                c
                  .readContract({ ...base, functionName: "attachOperator" })
                  .catch(() => null),
                c
                  .readContract({ ...base, functionName: "owner" })
                  .catch(() => null),
                c
                  .readContract({ ...credit, functionName: "debt" })
                  .catch(() => null),
                c
                  .readContract({ ...credit, functionName: "reserves" })
                  .catch(() => null),
              ]);
            gas = observedGas;
            Object.assign(target, {
              callbackGasLimit: gas === null ? null : Number(gas),
              attachOperator: delegate,
              operatorMatchesEnv:
                !!operator &&
                isAddress(operator) &&
                !!owner &&
                delegate !== owner &&
                delegate !== zeroAddress &&
                delegate === getAddress(operator),
              debtWei: debt?.toString() ?? null,
              reserveWei: reserve?.toString() ?? null,
            });
            target.healthy =
              target.operatorMatchesEnv &&
              debt === 0n &&
              reserve !== null &&
              reserve >= reserveMinimum() &&
              gas !== null &&
              gas >= BigInt(target.expectedCallbackGasLimit);
          }
          const bytes = await code;
          return {
            role,
            address,
            codeHash: bytes && bytes !== "0x" ? keccak256(bytes) : null,
            callbackGas: gas?.toString(),
            links: await readLinks,
          };
        }),
      );
    } catch {
      row.ok = false;
    }
    row.latencyMs = Date.now() - start;
    return row;
  }
  const [baseSepolia, unichainSepolia, reactiveLasna, coordinationStoreStatus] =
    await Promise.all([
      observe("baseSepolia"),
      observe("unichainSepolia"),
      observe("reactiveLasna"),
      coordination(),
    ]);
  const data = {
    releaseStatus: evidence.status,
    coordinationStore: coordinationStoreStatus,
    chains: { baseSepolia, unichainSepolia, reactiveLasna },
    lasnaContracts,
  };
  const reasons = blockingReasons(data, deployment.ready, signerReady);
  return {
    ...data,
    signingAllowed: reasons.length === 0,
    blockingReasons: reasons,
  };
}
export async function enforceSigning() {
  const h = await signingHealth();
  if (!h.signingAllowed)
    throw new ServiceError(
      "ERR_SIGNING_LOCKED",
      "Public signing locked",
      undefined,
      { blockingReasons: h.blockingReasons },
    );
  return h;
}
