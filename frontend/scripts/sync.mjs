import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  copyFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import {
  decodeEventLog,
  decodeFunctionData,
  encodeAbiParameters,
  keccak256,
  toFunctionSelector,
} from "viem";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const output = (p, data) =>
  writeFileSync(
    p,
    JSON.stringify(
      data,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2,
    ) + "\n",
  );
const contracts = [
  "StrategyVault",
  "TestAMMPair",
  "MockERC20",
  "StrategyGuardianReactive",
];
const abis = contracts.map((name) => {
  const abi = read("../contracts/out/" + name + ".sol/" + name + ".json").abi;
  writeFileSync(
    "src/lib/abis/" + name + ".ts",
    "export default " + JSON.stringify(abi, null, 2) + " as const\n",
  );
  return abi;
});
const run = "../evidence/runs/run-003-full-mvp/";
const d = read(run + "deployments.json");
const emitters = [
  d.baseSepolia.strategyVault,
  d.baseSepolia.testPair,
  d.baseSepolia.mockUSDC,
  d.baseSepolia.mockWETH,
].map((a) => a.toLowerCase());
const files = [
  "start",
  "fill-0",
  "drain-receipt",
  "recovery-pause-receipt",
  "resume",
  "fill-1",
  "withdraw",
  "fees",
  "sell-start",
  "sell-fill",
  "sell-swap-receipt",
  "sell-risk-receipt",
  "sell-cancel",
  "sell-withdraw",
];
const archive = "public/run-003/";
mkdirSync(archive, { recursive: true });
for (const file of readdirSync(run).filter((f) => /\.(txt|json)$/.test(f))) {
  if (file === "sell.txt" || file === "drain.txt") {
    // Publish portable Foundry footer paths while preserving the sealed transcripts.
    const transcript = readFileSync(run + file, "utf8").replace(
      /^(Transactions saved to: |Sensitive values saved to: )[^\r\n]*\/(contracts\/(?:broadcast|cache)\/)/gm,
      "$1$2",
    );
    writeFileSync(archive + file, transcript);
  } else {
    copyFileSync(run + file, archive + file);
  }
}
const receipts = files.map((file) => {
  const r = read(run + file + ".json");
  const events = r.logs.flatMap((log) => {
    const i = emitters.indexOf(log.address.toLowerCase());
    if (i < 0) return [];
    try {
      const { eventName, args } = decodeEventLog({
        abi: abis[Math.min(i, 2)],
        topics: log.topics,
        data: log.data,
      });
      return [
        {
          name: eventName,
          args,
          emitter: log.address,
          index: Number(log.logIndex),
        },
      ];
    } catch {
      return [];
    }
  });
  return {
    file,
    from: r.from,
    timestamp: Number(r.logs[0]?.blockTimestamp) || null,
    hash: r.transactionHash,
    block: Number(r.blockNumber),
    events,
  };
});
const traces = [
  "first-cron-trace",
  "depth-guard-cron-trace",
  "resumed-cron-trace",
].map((f) => read(run + f + ".json").requests[0]);
// Resolve each request against its original event coordinates before joining it to a receipt.
const sellLogs = read(run + "sell-system-logs.json");
const calls = [...traces, sellLogs.at(-1)].map((log, i) => {
  const isRisk = i === 3;
  const method = isRisk ? "onRiskAlert" : "onCronTick";
  const selector = toFunctionSelector(
    abis[0].find((f) => f.type === "function" && f.name === method),
  ).slice(2);
  const offset = log.data.indexOf(selector);
  if (offset < 0) throw Error("Missing callback selector");
  const { args } = decodeFunctionData({
    abi: abis[0],
    data: "0x" + log.data.slice(offset, offset + 8 + (isRisk ? 10 : 8) * 64),
  });
  const origin = isRisk
    ? read(run + "sell-swap-receipt.json").logs
    : read(
        run +
          ["first-cron-trace", "depth-guard-cron-trace", "resumed-cron-trace"][
            i
          ] +
          ".json",
      ).cronLogs;
  const source = origin.find(
    (l) =>
      BigInt(l.transactionHash) === args.at(-2) &&
      BigInt(l.logIndex) === args.at(-1),
  );
  if (!source) throw Error("No matching source log");
  if (isRisk) {
    const callback = receipts.find((r) => r.file === "sell-risk-receipt");
    const control = callback.events.find(
      (e) => e.name === "StrategyControl",
    ).args;
    const alert = callback.events.find((e) => e.name === "RiskAlert").args;
    const key = keccak256(
      encodeAbiParameters(
        [
          { type: "address" },
          { type: "uint256" },
          { type: "uint256" },
          { type: "uint256" },
          { type: "uint8" },
        ],
        [d.reactiveLasna.strategyGuardian, ...args.slice(-3), 2],
      ),
    );
    if (
      key !== control.riskRequestId ||
      control.strategyId !== args[1] ||
      BigInt(control.configVersion) !== args[2] + 1n ||
      args[5] !== alert.observed ||
      args[6] !== alert.threshold
    )
      throw Error("Risk callback chain mismatch");
  }
  return {
    method,
    id: args[1],
    version: String(args[2]),
    cycle: isRisk ? null : String(args[3]),
    source,
    request: log,
  };
});
const debts = (file) => readFileSync(run + file, "utf8");
output("src/lib/run.json", {
  receipts,
  traces,
  calls,
  subscriptions: read(run + "completion-subscriptions.json").data.history,
  window: read(run + "recovery-pause-window.json"),
  sellSystem: read(run + "sell-system-logs.json"),
  after: debts("after.txt"),
  final: debts("final-debt.txt"),
});
mkdirSync("public/analytics", { recursive: true });
for (const f of readdirSync("../analytics/output"))
  copyFileSync("../analytics/output/" + f, "public/analytics/" + f);
