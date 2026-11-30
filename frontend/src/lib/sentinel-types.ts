export type RouteKey = 'treasury' | 'vaults' | 'builder' | 'watchlist' | 'statements';

export type DrawerKind =
  | 'ai'
  | 'fuel'
  | 'security'
  | 'report'
  | 'notifications'
  | 'wallet'
  | 'audit'
  | 'mcp'
  | 'disclosure'
  | null;

export type StrategyDirection = 'ACCUMULATE' | 'DISTRIBUTE';

export type StrategyStatus = 'ACTIVE' | 'PAUSED_MANUAL' | 'COMPLETED' | 'SETTLED' | 'PAUSED_USER' | 'PAUSED_RISK' | 'CANCELLED';

export type SourceKind =
  | 'DEX_RESERVE_SYNC'
  | 'DEX_WHALE_SWAP'
  | 'PEG_DEVIATION'
  | 'TOKEN_SUPPLY_UNLOCK'
  | 'YIELD_UTILIZATION';

export type GuardAction = 'L1_SOFT_SKIP' | 'L2_PAUSE_VAULT' | 'L3_PAUSE_AND_RECALL';

export interface WatchedSourceSpec {
  id: string;
  name: string;
  chainId: number;
  chainBadge: string;
  chainClass: 'l1' | 'unichain' | 'base';
  sourceContract: `0x${string}`;
  kind: SourceKind;
  thresholdLabel: string;
  thresholdRaw: bigint;
  action: GuardAction;
  causalSummary: string;
  enabled: boolean;
  locked?: boolean;
  reference0?: string;
  reference1?: string;
  startAfterBlock?: string;
  vesting?: boolean;
}

export interface PoolSpec {
  id: string;
  pair: string;
  tokenGroup: 'ETH' | 'WBTC' | 'AERO';
  chainId: number;
  chainLabel: string;
  address: string;
  r0: number;
  r1: number;
  sym0: string;
  sym1: string;
  mode: 'DEPLOYABLE' | 'READ_ONLY' | 'PENDING_INSPECT';
  badgeLabel: string;
  watched: boolean;
}

export interface V21SignalSpec {
  id: 'drop' | 'whale' | 'split' | 'slippage' | 'gas' | 'recall';
  name: string;
  solidityField: string;
  val: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  response: GuardAction | 'DEFERRED';
  enabled: boolean;
  description: string;
}

export interface MilestoneEventStamp {
  id: string;
  stage: 'CREATED' | 'EXECUTION' | 'GUARD' | 'LIVE_HEAD' | 'REMAINING';
  title: string;
  subtitle: string;
  tone: 'neutral' | 'emerald' | 'amber' | 'red';
  originChain: string;
  originBlock: string;
  lasnaNote: string;
  baseNote: string;
  ruleMatched?: string;
  savedExecutionLossUsd?: number;
  isolatedCapitalUsd?: number;
}

export interface StrategyRecord {
  id: number;
  owner: 'personal' | 'treasury';
  pair: string;
  direction: StrategyDirection;
  inSym: string;
  outSym: string;
  status: StrategyStatus;
  lasnaState: string;
  perExec: number;
  spentTotal: number;
  slicesDone: number;
  slicesTotal: number;
  intervalHours: number;
  nextExecText: string;
  hotSlices: number;
  hotBuffer: number;
  idleCost: number;
  idleEst: number;
  boughtOut: number;
  maxImpactCapPct?: number;
  signals: string[];
  watchedSourceBadges: string[];
  corePolicyHash?: `0x${string}`;
  crossChainBundleHash?: `0x${string}`;
  savedExecutionLossUsd: number;
  smallTicket: boolean;
  gasFrictionPct: string;
  compiledRequest?: string;
  draftSnapshot?:typeof import("./product-session").initialDraft;
  poolId?: string;
  signalSnapshot?: V21SignalSpec[];
  sourceSnapshot?: WatchedSourceSpec[];
  disclosure?: string;
  modelGuard?: {external:boolean;drop:number};
  referenceReserves?: [number, number];
  modelReserves?: [number, number];
  configVersion?: number;
  pausedAtMs: number | null;
  alertText: string | null;
  guardEvents: MilestoneEventStamp[];
  createdBlock: number;
}

export interface ProtectionRecord {
  id: string;
  ts: string;
  strategyLabel: string;
  kind: 'pause' | 'skip' | 'recall' | 'local' | 'cross_l1';
  originLabel: string;
  savedExecutionLossUsd: number;
  isolatedPrincipalUsd: number | null;
  description: string;
}

export interface TreasuryProposal {
  id: string;
  poolId: string;
  sym: string;
  amount: number;
  slices: number;
  hours: number;
  impactCapPct: number;
  coreHash: `0x${string}`;
  bundleHash: `0x${string}`;
  watchedBadges: string[];
  approvals: boolean[];
}

export interface LedgerEntry {
  id: string;
  ts: string;
  strategyTag: string;
  event: string;
  amountDelta: string;
  coordinate: string;
  provenance: 'ARCHIVE_RUN003' | 'SIMULATED_SESSION';
}

export interface NotificationItem {
  id: string;
  unread: boolean;
  tone: 'emerald' | 'amber' | 'red';
  time: string;
  title: string;
  body: string;
  targetRoute?: RouteKey;
}

export type GuardEvent = MilestoneEventStamp;
