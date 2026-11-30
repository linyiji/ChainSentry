export interface BaseTrack {
  id: string;
  version: string;
  seq: string;
  status: number;
  debt?: string | null;
}
export interface MonitorTrack {
  id: string;
  version: string;
  seq: string | null;
  pending: boolean;
  riskRequestId: string;
  dynamicSubscriptions: boolean;
  active: boolean;
  debt: string | null;
  credit: string | null;
  nativeBalance: string | null;
  degraded?: boolean;
}
export function dualChainState(
  base: BaseTrack | null,
  monitor: MonitorTrack | null,
) {
  const baseState = base?.status ?? "UNKNOWN";
  const same =
    !!base &&
    monitor?.id.toLowerCase() === base.id.toLowerCase() &&
    monitor.version === base.version;
  const degraded =
    !!monitor &&
    (monitor.degraded ||
      (base?.debt != null && BigInt(base.debt) > 0n) ||
      (monitor.debt !== null && BigInt(monitor.debt) > 0n) ||
      (monitor.nativeBalance === "0" && monitor.credit === "0"));
  const pausePending = same && base?.status === 1 && monitor?.pending === true;
  const monitoring = !monitor
    ? "UNKNOWN"
    : degraded
      ? "MONITORING_DEGRADED"
      : !base
        ? "UNKNOWN"
        : pausePending
          ? "PAUSE_PENDING"
          : monitor.seq === null
            ? "UNKNOWN"
            : BigInt(monitor.seq) < BigInt(base.seq)
              ? base.status === 1
                ? "SUBSCRIPTION_PENDING"
                : "CONTROL_PENDING"
              : base.status !== 1
                ? !same
                  ? "UNKNOWN"
                  : monitor.active
                    ? "MONITORING_DEGRADED"
                    : "INACTIVE"
                : !same || !monitor.active || !monitor.dynamicSubscriptions
                  ? "MONITORING_DEGRADED"
                  : base.debt === null ||
                      monitor.nativeBalance === null ||
                      monitor.debt === null ||
                      monitor.credit === null
                    ? "UNKNOWN"
                    : "ACTIVE";
  return {
    baseState,
    lasnaAvailable: !!monitor,
    monitoring,
    pausePending,
    riskRequestId: pausePending ? monitor?.riskRequestId : null,
  };
}

export interface ReanchorMarket {
  pausedAt: bigint;
  nowTimestamp: bigint;
  reserve0: bigint;
  reserve1: bigint;
  floor0: bigint;
  floor1: bigint;
  netSell: bigint;
  maxNetSell: bigint;
}
export function evaluateAutoReanchor(status: number, m: ReanchorMarket) {
  if (Object.values(m).some((x) => x < 0n))
    throw Error("Negative market observation");
  const readyAt = m.pausedAt + 10n;
  const reason =
    status !== 3
      ? "NOT_RISK_PAUSED"
      : m.nowTimestamp < readyAt
        ? "COOLDOWN"
        : m.reserve0 <= m.floor0 || m.reserve1 <= m.floor1
          ? "SHALLOW_POOL"
          : m.netSell >= m.maxNetSell
            ? "SELL_PRESSURE"
            : "READY";
  return { autoReanchorReady: reason === "READY", readyAt, reason };
}
