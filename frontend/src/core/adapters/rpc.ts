import { createPublicClient, http, parseAbi } from "viem";
export const creditAbi = parseAbi([
  "function debt(address) view returns (uint256)",
  "function reserves(address) view returns (uint256)",
]);
export const client = (rpc: string) =>
  createPublicClient({
    transport: http(rpc, { timeout: 6500, retryCount: 0 }),
  });
