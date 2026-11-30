import {
  settleAndReport,
  observeStrategy,
} from "../../frontend/src/core/workflows";
import {
  archiveInput,
  readRun003,
} from "../../frontend/src/core/adapters/run003Reader";
import {
  archiveFilters,
  archiveTanks,
  drainTrace,
} from "../../frontend/src/core/adapters/run003Evidence";
import { buildLedger, usdText } from "../../frontend/src/core/domain/statement";
import { formatUnits } from "viem";
import { envelope, json } from "./schema";

export function audit(
  path: "A" | "B",
  format: "JSON" | "CSV" | "MORNING_BRIEFING",
) {
  const { statement, brief } = settleAndReport({ archivePath: path });
  const risk = statement.rows.find((r) => r.group === 1)!;
  const receipt = archiveInput.receipt(
    path === "A" ? "recovery-pause-receipt" : "sell-risk-receipt",
  );
  const start = archiveInput.receipt(
    path === "A" ? "drain-receipt" : "sell-swap-receipt",
  );
  const incident = {
    riskRequestId:
      path === "A"
        ? null
        : receipt.events.find((e) => e.name === "StrategyControl")?.args
            .riskRequestId,
    evidence: brief.evidence,
    hops: risk.hops,
    protectedRaw: risk.protected,
    protectedDisplay: risk.protected === null ? null : usdText(risk.protected),
    protectedMUSDC:
      risk.protected === null ? null : formatUnits(risk.protected, 6),
    debitRaw: risk.cash,
    feeRaw: risk.fee,
    latencySeconds:
      path === "B" && receipt.timestamp !== null && start.timestamp !== null
        ? receipt.timestamp - start.timestamp
        : null,
  };
  const window = Object.fromEntries(
    [archiveInput.baseChain, archiveInput.lasnaChain].map((chain) => {
      const blocks = statement.observations
        .filter((o) => o.chainId === chain && o.blockNumber !== null)
        .map((o) => BigInt(o.blockNumber!))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return [chain, { from: blocks[0], to: blocks.at(-1) }];
    }),
  );
  const common = { strategyId: statement.id, window, incident, format };
  if (format === "CSV") {
    const cols = [
      "strategyId",
      "tag",
      "principalDeltaRaw",
      "assetDeltaRaw",
      "feeRaw",
      "coordinates",
      "dataSource",
      "window",
    ];
    const rows = statement.rows.map((r) => [
      r.id,
      r.tag,
      r.cash,
      r.output,
      r.fee,
      json(r.hops),
      "ARCHIVE_RUN003",
      json(window),
    ]);
    const csv = [cols, ...rows]
      .map((row) =>
        row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","),
      )
      .join("\r\n");
    return envelope("ARCHIVE_RUN003", "V1", statement.observations, {
      ...common,
      csv,
    });
  }
  return envelope("ARCHIVE_RUN003", "V1", statement.observations, {
    ...common,
    ...(format === "JSON" ? { rows: statement.rows, brief } : { brief }),
  });
}
export function archiveState(path: "A" | "B") {
  const statement = buildLedger(path === "B", archiveInput);
  const book = archiveInput.event(
    path === "A" ? "fill-1" : "sell-cancel",
    "StrategyControl",
  );
  const tanks = archiveTanks(path);
  const base = {
    id: statement.id,
    status: statement.status,
    seq: String(book.controlSeq),
    version: String(book.configVersion),
    debt: tanks.base.debt,
  };
  // No getter for lastAppliedControlSeq was archived. Report the filter evidence separately.
  const dual = observeStrategy(base, {
    id: base.id,
    version: base.version,
    seq: null,
    active: false,
    dynamicSubscriptions: false,
    pending: false,
    riskRequestId: "",
    nativeBalance: tanks.lasna.nativeBalance,
    credit: tanks.lasna.reserves,
    debt: tanks.lasna.debt,
  });
  return envelope(
    "ARCHIVE_RUN003",
    "V1",
    [
      ...statement.observations,
      ...Object.values(tanks).map((t) => ({
        chainId: t.chainId,
        blockNumber: t.blockNumber,
        timestamp: null,
      })),
    ],
    {
      strategyId: statement.id,
      base,
      dual,
      tanks,
      filterEvidence: archiveFilters(path),
      pauseWindow: path === "A" ? readRun003().window : null,
    },
  );
}
export function proof(path: "A" | "B") {
  return {
    ...audit(path, "JSON"),
    origin: archiveInput.receipt(
      path === "A" ? "drain-receipt" : "sell-swap-receipt",
    ),
    confirmation: archiveInput.receipt(
      path === "A" ? "recovery-pause-receipt" : "sell-risk-receipt",
    ),
    trace:
      path === "A"
        ? drainTrace
        : archiveInput.run.calls.find((c) => c.method === "onRiskAlert"),
    filters: archiveFilters(path),
  };
}
