// Print native balances, reserve credit, debt and targets at a single finalized block per chain.
import fs from "node:fs";
import { chains, client, networks, json, viem } from "./run004-rpc.mjs";
import { readPayer } from "./sentinel-ops.mjs";
const entries = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const rows = [];
const abi = viem.parseAbi([
  "function provider() view returns(address)",
  "function targets(address) view returns(uint256)",
]);
for (const [network, expected] of [
  [networks.baseSepolia, networks.baseSepolia.callbackProxy],
  [networks.reactiveLasna, networks.reactiveLasna.systemContract],
]) {
  const chainId = network.chainId,
    entry = entries[chainId];
  if (!entry?.payers?.length || !viem.isAddress(entry.pool))
    throw Error("Missing pool or payers for " + chainId);
  const c = client(chains.find(([n]) => n.chainId === chainId));
  if ((await c.getChainId()) !== chainId) throw Error("Wrong RPC chain");
  const {
    number: blockNumber,
    hash,
    timestamp,
  } = await c.getBlock({ blockTag: "finalized" });
  const query = { address: entry.pool, abi, blockNumber };
  const provider = await c.readContract({ ...query, functionName: "provider" });
  if (provider.toLowerCase() !== expected.toLowerCase())
    throw Error("Wrong local fee provider");
  for (const payer of entry.payers) {
    const target = await c.readContract({
      ...query,
      functionName: "targets",
      args: [payer],
    });
    rows.push({
      blockHash: hash,
      timestamp,
      feePool: entry.pool,
      poolNativeWei: await c.getBalance({ address: entry.pool, blockNumber }),
      ...(await readPayer(c, chainId, payer, provider, blockNumber, target)),
    });
  }
}
console.log(json(rows));
