// Read-only. Required balances are integer wei independently specified for each chain.
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { createPublicClient, http, getAddress } = require("viem");
const networks = require("./src/frozen/config/networks.json");
const url = process.env.CHAINSENTRY_LOCAL_URL || "http://127.0.0.1:3000";
const envelope = await fetch(new URL("/api/health/onchain", url), {
  signal: AbortSignal.timeout(60000),
}).then((r) => r.json());
if (!envelope.ok) throw Error(envelope.error.message);
const result = envelope.data;
const defaults = {
  baseSepolia: "https://sepolia.base.org",
  unichainSepolia: "https://unichain-sepolia-rpc.publicnode.com",
  reactiveLasna: "https://lasna-rpc.rnk.dev",
};
const report = [];
for (const [name, row] of Object.entries(result.chains)) {
  const n = networks[name],
    key = n.rpcEnv.replace("_RPC_URL", "");
  const minimum = process.env[key + "_MIN_WEI"],
    address = process.env[key + "_PAYER_ADDRESS"];
  const c = createPublicClient({
    transport: http(process.env[n.rpcEnv] || defaults[name], {
      timeout: 6500,
      retryCount: 0,
    }),
  });
  let balance = null;
  if (address && row.ok && (await c.getChainId()) === n.chainId)
    balance = await c.getBalance({
      address: getAddress(address),
      blockNumber: BigInt(row.blockNumber),
    });
  report.push({
    chain: name,
    ok:
      row.ok &&
      balance !== null &&
      /^[1-9][0-9]*$/.test(minimum || "") &&
      balance >= BigInt(minimum),
    balanceWei: balance?.toString(),
    minimum,
  });
  for (const contract of row.contracts || []) {
    const expected =
      process.env["EXPECTED_" + contract.role.toUpperCase() + "_CODE_HASH"];
    const gas =
      contract.role === "primaryGuardian"
        ? networks.baseSepolia.primaryGuardianCallbackGasLimit
        : contract.role === "sentinel"
          ? networks.baseSepolia.defaultCallbackGasLimit
          : undefined;
    report.push({
      role: contract.role,
      ok:
        contract.links.every((link) => link.match) &&
        !!expected &&
        expected.toLowerCase() === contract.codeHash &&
        (gas === undefined || String(gas) === contract.callbackGas),
      ...contract,
    });
  }
}
for (const [role, status] of Object.entries(result.lasnaContracts))
  report.push({
    role,
    ok: status.healthy,
    debtWei: status.debtWei,
    reserveWei: status.reserveWei,
  });
console.log(JSON.stringify(report, null, 2));
if (report.some((x) => !x.ok)) process.exitCode = 1;
