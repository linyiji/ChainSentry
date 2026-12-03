// Shared read-only transport. curl honors HTTPS_PROXY without exposing RPC credentials in reports.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
export const viem = createRequire(
  new URL("../frontend/package.json", import.meta.url),
)("viem");
export const networks = JSON.parse(
  readFileSync(new URL("../config/networks.json", import.meta.url)),
);
export const chains = [
  [
    networks.unichainSepolia,
    "UNICHAIN_SEPOLIA_RPC",
    "https://sepolia.unichain.org",
    "0.02",
    "https://unichain-sepolia.blockscout.com/tx/",
  ],
  [
    networks.baseSepolia,
    "BASE_SEPOLIA_RPC",
    "https://sepolia.base.org",
    "0.05",
    networks.baseSepolia.explorerTxUrl,
  ],
  [
    networks.reactiveLasna,
    "REACTIVE_LASNA_RPC",
    "https://lasna-rpc.rnk.dev",
    "0.5",
    networks.reactiveLasna.explorerTxUrl,
  ],
];
export const json = (value) =>
  JSON.stringify(
    value,
    (_, v) => (typeof v === "bigint" ? v.toString() : v),
    2,
  );
export function client(
  [net, env, fallback],
  override,
  { canonical = false } = {},
) {
  const url = canonical
    ? fallback
    : process.env[override] ||
      process.env[env] ||
      process.env[net.rpcEnv] ||
      fallback;
  const run = promisify(execFile);
  async function requestPage(method, params) {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    });
    let raw;
    try {
      raw = (
        await run(
          "curl",
          [
            "--silent",
            "--show-error",
            "--retry", "3",
            "--retry-all-errors",
            "--retry-max-time", "45",
            "--max-time",
            "15",
            "-H",
            "Content-Type: application/json",
            "--data-binary",
            body,
            "--url",
            url,
          ],
          { maxBuffer: 16 * 1024 * 1024 },
        )
      ).stdout;
    } catch {
      throw Error(method + " transport failed");
    }
    let r;
    try {
      r = JSON.parse(raw);
    } catch {
      throw Error(method + " invalid RPC response");
    }
    if (r.error)
      throw Error(
        method +
          " RPC " +
          r.error.code +
          ": " +
          String(r.error.message).slice(0, 180),
      );
    return r.result;
  }
  return viem.createPublicClient({
    cacheTime: 0,
    transport: viem.custom(
      {
        request: async ({ method, params }) => {
          if (
            ![
              "eth_chainId",
              "eth_blockNumber",
              "eth_getBlockByNumber",
              "eth_getCode",
              "eth_call",
              "eth_getBalance",
              "eth_getTransactionCount",
              "eth_getLogs",
              "eth_getTransactionReceipt",
              "eth_getTransactionByHash",
            ].includes(method)
          )
            throw Error("unsupported read method: " + method);
          const filter = params?.[0];
          if (method === "eth_getLogs" && net.chainId === networks.baseSepolia.chainId &&
              /^0x[0-9a-f]+$/i.test(filter?.fromBlock) && /^0x[0-9a-f]+$/i.test(filter?.toBlock)) {
            const start = BigInt(filter.fromBlock);
            const end = BigInt(filter.toBlock);
            // Base's official public RPC allows at most 200 blocks per query.
            // Read the entire pinned interval, including both endpoints.
            if (end - start >= 200n) {
              const logs = [];
              for (let batch = start; batch <= end; batch += 800n) {
                const pages = [];
                for (let from = batch; from <= end && from < batch + 800n; from += 200n) {
                  const to = from + 199n < end ? from + 199n : end;
                  pages.push(requestPage(method, [{
                    ...filter, fromBlock: viem.toHex(from), toBlock: viem.toHex(to),
                  }]));
                }
                for (const page of await Promise.all(pages)) logs.push(...page);
              }
              return logs;
            }
          }
          return requestPage(method, params);
        },
      },
      { retryCount: 1 },
    ),
  });
}
