import { parseAbi } from "viem";
export const source =
  "struct Watch { uint256 originChainId; address sourceContract; uint8 sourceKind; uint8 guardAction; uint256 threshold; uint112 reference0; uint112 reference1; bool vesting; uint64 startAfterBlock; }" as const;
export const sentinelAbi = parseAbi([
  source,
  "event Attached(uint256 indexed id,uint32 indexed version,bytes32 commitment)",
  "function attach(uint256 id,uint32 version,bytes32 core,Watch[] sources)",
  "function attachOperator() view returns(address)",
  "function owner() view returns(address)",
  "function vault() view returns(address)",
  "function router() view returns(address)",
  "function latestVersion(uint256) view returns(uint32)",
  "function attachedCommitment(uint256) view returns(bytes32)",
  "function topic(Watch s) pure returns(uint256)",
  "function ownedRefs(uint256,uint256,address,uint256) view returns(uint256)",
  "function callbackGas() view returns(uint64)",
]);
export const routerAbi = parseAbi([
  source,
  "event SourcesBound(uint256 indexed id,uint32 indexed version,bytes32 core,bytes32 bundle,bytes32 commitment,Watch[] sources)",
  "function bindSources(uint256 id,Watch[] sources)",
  "function vault() view returns(address)",
  "function sentinel() view returns(address)",
  "function commitments(uint256,uint32) view returns(bytes32)",
]);
