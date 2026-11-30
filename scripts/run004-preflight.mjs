import { pathToFileURL } from "node:url";
import { chains, client, json, viem } from "./run004-rpc.mjs";
const abi = viem.parseAbi(["function debt(address) view returns(uint256)"]);
export async function inspect(entry, accounts, rpc = client(entry)) {
  const [net, , , floor] = entry;
  const result = {
    chainId: net.chainId,
    provider: net.callbackProxy ?? net.systemContract,
    errors: [],
    wallets: [],
  };
  const target = viem.parseEther(floor);
  async function attempt(label, f) {
    try {
      return await f();
    } catch (e) {
      result.errors.push(
        label + ": " + (e.shortMessage ?? e.message).split("\n")[0],
      );
    }
  }
  const chain = await attempt("network", () => rpc.getChainId());
  if (chain !== net.chainId) {
    result.errors.push("chain ID mismatch or unavailable");
    return { ...result, ready: false };
  }
  const final = await attempt("finalized", () =>
    rpc.getBlock({ blockTag: "finalized" }),
  );
  const latest = await attempt("latest", () =>
    rpc.getBlock({ blockTag: "latest" }),
  );
  const block = final ?? latest;
  if (!block) return { ...result, ready: false };
  result.latest = latest?.number;
  result.finalized = final?.number ?? null;
  result.balanceBlock = {
    number: block.number,
    hash: block.hash,
    timestamp: block.timestamp,
  };
  if (!latest || (final && final.number > latest.number))
    result.errors.push("inconsistent block heads");
  const code = await attempt("provider bytecode", () =>
    rpc.getCode({ address: result.provider, blockNumber: block.number }),
  );
  result.codeBytes = code ? (code.length - 2) / 2 : 0;
  if (!result.codeBytes) result.errors.push("provider code missing");
  result.historicalBlock = block.number > 1024n ? block.number - 1024n : 0n;
  result.historicalDebt = await attempt("historical eth_call", () =>
    rpc.readContract({
      address: result.provider,
      abi,
      functionName: "debt",
      args: [accounts[0]],
      blockNumber: result.historicalBlock,
    }),
  );
  for (const account of accounts) {
    const balance = await attempt("balance", () =>
      rpc.getBalance({ address: account, blockNumber: block.number }),
    );
    result.wallets.push({
      account,
      balanceWei: balance ?? null,
      targetWei: target,
      shortfallWei:
        balance === undefined ? null : balance < target ? target - balance : 0n,
    });
  }
  result.ready =
    !result.errors.length && result.wallets.every((w) => w.shortfallWei === 0n);
  return result;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const accounts = [
    ...new Set(
      [
        process.argv[2] ?? process.env.DEPLOYER_ADDR,
        process.argv[3] ?? process.env.OPERATOR_ADDR,
      ]
        .filter(Boolean)
        .map((a) => viem.getAddress(a)),
    ),
  ];
  if (!accounts.length)
    throw Error(
      "Supply the public deployer address and optionally a separate operator address",
    );
  const results = await Promise.all(chains.map((c) => inspect(c, accounts)));
  console.log(json(results));
  if (!results.every((r) => r.ready)) process.exitCode = 1;
}
