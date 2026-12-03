import { projectRun004 } from "./run004-summary.mjs";
// Mirror only the public build inputs. CI compares each copy with its canonical file.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
const checking = process.argv.includes("--check");
for (const file of [
  "config/networks.json",
  "evidence/deployments.json",
  "evidence/run-004/verified-deployment.json",
  "evidence/run-004/cost-ledger.json",
  "evidence/run-004b/cost-ledger.json",
  "evidence/run-004b/verified-deployment.json",
  ...[
    "StrategyVaultV2.abi.json",
    "PoolGuardianReactiveV2.abi.json",
    "PoolRiskRegistry.abi.json",
    "manifest.json",
    "policy-vectors.json",
  ].map((f) => "contracts/artifacts-v2/" + f),
  ...[
    "completion-subscriptions.json",
    "drain-reactive-trace.json",
    "recovery-unsubscribe-receipt.json",
  ].map((f) => "evidence/runs/run-003-full-mvp/" + f),
]) {
  const source = readFileSync(new URL("../../" + file, import.meta.url));
  mirror(file, source);
}

function mirror(file, source) {
  const copy = fileURLToPath(new URL("../src/frozen/" + file, import.meta.url));
  if (checking) {
    if (!source.equals(readFileSync(copy)))
      throw Error("Snapshot drift: " + file);
  } else {
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, source);
  }
}

const load = (path) =>
  JSON.parse(readFileSync(new URL("../../" + path, import.meta.url), "utf8"));
function optional(path, json = true) {
  try {
    return json
      ? load(path)
      : readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const run = (name) => optional("evidence/run-004/" + name + ".json");
const archive = run("benchmark-raw");
const failures = (archive?.rounds ?? []).flatMap((round) =>
  (round.failedTicketDeliveries ?? []).map((file) => {
    if (!/^branch-[abc]-slot[0-9]+-callback\.json$/.test(file))
      throw Error("Invalid callback receipt filename");
    const receipt = load("evidence/run-004/" + file);
    if (
      receipt.branch !== round.branch ||
      receipt.dataSource !== "ONCHAIN_LIVE" ||
      receipt.state !== "CALLBACK_FAILURE"
    )
      throw Error("Mismatched callback receipt: " + file);
    return receipt;
  }),
);
const summary = projectRun004(archive, load("config/networks.json"), {
  registry: load("evidence/deployments.json"),
  failures,
  verified: run("verified-deployment"),
  close: run("finalized-close"),
  ledger: run("cost-ledger"),
  benchmark: optional("docs/run-004/BENCHMARK.md", false),
  diagnostic: optional("docs/run-004/callback-gas-diagnostic.md", false),
});
mirror(
  "evidence/run-004/summary.json",
  Buffer.from(JSON.stringify(summary, null, 2) + "\n"),
);

// Preserve the exact receipt coordinates, ABI words and events used by the offline inspector.
{
  const system = load("config/networks.json").reactiveLasna.systemContract;
  const samples = (archive?.rounds ?? [])
    .filter((round) => (round.hops ?? round.partialProof?.hops)?.length === 3)
    .map((round) => {
      const hops = (round.hops ?? round.partialProof.hops).map((hop) => {
        const logs = round.events.filter(
          (e) => e.chain === hop.chain && e.tx === hop.tx,
        );
        if (!logs.some((e) => e.index === hop.index))
          throw Error("Missing inspector coordinate " + hop.tx);
        return {
          ...hop,
          logs: logs.map(({ name, address, index, topics, data, args }) => ({
            name,
            address,
            index,
            topics,
            data,
            args,
          })),
        };
      });
      const origin = hops[0].logs.find((e) => e.index === hops[0].index);
      if (origin.address.toLowerCase() !== round.source.toLowerCase())
        throw Error("Origin emitter mismatch");
      let receipt = round.receipts.find(
        (r) =>
          r.chain === hops[1].chain && r.receipt.transactionHash === hops[1].tx,
      )?.receipt;
      if (!receipt && round.branch === "B") {
        const extra = JSON.parse(
          readFileSync(
            new URL("./fixtures/run004-b-lasna-receipt.json", import.meta.url),
          ),
        ).receipt;
        if (extra.transactionHash === hops[1].tx) {
          const dispatch = round.events.find(
            (e) => e.tx === hops[1].tx && e.index === hops[1].index,
          );
          if (
            extra.transactionHash !== dispatch.tx ||
            extra.blockHash !== dispatch.blockHash ||
            Number(extra.blockNumber) !== Number(dispatch.block) ||
            !extra.logs.some(
              (l) =>
                Number(l.logIndex) === dispatch.index &&
                l.address.toLowerCase() === dispatch.address.toLowerCase() &&
                l.data === dispatch.data &&
                JSON.stringify(l.topics) === JSON.stringify(dispatch.topics),
            )
          )
            throw Error("Unmatched Lasna dispatch receipt");
          receipt = extra;
        }
      }
      const request = receipt?.logs.find(
        (l) =>
          l.address.toLowerCase() === system.toLowerCase() &&
          l.topics[2]?.toLowerCase().endsWith(
            hops[1].logs
              .find((e) => e.index === hops[1].index)
              .address.slice(2)
              .toLowerCase(),
          ) &&
          l.topics[3]
            ?.toLowerCase()
            .endsWith(archive.router.slice(2).toLowerCase()),
      );
      return {
        branch: round.branch,
        id: round.id,
        hops,
        systemLog: request ?? null,
        refs: [round.refsBefore ?? null, round.refsAfter ?? null],
        lifecycle: round.events
          .filter((e) => e.name === "PoolSubscriptionUpdated")
          .map(({ address, args, tx, url }) => ({ address, args, tx, url })),
      };
    });
  mirror(
    "evidence/run-004/inspector.json",
    Buffer.from(JSON.stringify(samples, null, 2) + "\n"),
  );
}

const registry = load("evidence/deployments.json");
const nextId = "run-004b";
const loadNext = (name) => {
  const item=optional("evidence/"+nextId+"/"+name+".json");
  if(item && (item.runId!==nextId || item.dataSource!=="ONCHAIN_LIVE")) throw Error("Foreign 004B evidence: "+name);
  return item;
};
const nextArchive=loadNext("benchmark-raw"), verified=loadNext("verified-deployment"), close=loadNext("finalized-close"), ledger=loadNext("cost-ledger");
if(nextArchive && close) for(const role of ["vault","router","sentinel","primaryGuardian"])
  if(!close[role] || close[role].toLowerCase()!==nextArchive[role]?.toLowerCase())throw Error("Foreign 004B close: "+role);
const next={...projectRun004(nextArchive,load("config/networks.json"),{registry,verified,close,ledger}),runId:nextId};
if(nextArchive) for(const input of [ledger,verified].filter(Boolean)){
  for(const role of ["vault","router","sentinel","primaryGuardian"]) if(!input[role] || input[role].toLowerCase()!==nextArchive[role]?.toLowerCase()) throw Error("Foreign 004B deployment");
}
const publish=(file,value)=>mirror(file,Buffer.from(JSON.stringify(value,null,2)+"\n"));
publish("evidence/run-004b/summary.json",next);
const selected=registry.v22Release?.runId ?? "run-004";
if(!["run-004",nextId].includes(selected))throw Error("Unknown active release");
publish("evidence/current.json",selected===nextId?next:{...summary,runId:selected});
const activeDeployment = selected === nextId ? verified : run("verified-deployment");
if (!activeDeployment?.runtime) throw Error("Missing verified execution deployment");
publish("evidence/execution-contracts.json", activeDeployment.runtime.map(({label, chainId, address}) => ({label: label === "originPool" ? "RehearsalPool" : label, chainId, address})));
