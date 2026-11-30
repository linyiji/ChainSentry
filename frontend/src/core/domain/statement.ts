import { formatUnits } from "viem";
import type { EventRow, Args } from "../../lib/archive";
import { byChain, logKey, type Observation, type DataSource } from "./ledger";
export type Lang = "zh" | "en";
export type Text = [string, string];
export const tr = (lang: Lang) => (zh: string, en: string) =>
  lang === "zh" ? zh : en;
export const exact = (raw: bigint, d: number) => formatUnits(raw, d);
export function num(raw: bigint, d: number, min = 2, max = d) {
  const [whole, f = ""] = exact(raw, d).split(".");
  return whole + "." + f.slice(0, max).padEnd(min, "0");
}
export const usdText = (v: bigint) => num(v, 6) + " mUSDC";
export const ethText = (v: bigint) => num(v, 18, 2, 18) + " mWETH";
const val = (a: Args, k: string) => BigInt(String(a[k]));
export type Hop = {
  chain: "Base" | "Lasna";
  hash: string;
  block: number;
  index: number;
  role: Text;
  file: string;
};
export const groups: Text[] = [
  ["资金与交割", "Ledger & fill"],
  ["风控与拦截", "Risk & defense"],
  ["状态与治理", "Lifecycle & state"],
  ["引擎与计费", "Engine & cost"],
];
export type Entry = {
  id: string;
  version: string;
  cycle: string;
  seq: number;
  block: number;
  index: number;
  time: number | null;
  group: number;
  tag: string;
  summary: Text;
  reason: string;
  cash: bigint;
  output: bigint;
  fee: bigint;
  protected: bigint | null;
  idle: number;
  hops: Hop[];
  raw: unknown;
};
type ArchiveInput = Pick<
  typeof import("../../lib/archive"),
  "event" | "receipt" | "receipts" | "run"
> & {
  usd: string;
  weth: string;
  vault: string;
  baseChain: number;
  lasnaChain: number;
};
export function buildLedger(
  sell: boolean,
  {
    event,
    receipt,
    receipts,
    run,
    usd,
    weth,
    vault,
    baseChain,
    lasnaChain,
  }: ArchiveInput,
) {
  const baseHop = (file: string, index: number, role: Text): Hop => ({
    chain: "Base",
    hash: receipt(file).hash,
    block: receipt(file).block,
    index,
    file: file + ".json",
    role,
  });
  const start = sell ? "sell-start" : "start",
    initial = event(start, "StrategyControl"),
    id = String(initial.strategyId);
  const cfg = initial.config as Args;
  const filtered = receipts.filter((r) => r.file.startsWith("sell-") === sell);
  let cash = 0n,
    bought = 0n,
    spent = 0n,
    fills = 0,
    version = "1",
    seq = 0,
    status = 1,
    baseline = [
      val(initial, "baselineReserve0"),
      val(initial, "baselineReserve1"),
    ],
    reserves = [...baseline];
  const rows: Entry[] = [],
    seen = new Set<string>();
  const firstIndex=(r:(typeof filtered)[number])=>r.events.reduce((min,e)=>Math.min(min,e.index),Infinity);
  for (const r of [...filtered].sort((a,b)=>a.block-b.block || firstIndex(a)-firstIndex(b))) {
    const control = r.events.find((e) => e.name === "StrategyControl"),
      pause = r.events.find((e) => e.name === "StrategyPaused");
    const alert = r.events.find((e) => e.name === "RiskAlert"),
      prevVersion = version;
    const sync = r.events.find((e) => e.name === "Sync");
    if (sync)
      reserves = [val(sync.args, "reserve0"), val(sync.args, "reserve1")];
    for (const e of [...r.events].sort((a, b) => a.index - b.index)) {
      const key = logKey({ chainId: baseChain, hash: r.hash, index: e.index });
      if (seen.has(key)) continue;
      seen.add(key);
      const a = e.args;
      if (String(a.id ?? a.strategyId) !== id) continue;
      const h = baseHop(r.file, e.index, ["金库确认", "Vault confirmation"]);
      const row: Entry = {
        id,
        version,
        seq,
        cycle: "",
        block: r.block,
        index: e.index,
        time: r.timestamp,
        group: 0,
        tag: "",
        summary: ["", ""],
        reason: "",
        cash: 0n,
        fee: 0n,
        output: 0n,
        protected: 0n,
        idle: 0,
        hops: [h],
        raw: e,
      };
      if (e.name === "StrategyControl") {
        version = String(a.configVersion);
        seq = Number(a.controlSeq);
        row.version = version;
        row.seq = seq;
        const action = Number(a.action);
        status = [1, 2, 3, 4, 1, 5, 6][action];
        if (pause) continue;
        baseline = [val(a, "baselineReserve0"), val(a, "baselineReserve1")];
        row.tag = [
          "OPENED",
          "PAUSED",
          "PAUSED",
          "PAUSED",
          "RESUMED",
          "COMPLETED",
          "CANCELLED",
        ][action];
        row.group = action === 0 ? 0 : 2;
        if (action === 0) {
          cash = val(cfg, "maxTotalSpend");
          row.cash = cash;
        }
        const transition =
          prevVersion === version
            ? "v" + version
            : "v" + prevVersion + " → v" + version;
        row.summary =
          action === 0
            ? [
                "本金入账 " + usdText(cash),
                "Escrow funded with " + usdText(cash),
              ]
            : action === 4
              ? [
                  "人工恢复，重新锚定池深 · " + transition,
                  "Owner resumed and reset the reserve baseline · " +
                    transition,
                ]
              : action === 5
                ? [
                    "计划成交完成 · " + transition,
                    "Scheduled purchases completed · " + transition,
                  ]
                : [
                    "策略已取消，可原路领取余额 · " + transition,
                    "Cancelled · balance available for owner withdrawal · " +
                      transition,
                  ];
      } else if (e.name === "StrategyExecuted") {
        const net = val(a, "net"),
          fee = val(a, "fee"),
          out = val(a, "output"),
          gross = net + fee;
        cash -= gross;
        bought += out;
        spent += gross;
        fills++;
        Object.assign(row, {
          tag: "EXECUTED",
          cash: -gross,
          output: out,
          fee,
          cycle: String(a.cycle),
        });
        row.summary = [
          `定投交割 · 投入 ${usdText(gross)}，含费 ${usdText(fee)}。买入 ${ethText(out)}，剩余 ${usdText(cash)}。`,
          `Fill settled · ${usdText(gross)} spent including ${usdText(fee)} fee. Bought ${ethText(out)}. Remaining ${usdText(cash)}.`,
        ];
      } else if (e.name === "StrategyPaused") {
        const l2 = !!alert,
          request = run.calls.find(
            (c) =>
              c.id === id &&
              c.version === prevVersion &&
              (l2
                ? c.method === "onRiskAlert"
                : c.method === "onCronTick" &&
                  c.request.transactionHash === run.traces[1].transactionHash),
          );
        row.group = 1;
        row.tag = l2 ? "L2 · CIRCUIT BREAKER" : "L3 · LOCAL FAILSAFE";
        row.reason = l2 ? "WHALE_SELL_B1" : "LIQUIDITY_DROP_A1";
        row.protected = cash;
        row.cycle = request?.cycle ?? "";
        row.seq = Number(control?.args.controlSeq);
        row.raw = { alert, pause, control, request };
        if (request) {
          row.hops = [
            {
              chain: l2 ? "Base" : "Lasna",
              hash: request.source.transactionHash,
              block: Number(request.source.blockNumber),
              index: Number(request.source.logIndex),
              role: l2
                ? ["外部卖出", "External sell"]
                : ["周期触发", "Cron trigger"],
              file: l2
                ? "sell-swap-receipt.json"
                : "depth-guard-cron-trace.json",
            },
            {
              chain: "Lasna",
              hash: request.request.transactionHash,
              block: Number(request.request.blockNumber),
              index: Number(request.request.logIndex),
              role: l2
                ? ["退订并请求熔断", "Unsubscribe & request pause"]
                : ["请求定投", "Request purchase"],
              file: l2
                ? "sell-system-logs.json"
                : "depth-guard-cron-trace.json",
            },
            h,
          ];
        }
        const change = baseline.map(
            (b, i) => Number(((b - reserves[i]) * 10000n) / b) / 100,
          ),
          drop = Math.min(...change).toFixed(1);
        if (l2 && alert) {
          const sold = val(alert.args, "observed"),
            prior = reserves[1] - sold,
            share = (Number((sold * 10000n) / prior) / 100).toFixed(2);
          row.summary = [
            `卖出 ${ethText(sold)}，占卖出前储备 ${share}%。Lasna 退订三项监听，Base 锁住剩余 ${usdText(cash)}。`,
            `Sell of ${ethText(sold)} (${share}% of pre-sale reserves). Lasna removed three listeners. Base protected ${usdText(cash)}.`,
          ];
        } else
          row.summary = [
            `成交前双边池深跌幅 ${drop}% 达到 ${Number(cfg.maxReserveDropBps) / 100}% 红线。保护 ${usdText(cash)}，扣款与新增费用均为 0.00 mUSDC。`,
            `Pre-fill depth fell ${drop}% against a ${Number(cfg.maxReserveDropBps) / 100}% limit. ${usdText(cash)} protected. Debit and fee both 0.00 mUSDC.`,
          ];
      } else if (e.name === "FundsWithdrawn") {
        const principal = val(a, "input"),
          out = val(a, "output");
        cash -= principal;
        row.cash = -principal;
        row.output = -out;
        row.tag = "SETTLED";
        const initiating = receipt(start).from.toLowerCase();
        const owner =
          initiating === r.from.toLowerCase() &&
          [
            [usd, principal],
            [weth, out],
          ].every(
            ([token, value]) =>
              value === 0n ||
              r.events.some(
                (e) =>
                  e.name === "Transfer" &&
                  e.emitter.toLowerCase() === String(token).toLowerCase() &&
                  String(e.args.from).toLowerCase() === vault.toLowerCase() &&
                  String(e.args.to).toLowerCase() === initiating &&
                  val(e.args, "value") === value,
              ),
          );
        row.summary = [
          `结算退回 ${usdText(principal)} 与 ${ethText(out)}。${owner ? "发起钱包已核对。" : ""}`,
          `Settled ${usdText(principal)} and ${ethText(out)}. ${owner ? "Initiating wallet verified." : ""}`,
        ];
      } else continue;
      if (e.name === "StrategyExecuted") {
        const req = run.calls.find(
          (c) => c.id === id && c.version === version && c.cycle === row.cycle,
        );
        if (req) {
          const f =
            row.cycle === run.calls[0].cycle
              ? "first-cron-trace.json"
              : "resumed-cron-trace.json";
          row.hops.unshift(
            ...[req.source, req.request].map(
              (l, i): Hop => ({
                chain: "Lasna",
                hash: l.transactionHash,
                block: Number(l.blockNumber),
                index: Number(l.logIndex),
                role: i
                  ? ["请求定投", "Purchase request"]
                  : ["周期触发", "Cron trigger"],
                file: f,
              }),
            ),
          );
        }
      }
      rows.push(row);
    }
  }
  // Attach cross-chain observations to the originating Base control, never compare heights across chains.
  const controls = filtered.flatMap((r) =>
    r.events.filter((e) => e.name === "StrategyControl").map((e) => ({ r, e })),
  );
  const batches = sell
    ? [run.sellSystem[0], run.sellSystem.at(-1)!].map((l, i) => ({
        kind: i ? "Unsubscribe" : "Subscribe",
        tx: l.transactionHash,
        block: Number(l.blockNumber),
        count: 3,
      }))
    : Object.values(
        run.subscriptions.reduce<
          Record<
            string,
            { kind: string; tx: string; block: number; count: number }
          >
        >((acc, l) => {
          const batch = acc[l.tx] ?? { ...l, count: 0 };
          batch.count++;
          acc[l.tx] = batch;
          return acc;
        }, {}),
      )
        .filter((b) => b.count === 3)
        .sort((a, b) => a.block - b.block);
  for (const [i, b] of batches.entries()) {
    const parent = controls[i];
    if (!parent) continue;
    const tag = b.kind === "Subscribe" ? "SUBSCRIBED" : "UNSUBSCRIBED";
    const hop: Hop = {
      chain: "Lasna",
      hash: b.tx,
      block: b.block,
      index: sell
        ? Number(
            run.sellSystem.find((l) => l.transactionHash === b.tx)?.logIndex,
          )
        : -1,
      file: sell ? "sell-system-logs.json" : "completion-subscriptions.json",
      role: ["系统订阅账", "System subscriptions"],
    };
    rows.push({
      id,
      version: String(parent.e.args.configVersion),
      cycle: "",
      seq: Number(parent.e.args.controlSeq),
      block: parent.r.block,
      index: parent.e.index,
      time: null,
      group: 3,
      tag,
      summary: [
        `Lasna ${tag === "SUBSCRIBED" ? "开启" : "撤销"}三项动态监听 · #${b.block}`,
        `Three dynamic subscriptions ${tag === "SUBSCRIBED" ? "enabled" : "removed"} · Lasna #${b.block}`,
      ],
      reason: "",
      cash: 0n,
      output: 0n,
      fee: 0n,
      protected: 0n,
      idle: 0,
      hops: [hop],
      raw: b,
    });
  }
  if (!sell) {
    const w = run.window,
      anchor = rows.find((r) => r.tag.startsWith("L3"))!,
      cycles = new Set(
        w.cron.map((l) =>
          logKey({
            chainId: lasnaChain,
            hash: l.transactionHash,
            index: Number(l.logIndex),
          }),
        ),
      ).size;
    rows.push({
      ...anchor,
      tag: "IDLE",
      group: 3,
      time: null,
      block: w.base[1],
      index: 0,
      idle: cycles,
      protected: 0n,
      reason: "",
      cycle: "",
      summary: [
        `暂停窗口跨过 ${cycles} 个 Cron100，新增请求 ${w.systemGuardianEvents.length}，成交 ${w.vaultEvents.length}，费用增量 ${usdText(BigInt(w.fees[1] - w.fees[0]))}。`,
        `Pause window spanned ${cycles} Cron100. New requests: ${w.systemGuardianEvents.length}; fills: ${w.vaultEvents.length}; incremental fees: ${usdText(BigInt(w.fees[1] - w.fees[0]))}.`,
      ],
      hops: w.cron.map((l) => ({
        chain: "Lasna",
        hash: l.transactionHash,
        block: Number(l.blockNumber),
        index: Number(l.logIndex),
        role: ["观察窗口", "Observation window"],
        file: "recovery-pause-window.json",
      })),
      raw: w,
    });
  }
  rows.sort((a, b) => b.block - a.block || b.index - a.index || b.seq - a.seq);
  const observations: Observation[] = rows.flatMap((row) =>
    row.hops.map((h) => ({
      dataSource: "ARCHIVE_RUN003" as const,
      chainId: h.chain === "Base" ? baseChain : lasnaChain,
      blockNumber: String(h.block),
      timestamp:
        h.chain === "Base" && row.block === h.block && row.time != null
          ? String(row.time)
          : null,
      available: true,
    })),
  );
  return {
    dataSource: "ARCHIVE_RUN003" as const,
    observations,
    id,
    sell,
    version,
    status,
    cash,
    bought,
    spent,
    fills,
    baseline,
    reserves,
    cfg,
    rows,
    protected: rows.reduce((sum, r) => sum + (r.protected ?? 0n), 0n),
    idle: rows.reduce((sum, r) => sum + r.idle, 0),
    avg: bought ? num((spent * 10n ** 18n) / bought, 6, 2, 2) : "—",
  };
}
export type Book = ReturnType<typeof buildLedger>;
export type Statement = {
  dataSource: DataSource;
  observations: Observation[];
  window?: { fromBlock: string; toBlock: string; fromTimestamp?: string; toTimestamp?: string };
} & Pick<Book, "id" | "rows" | "avg"> & {
    sell?: boolean;
    live?: boolean;
    protected: bigint | null;
    idle: number | null;
  };
// Only report totals for the selected block window. Unknown starting balances remain unknown.
export function windowStatement(
  id: string,
  records: EventRow[],
  window?: { fromBlock: string; toBlock: string; fromTimestamp?: string; toTimestamp?: string },
  baseChain = 84532,
): Statement {
  const rows: Entry[] = [],
    seen = new Set<string>();
  let bought = 0n,
    spent = 0n,
    cash: bigint | null = null,
    protectedSum: bigint | null = null,
    version = "",
    seq = 0;
  const ordered = byChain(
    records.map((r) => ({ ...r, chainId: r.chainId ?? baseChain })),
  );
  const events = (ordered.chains.get(baseChain) ?? []).filter(
    (r) => r.args.id === id || r.args.strategyId === id,
  );
  for (const r of events) {
    const key = logKey({ chainId: baseChain, hash: r.hash, index: r.index });
    if (seen.has(key)) continue;
    seen.add(key);
    const a = r.args,
      control = events.find(
        (e) => e.hash === r.hash && e.name === "StrategyControl",
      );
    const pause = events.find(
      (e) => e.hash === r.hash && e.name === "StrategyPaused",
    );
    const risk = events.find(
      (e) => e.hash === r.hash && e.name === "RiskAlert",
    );
    const row: Entry = {
      id,
      version,
      seq,
      cycle: "",
      block: Number(r.block),
      index: r.index,
      time: r.time ?? null,
      group: 2,
      tag: r.name,
      summary: ["", ""],
      reason: "",
      cash: 0n,
      fee: 0n,
      output: 0n,
      protected: 0n,
      idle: 0,
      hops: [
        {
          chain: "Base",
          hash: r.hash,
          block: Number(r.block),
          index: r.index,
          role: ["金库事件", "Vault event"],
          file: "",
        },
      ],
      raw: r,
    };
    if (r.name === "StrategyControl") {
      version = String(a.configVersion);
      seq = Number(a.controlSeq);
      row.version = version;
      row.seq = seq;
      if (pause) continue;
      const action = Number(a.action);
      row.tag = [
        "OPENED",
        "PAUSED",
        "PAUSED",
        "PAUSED",
        "RESUMED",
        "COMPLETED",
        "CANCELLED",
      ][action];
      row.summary = [
        [
          "本金入账",
          "手动暂停",
          "风险暂停",
          "异常暂停",
          "重锚恢复",
          "成交完成",
          "已取消",
        ][action] +
          " · v" +
          version,
        row.tag + " · v" + version,
      ];
      if (action === 0) {
        cash = val(a.config as Args, "maxTotalSpend");
        protectedSum = 0n;
        row.cash = cash;
        row.group = 0;
      }
    } else if (r.name === "StrategyExecuted") {
      row.tag = "EXECUTED";
      row.group = 0;
      row.cycle = String(a.cycle);
      row.output = val(a, "output");
      row.fee = val(a, "fee");
      row.cash = -val(a, "net") - row.fee;
      if (cash !== null) cash += row.cash;
      bought += row.output;
      spent -= row.cash;
      row.summary = [
        "定投成交 " +
          usdText(-row.cash) +
          " → " +
          ethText(row.output) +
          "，协议费 " +
          usdText(row.fee),
        "Filled " +
          usdText(-row.cash) +
          " → " +
          ethText(row.output) +
          ", protocol fee " +
          usdText(row.fee),
      ];
    } else if (r.name === "FundsWithdrawn") {
      row.group = 0;
      row.tag = "SETTLED";
      row.cash = -val(a, "input");
      row.output = -val(a, "output");
      cash = 0n;
      row.summary = [
        "原路结算 " + usdText(-row.cash) + " + " + ethText(-row.output),
        "Owner settlement · " +
          usdText(-row.cash) +
          " + " +
          ethText(-row.output),
      ];
    } else if (r.name === "StrategyPaused") {
      row.group = 1;
      row.reason =
        [
          "NONE",
          "RESERVE_FLOOR_A1",
          "LIQUIDITY_DROP_A1",
          "WHALE_SELL_B1",
          "WHALE_BUY_B2",
          "CRON_BUDGET_C2",
          "REFERENCE_EXPIRED",
          "LOCAL_DEPTH_GUARD",
          "EVENT_BUDGET_C2",
        ][Number(a.reason)] ?? "";
      row.tag = risk
        ? "L2 · CIRCUIT BREAKER"
        : Number(a.reason) === 2 || Number(a.reason) === 1
          ? "L3 · LOCAL FAILSAFE"
          : "PAUSED";
      row.summary = [
        "策略暂停 · " + row.reason,
        "Strategy paused · " + row.reason,
      ];
      row.raw = { pause, risk, control };
      if (row.tag.startsWith("L") && cash === null) row.protected = null;
      if (row.tag.startsWith("L") && cash !== null) {
        row.protected = cash;
        if (protectedSum !== null) protectedSum += cash;
      }
    } else if (r.name === "RiskAlert" && pause) continue;
    else if (
      r.name === "CallbackIgnored" ||
      r.name === "StrategyExecutionFailed"
    ) {
      row.group = 1;
      row.tag = a.stale
        ? "STALE"
        : r.name === "CallbackIgnored"
          ? "IGNORED"
          : "FAILED";
      row.summary = a.stale
        ? ["过期指令已拦截", "Stale callback rejected"]
        : r.name === "CallbackIgnored"
          ? [
              "已忽略回调，具体原因未观测",
              "Callback ignored; precise cause unobserved",
            ]
          : [
              "本次交易失败，无新增协议费",
              "Purchase failed with zero protocol fee",
            ];
    } else continue;
    rows.push(row);
  }
  return {
    live: true,
    dataSource: "ONCHAIN_LIVE",
    window,
    observations: events.map((e) => ({
      dataSource: "ONCHAIN_LIVE",
      chainId: baseChain,
      blockNumber: String(e.block),
      timestamp: e.time == null ? null : String(e.time),
      available: true,
    })),
    id,
    rows: rows.reverse(),
    avg: bought ? num((spent * 10n ** 18n) / bought, 6, 2, 2) : "—",
    idle: null,
    protected: protectedSum,
  };
}
