#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  compilePolicyAndPrepare,
  scanPool,
  observeStrategy,
  canClaim,
  reanchorProposal,
  fuelRunways,
} from "../../frontend/src/core/workflows";
import {
  executionEconomics,
  yieldBreakEven,
} from "../../frontend/src/core/domain/economics";
import {
  assertStructuredIntent,
  directionalPolicy,
  compileV2,
} from "../../frontend/src/core/domain/policy";
import {
  unsignedCall,
  prepareFuelDeposit,
  type Action,
} from "../../frontend/src/core/adapters/unsignedCalls";
import { baseState } from "../../frontend/src/core/adapters/baseReader";
import {
  lasnaState,
  readFilterSpecs,
} from "../../frontend/src/core/adapters/lasnaReader";
import { readPool } from "../../frontend/src/core/adapters/poolReader";
import { archiveInput } from "../../frontend/src/core/adapters/run003Reader";
import {
  networks,
  usd,
  weth,
  pair,
  vault,
  guardian,
} from "../../frontend/src/lib/network";
import manifest from "../../contracts/artifacts-v2/manifest.json";
import vectors from "../../contracts/artifacts-v2/policy-vectors.json";
import { archiveTanks } from "../../frontend/src/core/adapters/run003Evidence";
import { audit, archiveState, proof } from "./archive";
import * as s from "./schema";

const server = new McpServer({
  name: "defi-strategy-guardian",
  version: "1.0.0",
});
const baseChain = networks.baseSepolia.chainId;
const boundaries =
  "默认纯托管。风控可冻结尚未花费的本金，不能保证消息准时到达或交易无损。已购资产由用户承担价格风险，不代客卖币，不能识别或阻止代码级貔貅。主动启用生息可能亏损或暂时无法赎回；终态可先领取可用资产，再补领或领取原始份额。";
function result(value: object) {
  const text = s.json(value);
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: JSON.parse(text),
  };
}
const register = <T extends z.ZodObject>(
  name: string,
  description: string,
  schema: T,
  handle: (args: z.output<T>) => Promise<object> | object,
) => {
  server.registerTool(
    name,
    {
      description,
      inputSchema: schema as z.ZodObject,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const output = await handle(args as z.output<T>);
        if (name === "guardian_prepare_transaction") {
          const {
            dataSource,
            protocolVersion,
            observedAt,
            observations,
            ...transaction
          } = output as ReturnType<typeof s.envelope>;
          return {
            ...result(transaction),
            _meta: { dataSource, protocolVersion, observedAt, observations },
          };
        }
        return result(output);
      } catch (error) {
        const a = args as Record<string, unknown>;
        const archived =
          String(a.mode ?? a.path).startsWith("RUN003") ||
          (name === "guardian_scan_pool" && (!a.mode || a.mode === "ARCHIVE"));
        const source = archived
          ? "ARCHIVE_RUN003"
          : a.mode === "LIVE"
            ? "ONCHAIN_LIVE"
            : "SIMULATED";
        const message =
          error instanceof Error && !error.message.includes("http")
            ? error.message.slice(0, 500)
            : "Read or validation failed";
        return {
          ...result(
            s.envelope(
              source,
              a.protocolVersion === "V2.1" || a.mode === "SIMULATED"
                ? "V2.1"
                : "V1",
              [],
              { error: message },
            ),
          ),
          isError: true,
        };
      }
    },
  );
};

register(
  "guardian_scan_pool",
  "Inspect a V2 pair. Raw amounts use the corresponding token's smallest unit.",
  z.strictObject({
    protocolVersion: s.version.default("V1"),
    mode: z.enum(["ARCHIVE", "SNAPSHOT", "LIVE"]).default("ARCHIVE"),
    pair: s.address.optional(),
    chainId: z.int().positive().default(baseChain),
    snapshot: s.snapshot.optional(),
    orderRaw: s.uint.optional(),
    cost: s.cost.optional(),
    yield: s.forecast.optional(),
  }),
  async (a) => {
    const target =
      a.mode === "ARCHIVE" ? (a.pair ?? pair) : s.need(a.pair, "pair");
    let pool, observation, source: s.Source;
    if (a.mode === "ARCHIVE") {
      if (
        target.toLowerCase() !== pair.toLowerCase() ||
        a.chainId !== baseChain ||
        a.protocolVersion !== "V1"
      )
        throw Error("Run 003 is a V1 Base Sepolia controlled pool");
      const c = archiveInput.event("start", "StrategyControl"),
        r = archiveInput.receipt("start");
      pool = {
        reserve0: BigInt(String(c.baselineReserve0)),
        reserve1: BigInt(String(c.baselineReserve1)),
        decimals: 18,
      };
      observation = {
        chainId: baseChain,
        blockNumber: String(r.block),
        timestamp: String(r.timestamp),
      };
      source = "ARCHIVE_RUN003";
    } else if (a.mode === "SNAPSHOT") {
      pool = s.need(a.snapshot, "snapshot");
      if (pool.coordinate.chainId !== a.chainId)
        throw Error("Snapshot chain mismatch");
      observation = pool.coordinate;
      source = "SIMULATED";
    } else {
      pool = await readPool(target, a.chainId);
      observation = {
        chainId: a.chainId,
        blockNumber: pool.blockNumber,
        timestamp: pool.timestamp,
      };
      source = "ONCHAIN_LIVE";
    }
    const metrics = scanPool(
      pool.reserve0,
      pool.reserve1,
      pool.decimals,
      a.orderRaw,
    );
    return s.envelope(source, a.protocolVersion, [observation], {
      pair: target,
      pool,
      metrics,
      recommendedThreshold: {
        basis: "post-trade spot down 2%",
        sellRaw: metrics.postTradeSpot2pct,
        dataSource: "ESTIMATED",
      },
      cost: a.cost ? executionEconomics(a.cost) : null,
      yield: a.yield ? yieldBreakEven(a.yield) : null,
    });
  },
);

const compileSchema = z.strictObject({
  protocolVersion: s.version,
  vault: s.address,
  chainId: z.int().positive().default(baseChain),
  direction: z.enum(["ACCUMULATE", "DISTRIBUTE"]).optional(),
  route: z
    .strictObject({
      pair: s.address,
      token0: s.address,
      token1: s.address,
      riskAsset: s.address,
      yieldAsset: s.address.optional(),
    })
    .optional(),
  intent: z.string().min(1).max(256).optional(),
  form: s.ruleForm.optional(),
  maxCronTriggers: s.uint.optional(),
  watchedSources: z.array(z.strictObject({
    originChainId: s.uint, sourceContract: s.address, sourceKind: z.int().min(0).max(4),
    guardAction: z.int().min(1).max(3), threshold: s.uint, reference0: s.uint.prefault("0"),
    reference1: s.uint.prefault("0"), vesting: z.boolean().default(false), startAfterBlock: s.uint,
  })).max(4).optional(),
  policy: s.policy.optional(),
  depositRaw: s.uint.optional(),
  activationFeeWei: s.uint.prefault("0"),
  cost: s.cost.optional(),
  yield: s.forecast.optional(),
});
function compile(a: z.output<typeof compileSchema>) {
  assertStructuredIntent(a.intent);
  const intentDirection = a.intent?.trim().toUpperCase();
  const explicit =
    intentDirection === "ACCUMULATE" || intentDirection === "DISTRIBUTE"
      ? intentDirection
      : undefined;
  const direction = a.direction ?? explicit;
  if (
    (explicit && direction !== explicit) ||
    (direction === "DISTRIBUTE" && a.intent && !explicit)
  )
    throw Error("Conflicting direction");
  if (a.protocolVersion === "V1") {
    if (a.watchedSources?.length) throw Error("Watched sources require V2.1 with Sentinel extension");
    if (direction === "DISTRIBUTE")
      throw Error("DISTRIBUTE requires an independent V2.1 route");
    if (a.chainId !== baseChain) throw Error("V1 targets Base Sepolia");
    const c = compilePolicyAndPrepare(
      {
        version: "V1",
        form: s.need(a.form, "form"),
        maxCronTriggers: s.need(a.maxCronTriggers, "maxCronTriggers"),
      },
      a.vault,
    );
    const cost = a.cost
      ? executionEconomics({
          ...a.cost,
          grossRaw: c.rules!.amountPerExecution,
          feeBps: 10n,
          partnerShareBps: 0n,
        })
      : null;
    return {
      policyHash: c.hash,
      normalized: c.rules,
      cost,
      forecast: null,
      allowed: !cost || (cost.costAllowed && cost.gasAllowed),
    };
  }
  const depositRaw = s.need(a.depositRaw, "depositRaw");
  let policy = compileV2(s.need(a.policy, "policy"), depositRaw);
  if (direction || policy.pair.toLowerCase() === pair.toLowerCase()) {
    const route =
      policy.pair.toLowerCase() === pair.toLowerCase()
        ? { pair, token0: usd, token1: weth, riskAsset: weth }
        : s.need(a.route, "route");
    if (
      direction === "DISTRIBUTE" &&
      route.token0.toLowerCase() === usd.toLowerCase()
    )
      throw Error(
        "PAIR_DIRECTION_MISMATCH: distribution requires the asset as input",
      );
    policy = directionalPolicy(policy, direction ?? "ACCUMULATE", route);
  }
  const c = compilePolicyAndPrepare(
    {
      version: "V2.1",
      chainId: a.chainId,
      watchedSources: a.watchedSources,
      policy,
      depositRaw: s.need(a.depositRaw, "depositRaw"),
      activationFeeWei: a.activationFeeWei,
      cost: a.cost,
      yield: a.yield,
    },
    a.vault,
  );
  return {
    policyHash: c.hash,
    crossChainBundleHash: c.crossChainBundleHash,
    watchedSources: c.watchedSources,
    direction: direction ?? "ACCUMULATE",
    pressureAsset: policy.tokenOut,
    pressureConvention: "The frozen Guardian measures net sales in pair token1 units. Configure whale thresholds in the actual pair orientation.",
    normalized: c.policy,
    cost: c.cost ?? null,
    forecast: c.forecast ?? null,
    allowed: c.transaction !== null,
  };
}
register(
  "guardian_compile_policy",
  "Compile a structured policy. For a frozen vector supply its exact chainId and vault. Cost and yield are estimates only when assumptions are provided.",
  compileSchema,
  (a) =>
    s.envelope(
      "SIMULATED",
      a.protocolVersion,
      [{ chainId: a.chainId, blockNumber: null, timestamp: null }],
      {
        ...compile(a),
        boundaries,
        assumptions: "Absent projections are unknown. V1 is pure escrow.",
      },
    ),
);

register(
  "guardian_get_strategy_state",
  "Read archived paths, live V1 historical IDs, or supplied V2.1 simulated chain observations. Null chain inputs represent a timeout.",
  z.strictObject({
    mode: z.enum(["RUN003_PATH_A", "RUN003_PATH_B", "LIVE", "SIMULATED"]),
    strategyId: z.string().optional(),
    snapshot: s.simulated.optional(),
    fuelPerCycle: z.strictObject({ base: s.uint, lasna: s.uint }).optional(),
    reanchor: z
      .strictObject({
        vault: s.address,
        pausedAt: s.uint,
        reserve0: s.uint,
        reserve1: s.uint,
        floor0: s.uint,
        floor1: s.uint,
        netSell: s.uint,
        maxNetSell: s.uint,
      })
      .optional(),
  }),
  async (a) => {
    if (a.reanchor && a.mode !== "SIMULATED")
      throw Error("Reanchor requires V2.1 Base snapshot");
    if (a.mode.startsWith("RUN003")) {
      const path = a.mode === "RUN003_PATH_A" ? "A" : "B";
      return {
        ...archiveState(path),
        runway: fuelRunways(archiveTanks(path), a.fuelPerCycle),
      };
    }
    if (a.mode === "SIMULATED") {
      const { base: b, lasna: l } = s.need(a.snapshot, "snapshot");
      if (
        (b && l && b.id !== l.id) ||
        (a.strategyId && [b, l].some((x) => x && x.id !== a.strategyId))
      )
        throw Error("Strategy ID mismatch");
      if (
        (b && b.coordinate.chainId !== baseChain) ||
        (l && l.coordinate.chainId !== networks.reactiveLasna.chainId)
      )
        throw Error("Snapshot chain mismatch");
      const tanks = {
        base: {
          nativeBalance: b?.nativeBalance ?? null,
          reserves: b?.credit ?? null,
          debt: b?.debt ?? null,
          known: b?.credit != null && b.debt !== null,
        },
        lasna: {
          reserves: l?.credit ?? null,
          debt: l?.debt ?? null,
          nativeBalance: l?.nativeBalance ?? null,
          known: l?.credit != null && l.debt !== null,
        },
      };
      return s.envelope(
        "SIMULATED",
        "V2.1",
        [
          b?.coordinate ?? { chainId: baseChain, available: false },
          l?.coordinate ?? {
            chainId: networks.reactiveLasna.chainId,
            available: false,
          },
        ],
        {
          dual: observeStrategy(b, l),
          base: b && {
            ...b,
            estimatedIdleAssetsRaw: b.estimateKnown
              ? b.estimatedIdleAssetsRaw
              : null,
          },
          lasna: l,
          tanks,
          runway: fuelRunways(tanks, a.fuelPerCycle),
          reanchor:
            a.reanchor && b?.coordinate.timestamp
              ? reanchorProposal(BigInt(b.id), a.reanchor.vault, b.status, {
                  ...a.reanchor,
                  nowTimestamp: BigInt(b.coordinate.timestamp),
                })
              : null,
          filterEvidence: l ? (a.snapshot?.filterSpecs ?? null) : null,
        },
      );
    }
    const id = s.idV1.parse(a.strategyId) as `0x${string}`;
    const [b, l] = await Promise.all([
      baseState(null, id).catch(() => null),
      lasnaState().catch(() => null),
    ]);
    const filters = l
      ? await readFilterSpecs(l.blockNumber).catch(() => null)
      : null;
    const dual = observeStrategy(
      b?.strategy
        ? {
            id,
            version: String(b.strategy.configVersion),
            seq: String(b.seq),
            status: b.strategy.status,
            debt: b.debt?.toString() ?? null,
          }
        : null,
      l
        ? {
            ...l,
            version: String(l.version),
            seq: String(l.seq),
            debt: l.debt?.toString() ?? null,
            credit: l.credit?.toString() ?? null,
            nativeBalance: l.nativeBalance?.toString() ?? null,
          }
        : null,
    );
    const tanks = {
      base: {
        payer: vault,
        nativeBalance: b?.nativeBalance ?? null,
        provider: networks.baseSepolia.callbackProxy,
        reserves: b?.credit ?? null,
        debt: b?.debt ?? null,
        known: b?.known ?? false,
      },
      lasna: {
        payer: guardian,
        provider: networks.reactiveLasna.systemContract,
        nativeBalance: l?.nativeBalance ?? null,
        reserves: l?.credit ?? null,
        debt: l?.debt ?? null,
        known: l?.known ?? false,
      },
    };
    return s.envelope(
      "ONCHAIN_LIVE",
      "V1",
      [
        b?.observation ?? { chainId: baseChain, available: false },
        l?.observation ?? {
          chainId: networks.reactiveLasna.chainId,
          available: false,
        },
      ],
      {
        strategyId: id,
        base: b?.strategy ?? null,
        lasna: l,
        dual,
        filterEvidence: filters,
        tanks,
        runway: fuelRunways(tanks, a.fuelPerCycle),
      },
    );
  },
);

register(
  "guardian_get_audit_statement",
  "Export a Run 003 statement with exact raw integers and chain-specific evidence.",
  z.strictObject({
    path: s.path,
    format: z.enum(["JSON", "CSV", "MORNING_BRIEFING"]).default("JSON"),
  }),
  (a) => audit(a.path === "RUN003_PATH_A" ? "A" : "B", a.format),
);

register(
  "guardian_prepare_transaction",
  "Encode one unsigned Base Sepolia call. Claims require matching owner and terminal strategy evidence.",
  z.strictObject({
    protocolVersion: s.version,
    action: z.enum([
      "depositTo",
      "approve",
      "create",
      "topUpStrategy",
      "pause",
      "resume",
      "cancel",
      "withdrawFunds",
      "claimRawYieldShares",
    ]),
    vault: s.address.optional(),
    side: z.enum(["base", "lasna"]).optional(),
    deployment: z
      .strictObject({ registry: s.address, guardian: s.address })
      .optional(),
    token: s.address.optional(),
    amount: s.uint.optional(),
    strategyId: z.string().optional(),
    owner: s.address.optional(),
    claimSnapshot: s.claim.optional(),
    create: compileSchema.optional(),
  }),
  async (a) => {
    if (a.action === "depositTo") {
      const tx = prepareFuelDeposit(
        a.protocolVersion,
        s.need(a.side, "side"),
        s.need(a.amount, "amount"),
        a.deployment,
      );
      return s.envelope(
        "SIMULATED",
        a.protocolVersion,
        [{ chainId: tx.chainId, blockNumber: null, timestamp: null }],
        tx,
      );
    }
    if (!a.vault) throw Error("Required: vault");
    let fn: Action,
      to = a.vault,
      args: unknown[],
      value = 0n,
      hash: string | undefined,
      source: s.Source = "SIMULATED";
    const observations: unknown[] = [
      { chainId: baseChain, blockNumber: null, timestamp: null },
    ];
    if (a.action === "approve") {
      fn = "approve";
      to = s.need(a.token, "token");
      args = [a.vault, s.need(a.amount, "amount")];
    } else if (a.action === "create") {
      const draft = s.need(a.create, "create");
      if (
        draft.protocolVersion !== a.protocolVersion ||
        draft.chainId !== baseChain ||
        draft.vault.toLowerCase() !== a.vault.toLowerCase()
      )
        throw Error("Create domain mismatch");
      const c = compile(draft);
      if (!c.allowed) throw Error("Cost gate blocked");
      hash = c.policyHash;
      const v1 = a.protocolVersion === "V1";
      fn = v1 ? "createAndActivateStrategy" : "createStrategy";
      args = v1
        ? [c.normalized]
        : [c.normalized, s.need(draft.depositRaw, "depositRaw")];
      value = v1 ? 0n : draft.activationFeeWei;
    } else {
      const raw = s.need(a.strategyId, "strategyId"),
        id = a.protocolVersion === "V1" ? s.idV1.parse(raw) : s.uint.parse(raw);
      fn =
        (
          {
            pause: "pauseStrategy",
            resume: "resumeStrategy",
            cancel: "cancelStrategy",
          } as Record<string, Action>
        )[a.action] ?? (a.action as Action);
      args =
        a.action === "topUpStrategy" ? [id, s.need(a.amount, "amount")] : [id];
      if (fn === "withdrawFunds" || fn === "claimRawYieldShares") {
        const owner = s.need(a.owner, "owner");
        let claim = a.claimSnapshot;
        if (
          !claim &&
          a.protocolVersion === "V1" &&
          a.vault.toLowerCase() === vault.toLowerCase()
        ) {
          const b = await baseState(null, id as `0x${string}`);
          source = "ONCHAIN_LIVE";
          observations[0] = b.observation;
          if (b.strategy)
            claim = {
              strategyId: raw,
              vault: a.vault,
              owner: b.strategy.owner,
              status: b.strategy.status,
              remainingTokenIn: String(b.strategy.remainingTokenIn),
              claimableTokenOut: String(b.strategy.claimableTokenOut),
            };
        }
        if (
          !claim ||
          claim.strategyId.toLowerCase() !== raw.toLowerCase() ||
          claim.vault.toLowerCase() !== a.vault.toLowerCase()
        )
          throw Error("Matching historical claim evidence required");
        const balance =
          fn === "claimRawYieldShares"
            ? {
                ...claim,
                remainingTokenIn: claim.idleShares ?? "0",
                claimableTokenOut: "0",
              }
            : claim;
        if (!canClaim(balance, owner))
          throw Error(
            "Owner, terminal status or claimable balance check failed",
          );
      }
    }
    return s.envelope(source, a.protocolVersion, observations, {
      ...unsignedCall(a.protocolVersion, to, fn, args, value),
      policyHash: hash,
      warnings: [
        "Unsigned. Verify chain, recipient, current state and allowances before wallet confirmation.",
      ],
    });
  },
);

const resources = [
  ["path-a", "guardian://proofs/run003/path-a", () => proof("A")],
  ["path-b", "guardian://proofs/run003/path-b", () => proof("B")],
  [
    "manifest",
    "guardian://contracts/v2.1/manifest",
    () => ({
      manifest,
      vectors: {
        chainId: vectors.chainId,
        vault: vectors.vault,
        domain: vectors.domain,
        cases: vectors.cases.map(({ name, hash }) => ({ name, hash })),
      },
    }),
  ],
  ["safety", "guardian://specs/safety-boundaries", () => ({ boundaries })],
] as const;
for (const [name, uri, read] of resources)
  server.registerResource(name, uri, { mimeType: "application/json" }, () => ({
    contents: [{ uri, mimeType: "application/json", text: s.json(read()) }],
  }));
server.registerPrompt(
  "morning_safety_briefing",
  {
    description: "Three evidence-bound sentences",
    argsSchema: { path: s.path },
  },
  ({ path }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Call guardian_get_audit_statement for ${path}, MORNING_BRIEFING. Translate as a read-only reporter in exactly three sentences: observed fills, protection, and evidence limits. Copy the amounts, source and window; never invent amounts or causation.`,
        },
      },
    ],
  }),
);
server.registerPrompt(
  "pre_trade_risk_check",
  { description: "Inspect, compile and prepare without signing" },
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: "Use guardian_scan_pool → guardian_compile_policy → guardian_prepare_transaction in that order. Respect the cost gates and read guardian://specs/safety-boundaries. Stop on missing evidence or a rejected policy. Return only the unsigned proposal for wallet review.",
        },
      },
    ],
  }),
);
await server.connect(new StdioServerTransport());
