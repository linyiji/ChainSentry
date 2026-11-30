import deployments from "../frozen/evidence/deployments.json";
import networks from "../frozen/config/networks.json";
import type { Address } from "viem";
export { networks };
export const vault = deployments.baseSepolia.strategyVault as Address;
export const pair = deployments.baseSepolia.testPair as Address;
export const usd = deployments.baseSepolia.mockUSDC as Address;
export const weth = deployments.baseSepolia.mockWETH as Address;
export const guardian = deployments.reactiveLasna.strategyGuardian as Address;
