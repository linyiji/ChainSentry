import { encodeFunctionData, getAddress, parseAbi, zeroAddress } from "viem";
import type { FaucetRequest, FaucetResult } from "../../../lib/api-contracts";
import { signAndSubmit } from "../../../lib/server/sign-transaction";
import { operator } from "../../../lib/testnet-operator";
import {
  coordinationStore,
  clientIp,
  withLock,
  limit,
} from "../../../lib/server/coordination-store";
import { ServiceError, audited, reply } from "../../../lib/server/response";
const abi = parseAbi([
  "function mint(address to,uint256 amount)",
  "function decimals() view returns(uint8)",
  "function symbol() view returns(string)",
]);
export async function POST(request: Request) {
  return audited("/api/faucet", async (id, audit) => {
    const store = coordinationStore();
    await store.ping();
    let recipient;
    try {
      const body: FaucetRequest = await request.json();
      recipient = getAddress(body.recipient);
      if (recipient === zeroAddress) throw Error();
    } catch {
      throw new ServiceError("ERR_INVALID_INPUT", "Invalid recipient");
    }
    const amount = BigInt(process.env.FAUCET_MAX_AMOUNT_UNITS || "500000000");
    if (amount <= 0n || amount > 500000000n)
      throw Error("Invalid configured mint limit");
    const address = getAddress(process.env.BASE_FAUCET_TOKEN || "");
    const signer = await operator("baseSepolia"),
      { c, account } = signer;
    audit.operator = account.address;
    const target = { address, abi } as const;
    const [decimals, symbol] = await Promise.all([
      c.readContract({ ...target, functionName: "decimals" }),
      c.readContract({ ...target, functionName: "symbol" }),
    ]);
    if (decimals !== 6 || symbol !== "mUSDC")
      throw new ServiceError(
        "ERR_CONTRACT_MISMATCH",
        "Expected configured six-decimal mUSDC",
      );
    return withLock(
      store,
      "cs:v22:lock:signer:base:" + account.address,
      30000,
      async (lease) => {
        await limit(store, "faucet:ip:" + clientIp(request), 3, 86400);
        await limit(store, "faucet:address:" + recipient, 1, 86400);
        const data = encodeFunctionData({
          abi,
          functionName: "mint",
          args: [recipient, amount],
        });
        const record = await signAndSubmit(
          store,
          lease,
          "cs:v22:faucet:last:" + recipient,
          signer,
          address,
          data,
          (p) => {
            audit.nonce = p.nonce;
            audit.baseTxHash = p.hash;
          },
        );
        const txHash = record.hash;
        return reply<FaucetResult>(id, {
          txHash,
          amountUnits: String(amount),
          symbol: "mUSDC",
          nextAvailableAt: new Date(Date.now() + 86400000).toISOString(),
        });
      },
    );
  });
}
