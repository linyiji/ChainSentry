// Legacy archives predate runId. Only that archive may omit it.
export function runId(config) {
  const id = config.runId ?? "run-004";
  if (!["run-004", "run-004b"].includes(id))
    throw Error("Unknown benchmark run");
  return id;
}
export function sameRun(config, record) {
  if (runId(config) !== runId(record)) throw Error("Evidence run mismatch");
}
