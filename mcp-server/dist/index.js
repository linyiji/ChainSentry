#!/usr/bin/env node

// src/index.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z as z3 } from "zod";

// ../frontend/src/core/domain/sentinel.ts
import {
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseAbiParameters,
  zeroAddress
} from "viem";

// ../frontend/src/frozen/evidence/deployments.json
var deployments_default = {
  baseSepolia: {
    endpoint: "0x3c120b65e5cd6cdbeb9ddcb0741665f0b6a1fea6",
    testPair: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
    mockUSDC: "0x39817778c761021C5FFeaC3BEd8c5FECB43Ce77f",
    mockWETH: "0x08aA546Db7C206061f430426a5c08B0a99dD03Dd",
    strategyVault: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
    sentinelVault: "0xbF04F07C43555A19BDd74FccaA0623EAeB2A9341",
    sentinelSignalRouter: "0x02672F6226225BdD88F6c6764f319115cbF6c4a6"
  },
  reactiveLasna: {
    reactive: "0xdae6d3b4cff63d448f6f0eef34b2741ef351e3e0",
    strategyGuardian: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
    crossChainSentinelReactive: "0xBcEF90cD479923D01B6B1C4a2C39d8796a1542B3",
    primaryGuardian: "0x2EF8a2E28f5618cdF22D6905c9E37dcB49Dd2B4e"
  },
  unichainSepolia: {
    rehearsalPool: "0xdAE6d3b4CfF63d448F6f0EEf34B2741EF351E3E0",
    rehearsalVesting: "0xCf5F0D77E0d6631A96b81d44517FAfA77ae4d140"
  },
  v22Release: {
    runId: "run-004b"
  }
};

// ../frontend/src/frozen/config/networks.json
var networks_default = {
  ethereumSepolia: {
    chainId: 11155111,
    callbackProxy: "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4",
    rpcEnv: "ETHEREUM_SEPOLIA_RPC_URL",
    liveOrigin: true
  },
  baseSepolia: {
    chainId: 84532,
    rpcEnv: "BASE_SEPOLIA_RPC_URL",
    explorerTxUrl: "https://sepolia.basescan.org/tx/",
    explorerAddressUrl: "https://sepolia.basescan.org/address/",
    callbackProxy: "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
    defaultCallbackGasLimit: 5e5,
    primaryGuardianCallbackGasLimit: 75e4,
    permit2: { address: "0x000000000022D473030F116dDEE9F6B43aC78BA3", codeHash: "0xdcde65555316946c298e4c60c6213eb5c3aeab4354d1f3fac5427236bcbb9ebe", block: 65213392, blockHash: "0x11efba9edc6908255598dcd3bb7b0812f056d5f6b14956d2a4fd736d14438bb1" },
    liveOrigin: true
  },
  reactiveLasna: {
    chainId: 5318007,
    rpcEnv: "LASNA_RPC_URL",
    explorerTxUrl: "https://lasna.reactscan.net/tx/",
    explorerAddressUrl: "https://lasna.reactscan.net/address/",
    systemContract: "0x8888888888888888888888888888888888888888",
    cronEmitter: "0x0000000000000000000000000000000000fffFfF",
    cron100Topic0: "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70"
  },
  unichainSepolia: {
    chainId: 1301,
    callbackProxy: "0x775c9B990ADe401060B78D0e98684eEf8d2466C1",
    rpcEnv: "UNICHAIN_SEPOLIA_RPC_URL",
    liveOrigin: true
  }
};

// ../frontend/src/lib/network.ts
var vault = deployments_default.baseSepolia.strategyVault;
var pair = deployments_default.baseSepolia.testPair;
var usd = deployments_default.baseSepolia.mockUSDC;
var weth = deployments_default.baseSepolia.mockWETH;
var guardian = deployments_default.reactiveLasna.strategyGuardian;

// ../frontend/src/core/domain/sentinel.ts
function compareSources(a, b) {
  if (a.originChainId !== b.originChainId)
    return a.originChainId < b.originChainId ? -1 : 1;
  return a.sourceContract.toLowerCase().localeCompare(b.sourceContract.toLowerCase()) || a.sourceKind - b.sourceKind;
}
function normalizeWatchedSources(input) {
  if (input.length > 4)
    throw Error("At most four watched sources per strategy");
  const seen = /* @__PURE__ */ new Set();
  return input.map((s) => {
    const sourceContract = getAddress(s.sourceContract.toLowerCase());
    const anchored = s.sourceKind === 0 || s.sourceKind === 2;
    if (s.originChainId >= 2n ** 256n || s.threshold >= 2n ** 256n || s.reference0 >= 2n ** 112n || s.reference1 >= 2n ** 112n || s.startAfterBlock < 0n || s.startAfterBlock >= 2n ** 64n || sourceContract === zeroAddress || s.originChainId <= 0n || s.threshold <= 0n || !Number.isInteger(s.sourceKind) || s.sourceKind < 0 || s.sourceKind > 4 || !Number.isInteger(s.guardAction) || s.guardAction < 1 || s.guardAction > 3 || s.vesting && s.sourceKind !== 3 || (anchored ? s.reference0 <= 0n || s.reference1 <= 0n : s.reference0 !== 0n || s.reference1 !== 0n) || (s.sourceKind === 0 || s.sourceKind === 4) && s.threshold > 10000n)
      throw Error("Invalid watched source");
    const key = [s.originChainId, sourceContract, s.sourceKind].join(":");
    if (seen.has(key)) throw Error("Duplicate watched source");
    seen.add(key);
    return { ...s, sourceContract };
  }).sort(compareSources);
}
function computeCrossChainBundleHash(core, input) {
  const external = input.filter((s) => s.originChainId !== BigInt(networks_default.baseSepolia.chainId)).sort(compareSources);
  if (!external.length) return core;
  const hashes = external.map(
    (s) => keccak256(
      encodeAbiParameters(
        parseAbiParameters("uint256,address,uint8,uint256,uint8"),
        [
          s.originChainId,
          getAddress(s.sourceContract.toLowerCase()),
          s.sourceKind,
          s.threshold,
          s.guardAction
        ]
      )
    )
  );
  const sourcesHash = keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32[]"), [hashes])
  );
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32,bytes32"), [
      core,
      sourcesHash
    ])
  );
}

// ../frontend/src/core/workflows/index.ts
import { keccak256 as keccak2563 } from "viem";

// ../frontend/src/core/domain/policy.ts
import {
  encodeAbiParameters as encodeAbiParameters2,
  keccak256 as keccak2562,
  stringToHex,
  isAddress as isAddress2,
  zeroAddress as zeroAddress2,
  zeroHash
} from "viem";

// ../frontend/src/frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json
var StrategyVaultV2_abi_default = [
  {
    type: "constructor",
    inputs: [
      {
        name: "receiver",
        type: "address",
        internalType: "contract PoolRiskRegistry"
      }
    ],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "MAX_PROTOCOL_FEE_BPS",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint16",
        internalType: "uint16"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "NUM_SLOTS",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint16",
        internalType: "uint16"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "accruedProtocolFees",
    inputs: [
      {
        name: "token",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "activationFeeWei",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "activeCount",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "approvedYield",
    inputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "bool",
        internalType: "bool"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "beneficiary",
    inputs: [
      {
        name: "",
        type: "bytes32",
        internalType: "bytes32"
      }
    ],
    outputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "budgetStop",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "version",
        type: "uint32",
        internalType: "uint32"
      },
      {
        name: "cycle",
        type: "uint64",
        internalType: "uint64"
      },
      {
        name: "reason",
        type: "uint8",
        internalType: "enum Reason"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "cancelStrategy",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "claimFees",
    inputs: [
      {
        name: "token",
        type: "address",
        internalType: "address"
      },
      {
        name: "partner",
        type: "bytes32",
        internalType: "bytes32"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "claimRawYieldShares",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "computePolicyHash",
    inputs: [
      {
        name: "p",
        type: "tuple",
        internalType: "struct StrategyParams",
        components: [
          {
            name: "rules",
            type: "tuple",
            internalType: "struct StrategyConfig",
            components: [
              {
                name: "amountPerExecution",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxTotalSpend",
                type: "uint128",
                internalType: "uint128"
              },
              {
                name: "maxExecutions",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minInterval",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minReserve0Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "minReserve1Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxReserveDropBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "slippageBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxReferenceAge",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "maxConsecutiveFailures",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxWhaleSellAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxWhaleBuyAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "pauseOnWhaleBuy",
                type: "bool",
                internalType: "bool"
              },
              {
                name: "maxMonitoredEvents",
                type: "uint32",
                internalType: "uint32"
              }
            ]
          },
          {
            name: "tokenIn",
            type: "address",
            internalType: "address"
          },
          {
            name: "tokenOut",
            type: "address",
            internalType: "address"
          },
          {
            name: "rollingWindowBlocks",
            type: "uint8",
            internalType: "uint8"
          },
          {
            name: "maxPoolImpactBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "effectiveFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "limitsVersion",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "pair",
            type: "address",
            internalType: "address"
          },
          {
            name: "adapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "yieldAdapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "hotBufferSlices",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "yieldPerformanceFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxNetSellRaw",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxGasPriceWei",
            type: "uint96",
            internalType: "uint96"
          },
          {
            name: "maxCronTriggers",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "partnerId",
            type: "bytes32",
            internalType: "bytes32"
          },
          {
            name: "partnerShareBps",
            type: "uint16",
            internalType: "uint16"
          }
        ]
      }
    ],
    outputs: [
      {
        name: "",
        type: "bytes32",
        internalType: "bytes32"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "configureActivationFee",
    inputs: [
      {
        name: "threshold",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "fee",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "configureDex",
    inputs: [
      {
        name: "dex",
        type: "address",
        internalType: "contract IDexAdapter"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "configurePartner",
    inputs: [
      {
        name: "key",
        type: "bytes32",
        internalType: "bytes32"
      },
      {
        name: "payee",
        type: "address",
        internalType: "address"
      },
      {
        name: "bps",
        type: "uint16",
        internalType: "uint16"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "configureYield",
    inputs: [
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      },
      {
        name: "enabled",
        type: "bool",
        internalType: "bool"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "continueRecall",
    inputs: [
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "createStrategy",
    inputs: [
      {
        name: "p",
        type: "tuple",
        internalType: "struct StrategyParams",
        components: [
          {
            name: "rules",
            type: "tuple",
            internalType: "struct StrategyConfig",
            components: [
              {
                name: "amountPerExecution",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxTotalSpend",
                type: "uint128",
                internalType: "uint128"
              },
              {
                name: "maxExecutions",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minInterval",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minReserve0Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "minReserve1Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxReserveDropBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "slippageBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxReferenceAge",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "maxConsecutiveFailures",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxWhaleSellAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxWhaleBuyAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "pauseOnWhaleBuy",
                type: "bool",
                internalType: "bool"
              },
              {
                name: "maxMonitoredEvents",
                type: "uint32",
                internalType: "uint32"
              }
            ]
          },
          {
            name: "tokenIn",
            type: "address",
            internalType: "address"
          },
          {
            name: "tokenOut",
            type: "address",
            internalType: "address"
          },
          {
            name: "rollingWindowBlocks",
            type: "uint8",
            internalType: "uint8"
          },
          {
            name: "maxPoolImpactBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "effectiveFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "limitsVersion",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "pair",
            type: "address",
            internalType: "address"
          },
          {
            name: "adapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "yieldAdapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "hotBufferSlices",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "yieldPerformanceFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxNetSellRaw",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxGasPriceWei",
            type: "uint96",
            internalType: "uint96"
          },
          {
            name: "maxCronTriggers",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "partnerId",
            type: "bytes32",
            internalType: "bytes32"
          },
          {
            name: "partnerShareBps",
            type: "uint16",
            internalType: "uint16"
          }
        ]
      },
      {
        name: "amount",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "payable"
  },
  {
    type: "function",
    name: "dexFor",
    inputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "executeTick",
    inputs: [
      {
        name: "t",
        type: "tuple",
        internalType: "struct Tick",
        components: [
          {
            name: "id",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "version",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "cycle",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "deadline",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "origin",
            type: "bytes32",
            internalType: "bytes32"
          },
          {
            name: "activationIndex",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "getClaimableBalances",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "input",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "output",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getOwnerStrategies",
    inputs: [
      {
        name: "user",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256[]",
        internalType: "uint256[]"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getOwnerStrategiesPage",
    inputs: [
      {
        name: "user",
        type: "address",
        internalType: "address"
      },
      {
        name: "cursor",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "size",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "result",
        type: "uint256[]",
        internalType: "uint256[]"
      },
      {
        name: "next",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getProtocolLimits",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "tuple",
        internalType: "struct StrategyVaultV2.Limits",
        components: [
          {
            name: "maxCronTriggers",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "baselineMaxAge",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "minOrderAmount",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "minExecutionDust",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "protocolFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxPoolImpactBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "numSlots",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxActiveGlobal",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxActivePerPool",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxActivePerSlot",
            type: "uint8",
            internalType: "uint8"
          },
          {
            name: "windowBlocks",
            type: "uint8",
            internalType: "uint8"
          },
          {
            name: "cooldownSeconds",
            type: "uint8",
            internalType: "uint8"
          }
        ]
      }
    ],
    stateMutability: "pure"
  },
  {
    type: "function",
    name: "getRecallProgress",
    inputs: [
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "recallRequested",
        type: "bool",
        internalType: "bool"
      },
      {
        name: "strategiesWithShares",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getStrategyParams",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "",
        type: "tuple",
        internalType: "struct StrategyParams",
        components: [
          {
            name: "rules",
            type: "tuple",
            internalType: "struct StrategyConfig",
            components: [
              {
                name: "amountPerExecution",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxTotalSpend",
                type: "uint128",
                internalType: "uint128"
              },
              {
                name: "maxExecutions",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minInterval",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "minReserve0Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "minReserve1Floor",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxReserveDropBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "slippageBps",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxReferenceAge",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "maxConsecutiveFailures",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "maxWhaleSellAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "maxWhaleBuyAmount",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "pauseOnWhaleBuy",
                type: "bool",
                internalType: "bool"
              },
              {
                name: "maxMonitoredEvents",
                type: "uint32",
                internalType: "uint32"
              }
            ]
          },
          {
            name: "tokenIn",
            type: "address",
            internalType: "address"
          },
          {
            name: "tokenOut",
            type: "address",
            internalType: "address"
          },
          {
            name: "rollingWindowBlocks",
            type: "uint8",
            internalType: "uint8"
          },
          {
            name: "maxPoolImpactBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "effectiveFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "limitsVersion",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "pair",
            type: "address",
            internalType: "address"
          },
          {
            name: "adapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "yieldAdapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "hotBufferSlices",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "yieldPerformanceFeeBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxNetSellRaw",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxGasPriceWei",
            type: "uint96",
            internalType: "uint96"
          },
          {
            name: "maxCronTriggers",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "partnerId",
            type: "bytes32",
            internalType: "bytes32"
          },
          {
            name: "partnerShareBps",
            type: "uint16",
            internalType: "uint16"
          }
        ]
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getVaultHealthSnapshot",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "h",
        type: "tuple",
        internalType: "struct StrategyVaultV2.Health",
        components: [
          {
            name: "account",
            type: "tuple",
            internalType: "struct StrategyVaultV2.Account",
            components: [
              {
                name: "owner",
                type: "address",
                internalType: "address"
              },
              {
                name: "input",
                type: "address",
                internalType: "address"
              },
              {
                name: "output",
                type: "address",
                internalType: "address"
              },
              {
                name: "status",
                type: "uint8",
                internalType: "enum Status"
              },
              {
                name: "version",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "seq",
                type: "uint64",
                internalType: "uint64"
              },
              {
                name: "epoch",
                type: "uint64",
                internalType: "uint64"
              },
              {
                name: "cycle",
                type: "uint64",
                internalType: "uint64"
              },
              {
                name: "executions",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "triggers",
                type: "uint32",
                internalType: "uint32"
              },
              {
                name: "failures",
                type: "uint16",
                internalType: "uint16"
              },
              {
                name: "r0",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "r1",
                type: "uint112",
                internalType: "uint112"
              },
              {
                name: "startBlock",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "anchorTime",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "nextTime",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "pausedAt",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "bought",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "spent",
                type: "uint256",
                internalType: "uint256"
              }
            ]
          },
          {
            name: "hotBufferInRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "idleShares",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "idlePrincipalCostRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "estimatedIdleAssetsRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "estimateKnown",
            type: "bool",
            internalType: "bool"
          },
          {
            name: "yieldRecalled",
            type: "bool",
            internalType: "bool"
          },
          {
            name: "claimableInRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "claimableOutRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "callbackTank",
            type: "tuple",
            internalType: "struct Tank",
            components: [
              {
                name: "provider",
                type: "address",
                internalType: "address"
              },
              {
                name: "payer",
                type: "address",
                internalType: "address"
              },
              {
                name: "nativeBalance",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "reserves",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "debt",
                type: "uint256",
                internalType: "uint256"
              },
              {
                name: "known",
                type: "bool",
                internalType: "bool"
              }
            ]
          },
          {
            name: "chain",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "atBlock",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "atTime",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "nextId",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "owner",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "partnerAccruedFees",
    inputs: [
      {
        name: "",
        type: "bytes32",
        internalType: "bytes32"
      },
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "pauseStrategy",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "poolCount",
    inputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "recallIdleYield",
    inputs: [
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "registry",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "address",
        internalType: "contract PoolRiskRegistry"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "renounceOwnership",
    inputs: [],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "resumeStrategy",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "shareBps",
    inputs: [
      {
        name: "",
        type: "bytes32",
        internalType: "bytes32"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint16",
        internalType: "uint16"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "slotCount",
    inputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "smallThreshold",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "swapAtomic",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "net",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "minimum",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [
      {
        name: "out",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "syncControl",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "topUpStrategy",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      },
      {
        name: "amount",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "totalClaimableOut",
    inputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "totalEscrowedTokenIn",
    inputs: [
      {
        name: "token",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "totalPartnerFees",
    inputs: [
      {
        name: "",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "transferOwnership",
    inputs: [
      {
        name: "newOwner",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "withdrawFunds",
    inputs: [
      {
        name: "id",
        type: "uint256",
        internalType: "uint256"
      }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "yieldManager",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "address",
        internalType: "contract IdleYieldManager"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "yieldRecalled",
    inputs: [
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "bool",
        internalType: "bool"
      }
    ],
    stateMutability: "view"
  },
  {
    type: "event",
    name: "DcaExecuted",
    inputs: [
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      },
      {
        name: "partnerFee",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "DcaSkipped",
    inputs: [
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "FundsClaimed",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "owner",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "principalAndYield",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "output",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "OwnershipTransferred",
    inputs: [
      {
        name: "previousOwner",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "newOwner",
        type: "address",
        indexed: true,
        internalType: "address"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "RawYieldSharesClaimed",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "owner",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "shares",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "cost",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "RedemptionDeferred",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "adapter",
        type: "address",
        indexed: true,
        internalType: "address"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "StrategyControl",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "pair",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "control",
        type: "tuple",
        indexed: false,
        internalType: "struct Control",
        components: [
          {
            name: "version",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "seq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "status",
            type: "uint8",
            internalType: "enum Status"
          },
          {
            name: "baseline0",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "baseline1",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "yieldAdapter",
            type: "address",
            internalType: "address"
          },
          {
            name: "eventBudget",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "cronBudget",
            type: "uint32",
            internalType: "uint32"
          }
        ]
      },
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "StrategyCreated",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "owner",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "pair",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "policyHash",
        type: "bytes32",
        indexed: false,
        internalType: "bytes32"
      },
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "StrategyResumed",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "policyHash",
        type: "bytes32",
        indexed: false,
        internalType: "bytes32"
      },
      {
        name: "meta",
        type: "tuple",
        indexed: false,
        internalType: "struct AuditMeta",
        components: [
          {
            name: "strategyId",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "configVersion",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "controlSeq",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "riskEpoch",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "cycleId",
            type: "uint64",
            internalType: "uint64"
          },
          {
            name: "reasonCode",
            type: "uint8",
            internalType: "enum Reason"
          },
          {
            name: "grossRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "netRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "feeRaw",
            type: "uint256",
            internalType: "uint256"
          },
          {
            name: "assetOutRaw",
            type: "uint256",
            internalType: "uint256"
          }
        ]
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "ToppedUp",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "amount",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "YieldDeposited",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "adapter",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "principal",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "shares",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      }
    ],
    anonymous: false
  },
  {
    type: "event",
    name: "YieldRedeemed",
    inputs: [
      {
        name: "id",
        type: "uint256",
        indexed: true,
        internalType: "uint256"
      },
      {
        name: "adapter",
        type: "address",
        indexed: true,
        internalType: "address"
      },
      {
        name: "shares",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "cost",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "assets",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      },
      {
        name: "fee",
        type: "uint256",
        indexed: false,
        internalType: "uint256"
      }
    ],
    anonymous: false
  },
  {
    type: "error",
    name: "OwnableInvalidOwner",
    inputs: [
      {
        name: "owner",
        type: "address",
        internalType: "address"
      }
    ]
  },
  {
    type: "error",
    name: "OwnableUnauthorizedAccount",
    inputs: [
      {
        name: "account",
        type: "address",
        internalType: "address"
      }
    ]
  },
  {
    type: "error",
    name: "ReentrancyGuardReentrantCall",
    inputs: []
  },
  {
    type: "error",
    name: "SafeERC20FailedOperation",
    inputs: [
      {
        name: "token",
        type: "address",
        internalType: "address"
      }
    ]
  }
];

// ../frontend/src/lib/ruleSchema.ts
import { z } from "zod";
import {
  formatUnits,
  parseUnits,
  isAddressEqual,
  isAddress
} from "viem";
var contextSchema = z.object({
  pairAddress: z.string().refine((v) => isAddress(v) && isAddressEqual(v, pair)),
  observedBlock: z.string().max(34).regex(/^[1-9]\d*$/),
  reserve0: z.string().max(34).regex(/^[1-9]\d*$/),
  reserve1: z.string().max(34).regex(/^[1-9]\d*$/)
});
var amount = (precision, bits = 112, allowZero = false) => z.string().max(60).regex(new RegExp("^(0|[1-9]\\d*)(\\.\\d{1," + precision + "})?$")).refine((v) => {
  try {
    const n = parseUnits(v, precision);
    return (allowZero || n > 0n) && n < 1n << BigInt(bits);
  } catch {
    return false;
  }
});
var integer = (max, min = 1) => z.string().regex(/^\d+$/).refine((v) => Number(v) >= min && Number(v) <= max);
var formSchema = z.object({
  amountPerExecution: amount(6),
  maxTotalSpend: amount(6, 128),
  maxExecutions: integer(4294967295),
  minInterval: integer(4294967295, 0),
  minReserve0Floor: amount(6, 112, true),
  minReserve1Floor: amount(18, 112, true),
  maxReserveDropBps: integer(1e4),
  slippageBps: integer(1e3, 0),
  maxReferenceAge: integer(4294967295, 0),
  maxConsecutiveFailures: integer(65535),
  maxWhaleSellAmount: amount(18),
  maxWhaleBuyAmount: amount(6),
  pauseOnWhaleBuy: z.boolean(),
  maxMonitoredEvents: integer(4294967295)
}).refine((f) => {
  try {
    return parseUnits(f.maxTotalSpend, 6) >= parseUnits(f.amountPerExecution, 6);
  } catch {
    return false;
  }
}, "\u9884\u7B97\u4F4E\u4E8E\u5355\u7B14\u6295\u5165");
function parameters(f) {
  formSchema.parse(f);
  return {
    amountPerExecution: parseUnits(f.amountPerExecution, 6),
    maxTotalSpend: parseUnits(f.maxTotalSpend, 6),
    maxExecutions: Number(f.maxExecutions),
    minInterval: Number(f.minInterval),
    minReserve0Floor: parseUnits(f.minReserve0Floor, 6),
    minReserve1Floor: parseUnits(f.minReserve1Floor, 18),
    maxReserveDropBps: Number(f.maxReserveDropBps),
    slippageBps: Number(f.slippageBps),
    maxReferenceAge: Number(f.maxReferenceAge),
    maxConsecutiveFailures: Number(f.maxConsecutiveFailures),
    maxWhaleSellAmount: parseUnits(f.maxWhaleSellAmount, 18),
    maxWhaleBuyAmount: parseUnits(f.maxWhaleBuyAmount, 6),
    pauseOnWhaleBuy: f.pauseOnWhaleBuy,
    maxMonitoredEvents: Number(f.maxMonitoredEvents)
  };
}
var meta = { mode: z.enum(["llm", "fallback_preset"]), message: z.string() };
var resultSchema = z.discriminatedUnion("status", [
  z.object({
    ...meta,
    status: z.literal("compiled"),
    draft: formSchema,
    context: contextSchema,
    raw: z.record(z.string(), z.union([z.string(), z.boolean()]))
  }),
  z.object({
    ...meta,
    status: z.literal("needs_clarification"),
    alternatives: z.array(z.string())
  }),
  z.object({
    ...meta,
    status: z.literal("unsupported_intent"),
    alternatives: z.array(z.string())
  })
]);

// ../frontend/src/core/domain/policy.ts
var tuple = StrategyVaultV2_abi_default.find(
  (f) => f.type === "function" && f.name === "computePolicyHash"
).inputs[0];
function normalize(field, value) {
  if (field.type === "tuple" && "components" in field) {
    if (!value || typeof value !== "object")
      throw Error("Missing policy tuple");
    return Object.fromEntries(
      field.components.map((c) => [
        c.name,
        normalize(c, value[c.name])
      ])
    );
  }
  if (field.type === "address" && typeof value === "string" && isAddress2(value))
    return value;
  if (field.type === "bytes32" && typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value))
    return value;
  if (field.type === "bool" && typeof value === "boolean") return value;
  if (/^uint\d+$/.test(field.type) && (typeof value === "bigint" || typeof value === "number" && Number.isSafeInteger(value) || typeof value === "string") && /^\d+$/.test(String(value))) {
    const n = BigInt(value), bits = Number(field.type.slice(4));
    if (n < 1n << BigInt(bits)) return bits <= 48 ? Number(n) : n;
  }
  throw Error("Invalid " + field.name + " (" + field.type + ")");
}
function compileV1(form, maxCronTriggers) {
  const rules = parameters(form);
  if (BigInt(rules.maxExecutions) > maxCronTriggers)
    throw RangeError("maxExecutions exceeds maxCronTriggers");
  return rules;
}
function computePolicyHash(policy2, chainId, vault2) {
  return keccak2562(
    encodeAbiParameters2(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, tuple],
      [
        keccak2562(stringToHex("StrategyGuardian.V2.1")),
        BigInt(chainId),
        vault2,
        normalize(tuple, policy2)
      ]
    )
  );
}
function compileV2(input, depositRaw) {
  const p = normalize(tuple, input), r = p.rules;
  if (p.rollingWindowBlocks !== 40 || p.maxPoolImpactBps < 1 || p.maxPoolImpactBps > 100 || p.effectiveFeeBps !== 10 || p.limitsVersion !== 1 || depositRaw < 1000n || r.amountPerExecution < 1000n || r.maxTotalSpend < r.amountPerExecution || !r.maxExecutions || !r.maxReserveDropBps || r.maxReserveDropBps > 1e4 || r.slippageBps > 1e3 || !r.maxConsecutiveFailures || !r.maxReferenceAge || r.maxReferenceAge > 2592e3 || !r.maxMonitoredEvents || !p.maxCronTriggers || p.maxCronTriggers > 1e4 || p.yieldPerformanceFeeBps > 1500 || p.partnerShareBps > 1e4 || p.partnerId === zeroHash && p.partnerShareBps !== 0 || [p.tokenIn, p.tokenOut, p.adapter, p.pair].includes(zeroAddress2) || p.tokenIn.toLowerCase() === p.tokenOut.toLowerCase())
    throw RangeError("Policy outside V2.1 limits");
  return p;
}
function assertStructuredIntent(intent) {
  if (intent === void 0) return;
  if (!/^(?:ACCUMULATE|DISTRIBUTE|DCA|定投|定期买入|scheduled purchase|liquidity-aware DCA|池深守护定投)$/iu.test(
    intent.trim()
  ))
    throw Error(
      "UNSUPPORTED_INTENT: use a structured DCA policy; off-chain triggers and automatic selling are unsupported"
    );
}
function directionalPolicy(policy2, direction, route) {
  const eq = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (!eq(
    route.riskAsset,
    direction === "ACCUMULATE" ? policy2.tokenOut : policy2.tokenIn
  ))
    throw Error("PAIR_DIRECTION_MISMATCH: check the designated risk asset");
  if (!eq(route.pair, policy2.pair) || !eq(route.token0, policy2.tokenIn) || !eq(route.token1, policy2.tokenOut))
    throw Error(
      "PAIR_DIRECTION_MISMATCH: choose a pool whose token0 is the funding asset"
    );
  if (direction === "DISTRIBUTE" && (!route.yieldAsset || !eq(route.yieldAsset, policy2.tokenIn)))
    return {
      ...policy2,
      yieldAdapter: zeroAddress2,
      hotBufferSlices: 0,
      yieldPerformanceFeeBps: 0
    };
  return policy2;
}

// ../frontend/src/core/domain/economics.ts
var BPS = 10000n;
var ceil = (n, d) => (n + d - 1n) / d;
function natural(...v) {
  if (v.some((n) => n < 0n)) throw RangeError("Negative cost");
}
function executionEconomics(x) {
  natural(...Object.values(x));
  if (!x.grossRaw || !x.estimatedFills || !x.replenishEvery || !x.tokenRawPerNative || x.feeBps > BPS || x.partnerShareBps > BPS || x.maxExecCostBps > BPS)
    throw RangeError("Invalid economic assumptions");
  const reactiveRaw = ceil(x.monitoringAndCallbackRaw, x.estimatedFills);
  const gasRaw = ceil(
    (x.gasUnits * x.replenishEvery + x.replenishGasUnits) * x.gasPriceWei * x.tokenRawPerNative,
    10n ** 18n * x.replenishEvery
  );
  const feeRaw = x.grossRaw * x.feeBps / BPS, partnerRaw = feeRaw * x.partnerShareBps / BPS;
  const totalRaw = reactiveRaw + gasRaw + feeRaw + x.dexImpactRaw;
  return {
    dataSource: "ESTIMATED",
    reactiveRaw,
    gasRaw,
    protocolRaw: feeRaw - partnerRaw,
    partnerRaw,
    dexImpactRaw: x.dexImpactRaw,
    totalRaw,
    costBps: ceil(totalRaw * BPS, x.grossRaw),
    gasAllowed: x.gasPriceWei <= x.maxGasPriceWei,
    costAllowed: totalRaw * BPS <= x.grossRaw * x.maxExecCostBps
  };
}
var UNIT = 10n ** 27n;
var YEAR = 31536000n;
function power(base, n, cap) {
  let value = UNIT;
  while (n) {
    if (n & 1n) value = value * base / UNIT;
    if (cap && value > cap) return cap + 1n;
    n >>= 1n;
    if (n) {
      base = base * base / UNIT;
      if (cap && base > cap) base = cap + 1n;
    }
  }
  return value;
}
function yieldBreakEven(x) {
  const { periods: n, hotBufferSlices: k } = x;
  if (!Number.isSafeInteger(n) || n < 1 || n > 1e4 || !Number.isSafeInteger(k) || k < 0 || !x.orderRaw)
    throw RangeError("Invalid schedule");
  natural(
    x.orderRaw,
    x.apyBps,
    x.intervalSeconds,
    x.performanceFeeBps,
    x.depositGasRaw,
    x.redeemGasRaw
  );
  if (x.apyBps > 100000n || x.performanceFeeBps > BPS || BigInt(n - 1) * x.intervalSeconds > 100n * YEAR)
    throw RangeError("Forecast horizon or rate outside model");
  const target = UNIT + UNIT * x.apyBps / BPS;
  let lo = UNIT, hi = target + 1n;
  while (hi - lo > 1n) {
    const mid = (hi + lo) / 2n;
    if (power(mid, YEAR, target) <= target) lo = mid;
    else hi = mid;
  }
  let gainRaw = 0n, feeRaw = 0n, redemptions = 0n;
  for (let start = k; k > 0 && start < n; start += k) {
    const principal = BigInt(Math.min(k, n - start)) * x.orderRaw;
    const gain = principal * (power(lo, BigInt(start - 1) * x.intervalSeconds) - UNIT) / UNIT;
    gainRaw += gain;
    feeRaw += gain * x.performanceFeeBps / BPS;
    redemptions++;
  }
  const gasRaw = redemptions ? x.depositGasRaw + redemptions * x.redeemGasRaw : 0n;
  const netRaw = gainRaw - feeRaw - gasRaw;
  return {
    dataSource: "ESTIMATED",
    gainRaw,
    feeRaw,
    gasRaw,
    netRaw,
    redemptions,
    yieldToGasBps: gasRaw ? (gainRaw - feeRaw) * BPS / gasRaw : null,
    recommendation: netRaw > 0n ? "OPT_IN" : "PURE_ESCROW",
    suggestedYieldAdapter: netRaw > 0n ? void 0 : "0x0000000000000000000000000000000000000000"
  };
}
function evaluateFuelRunway(tank, perCycle) {
  const { known, nativeBalance, reserves, debt } = tank;
  if ([nativeBalance, reserves, debt, perCycle].some((x) => x !== null && x < 0n))
    throw Error("Negative fuel input");
  if (known && debt !== null && debt > 0n)
    return { health: "DEBT_STARVED", cycles: 0n };
  if (!known || debt === null || nativeBalance === null || reserves === null || !perCycle)
    return { health: "UNKNOWN", cycles: null };
  const cycles = (nativeBalance + reserves) / perCycle;
  return { health: cycles < 3n ? "LOW_RUNWAY" : "HEALTHY", cycles };
}

// ../frontend/src/core/adapters/unsignedCalls.ts
import {
  encodeFunctionData,
  erc20Abi,
  parseAbi,
  isAddress as isAddress3,
  zeroAddress as zeroAddress3
} from "viem";

// ../frontend/src/lib/abis/StrategyVault.ts
var StrategyVault_default = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "proxy",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "guardian",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "pool",
        "type": "address",
        "internalType": "contract TestAMMPair"
      },
      {
        "name": "chain",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "triggerLimit",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "receive",
    "stateMutability": "payable"
  },
  {
    "type": "function",
    "name": "MAX_PROTOCOL_FEE_BPS",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "_CALLBACK_SENDER",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "_SERVICE_PROVIDER",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IPayable"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "_executeSwapInternal",
    "inputs": [
      {
        "name": "net",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "minimum",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "deadline",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "accruedProtocolFees",
    "inputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "cancelStrategy",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "controlSeq",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "createAndActivateStrategy",
    "inputs": [
      {
        "name": "c",
        "type": "tuple",
        "internalType": "struct StrategyConfig",
        "components": [
          {
            "name": "amountPerExecution",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxTotalSpend",
            "type": "uint128",
            "internalType": "uint128"
          },
          {
            "name": "maxExecutions",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minInterval",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minReserve0Floor",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "minReserve1Floor",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxReserveDropBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "slippageBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "maxReferenceAge",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "maxConsecutiveFailures",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "maxWhaleSellAmount",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxWhaleBuyAmount",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "pauseOnWhaleBuy",
            "type": "bool",
            "internalType": "bool"
          },
          {
            "name": "maxMonitoredEvents",
            "type": "uint32",
            "internalType": "uint32"
          }
        ]
      }
    ],
    "outputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "currentId",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "cycleExecuted",
    "inputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "feeAdmin",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "getStrategy",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "tuple",
        "internalType": "struct StrategyVault.Strategy",
        "components": [
          {
            "name": "owner",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "status",
            "type": "uint8",
            "internalType": "enum StrategyStatus"
          },
          {
            "name": "config",
            "type": "tuple",
            "internalType": "struct StrategyConfig",
            "components": [
              {
                "name": "amountPerExecution",
                "type": "uint112",
                "internalType": "uint112"
              },
              {
                "name": "maxTotalSpend",
                "type": "uint128",
                "internalType": "uint128"
              },
              {
                "name": "maxExecutions",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "minInterval",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "minReserve0Floor",
                "type": "uint112",
                "internalType": "uint112"
              },
              {
                "name": "minReserve1Floor",
                "type": "uint112",
                "internalType": "uint112"
              },
              {
                "name": "maxReserveDropBps",
                "type": "uint16",
                "internalType": "uint16"
              },
              {
                "name": "slippageBps",
                "type": "uint16",
                "internalType": "uint16"
              },
              {
                "name": "maxReferenceAge",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "maxConsecutiveFailures",
                "type": "uint16",
                "internalType": "uint16"
              },
              {
                "name": "maxWhaleSellAmount",
                "type": "uint112",
                "internalType": "uint112"
              },
              {
                "name": "maxWhaleBuyAmount",
                "type": "uint112",
                "internalType": "uint112"
              },
              {
                "name": "pauseOnWhaleBuy",
                "type": "bool",
                "internalType": "bool"
              },
              {
                "name": "maxMonitoredEvents",
                "type": "uint32",
                "internalType": "uint32"
              }
            ]
          },
          {
            "name": "configVersion",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "baselineReserve0",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "baselineReserve1",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "baselineTimestamp",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "remainingTokenIn",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "claimableTokenOut",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "totalSpent",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "successfulExecutions",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "executionAttempts",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "consecutiveFailures",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "nextExecutionAt",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "maxCronTriggers",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "onCronTick",
    "inputs": [
      {
        "name": "reactive_",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "version",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "cycle",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "deadline",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "chain",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "txHash",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "index",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "onRiskAlert",
    "inputs": [
      {
        "name": "reactive_",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "version",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "pool",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "reason",
        "type": "uint8",
        "internalType": "enum RiskType"
      },
      {
        "name": "observed",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "threshold",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "chain",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "txHash",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "index",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "owner",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pair",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract TestAMMPair"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pauseStrategy",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "pay",
    "inputs": [
      {
        "name": "amount_",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "processedCallbacks",
    "inputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "protocolFeeBps",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "reactiveChain",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "renounceOwnership",
    "inputs": [],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "resumeStrategy",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "setFeeAdmin",
    "inputs": [
      {
        "name": "admin",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "tokenIn",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IERC20"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "tokenOut",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IERC20"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "transferOwnership",
    "inputs": [
      {
        "name": "newOwner",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "withdrawFunds",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "withdrawProtocolFees",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "event",
    "name": "CallbackIgnored",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "callbackId",
        "type": "bytes32",
        "indexed": false,
        "internalType": "bytes32"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "FeeAdminChanged",
    "inputs": [
      {
        "name": "admin",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "FundsWithdrawn",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "input",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "output",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "OwnershipTransferred",
    "inputs": [
      {
        "name": "previousOwner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "newOwner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "RiskAlert",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "reason",
        "type": "uint8",
        "indexed": false,
        "internalType": "enum RiskType"
      },
      {
        "name": "observed",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "threshold",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "StrategyControl",
    "inputs": [
      {
        "name": "strategyId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "action",
        "type": "uint8",
        "indexed": false,
        "internalType": "uint8"
      },
      {
        "name": "configVersion",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "controlSeq",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "pair",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "baselineReserve0",
        "type": "uint112",
        "indexed": false,
        "internalType": "uint112"
      },
      {
        "name": "baselineReserve1",
        "type": "uint112",
        "indexed": false,
        "internalType": "uint112"
      },
      {
        "name": "timestamp",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "config",
        "type": "tuple",
        "indexed": false,
        "internalType": "struct StrategyConfig",
        "components": [
          {
            "name": "amountPerExecution",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxTotalSpend",
            "type": "uint128",
            "internalType": "uint128"
          },
          {
            "name": "maxExecutions",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minInterval",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minReserve0Floor",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "minReserve1Floor",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxReserveDropBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "slippageBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "maxReferenceAge",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "maxConsecutiveFailures",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "maxWhaleSellAmount",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "maxWhaleBuyAmount",
            "type": "uint112",
            "internalType": "uint112"
          },
          {
            "name": "pauseOnWhaleBuy",
            "type": "bool",
            "internalType": "bool"
          },
          {
            "name": "maxMonitoredEvents",
            "type": "uint32",
            "internalType": "uint32"
          }
        ]
      },
      {
        "name": "riskRequestId",
        "type": "bytes32",
        "indexed": false,
        "internalType": "bytes32"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "StrategyExecuted",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "cycle",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "net",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "fee",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "output",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "StrategyExecutionFailed",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "cycle",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "reason",
        "type": "bytes",
        "indexed": false,
        "internalType": "bytes"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "StrategyPaused",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "status",
        "type": "uint8",
        "indexed": false,
        "internalType": "enum StrategyStatus"
      },
      {
        "name": "reason",
        "type": "uint8",
        "indexed": false,
        "internalType": "enum RiskType"
      }
    ],
    "anonymous": false
  },
  {
    "type": "error",
    "name": "CallbackNotAuthorized",
    "inputs": [
      {
        "name": "sender_",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "expectedSender_",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "InsufficientFunds",
    "inputs": [
      {
        "name": "required_",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "available_",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "NotAuthorized",
    "inputs": [
      {
        "name": "sender_",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "provider_",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "NothingToWithdraw",
    "inputs": []
  },
  {
    "type": "error",
    "name": "OwnableInvalidOwner",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "OwnableUnauthorizedAccount",
    "inputs": [
      {
        "name": "account",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ReentrancyGuardReentrantCall",
    "inputs": []
  },
  {
    "type": "error",
    "name": "SafeERC20FailedOperation",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "TransferFailed",
    "inputs": []
  }
];

// ../frontend/src/core/adapters/unsignedCalls.ts
function unsignedCall(version2, to, action, args, value = 0n) {
  const shared = [
    "approve",
    "pauseStrategy",
    "resumeStrategy",
    "cancelStrategy",
    "withdrawFunds"
  ];
  const allowed = version2 === "V1" ? [...shared, "createAndActivateStrategy"] : version2 === "V2.1" ? [...shared, "createStrategy", "topUpStrategy", "claimRawYieldShares"] : [];
  if (!allowed.includes(action))
    throw Error("Unsupported action for " + version2);
  if (!isAddress3(to) || to === zeroAddress3 || value < 0n || value !== 0n && action !== "createStrategy")
    throw Error("Invalid destination or value");
  const abi2 = action === "approve" ? erc20Abi : version2 === "V1" ? StrategyVault_default : StrategyVaultV2_abi_default;
  if (!abi2.some((f) => f.type === "function" && f.name === action))
    throw Error("Unsupported action for " + version2);
  return {
    chainId: networks_default.baseSepolia.chainId,
    to,
    value,
    data: encodeFunctionData({ abi: abi2, functionName: action, args }),
    description: version2 + " " + action
  };
}
function prepareFuelDeposit(version2, side, value, deployment) {
  const net = side === "base" ? networks_default.baseSepolia : networks_default.reactiveLasna;
  const to = side === "base" ? networks_default.baseSepolia.callbackProxy : networks_default.reactiveLasna.systemContract;
  const payer = version2 === "V1" ? side === "base" ? vault : guardian : side === "base" ? deployment?.registry : deployment?.guardian;
  if (!payer || !isAddress3(payer) || payer === zeroAddress3 || value <= 0n)
    throw Error("Missing payer deployment or positive deposit");
  return {
    chainId: net.chainId,
    to,
    value,
    data: encodeFunctionData({
      abi: parseAbi(["function depositTo(address payer) payable"]),
      functionName: "depositTo",
      args: [payer]
    }),
    description: version2 + " depositTo(" + payer + ")",
    warnings: [
      "Verify payer and re-read debt and reserves after confirmation."
    ]
  };
}

// ../frontend/src/core/domain/dualChainState.ts
function dualChainState(base, monitor2) {
  const baseState2 = base?.status ?? "UNKNOWN";
  const same = !!base && monitor2?.id.toLowerCase() === base.id.toLowerCase() && monitor2.version === base.version;
  const degraded = !!monitor2 && (monitor2.degraded || base?.debt != null && BigInt(base.debt) > 0n || monitor2.debt !== null && BigInt(monitor2.debt) > 0n || monitor2.nativeBalance === "0" && monitor2.credit === "0");
  const pausePending = same && base?.status === 1 && monitor2?.pending === true;
  const monitoring = !monitor2 ? "UNKNOWN" : degraded ? "MONITORING_DEGRADED" : !base ? "UNKNOWN" : pausePending ? "PAUSE_PENDING" : monitor2.seq === null ? "UNKNOWN" : BigInt(monitor2.seq) < BigInt(base.seq) ? base.status === 1 ? "SUBSCRIPTION_PENDING" : "CONTROL_PENDING" : base.status !== 1 ? !same ? "UNKNOWN" : monitor2.active ? "MONITORING_DEGRADED" : "INACTIVE" : !same || !monitor2.active || !monitor2.dynamicSubscriptions ? "MONITORING_DEGRADED" : base.debt === null || monitor2.nativeBalance === null || monitor2.debt === null || monitor2.credit === null ? "UNKNOWN" : "ACTIVE";
  return {
    baseState: baseState2,
    lasnaAvailable: !!monitor2,
    monitoring,
    pausePending,
    riskRequestId: pausePending ? monitor2?.riskRequestId : null
  };
}
function evaluateAutoReanchor(status, m) {
  if (Object.values(m).some((x) => x < 0n))
    throw Error("Negative market observation");
  const readyAt = m.pausedAt + 10n;
  const reason = status !== 3 ? "NOT_RISK_PAUSED" : m.nowTimestamp < readyAt ? "COOLDOWN" : m.reserve0 <= m.floor0 || m.reserve1 <= m.floor1 ? "SHALLOW_POOL" : m.netSell >= m.maxNetSell ? "SELL_PRESSURE" : "READY";
  return { autoReanchorReady: reason === "READY", readyAt, reason };
}

// ../frontend/src/core/domain/poolMath.ts
function amountOut(input, reserveIn, reserveOut) {
  if (input < 0n || reserveIn <= 0n || reserveOut <= 0n)
    throw RangeError("Invalid pool reserves or input");
  return input * 997n * reserveOut / (reserveIn * 1000n + input * 997n);
}
function scanPool(reserve0, reserve1, token1Decimals = 18, order0 = 10000000n) {
  if (reserve0 <= 0n || reserve1 <= 0n || !Number.isInteger(token1Decimals) || token1Decimals < 0 || token1Decimals > 255 || order0 < 0n)
    throw RangeError("Invalid pool");
  let lo = 0n, hi = reserve1;
  while (lo + 1n < hi) {
    const sell = (lo + hi) / 2n;
    const out = amountOut(sell, reserve1, reserve0);
    if ((reserve0 - out) * reserve1 * 100n <= 98n * reserve0 * (reserve1 + sell))
      hi = sell;
    else lo = sell;
  }
  return {
    postTradeSpot2pct: hi,
    averageFill2pct: (1000n * reserve1 + 49n * 997n - 1n) / (49n * 997n),
    deepForOrder: order0 * 1000n < reserve0,
    sensitiveForUnit: 10n ** BigInt(token1Decimals) >= hi
  };
}

// ../frontend/src/core/domain/ledger.ts
var logKey = (e) => [e.chainId, e.hash.toLowerCase(), e.index].join(":");
function byChain(events2) {
  const chains = /* @__PURE__ */ new Map(), seen = /* @__PURE__ */ new Set();
  let incomplete = 0;
  for (const e of events2) {
    if (!Number.isSafeInteger(e.chainId) || e.chainId <= 0 || !/^0x[0-9a-f]{64}$/i.test(e.hash) || !Number.isSafeInteger(e.index) || e.index < 0 || !/^\d+$/.test(String(e.block))) {
      incomplete++;
      continue;
    }
    const key = logKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    const bucket = chains.get(e.chainId) ?? [];
    bucket.push(e);
    chains.set(e.chainId, bucket);
  }
  for (const rows of chains.values())
    rows.sort(
      (a, b) => BigInt(a.block) < BigInt(b.block) ? -1 : BigInt(a.block) > BigInt(b.block) ? 1 : a.index - b.index
    );
  return { chains, incomplete };
}
var pathA = {
  proven: [
    "\u5F52\u6863\u8FFD\u8E2A\u663E\u793A\u64A4\u6C60\u65E5\u5FD7\u672A\u8F6C\u53D1\uFF1B\u540E\u7EED Cron \u5728 Base \u6C60\u6DF1\u68C0\u67E5\u5904\u88AB\u62E6\u622A\u3002",
    "The archived trace records no delivery of the drain log. A subsequent Cron hit the Base depth guard."
  ],
  traceFile: "drain-reactive-trace.json",
  sequencingVerdict: "SEQUENCED_NOT_CARRIED",
  inferred: [
    "\u540C\u671F\u670D\u52A1\u6B20\u8D39\u662F\u53EF\u80FD\u539F\u56E0\uFF0C\u56DE\u6267\u672A\u8BC1\u660E\u56E0\u679C\u3002",
    "Contemporaneous service debt is a possible explanation. The receipts do not establish causation."
  ]
};
function morningBrief(strategyId, observations, protectedRaw, path2) {
  return {
    schemaVersion: 1,
    strategyId,
    observations,
    protectedRaw: protectedRaw?.toString() ?? null,
    evidence: path2 === "A" ? pathA : null
  };
}

// ../frontend/src/core/domain/statement.ts
import { formatUnits as formatUnits2 } from "viem";
var exact = (raw2, d) => formatUnits2(raw2, d);
function num(raw2, d, min = 2, max = d) {
  const [whole, f = ""] = exact(raw2, d).split(".");
  return whole + "." + f.slice(0, max).padEnd(min, "0");
}
var usdText = (v) => num(v, 6) + " mUSDC";
var ethText = (v) => num(v, 18, 2, 18) + " mWETH";
var val = (a, k) => BigInt(String(a[k]));
function buildLedger(sell, {
  event: event2,
  receipt: receipt2,
  receipts: receipts2,
  run: run2,
  usd: usd2,
  weth: weth2,
  vault: vault2,
  baseChain: baseChain2,
  lasnaChain
}) {
  const baseHop = (file, index, role) => ({
    chain: "Base",
    hash: receipt2(file).hash,
    block: receipt2(file).block,
    index,
    file: file + ".json",
    role
  });
  const start = sell ? "sell-start" : "start", initial = event2(start, "StrategyControl"), id = String(initial.strategyId);
  const cfg = initial.config;
  const filtered = receipts2.filter((r) => r.file.startsWith("sell-") === sell);
  let cash = 0n, bought = 0n, spent = 0n, fills = 0, version2 = "1", seq = 0, status = 1, baseline = [
    val(initial, "baselineReserve0"),
    val(initial, "baselineReserve1")
  ], reserves = [...baseline];
  const rows = [], seen = /* @__PURE__ */ new Set();
  const firstIndex = (r) => r.events.reduce((min, e) => Math.min(min, e.index), Infinity);
  for (const r of [...filtered].sort((a, b) => a.block - b.block || firstIndex(a) - firstIndex(b))) {
    const control = r.events.find((e) => e.name === "StrategyControl"), pause = r.events.find((e) => e.name === "StrategyPaused");
    const alert = r.events.find((e) => e.name === "RiskAlert"), prevVersion = version2;
    const sync = r.events.find((e) => e.name === "Sync");
    if (sync)
      reserves = [val(sync.args, "reserve0"), val(sync.args, "reserve1")];
    for (const e of [...r.events].sort((a, b) => a.index - b.index)) {
      const key = logKey({ chainId: baseChain2, hash: r.hash, index: e.index });
      if (seen.has(key)) continue;
      seen.add(key);
      const a = e.args;
      if (String(a.id ?? a.strategyId) !== id) continue;
      const h = baseHop(r.file, e.index, ["\u91D1\u5E93\u786E\u8BA4", "Vault confirmation"]);
      const row = {
        id,
        version: version2,
        seq,
        cycle: "",
        block: r.block,
        index: e.index,
        time: r.timestamp,
        group: 0,
        tag: "",
        summary: ["", ""],
        reason: "",
        cash: 0n,
        fee: 0n,
        output: 0n,
        protected: 0n,
        idle: 0,
        hops: [h],
        raw: e
      };
      if (e.name === "StrategyControl") {
        version2 = String(a.configVersion);
        seq = Number(a.controlSeq);
        row.version = version2;
        row.seq = seq;
        const action = Number(a.action);
        status = [1, 2, 3, 4, 1, 5, 6][action];
        if (pause) continue;
        baseline = [val(a, "baselineReserve0"), val(a, "baselineReserve1")];
        row.tag = [
          "OPENED",
          "PAUSED",
          "PAUSED",
          "PAUSED",
          "RESUMED",
          "COMPLETED",
          "CANCELLED"
        ][action];
        row.group = action === 0 ? 0 : 2;
        if (action === 0) {
          cash = val(cfg, "maxTotalSpend");
          row.cash = cash;
        }
        const transition = prevVersion === version2 ? "v" + version2 : "v" + prevVersion + " \u2192 v" + version2;
        row.summary = action === 0 ? [
          "\u672C\u91D1\u5165\u8D26 " + usdText(cash),
          "Escrow funded with " + usdText(cash)
        ] : action === 4 ? [
          "\u4EBA\u5DE5\u6062\u590D\uFF0C\u91CD\u65B0\u951A\u5B9A\u6C60\u6DF1 \xB7 " + transition,
          "Owner resumed and reset the reserve baseline \xB7 " + transition
        ] : action === 5 ? [
          "\u8BA1\u5212\u6210\u4EA4\u5B8C\u6210 \xB7 " + transition,
          "Scheduled purchases completed \xB7 " + transition
        ] : [
          "\u7B56\u7565\u5DF2\u53D6\u6D88\uFF0C\u53EF\u539F\u8DEF\u9886\u53D6\u4F59\u989D \xB7 " + transition,
          "Cancelled \xB7 balance available for owner withdrawal \xB7 " + transition
        ];
      } else if (e.name === "StrategyExecuted") {
        const net = val(a, "net"), fee = val(a, "fee"), out = val(a, "output"), gross = net + fee;
        cash -= gross;
        bought += out;
        spent += gross;
        fills++;
        Object.assign(row, {
          tag: "EXECUTED",
          cash: -gross,
          output: out,
          fee,
          cycle: String(a.cycle)
        });
        row.summary = [
          `\u5B9A\u6295\u4EA4\u5272 \xB7 \u6295\u5165 ${usdText(gross)}\uFF0C\u542B\u8D39 ${usdText(fee)}\u3002\u4E70\u5165 ${ethText(out)}\uFF0C\u5269\u4F59 ${usdText(cash)}\u3002`,
          `Fill settled \xB7 ${usdText(gross)} spent including ${usdText(fee)} fee. Bought ${ethText(out)}. Remaining ${usdText(cash)}.`
        ];
      } else if (e.name === "StrategyPaused") {
        const l2 = !!alert, request = run2.calls.find(
          (c) => c.id === id && c.version === prevVersion && (l2 ? c.method === "onRiskAlert" : c.method === "onCronTick" && c.request.transactionHash === run2.traces[1].transactionHash)
        );
        row.group = 1;
        row.tag = l2 ? "L2 \xB7 CIRCUIT BREAKER" : "L3 \xB7 LOCAL FAILSAFE";
        row.reason = l2 ? "WHALE_SELL_B1" : "LIQUIDITY_DROP_A1";
        row.protected = cash;
        row.cycle = request?.cycle ?? "";
        row.seq = Number(control?.args.controlSeq);
        row.raw = { alert, pause, control, request };
        if (request) {
          row.hops = [
            {
              chain: l2 ? "Base" : "Lasna",
              hash: request.source.transactionHash,
              block: Number(request.source.blockNumber),
              index: Number(request.source.logIndex),
              role: l2 ? ["\u5916\u90E8\u5356\u51FA", "External sell"] : ["\u5468\u671F\u89E6\u53D1", "Cron trigger"],
              file: l2 ? "sell-swap-receipt.json" : "depth-guard-cron-trace.json"
            },
            {
              chain: "Lasna",
              hash: request.request.transactionHash,
              block: Number(request.request.blockNumber),
              index: Number(request.request.logIndex),
              role: l2 ? ["\u9000\u8BA2\u5E76\u8BF7\u6C42\u7194\u65AD", "Unsubscribe & request pause"] : ["\u8BF7\u6C42\u5B9A\u6295", "Request purchase"],
              file: l2 ? "sell-system-logs.json" : "depth-guard-cron-trace.json"
            },
            h
          ];
        }
        const change = baseline.map(
          (b, i) => Number((b - reserves[i]) * 10000n / b) / 100
        ), drop = Math.min(...change).toFixed(1);
        if (l2 && alert) {
          const sold = val(alert.args, "observed"), prior = reserves[1] - sold, share = (Number(sold * 10000n / prior) / 100).toFixed(2);
          row.summary = [
            `\u5356\u51FA ${ethText(sold)}\uFF0C\u5360\u5356\u51FA\u524D\u50A8\u5907 ${share}%\u3002Lasna \u9000\u8BA2\u4E09\u9879\u76D1\u542C\uFF0CBase \u9501\u4F4F\u5269\u4F59 ${usdText(cash)}\u3002`,
            `Sell of ${ethText(sold)} (${share}% of pre-sale reserves). Lasna removed three listeners. Base protected ${usdText(cash)}.`
          ];
        } else
          row.summary = [
            `\u6210\u4EA4\u524D\u53CC\u8FB9\u6C60\u6DF1\u8DCC\u5E45 ${drop}% \u8FBE\u5230 ${Number(cfg.maxReserveDropBps) / 100}% \u7EA2\u7EBF\u3002\u4FDD\u62A4 ${usdText(cash)}\uFF0C\u6263\u6B3E\u4E0E\u65B0\u589E\u8D39\u7528\u5747\u4E3A 0.00 mUSDC\u3002`,
            `Pre-fill depth fell ${drop}% against a ${Number(cfg.maxReserveDropBps) / 100}% limit. ${usdText(cash)} protected. Debit and fee both 0.00 mUSDC.`
          ];
      } else if (e.name === "FundsWithdrawn") {
        const principal = val(a, "input"), out = val(a, "output");
        cash -= principal;
        row.cash = -principal;
        row.output = -out;
        row.tag = "SETTLED";
        const initiating = receipt2(start).from.toLowerCase();
        const owner = initiating === r.from.toLowerCase() && [
          [usd2, principal],
          [weth2, out]
        ].every(
          ([token, value]) => value === 0n || r.events.some(
            (e2) => e2.name === "Transfer" && e2.emitter.toLowerCase() === String(token).toLowerCase() && String(e2.args.from).toLowerCase() === vault2.toLowerCase() && String(e2.args.to).toLowerCase() === initiating && val(e2.args, "value") === value
          )
        );
        row.summary = [
          `\u7ED3\u7B97\u9000\u56DE ${usdText(principal)} \u4E0E ${ethText(out)}\u3002${owner ? "\u53D1\u8D77\u94B1\u5305\u5DF2\u6838\u5BF9\u3002" : ""}`,
          `Settled ${usdText(principal)} and ${ethText(out)}. ${owner ? "Initiating wallet verified." : ""}`
        ];
      } else continue;
      if (e.name === "StrategyExecuted") {
        const req = run2.calls.find(
          (c) => c.id === id && c.version === version2 && c.cycle === row.cycle
        );
        if (req) {
          const f = row.cycle === run2.calls[0].cycle ? "first-cron-trace.json" : "resumed-cron-trace.json";
          row.hops.unshift(
            ...[req.source, req.request].map(
              (l, i) => ({
                chain: "Lasna",
                hash: l.transactionHash,
                block: Number(l.blockNumber),
                index: Number(l.logIndex),
                role: i ? ["\u8BF7\u6C42\u5B9A\u6295", "Purchase request"] : ["\u5468\u671F\u89E6\u53D1", "Cron trigger"],
                file: f
              })
            )
          );
        }
      }
      rows.push(row);
    }
  }
  const controls = filtered.flatMap(
    (r) => r.events.filter((e) => e.name === "StrategyControl").map((e) => ({ r, e }))
  );
  const batches = sell ? [run2.sellSystem[0], run2.sellSystem.at(-1)].map((l, i) => ({
    kind: i ? "Unsubscribe" : "Subscribe",
    tx: l.transactionHash,
    block: Number(l.blockNumber),
    count: 3
  })) : Object.values(
    run2.subscriptions.reduce((acc, l) => {
      const batch = acc[l.tx] ?? { ...l, count: 0 };
      batch.count++;
      acc[l.tx] = batch;
      return acc;
    }, {})
  ).filter((b) => b.count === 3).sort((a, b) => a.block - b.block);
  for (const [i, b] of batches.entries()) {
    const parent = controls[i];
    if (!parent) continue;
    const tag = b.kind === "Subscribe" ? "SUBSCRIBED" : "UNSUBSCRIBED";
    const hop = {
      chain: "Lasna",
      hash: b.tx,
      block: b.block,
      index: sell ? Number(
        run2.sellSystem.find((l) => l.transactionHash === b.tx)?.logIndex
      ) : -1,
      file: sell ? "sell-system-logs.json" : "completion-subscriptions.json",
      role: ["\u7CFB\u7EDF\u8BA2\u9605\u8D26", "System subscriptions"]
    };
    rows.push({
      id,
      version: String(parent.e.args.configVersion),
      cycle: "",
      seq: Number(parent.e.args.controlSeq),
      block: parent.r.block,
      index: parent.e.index,
      time: null,
      group: 3,
      tag,
      summary: [
        `Lasna ${tag === "SUBSCRIBED" ? "\u5F00\u542F" : "\u64A4\u9500"}\u4E09\u9879\u52A8\u6001\u76D1\u542C \xB7 #${b.block}`,
        `Three dynamic subscriptions ${tag === "SUBSCRIBED" ? "enabled" : "removed"} \xB7 Lasna #${b.block}`
      ],
      reason: "",
      cash: 0n,
      output: 0n,
      fee: 0n,
      protected: 0n,
      idle: 0,
      hops: [hop],
      raw: b
    });
  }
  if (!sell) {
    const w = run2.window, anchor = rows.find((r) => r.tag.startsWith("L3")), cycles = new Set(
      w.cron.map(
        (l) => logKey({
          chainId: lasnaChain,
          hash: l.transactionHash,
          index: Number(l.logIndex)
        })
      )
    ).size;
    rows.push({
      ...anchor,
      tag: "IDLE",
      group: 3,
      time: null,
      block: w.base[1],
      index: 0,
      idle: cycles,
      protected: 0n,
      reason: "",
      cycle: "",
      summary: [
        `\u6682\u505C\u7A97\u53E3\u8DE8\u8FC7 ${cycles} \u4E2A Cron100\uFF0C\u65B0\u589E\u8BF7\u6C42 ${w.systemGuardianEvents.length}\uFF0C\u6210\u4EA4 ${w.vaultEvents.length}\uFF0C\u8D39\u7528\u589E\u91CF ${usdText(BigInt(w.fees[1] - w.fees[0]))}\u3002`,
        `Pause window spanned ${cycles} Cron100. New requests: ${w.systemGuardianEvents.length}; fills: ${w.vaultEvents.length}; incremental fees: ${usdText(BigInt(w.fees[1] - w.fees[0]))}.`
      ],
      hops: w.cron.map((l) => ({
        chain: "Lasna",
        hash: l.transactionHash,
        block: Number(l.blockNumber),
        index: Number(l.logIndex),
        role: ["\u89C2\u5BDF\u7A97\u53E3", "Observation window"],
        file: "recovery-pause-window.json"
      })),
      raw: w
    });
  }
  rows.sort((a, b) => b.block - a.block || b.index - a.index || b.seq - a.seq);
  const observations = rows.flatMap(
    (row) => row.hops.map((h) => ({
      dataSource: "ARCHIVE_RUN003",
      chainId: h.chain === "Base" ? baseChain2 : lasnaChain,
      blockNumber: String(h.block),
      timestamp: h.chain === "Base" && row.block === h.block && row.time != null ? String(row.time) : null,
      available: true
    }))
  );
  return {
    dataSource: "ARCHIVE_RUN003",
    observations,
    id,
    sell,
    version: version2,
    status,
    cash,
    bought,
    spent,
    fills,
    baseline,
    reserves,
    cfg,
    rows,
    protected: rows.reduce((sum, r) => sum + (r.protected ?? 0n), 0n),
    idle: rows.reduce((sum, r) => sum + r.idle, 0),
    avg: bought ? num(spent * 10n ** 18n / bought, 6, 2, 2) : "\u2014"
  };
}
function windowStatement(id, records, window, baseChain2 = 84532) {
  const rows = [], seen = /* @__PURE__ */ new Set();
  let bought = 0n, spent = 0n, cash = null, protectedSum = null, version2 = "", seq = 0;
  const ordered = byChain(
    records.map((r) => ({ ...r, chainId: r.chainId ?? baseChain2 }))
  );
  const events2 = (ordered.chains.get(baseChain2) ?? []).filter(
    (r) => r.args.id === id || r.args.strategyId === id
  );
  for (const r of events2) {
    const key = logKey({ chainId: baseChain2, hash: r.hash, index: r.index });
    if (seen.has(key)) continue;
    seen.add(key);
    const a = r.args, control = events2.find(
      (e) => e.hash === r.hash && e.name === "StrategyControl"
    );
    const pause = events2.find(
      (e) => e.hash === r.hash && e.name === "StrategyPaused"
    );
    const risk = events2.find(
      (e) => e.hash === r.hash && e.name === "RiskAlert"
    );
    const row = {
      id,
      version: version2,
      seq,
      cycle: "",
      block: Number(r.block),
      index: r.index,
      time: r.time ?? null,
      group: 2,
      tag: r.name,
      summary: ["", ""],
      reason: "",
      cash: 0n,
      fee: 0n,
      output: 0n,
      protected: 0n,
      idle: 0,
      hops: [
        {
          chain: "Base",
          hash: r.hash,
          block: Number(r.block),
          index: r.index,
          role: ["\u91D1\u5E93\u4E8B\u4EF6", "Vault event"],
          file: ""
        }
      ],
      raw: r
    };
    if (r.name === "StrategyControl") {
      version2 = String(a.configVersion);
      seq = Number(a.controlSeq);
      row.version = version2;
      row.seq = seq;
      if (pause) continue;
      const action = Number(a.action);
      row.tag = [
        "OPENED",
        "PAUSED",
        "PAUSED",
        "PAUSED",
        "RESUMED",
        "COMPLETED",
        "CANCELLED"
      ][action];
      row.summary = [
        [
          "\u672C\u91D1\u5165\u8D26",
          "\u624B\u52A8\u6682\u505C",
          "\u98CE\u9669\u6682\u505C",
          "\u5F02\u5E38\u6682\u505C",
          "\u91CD\u951A\u6062\u590D",
          "\u6210\u4EA4\u5B8C\u6210",
          "\u5DF2\u53D6\u6D88"
        ][action] + " \xB7 v" + version2,
        row.tag + " \xB7 v" + version2
      ];
      if (action === 0) {
        cash = val(a.config, "maxTotalSpend");
        protectedSum = 0n;
        row.cash = cash;
        row.group = 0;
      }
    } else if (r.name === "StrategyExecuted") {
      row.tag = "EXECUTED";
      row.group = 0;
      row.cycle = String(a.cycle);
      row.output = val(a, "output");
      row.fee = val(a, "fee");
      row.cash = -val(a, "net") - row.fee;
      if (cash !== null) cash += row.cash;
      bought += row.output;
      spent -= row.cash;
      row.summary = [
        "\u5B9A\u6295\u6210\u4EA4 " + usdText(-row.cash) + " \u2192 " + ethText(row.output) + "\uFF0C\u534F\u8BAE\u8D39 " + usdText(row.fee),
        "Filled " + usdText(-row.cash) + " \u2192 " + ethText(row.output) + ", protocol fee " + usdText(row.fee)
      ];
    } else if (r.name === "FundsWithdrawn") {
      row.group = 0;
      row.tag = "SETTLED";
      row.cash = -val(a, "input");
      row.output = -val(a, "output");
      cash = 0n;
      row.summary = [
        "\u539F\u8DEF\u7ED3\u7B97 " + usdText(-row.cash) + " + " + ethText(-row.output),
        "Owner settlement \xB7 " + usdText(-row.cash) + " + " + ethText(-row.output)
      ];
    } else if (r.name === "StrategyPaused") {
      row.group = 1;
      row.reason = [
        "NONE",
        "RESERVE_FLOOR_A1",
        "LIQUIDITY_DROP_A1",
        "WHALE_SELL_B1",
        "WHALE_BUY_B2",
        "CRON_BUDGET_C2",
        "REFERENCE_EXPIRED",
        "LOCAL_DEPTH_GUARD",
        "EVENT_BUDGET_C2"
      ][Number(a.reason)] ?? "";
      row.tag = risk ? "L2 \xB7 CIRCUIT BREAKER" : Number(a.reason) === 2 || Number(a.reason) === 1 ? "L3 \xB7 LOCAL FAILSAFE" : "PAUSED";
      row.summary = [
        "\u7B56\u7565\u6682\u505C \xB7 " + row.reason,
        "Strategy paused \xB7 " + row.reason
      ];
      row.raw = { pause, risk, control };
      if (row.tag.startsWith("L") && cash === null) row.protected = null;
      if (row.tag.startsWith("L") && cash !== null) {
        row.protected = cash;
        if (protectedSum !== null) protectedSum += cash;
      }
    } else if (r.name === "RiskAlert" && pause) continue;
    else if (r.name === "CallbackIgnored" || r.name === "StrategyExecutionFailed") {
      row.group = 1;
      row.tag = a.stale ? "STALE" : r.name === "CallbackIgnored" ? "IGNORED" : "FAILED";
      row.summary = a.stale ? ["\u8FC7\u671F\u6307\u4EE4\u5DF2\u62E6\u622A", "Stale callback rejected"] : r.name === "CallbackIgnored" ? [
        "\u5DF2\u5FFD\u7565\u56DE\u8C03\uFF0C\u5177\u4F53\u539F\u56E0\u672A\u89C2\u6D4B",
        "Callback ignored; precise cause unobserved"
      ] : [
        "\u672C\u6B21\u4EA4\u6613\u5931\u8D25\uFF0C\u65E0\u65B0\u589E\u534F\u8BAE\u8D39",
        "Purchase failed with zero protocol fee"
      ];
    } else continue;
    rows.push(row);
  }
  return {
    live: true,
    dataSource: "ONCHAIN_LIVE",
    window,
    observations: events2.map((e) => ({
      dataSource: "ONCHAIN_LIVE",
      chainId: baseChain2,
      blockNumber: String(e.block),
      timestamp: e.time == null ? null : String(e.time),
      available: true
    })),
    id,
    rows: rows.reverse(),
    avg: bought ? num(spent * 10n ** 18n / bought, 6, 2, 2) : "\u2014",
    idle: null,
    protected: protectedSum
  };
}

// ../frontend/src/lib/run.json
var run_default = {
  receipts: [
    {
      file: "start",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795450394,
      hash: "0x88428140c7da37531f96a7aaa9e2b95f629c1b00a245a6fdec5ea9d973e20e0b",
      block: 62642626,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            value: "20000000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 0
        },
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 0,
            configVersion: "1",
            controlSeq: "1",
            baselineReserve0: "100000000000",
            baselineReserve1: "50000000000000000000",
            timestamp: "1795450394",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 1
        }
      ]
    },
    {
      file: "fill-0",
      from: "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0",
      timestamp: 1795450496,
      hash: "0x14d69db617cc0193da9aa19a1061aaa5b2f9a4413928a62f3246257bfa29d8db",
      block: 62643138,
      events: [
        {
          name: "Approval",
          args: {
            owner: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            spender: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 5
        },
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 6
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            value: "4979519038409918"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 7
        },
        {
          name: "Sync",
          args: {
            reserve0: "100009990000",
            reserve1: "49995020480961590082"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 8
        },
        {
          name: "Swap",
          args: {
            sender: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            amount0In: "9990000",
            amount1In: "0",
            amount0Out: "0",
            amount1Out: "4979519038409918"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 9
        },
        {
          name: "StrategyExecuted",
          args: {
            id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            cycle: "1",
            net: "9990000",
            fee: "10000",
            output: "4979519038409918"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 10
        }
      ]
    },
    {
      file: "drain-receipt",
      from: "0xb62e3307b4a020d5c10d329a8050cdfa9e3b6b4c",
      timestamp: 1795450523,
      hash: "0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425",
      block: 62643275,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            to: "0x0000000000000000000000000000000000000000",
            value: "559016994374947"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 14
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            value: "25002497499"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 15
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            value: "12498755120240391930"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 16
        },
        {
          name: "Sync",
          args: {
            reserve0: "75007492501",
            reserve1: "37496265360721198152"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 17
        }
      ]
    },
    {
      file: "recovery-pause-receipt",
      from: "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0",
      timestamp: 1795451672,
      hash: "0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc",
      block: 62649018,
      events: [
        {
          name: "StrategyPaused",
          args: {
            id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            status: 3,
            reason: 2
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 11
        },
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 2,
            configVersion: "2",
            controlSeq: "2",
            baselineReserve0: "100000000000",
            baselineReserve1: "50000000000000000000",
            timestamp: "1795451672",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 12
        }
      ]
    },
    {
      file: "resume",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795451851,
      hash: "0x6762754ff92903dc3279f9ebdf1329744550b9f67d7e6eb886bd2549dfd32275",
      block: 62649911,
      events: [
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 4,
            configVersion: "3",
            controlSeq: "3",
            baselineReserve0: "75007492501",
            baselineReserve1: "37496265360721198152",
            timestamp: "1795451851",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 12
        }
      ]
    },
    {
      file: "fill-1",
      from: "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0",
      timestamp: 1795451884,
      hash: "0x06fd6f9722283b9152cfd010d915354f432fcfcb75916c30268d7a86badd0478",
      block: 62650076,
      events: [
        {
          name: "Approval",
          args: {
            owner: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            spender: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 7
        },
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 8
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            value: "4978360571847128"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 9
        },
        {
          name: "Sync",
          args: {
            reserve0: "75017482501",
            reserve1: "37491287000149351024"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 10
        },
        {
          name: "Swap",
          args: {
            sender: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            amount0In: "9990000",
            amount1In: "0",
            amount0Out: "0",
            amount1Out: "4978360571847128"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 11
        },
        {
          name: "StrategyExecuted",
          args: {
            id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            cycle: "3",
            net: "9990000",
            fee: "10000",
            output: "4978360571847128"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 12
        },
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 5,
            configVersion: "3",
            controlSeq: "4",
            baselineReserve0: "75007492501",
            baselineReserve1: "37496265360721198152",
            timestamp: "1795451884",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 13
        }
      ]
    },
    {
      file: "withdraw",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795451915,
      hash: "0x148e63cad8fbd5c7a9033cd97b944d899272d413b8521819e0fbc4f263f8aa87",
      block: 62650232,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            value: "9957879610257046"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 0
        },
        {
          name: "FundsWithdrawn",
          args: {
            id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
            input: "0",
            output: "9957879610257046"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 1
        }
      ]
    },
    {
      file: "fees",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795451922,
      hash: "0xdd8bb3a00c60e257c629d544e253b36352851fe477f37a7cbb63a3b990e24888",
      block: 62650268,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            value: "20000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 34
        }
      ]
    },
    {
      file: "sell-start",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795452207,
      hash: "0x89455709cc96f39f6b784b1701d39f04901eee7f8bdd67eec9347e24629a49fe",
      block: 62651692,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            value: "20000000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 18
        },
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 0,
            configVersion: "1",
            controlSeq: "5",
            baselineReserve0: "75017482501",
            baselineReserve1: "37491287000149351024",
            timestamp: "1795452207",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 19
        }
      ]
    },
    {
      file: "sell-fill",
      from: "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0",
      timestamp: 1795452311,
      hash: "0xcf81974e4c72a5fa94090cc00db5f25f828cb51bb1f8b7ac13653750d12d9595",
      block: 62652213,
      events: [
        {
          name: "Approval",
          args: {
            owner: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            spender: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 5
        },
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "9990000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 6
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            value: "4977036810308566"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 7
        },
        {
          name: "Sync",
          args: {
            reserve0: "75027472501",
            reserve1: "37486309963339042458"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 8
        },
        {
          name: "Swap",
          args: {
            sender: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            amount0In: "9990000",
            amount1In: "0",
            amount0Out: "0",
            amount1Out: "4977036810308566"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 9
        },
        {
          name: "StrategyExecuted",
          args: {
            id: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            cycle: "4",
            net: "9990000",
            fee: "10000",
            output: "4977036810308566"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 10
        }
      ]
    },
    {
      file: "sell-swap-receipt",
      from: "0xb62e3307b4a020d5c10d329a8050cdfa9e3b6b4c",
      timestamp: 1795452438,
      hash: "0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923",
      block: 62652847,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            to: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            value: "1000000000000000000"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 4
        },
        {
          name: "Transfer",
          args: {
            from: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            to: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            value: "1943761858"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 5
        },
        {
          name: "Sync",
          args: {
            reserve0: "73083710643",
            reserve1: "38486309963339042458"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 6
        },
        {
          name: "Swap",
          args: {
            sender: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            to: "0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c",
            amount0In: "0",
            amount1In: "1000000000000000000",
            amount0Out: "1943761858",
            amount1Out: "0"
          },
          emitter: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
          index: 7
        }
      ]
    },
    {
      file: "sell-risk-receipt",
      from: "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0",
      timestamp: 1795452439,
      hash: "0x267ed6b9a7ef3e1cdbab0573edc1eb8aed803781fae8cac28fcd01105df4fa24",
      block: 62652851,
      events: [
        {
          name: "RiskAlert",
          args: {
            id: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            reason: 3,
            observed: "1000000000000000000",
            threshold: "1000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 20
        },
        {
          name: "StrategyPaused",
          args: {
            id: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            status: 3,
            reason: 3
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 21
        },
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 2,
            configVersion: "2",
            controlSeq: "6",
            baselineReserve0: "75017482501",
            baselineReserve1: "37491287000149351024",
            timestamp: "1795452439",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x73901189c945440c82ee343678eef62f5358c2bab801592ff014df97c05b9b12"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 22
        }
      ]
    },
    {
      file: "sell-cancel",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795452473,
      hash: "0x34290761b395a446966b981d77500767241c603414377e45d288cfda64aa4707",
      block: 62653023,
      events: [
        {
          name: "StrategyControl",
          args: {
            strategyId: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            pair: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
            action: 6,
            configVersion: "3",
            controlSeq: "7",
            baselineReserve0: "75017482501",
            baselineReserve1: "37491287000149351024",
            timestamp: "1795452473",
            config: {
              amountPerExecution: "10000000",
              maxTotalSpend: "20000000",
              maxExecutions: 2,
              minInterval: 120,
              minReserve0Floor: "50000000000",
              minReserve1Floor: "25000000000000000000",
              maxReserveDropBps: 2e3,
              slippageBps: 100,
              maxReferenceAge: 3600,
              maxConsecutiveFailures: 2,
              maxWhaleSellAmount: "1000000000000000000",
              maxWhaleBuyAmount: "1000000000",
              pauseOnWhaleBuy: false,
              maxMonitoredEvents: 20
            },
            riskRequestId: "0x0000000000000000000000000000000000000000000000000000000000000000"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 1
        }
      ]
    },
    {
      file: "sell-withdraw",
      from: "0x5bf39bd507e8a3c5f6514a4f660c5a7de6fcd330",
      timestamp: 1795452536,
      hash: "0x1ad1383bf5732c1d09a6f4b9c1cee73ada88ac03e35c7409f68273893dc67499",
      block: 62653340,
      events: [
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            value: "10000000"
          },
          emitter: "0x39817778c761021c5ffeac3bed8c5fecb43ce77f",
          index: 8
        },
        {
          name: "Transfer",
          args: {
            from: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
            to: "0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330",
            value: "4977036810308566"
          },
          emitter: "0x08aa546db7c206061f430426a5c08b0a99dd03dd",
          index: 9
        },
        {
          name: "FundsWithdrawn",
          args: {
            id: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
            input: "10000000",
            output: "4977036810308566"
          },
          emitter: "0xd9a4a9826384b8366c5599fecf2bada30b98bdbe",
          index: 10
        }
      ]
    }
  ],
  traces: [
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
      ],
      data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000006b0468d600000000000000000000000000000000000000000000000000000000005125778386ad533b053035473c0d55bf4e272b9830d23ffdcc1500f03b02276ed46fe6000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
      blockNumber: "0x8a5f0d",
      transactionHash: "0xd95085209c04309ecb1e31013d64eb32bf4533867777e165cb94235988a87d54",
      transactionIndex: "0x1",
      blockHash: "0x435a8d58d4ba0851b56640212406152aefe11a923d57b3c1feca6de2de18ffd5",
      blockTimestamp: "0x0",
      logIndex: "0x1",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
      ],
      data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000006b046d6e00000000000000000000000000000000000000000000000000000000005125773b666ac904d0bad7fc6ea406bbee781960e4d3c585c890833b2b313f36bb88c4000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
      blockNumber: "0x8a6359",
      transactionHash: "0x55f9567feae7e1b0172883260c866a035377dbea7a82e7684fad9f6604217615",
      transactionIndex: "0x1",
      blockHash: "0x2242afce3afda5581a9ca3811b83772331f1faede95b73939ec0a532e9a400eb",
      blockTimestamp: "0x0",
      logIndex: "0x1",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
      ],
      data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000006b046e420000000000000000000000000000000000000000000000000000000000512577c6efdd197a92b81cfa531d379d0f7a977cb9bd6ad9ad2f7c8f201bacbd4292f9000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
      blockNumber: "0x8a6421",
      transactionHash: "0xffec17687b05eec9e7ac6f439f01a0f018e2992fa9b2ea1f2d71a0271557469e",
      transactionIndex: "0x1",
      blockHash: "0x48d24762bb017f084e46abed4db35c51265315aedd53c10a2255aefbfecf5be9",
      blockTimestamp: "0x0",
      logIndex: "0x1",
      removed: false
    }
  ],
  calls: [
    {
      method: "onCronTick",
      id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
      version: "1",
      cycle: "1",
      source: {
        address: "0x0000000000000000000000000000000000ffffff",
        topics: [
          "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70",
          "0x00000000000000000000000000000000000000000000000000000000008a5f0c"
        ],
        data: "0x",
        blockNumber: "0x8a5f0c",
        transactionHash: "0x8386ad533b053035473c0d55bf4e272b9830d23ffdcc1500f03b02276ed46fe6",
        transactionIndex: "0x0",
        blockHash: "0x7273ec16edf6ca39ed964b12a3d6fb08238d837d32f88747df47f3c7149b8745",
        blockTimestamp: "0x0",
        logIndex: "0x2",
        removed: false
      },
      request: {
        address: "0x8888888888888888888888888888888888888888",
        topics: [
          "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
          "0x0000000000000000000000000000000000000000000000000000000000014a34",
          "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
          "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
        ],
        data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000006b0468d600000000000000000000000000000000000000000000000000000000005125778386ad533b053035473c0d55bf4e272b9830d23ffdcc1500f03b02276ed46fe6000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
        blockNumber: "0x8a5f0d",
        transactionHash: "0xd95085209c04309ecb1e31013d64eb32bf4533867777e165cb94235988a87d54",
        transactionIndex: "0x1",
        blockHash: "0x435a8d58d4ba0851b56640212406152aefe11a923d57b3c1feca6de2de18ffd5",
        blockTimestamp: "0x0",
        logIndex: "0x1",
        removed: false
      }
    },
    {
      method: "onCronTick",
      id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
      version: "1",
      cycle: "2",
      source: {
        address: "0x0000000000000000000000000000000000ffffff",
        topics: [
          "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70",
          "0x00000000000000000000000000000000000000000000000000000000008a6358"
        ],
        data: "0x",
        blockNumber: "0x8a6358",
        transactionHash: "0x3b666ac904d0bad7fc6ea406bbee781960e4d3c585c890833b2b313f36bb88c4",
        transactionIndex: "0x0",
        blockHash: "0xaaebf8fc9dd71da314462692c67d5deee1ec95d12a0db6ae532ae7b53662cc7c",
        blockTimestamp: "0x0",
        logIndex: "0x2",
        removed: false
      },
      request: {
        address: "0x8888888888888888888888888888888888888888",
        topics: [
          "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
          "0x0000000000000000000000000000000000000000000000000000000000014a34",
          "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
          "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
        ],
        data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000006b046d6e00000000000000000000000000000000000000000000000000000000005125773b666ac904d0bad7fc6ea406bbee781960e4d3c585c890833b2b313f36bb88c4000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
        blockNumber: "0x8a6359",
        transactionHash: "0x55f9567feae7e1b0172883260c866a035377dbea7a82e7684fad9f6604217615",
        transactionIndex: "0x1",
        blockHash: "0x2242afce3afda5581a9ca3811b83772331f1faede95b73939ec0a532e9a400eb",
        blockTimestamp: "0x0",
        logIndex: "0x1",
        removed: false
      }
    },
    {
      method: "onCronTick",
      id: "0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787",
      version: "3",
      cycle: "3",
      source: {
        address: "0x0000000000000000000000000000000000ffffff",
        topics: [
          "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70",
          "0x00000000000000000000000000000000000000000000000000000000008a6420"
        ],
        data: "0x",
        blockNumber: "0x8a6420",
        transactionHash: "0xc6efdd197a92b81cfa531d379d0f7a977cb9bd6ad9ad2f7c8f201bacbd4292f9",
        transactionIndex: "0x0",
        blockHash: "0xf715a08d859a12a4768dec8da284b6dbff7c624439366034dd2a7e951d995969",
        blockTimestamp: "0x0",
        logIndex: "0x2",
        removed: false
      },
      request: {
        address: "0x8888888888888888888888888888888888888888",
        topics: [
          "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
          "0x0000000000000000000000000000000000000000000000000000000000014a34",
          "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
          "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
        ],
        data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000001041c9c221f0000000000000000000000000000000000000000000000000000000000000000373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a778700000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000006b046e420000000000000000000000000000000000000000000000000000000000512577c6efdd197a92b81cfa531d379d0f7a977cb9bd6ad9ad2f7c8f201bacbd4292f9000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000",
        blockNumber: "0x8a6421",
        transactionHash: "0xffec17687b05eec9e7ac6f439f01a0f018e2992fa9b2ea1f2d71a0271557469e",
        transactionIndex: "0x1",
        blockHash: "0x48d24762bb017f084e46abed4db35c51265315aedd53c10a2255aefbfecf5be9",
        blockTimestamp: "0x0",
        logIndex: "0x1",
        removed: false
      }
    },
    {
      method: "onRiskAlert",
      id: "0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae",
      version: "1",
      cycle: null,
      source: {
        address: "0x86a484b2cf895e7e7ab9a0bbeb52551ac75d135e",
        topics: [
          "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822",
          "0x000000000000000000000000b62e3307b4a020d5c10d329a8050cdfa9e3b6b4c",
          "0x000000000000000000000000b62e3307b4a020d5c10d329a8050cdfa9e3b6b4c"
        ],
        data: "0x00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000000000073db73c20000000000000000000000000000000000000000000000000000000000000000",
        blockHash: "0xba26d9166508bcecf647e4e714bffc9a4b9b4da65e2a5a7009e6277c795bae05",
        blockNumber: "0x3bc01af",
        blockTimestamp: "0x6b046e16",
        transactionHash: "0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923",
        transactionIndex: "0x5",
        logIndex: "0x7",
        removed: false,
        blockTimestampMs: "0x1a2094e06b8"
      },
      request: {
        address: "0x8888888888888888888888888888888888888888",
        topics: [
          "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
          "0x0000000000000000000000000000000000000000000000000000000000014a34",
          "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
          "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
        ],
        data: "0x00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000022000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a12000000000000000000000000000000000000000000000000000000000000000800000000000000000000000000000000000000000000000000000000000000144b42e6d6f00000000000000000000000000000000000000000000000000000000000000001650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae000000000000000000000000000000000000000000000000000000000000000100000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e00000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000000000000014a347daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923000000000000000000000000000000000000000000000000000000000000000700000000000000000000000000000000000000000000000000000000",
        blockHash: "0xc4e870a7199bc7d877260cd3c2d0bb789a0886ca331b26fc3030892ca5225021",
        blockNumber: "0x8a6629",
        blockTimestamp: "0x0",
        transactionHash: "0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf",
        transactionIndex: "0x2",
        logIndex: "0x5",
        removed: false
      }
    }
  ],
  subscriptions: [
    {
      kind: "Unsubscribe",
      block: 9069602,
      tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
      filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
    },
    {
      kind: "Unsubscribe",
      block: 9069602,
      tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
      filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
    },
    {
      kind: "Unsubscribe",
      block: 9069602,
      tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
      filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
    },
    {
      kind: "Subscribe",
      block: 9069571,
      tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
      filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
    },
    {
      kind: "Subscribe",
      block: 9069571,
      tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
      filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
    },
    {
      kind: "Subscribe",
      block: 9069571,
      tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
      filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
    },
    {
      kind: "Unsubscribe",
      block: 9069402,
      tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
      filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
    },
    {
      kind: "Unsubscribe",
      block: 9069402,
      tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
      filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
    },
    {
      kind: "Unsubscribe",
      block: 9069402,
      tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
      filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
    },
    {
      kind: "Subscribe",
      block: 9068205,
      tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
      filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
    },
    {
      kind: "Subscribe",
      block: 9068205,
      tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
      filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
    },
    {
      kind: "Subscribe",
      block: 9068205,
      tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
      filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
    }
  ],
  window: {
    lasna: [
      9069449,
      9069504
    ],
    base: [
      62649280,
      62649565
    ],
    cron: [
      {
        address: "0x0000000000000000000000000000000000ffffff",
        topics: [
          "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70",
          "0x00000000000000000000000000000000000000000000000000000000008a63bc"
        ],
        data: "0x",
        blockNumber: "0x8a63bc",
        transactionHash: "0xdc4fea04353579d7b0a816591c939e5b716eef34e09e143fbc7df2d8e30d4386",
        transactionIndex: "0x0",
        blockHash: "0xf74cd5b241e69965daae39e47f7d9c1fb5ab0ef33c2a27930739510e0c3156e9",
        blockTimestamp: "0x0",
        logIndex: "0x2",
        removed: false
      }
    ],
    systemGuardianEvents: [],
    vaultEvents: [],
    fees: [
      1e4,
      1e4
    ]
  },
  sellSystem: [
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xe9b38458922e1af481b2244c7c2bb32e465e90c352946042d2a09472fad6c246",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"
      ],
      data: "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xe812b2dc79b6f24fc09cfed0406b18be8f79a1c72323b4091833e8af530e9f7d",
      blockNumber: "0x8a6551",
      blockTimestamp: "0x0",
      transactionHash: "0xce9bfe613e48887724f848267d60c306ec49553b78541e635d8e1004b5a05e59",
      transactionIndex: "0x1",
      logIndex: "0x1",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xe9b38458922e1af481b2244c7c2bb32e465e90c352946042d2a09472fad6c246",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"
      ],
      data: "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xe812b2dc79b6f24fc09cfed0406b18be8f79a1c72323b4091833e8af530e9f7d",
      blockNumber: "0x8a6551",
      blockTimestamp: "0x0",
      transactionHash: "0xce9bfe613e48887724f848267d60c306ec49553b78541e635d8e1004b5a05e59",
      transactionIndex: "0x1",
      logIndex: "0x2",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xe9b38458922e1af481b2244c7c2bb32e465e90c352946042d2a09472fad6c246",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000512577",
        "0x0000000000000000000000000000000000000000000000000000000000ffffff"
      ],
      data: "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xe812b2dc79b6f24fc09cfed0406b18be8f79a1c72323b4091833e8af530e9f7d",
      blockNumber: "0x8a6551",
      blockTimestamp: "0x0",
      transactionHash: "0xce9bfe613e48887724f848267d60c306ec49553b78541e635d8e1004b5a05e59",
      transactionIndex: "0x1",
      logIndex: "0x3",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"
      ],
      data: "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xc4e870a7199bc7d877260cd3c2d0bb789a0886ca331b26fc3030892ca5225021",
      blockNumber: "0x8a6629",
      blockTimestamp: "0x0",
      transactionHash: "0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf",
      transactionIndex: "0x2",
      logIndex: "0x2",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"
      ],
      data: "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xc4e870a7199bc7d877260cd3c2d0bb789a0886ca331b26fc3030892ca5225021",
      blockNumber: "0x8a6629",
      blockTimestamp: "0x0",
      transactionHash: "0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf",
      transactionIndex: "0x2",
      logIndex: "0x3",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x0000000000000000000000000000000000000000000000000000000000512577",
        "0x0000000000000000000000000000000000000000000000000000000000ffffff"
      ],
      data: "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad",
      blockHash: "0xc4e870a7199bc7d877260cd3c2d0bb789a0886ca331b26fc3030892ca5225021",
      blockNumber: "0x8a6629",
      blockTimestamp: "0x0",
      transactionHash: "0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf",
      transactionIndex: "0x2",
      logIndex: "0x4",
      removed: false
    },
    {
      address: "0x8888888888888888888888888888888888888888",
      topics: [
        "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd",
        "0x000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe"
      ],
      data: "0x00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000022000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d9a4a9826384b8366c5599fecf2bada30b98bdbe000000000000000000000000000000000000000000000000000000000007a12000000000000000000000000000000000000000000000000000000000000000800000000000000000000000000000000000000000000000000000000000000144b42e6d6f00000000000000000000000000000000000000000000000000000000000000001650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae000000000000000000000000000000000000000000000000000000000000000100000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e00000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000000000000014a347daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923000000000000000000000000000000000000000000000000000000000000000700000000000000000000000000000000000000000000000000000000",
      blockHash: "0xc4e870a7199bc7d877260cd3c2d0bb789a0886ca331b26fc3030892ca5225021",
      blockNumber: "0x8a6629",
      blockTimestamp: "0x0",
      transactionHash: "0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf",
      transactionIndex: "0x2",
      logIndex: "0x5",
      removed: false
    }
  ],
  after: "No files changed, compilation skipped\nScript ran successfully.\nGas used: 918660\n\n== Logs ==\n  controlled pool reserves 75017482501 37491287000149351024\n  chain/block 84532 62650274\n  provider 0x476F44b11F5C942c58f4c8E3d0300E5710743585\n  payer 0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe\n  balance/reserves 0 4994321261000000\n  debt 0\n  chain/block 5318007 9069642\n  provider 0x8888888888888888888888888888888888888888\n  payer 0x08aA546Db7C206061f430426a5c08B0a99dD03Dd\n  balance/reserves 5790300000000000 43800600000000000\n  debt 0\n",
  final: "=== Run 003 Final Settlement & Zero-Debt Verification ===\nsell-cancel.json status: 0x1\nsell-withdraw.json status: 0x1\n\n[Base Sepolia (84532)]\nObserved Block: 62654057\nCallback Proxy: 0x476F44b11F5C942c58f4c8E3d0300E5710743585\nStrategyVault:  0xd9a4a9826384b8366c5599fecf2bada30b98bdbe\nProxy.debt(Vault):     0\nProxy.reserves(Vault): 4989754153400000 [4.989e15]\n\n[Reactive Lasna (5318007)]\nObserved Block: 9070353\nSystem Contract: 0x8888888888888888888888888888888888888888\nGuardian:        0x08aa546db7c206061f430426a5c08b0a99dd03dd\nSystem.debt(Guardian):     9890900000000000 [9.89e15]\nSystem.reserves(Guardian): 0\n"
};

// ../frontend/src/lib/archive.ts
var receipts = run_default.receipts;
var receipt = (f) => receipts.find((r) => r.file === f);
var events = (f) => receipt(f).events.map((e) => ({
  ...e,
  hash: receipt(f).hash,
  block: receipt(f).block
}));
var event = (f, name) => events(f).find((e) => e.name === name).args;
var run = run_default;

// ../frontend/src/core/adapters/run003Reader.ts
function readRun003() {
  return {
    dataSource: "ARCHIVE_RUN003",
    window: run.window,
    ...byChain(
      receipts.flatMap(
        (r) => r.events.map((e) => ({
          ...e,
          time: r.timestamp,
          block: r.block,
          hash: r.hash,
          chainId: networks_default.baseSepolia.chainId
        }))
      )
    )
  };
}
var archiveInput = {
  receipts,
  run,
  event,
  receipt,
  usd,
  weth,
  vault,
  baseChain: networks_default.baseSepolia.chainId,
  lasnaChain: networks_default.reactiveLasna.chainId
};

// ../frontend/src/core/adapters/v2.ts
import {
  decodeEventLog
} from "viem";

// ../frontend/src/core/workflows/index.ts
function settleAndReport(input) {
  const statement = "archivePath" in input ? buildLedger(input.archivePath === "B", archiveInput) : "records" in input ? windowStatement(input.id, input.records, {
    fromBlock: input.fromBlock,
    toBlock: input.toBlock
  }) : input;
  const book = statement;
  return {
    statement: book,
    brief: {
      ...morningBrief(
        book.id,
        book.observations,
        book.protected,
        book.live ? null : book.sell ? "B" : "A"
      ),
      dataSource: book.dataSource,
      fills: book.rows.filter((r) => r.tag === "EXECUTED").length,
      protocolFeesRaw: book.rows.reduce((total, r) => total + r.fee, 0n).toString(),
      observedIdleCycles: book.idle,
      averageEntry: book.avg
    }
  };
}
function observeStrategy(base, lasna) {
  return dualChainState(base, lasna);
}
function compilePolicyAndPrepare(draft, vault2) {
  if (draft.version === "V1") {
    const rules = compileV1(draft.form, draft.maxCronTriggers);
    const transaction = unsignedCall("V1", vault2, "createAndActivateStrategy", [
      rules
    ]);
    return { rules, hash: keccak2563(transaction.data), transaction };
  }
  const policy2 = compileV2(draft.policy, draft.depositRaw);
  const cost2 = draft.cost && executionEconomics({
    ...draft.cost,
    grossRaw: policy2.rules.amountPerExecution,
    maxGasPriceWei: policy2.maxGasPriceWei,
    feeBps: BigInt(policy2.effectiveFeeBps),
    partnerShareBps: BigInt(policy2.partnerShareBps)
  });
  const forecast2 = draft.yield && yieldBreakEven({
    ...draft.yield,
    hotBufferSlices: policy2.hotBufferSlices,
    orderRaw: policy2.rules.amountPerExecution,
    performanceFeeBps: BigInt(policy2.yieldPerformanceFeeBps)
  });
  const hash = computePolicyHash(policy2, draft.chainId ?? networks_default.baseSepolia.chainId, vault2);
  return {
    policy: policy2,
    hash,
    watchedSources: normalizeWatchedSources(draft.watchedSources ?? []),
    crossChainBundleHash: computeCrossChainBundleHash(hash, draft.watchedSources ?? []),
    cost: cost2,
    forecast: forecast2,
    transaction: cost2 && (!cost2.gasAllowed || !cost2.costAllowed) ? null : unsignedCall(
      "V2.1",
      vault2,
      "createStrategy",
      [policy2, draft.depositRaw],
      draft.activationFeeWei
    )
  };
}
function canClaim(s, owner) {
  return !!s && !!owner && s.owner.toLowerCase() === owner.toLowerCase() && [5, 6].includes(s.status) && (BigInt(s.remainingTokenIn) > 0n || BigInt(s.claimableTokenOut) > 0n);
}
function reanchorProposal(id, vault2, status, market) {
  const evaluation = evaluateAutoReanchor(status, market);
  return {
    ...evaluation,
    proposal: evaluation.autoReanchorReady ? unsignedCall("V2.1", vault2, "resumeStrategy", [id]) : null
  };
}
function fuelRunways(tanks, rates) {
  const read = (side) => {
    const tank = tanks[side];
    const raw2 = (v) => v == null ? null : BigInt(v);
    return evaluateFuelRunway(
      {
        known: tank.known,
        nativeBalance: raw2(tank.nativeBalance),
        reserves: raw2(tank.reserves),
        debt: raw2(tank.debt)
      },
      rates?.[side] ?? null
    );
  };
  const base = read("base"), lasna = read("lasna");
  const cycles = base.cycles === 0n || lasna.cycles === 0n ? 0n : base.cycles === null || lasna.cycles === null ? null : base.cycles < lasna.cycles ? base.cycles : lasna.cycles;
  return { dataSource: "ESTIMATED", base, lasna, cycles };
}

// ../frontend/src/core/adapters/rpc.ts
import { createPublicClient, http, parseAbi as parseAbi2 } from "viem";
var creditAbi = parseAbi2([
  "function debt(address) view returns (uint256)",
  "function reserves(address) view returns (uint256)"
]);
var client = (rpc) => createPublicClient({
  transport: http(rpc, { timeout: 6500, retryCount: 0 })
});

// ../frontend/src/core/adapters/baseReader.ts
import { isAddress as isAddress4, zeroHash as zeroHash2 } from "viem";

// ../frontend/src/lib/abis/TestAMMPair.ts
var TestAMMPair_default = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "first",
        "type": "address",
        "internalType": "contract IERC20"
      },
      {
        "name": "second",
        "type": "address",
        "internalType": "contract IERC20"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "addLiquidity",
    "inputs": [
      {
        "name": "a",
        "type": "uint112",
        "internalType": "uint112"
      },
      {
        "name": "b",
        "type": "uint112",
        "internalType": "uint112"
      }
    ],
    "outputs": [
      {
        "name": "shares",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "allowance",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "approve",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "balanceOf",
    "inputs": [
      {
        "name": "account",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "decimals",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint8",
        "internalType": "uint8"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "getReserves",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint112",
        "internalType": "uint112"
      },
      {
        "name": "",
        "type": "uint112",
        "internalType": "uint112"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "name",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "removeLiquidity",
    "inputs": [
      {
        "name": "shares",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "swapExactTokensForTokens",
    "inputs": [
      {
        "name": "input",
        "type": "address",
        "internalType": "contract IERC20"
      },
      {
        "name": "amount",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "minimum",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "recipient",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "deadline",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "output",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "symbol",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "token0",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IERC20"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "token1",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IERC20"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "totalSupply",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "transfer",
    "inputs": [
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "transferFrom",
    "inputs": [
      {
        "name": "from",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "event",
    "name": "Approval",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "spender",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "Swap",
    "inputs": [
      {
        "name": "sender",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "amount0In",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "amount1In",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "amount0Out",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "amount1Out",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "to",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "Sync",
    "inputs": [
      {
        "name": "reserve0",
        "type": "uint112",
        "indexed": false,
        "internalType": "uint112"
      },
      {
        "name": "reserve1",
        "type": "uint112",
        "indexed": false,
        "internalType": "uint112"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "Transfer",
    "inputs": [
      {
        "name": "from",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "to",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "error",
    "name": "ERC20InsufficientAllowance",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "allowance",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "needed",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InsufficientBalance",
    "inputs": [
      {
        "name": "sender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "balance",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "needed",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidApprover",
    "inputs": [
      {
        "name": "approver",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidReceiver",
    "inputs": [
      {
        "name": "receiver",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidSender",
    "inputs": [
      {
        "name": "sender",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidSpender",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ReentrancyGuardReentrantCall",
    "inputs": []
  },
  {
    "type": "error",
    "name": "SafeCastOverflowedUintDowncast",
    "inputs": [
      {
        "name": "bits",
        "type": "uint8",
        "internalType": "uint8"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "SafeERC20FailedOperation",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      }
    ]
  }
];

// ../frontend/src/lib/abis/MockERC20.ts
var MockERC20_default = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "name_",
        "type": "string",
        "internalType": "string"
      },
      {
        "name": "symbol_",
        "type": "string",
        "internalType": "string"
      },
      {
        "name": "precision_",
        "type": "uint8",
        "internalType": "uint8"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "allowance",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "approve",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "balanceOf",
    "inputs": [
      {
        "name": "account",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "decimals",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint8",
        "internalType": "uint8"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "mint",
    "inputs": [
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "name",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "symbol",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "totalSupply",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "transfer",
    "inputs": [
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "transferFrom",
    "inputs": [
      {
        "name": "from",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "to",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "event",
    "name": "Approval",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "spender",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "Transfer",
    "inputs": [
      {
        "name": "from",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "to",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "value",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "error",
    "name": "ERC20InsufficientAllowance",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "allowance",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "needed",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InsufficientBalance",
    "inputs": [
      {
        "name": "sender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "balance",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "needed",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidApprover",
    "inputs": [
      {
        "name": "approver",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidReceiver",
    "inputs": [
      {
        "name": "receiver",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidSender",
    "inputs": [
      {
        "name": "sender",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC20InvalidSpender",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      }
    ]
  }
];

// ../frontend/src/core/adapters/baseReader.ts
async function baseState(account, requestedId, c = client(
  process.env[networks_default.baseSepolia.rpcEnv] || "https://sepolia.base.org"
)) {
  if (await c.getChainId() !== networks_default.baseSepolia.chainId)
    throw Error("RPC chain");
  const blockNumber = await c.getBlockNumber();
  const v = { address: vault, abi: StrategyVault_default, blockNumber };
  const p = { address: pair, abi: TestAMMPair_default, blockNumber };
  const [id, reserves, supply, debt, credit, header, seq, maxCronTriggers] = await Promise.all([
    requestedId ?? c.readContract({ ...v, functionName: "currentId" }),
    c.readContract({ ...p, functionName: "getReserves" }),
    c.readContract({ ...p, functionName: "totalSupply" }),
    c.readContract({
      address: networks_default.baseSepolia.callbackProxy,
      abi: creditAbi,
      functionName: "debt",
      args: [vault],
      blockNumber
    }).catch(() => null),
    c.readContract({
      address: networks_default.baseSepolia.callbackProxy,
      abi: creditAbi,
      functionName: "reserves",
      args: [vault],
      blockNumber
    }).catch(() => null),
    c.getBlock({ blockNumber }),
    c.readContract({ ...v, functionName: "controlSeq" }),
    c.readContract({ ...v, functionName: "maxCronTriggers" })
  ]);
  const addr2 = account && isAddress4(account) ? account : null;
  const [strategy, wallet, nativeBalance] = await Promise.all([
    id !== zeroHash2 ? c.readContract({ ...v, functionName: "getStrategy", args: [id] }) : null,
    addr2 ? Promise.all([
      ...[usd, weth, pair].map(
        (address2) => c.readContract({
          address: address2,
          abi: MockERC20_default,
          functionName: "balanceOf",
          args: [addr2],
          blockNumber
        })
      ),
      c.getBalance({ address: addr2, blockNumber }),
      c.readContract({
        address: usd,
        abi: MockERC20_default,
        functionName: "allowance",
        args: [addr2, vault],
        blockNumber
      })
    ]).then(([usd2, weth2, lp, eth, allowance]) => ({
      usd: usd2,
      weth: weth2,
      lp,
      eth,
      allowance,
      address: addr2
    })) : null,
    c.getBalance({ address: vault, blockNumber }).catch(() => null)
  ]);
  return {
    nativeBalance,
    available: true,
    observation: {
      dataSource: "ONCHAIN_LIVE",
      chainId: networks_default.baseSepolia.chainId,
      blockNumber: String(blockNumber),
      timestamp: String(header.timestamp),
      available: true
    },
    dataSource: "ONCHAIN_LIVE",
    chainId: networks_default.baseSepolia.chainId,
    timestamp: header.timestamp,
    known: credit !== null && debt !== null,
    seq,
    maxCronTriggers,
    blockNumber,
    id,
    reserves,
    supply,
    debt,
    credit,
    strategy,
    wallet
  };
}

// ../frontend/src/lib/abis/StrategyGuardianReactive.ts
var StrategyGuardianReactive_default = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "chain",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "emitter",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "topic",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "gasLimit",
        "type": "uint64",
        "internalType": "uint64"
      },
      {
        "name": "limit",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "ttl",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "payable"
  },
  {
    "type": "receive",
    "stateMutability": "payable"
  },
  {
    "type": "function",
    "name": "_SERVICE_PROVIDER",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "contract IPayable"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "activationBlock",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "activationIndex",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "activeConfigVersion",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "activePair",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "activeStrategyId",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "baseChain",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "baselineReserve0",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint112",
        "internalType": "uint112"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "baselineReserve1",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint112",
        "internalType": "uint112"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "bindVaultAndActivateControl",
    "inputs": [
      {
        "name": "vault",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "callbackGas",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint64",
        "internalType": "uint64"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "callbackTTL",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "controlSubSpec",
    "inputs": [],
    "outputs": [
      {
        "name": "chainId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "target",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "topic0",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic1",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic2",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic3",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "cronCycleCounter",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "cronSubSpec",
    "inputs": [],
    "outputs": [
      {
        "name": "chainId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "target",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "topic0",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic1",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic2",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic3",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "cycleId",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "isCronSubscribed",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "isStrategyActive",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "lastAppliedControlSeq",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "maxCronTriggers",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "monitoredEventsCount",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "owner",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pairSwapSubSpec",
    "inputs": [],
    "outputs": [
      {
        "name": "chainId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "target",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "topic0",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic1",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic2",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic3",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pairSyncSubSpec",
    "inputs": [],
    "outputs": [
      {
        "name": "chainId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "target",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "topic0",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic1",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic2",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "topic3",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pay",
    "inputs": [
      {
        "name": "amount_",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "pendingRiskPause",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "react",
    "inputs": [
      {
        "name": "log",
        "type": "tuple",
        "internalType": "struct IReactive.LogRecord",
        "components": [
          {
            "name": "chainId",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "contractAddress",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "topic0",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic1",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic2",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic3",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "data",
            "type": "bytes",
            "internalType": "bytes"
          },
          {
            "name": "blockNumber",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "opCode",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "blockHash",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "txHash",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "logIndex",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "renounceOwnership",
    "inputs": [],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "retryRisk",
    "inputs": [
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "riskRequestId",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "transferOwnership",
    "inputs": [
      {
        "name": "newOwner",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "wildcard",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "pure"
  },
  {
    "type": "event",
    "name": "Callback",
    "inputs": [
      {
        "name": "chainId_",
        "type": "uint256",
        "indexed": true,
        "internalType": "uint256"
      },
      {
        "name": "contract_",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "gasLimit_",
        "type": "uint64",
        "indexed": true,
        "internalType": "uint64"
      },
      {
        "name": "payload_",
        "type": "bytes",
        "indexed": false,
        "internalType": "bytes"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "OwnershipTransferred",
    "inputs": [
      {
        "name": "previousOwner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "newOwner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "RiskRequested",
    "inputs": [
      {
        "name": "requestId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "reason",
        "type": "uint8",
        "indexed": false,
        "internalType": "enum RiskType"
      },
      {
        "name": "observed",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "threshold",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "RiskResolved",
    "inputs": [
      {
        "name": "requestId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "confirmed",
        "type": "bool",
        "indexed": false,
        "internalType": "bool"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "RiskRetried",
    "inputs": [
      {
        "name": "requestId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "WhaleActivityObserved",
    "inputs": [
      {
        "name": "strategyId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "bytes32"
      },
      {
        "name": "observed",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "threshold",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "error",
    "name": "InsufficientFunds",
    "inputs": [
      {
        "name": "required_",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "available_",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "NotAuthorized",
    "inputs": [
      {
        "name": "sender_",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "provider_",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "OwnableInvalidOwner",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "OwnableUnauthorizedAccount",
    "inputs": [
      {
        "name": "account",
        "type": "address",
        "internalType": "address"
      }
    ]
  },
  {
    "type": "error",
    "name": "SafeCastOverflowedUintDowncast",
    "inputs": [
      {
        "name": "bits",
        "type": "uint8",
        "internalType": "uint8"
      },
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  },
  {
    "type": "error",
    "name": "TransferFailed",
    "inputs": []
  }
];

// ../frontend/src/core/adapters/lasnaReader.ts
async function lasnaState() {
  const c = client(
    process.env[networks_default.reactiveLasna.rpcEnv] || "https://lasna-rpc.rnk.dev"
  );
  if (await c.getChainId() !== networks_default.reactiveLasna.chainId)
    throw Error("RPC chain");
  const blockNumber = await c.getBlockNumber();
  const opts = { address: guardian, abi: StrategyGuardianReactive_default, blockNumber };
  const [
    id,
    version2,
    pending,
    dynamicSubscriptions,
    debt,
    credit,
    monitored,
    nativeBalance,
    seq,
    riskRequestId,
    active,
    header
  ] = await Promise.all([
    c.readContract({ ...opts, functionName: "activeStrategyId" }),
    c.readContract({ ...opts, functionName: "activeConfigVersion" }),
    c.readContract({ ...opts, functionName: "pendingRiskPause" }),
    c.readContract({ ...opts, functionName: "isCronSubscribed" }),
    c.readContract({
      address: networks_default.reactiveLasna.systemContract,
      abi: creditAbi,
      functionName: "debt",
      args: [guardian],
      blockNumber
    }).catch(() => null),
    c.readContract({
      address: networks_default.reactiveLasna.systemContract,
      abi: creditAbi,
      functionName: "reserves",
      args: [guardian],
      blockNumber
    }).catch(() => null),
    c.readContract({ ...opts, functionName: "monitoredEventsCount" }),
    c.getBalance({ address: guardian, blockNumber }).catch(() => null),
    c.readContract({ ...opts, functionName: "lastAppliedControlSeq" }),
    c.readContract({ ...opts, functionName: "riskRequestId" }),
    c.readContract({ ...opts, functionName: "isStrategyActive" }),
    c.getBlock({ blockNumber })
  ]);
  return {
    available: true,
    observation: {
      dataSource: "ONCHAIN_LIVE",
      chainId: networks_default.reactiveLasna.chainId,
      blockNumber: String(blockNumber),
      timestamp: String(header.timestamp),
      available: true
    },
    dataSource: "ONCHAIN_LIVE",
    chainId: networks_default.reactiveLasna.chainId,
    timestamp: header.timestamp,
    known: credit !== null && debt !== null,
    nativeBalance,
    seq,
    riskRequestId,
    active,
    credit,
    monitored,
    blockNumber,
    id,
    version: version2,
    pending,
    dynamicSubscriptions,
    debt
  };
}
async function readFilterSpecs(blockNumber) {
  const c = client(process.env[networks_default.reactiveLasna.rpcEnv] || "https://lasna-rpc.rnk.dev");
  if (await c.getChainId() !== networks_default.reactiveLasna.chainId) throw Error("RPC chain");
  return Promise.all(["controlSubSpec", "cronSubSpec", "pairSyncSubSpec", "pairSwapSubSpec"].map(async (name) => {
    const [chainId, target, topic0, topic1, topic2, topic3] = await c.readContract({ address: guardian, abi: StrategyGuardianReactive_default, functionName: name, blockNumber });
    return { name, chainId, target, topic0, topic1, topic2, topic3 };
  }));
}

// ../frontend/src/core/adapters/poolReader.ts
import { parseAbi as parseAbi3 } from "viem";
var abi = parseAbi3([
  "function getReserves() view returns(uint112,uint112)",
  "function token1() view returns(address)",
  "function decimals() view returns(uint8)"
]);
async function readPool(pair2, chainId) {
  const urls = {
    1: process.env.ETHEREUM_MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com",
    8453: process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org",
    [networks_default.baseSepolia.chainId]: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org"
  };
  if (!urls[chainId]) throw Error("Unsupported pool network");
  const rpc = client(urls[chainId]);
  if (await rpc.getChainId() !== chainId)
    throw Error("Pool RPC chain mismatch");
  const block = await rpc.getBlock();
  const options = { address: pair2, abi, blockNumber: block.number };
  const [reserves, token] = await Promise.all([
    rpc.readContract({ ...options, functionName: "getReserves" }),
    rpc.readContract({ ...options, functionName: "token1" })
  ]);
  const decimals = await rpc.readContract({
    ...options,
    address: token,
    functionName: "decimals"
  });
  return {
    reserve0: reserves[0],
    reserve1: reserves[1],
    decimals,
    blockNumber: String(block.number),
    timestamp: String(block.timestamp)
  };
}

// ../contracts/artifacts-v2/manifest.json
var manifest_default = {
  schema: "4.1",
  dataSource: "SIMULATED",
  deployment: null,
  compiler: "0.8.29",
  evm: "cancun",
  optimizerRuns: 200,
  policyDomain: "StrategyGuardian.V2.1",
  interfaces: [
    "IYieldAdapter",
    "IDexAdapter",
    "ISafeStrategyModule",
    "ISignalAdapter",
    "IBatchExecutor"
  ],
  policyVectors: "policy-vectors.json",
  status: {
    NONE: 0,
    ACTIVE: 1,
    PAUSED_USER: 2,
    PAUSED_RISK: 3,
    PAUSED_EXECUTION_ERROR: 4,
    COMPLETED_CLAIMABLE: 5,
    CANCELLED: 6
  },
  reason: {
    NONE: 0,
    LOCAL_DEPTH_GUARD: 1,
    WHALE_SELL: 2,
    WHALE_BUY: 3,
    NET_PRESSURE: 4,
    SLIPPAGE_SOFT_SKIP: 5,
    GAS_SPIKE_DEFERRED: 6,
    IMPACT_LIMIT: 7,
    COVERAGE_GAP: 8,
    EVENT_BUDGET: 9,
    CRON_BUDGET: 10,
    DUST: 11,
    ADAPTER_FAILURE: 12,
    STALE: 13,
    NOT_DUE: 14,
    HOT_SHORTFALL: 15,
    REFERENCE_EXPIRED: 16,
    CAPACITY: 17
  },
  runtime: {
    StrategyVaultV2: {
      abi: "StrategyVaultV2.abi.json",
      runtimeBytes: 24408,
      linkedLibraries: {
        "src/v2/types/ExecutionControlLib.sol": {
          ExecutionControlLib: [
            {
              start: 7033,
              length: 20
            },
            {
              start: 14959,
              length: 20
            },
            {
              start: 16247,
              length: 20
            }
          ]
        },
        "src/v2/types/StrategyTypesV2.sol": {
          PolicyStore: [
            {
              start: 7796,
              length: 20
            }
          ]
        },
        "src/v2/yield/YieldBuckets.sol": {
          BucketAccounting: [
            {
              start: 9921,
              length: 20
            },
            {
              start: 11872,
              length: 20
            },
            {
              start: 13254,
              length: 20
            },
            {
              start: 15687,
              length: 20
            }
          ]
        }
      },
      events: {
        DcaExecuted: "0x1f57167f97bcb52e023e342a04b7eca203b4b2bb43d5f287af2a302d4494576b",
        DcaSkipped: "0xb8c96979a8f2b3d5961336e4df6ce2a83611c26e30643d305b16721a4282e47f",
        FundsClaimed: "0x9992b27a00e12660c7e4c8624bac7d8bc89e31484af7653fe3064194f35d0a8d",
        OwnershipTransferred: "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0",
        RawYieldSharesClaimed: "0x8484481c1bcac219b67440b27c09af252cd7ea0657162effaa60080de1355f49",
        RedemptionDeferred: "0x3b51abe38a471f03060778d80b32f9a6f8fa336c9f4302e36597c6289c2e93c2",
        StrategyControl: "0x64c4d33f326d757a41c8c4c14ab95951170b46e35386baa86feb124735466359",
        StrategyCreated: "0xad90b6f3c2c8f97af019ba62db762bccb1a49b22411cb6ea67d6aff18a2c1b48",
        StrategyResumed: "0x879ffa5236d14ce8c1233a4ca5338f79907f1c00d4410d40c0833e30b48efe62",
        ToppedUp: "0xfe9a6e7b2babaab18f2db25566637e5d28bd70961f61871bc2caba8b44cb975a",
        YieldDeposited: "0x5e5cc5edd2d62adb06b8af5869702ede5ccbe0360f2d2958e47f065adc78c67b",
        YieldRedeemed: "0xe9b865749a2b695aacff2ecd4c7dd8ad502631b15f8ccb9fad05a1e744bfda89"
      },
      functions: {
        MAX_PROTOCOL_FEE_BPS: "0x6d947e4b",
        NUM_SLOTS: "0x062fd1ae",
        accruedProtocolFees: "0xa641fc85",
        activationFeeWei: "0x0ad6c12a",
        activeCount: "0x4331ed1f",
        approvedYield: "0x7a6c9651",
        beneficiary: "0xb6f75b8a",
        budgetStop: "0xaf5e36c6",
        cancelStrategy: "0xffc24bf5",
        claimFees: "0x062df178",
        claimRawYieldShares: "0xc9f81184",
        computePolicyHash: "0x3405feeb",
        configureActivationFee: "0x9f805066",
        configureDex: "0xf8cf2b5f",
        configurePartner: "0xb5a786ff",
        configureYield: "0x28a69071",
        continueRecall: "0x0aecabaf",
        createStrategy: "0xafe3f64f",
        dexFor: "0x3af07800",
        executeTick: "0xc2beb8aa",
        getClaimableBalances: "0xe804e325",
        getOwnerStrategies: "0x2b6e86de",
        getOwnerStrategiesPage: "0x48ac2fc4",
        getProtocolLimits: "0xb8da9c09",
        getRecallProgress: "0xdf81de41",
        getStrategyParams: "0x0c014fe6",
        getVaultHealthSnapshot: "0x4446f847",
        nextId: "0x61b8ce8c",
        owner: "0x8da5cb5b",
        partnerAccruedFees: "0x81657804",
        pauseStrategy: "0x8a524fa7",
        poolCount: "0x8e7d7d23",
        recallIdleYield: "0x0ef7c80c",
        registry: "0x7b103999",
        renounceOwnership: "0x715018a6",
        resumeStrategy: "0xe2bff5e6",
        shareBps: "0xa64645d1",
        slotCount: "0xdd5bc96f",
        smallThreshold: "0x19a1d194",
        swapAtomic: "0x5708b89f",
        syncControl: "0xb8af3670",
        topUpStrategy: "0x4a256ac6",
        totalClaimableOut: "0x3f06bf2e",
        totalEscrowedTokenIn: "0xe628801b",
        totalPartnerFees: "0xd074396a",
        transferOwnership: "0xf2fde38b",
        withdrawFunds: "0x155dd5ee",
        yieldManager: "0x80b7af18",
        yieldRecalled: "0xf1f084eb"
      }
    },
    PoolRiskRegistry: {
      abi: "PoolRiskRegistry.abi.json",
      runtimeBytes: 10754,
      linkedLibraries: {
        "src/v2/types/ExecutionControlLib.sol": {
          ExecutionControlLib: [
            {
              start: 1834,
              length: 20
            }
          ]
        }
      },
      events: {
        CronTicketApplied: "0x1d00d40c104fde419f67ca60f9914f831eba3d4d479f50be36f2924af0521a35",
        OwnershipTransferred: "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0",
        PoolRiskApplied: "0x63e19361f8372302fddb7c10d4e99a278bf2b61a38cccf38e27dbe103e52f742",
        SlotTicketDeferred: "0x123e0ac9d83c5742aaa2430be55c8c8b40906db55ef37f15f7dd44684a7c6dc9",
        YieldRecallApplied: "0x28d436b244ac780df9d7bc3a420abbd4435ec54545360003e0f7fa79572da94c",
        YieldRecallPage: "0xeb449cacfb3e45bef06e3faef629e7adfdb6edc0b366459220eba26467e663e4"
      },
      functions: {
        HISTORY: "0xadf54cce",
        _CALLBACK_SENDER: "0x1dc18e11",
        _SERVICE_PROVIDER: "0x257658ea",
        applied: "0x43e55908",
        bindVault: "0x95febcc1",
        getPoolRisk: "0xa2bca82b",
        getRiskSince: "0xff004d1c",
        lastAppliedAt: "0xab9f2bc3",
        latestEpoch: "0x537390ef",
        onBudgetStop: "0x4f03299e",
        onCronTick: "0xe37030d4",
        onPoolRisk: "0x98030575",
        onSlotTick: "0x8b6a4053",
        onYieldRecall: "0xe1a7c3d5",
        onYieldRecallPage: "0x962c5328",
        owner: "0x8da5cb5b",
        pay: "0xc290d691",
        recallPage: "0x4dd8f599",
        recallPagesLeft: "0x8d53a59e",
        renounceOwnership: "0x715018a6",
        strategyRisk: "0x7be63e99",
        tank: "0xb7f01bfc",
        transferOwnership: "0xf2fde38b",
        vault: "0xfbfa77cf"
      }
    },
    PoolGuardianReactiveV2: {
      abi: "PoolGuardianReactiveV2.abi.json",
      runtimeBytes: 17542,
      linkedLibraries: {},
      events: {
        Callback: "0x8dd725fa9d6cd150017ab9e60318d40616439424e2fade9c1c58854950917dfc",
        Dispatch: "0x39f36db78f263c2be585d6cbb4d35c1efe69e0668c97399d541781594200c0f6",
        MonitorExpired: "0x30caa2a2ac40444cde6d02d0de981d99b441dd9650c53ecec07fe7cebe55f45a",
        OwnershipTransferred: "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0",
        PoolRiskDispatched: "0x00edb7ac8c927e4d30a57878c714bf3057f419fe9a24dacf3731afa2a22eab6d",
        PoolSubscriptionUpdated: "0xe20636a1e027a3d5250aef95bf759ec0e9c2555ac857580b5d1bde660efb5c13",
        SourceObserved: "0xc29e211a26d744e8d3fce5ea04d3fcf832f35f3210b02968971b2c0012076b06",
        StrategyControlRejected: "0x4fbced4beb7be7702ff455317d42b69d5bdaef9e70186365e101c24cc19453e4",
        YieldRecallRequested: "0x4cd429db0200174220b81ee3876a1e8cc1afdb5465905ca0e166b989beddc1ad"
      },
      functions: {
        _SERVICE_PROVIDER: "0x257658ea",
        activeCountByPool: "0x14fab477",
        activePools: "0x52f72fe6",
        baseChain: "0x07042656",
        bind: "0xd1ec9f14",
        callbackGas: "0xa10132ad",
        cycle: "0x6190c9d5",
        getPoolMonitorSnapshot: "0x0ea1bce4",
        getSubscriptionFilter: "0x9ab30b83",
        installed: "0xd77a21a0",
        lastAppliedControlSeq: "0xca9e3f91",
        lastRecallPage: "0xf5c8e660",
        members: "0x5daf08ca",
        owner: "0x8da5cb5b",
        pay: "0xc290d691",
        pendingPayloadHash: "0x028cb1a9",
        react: "0x0d152c2c",
        recallPassOpen: "0x3e38f7e3",
        recallPasses: "0x9817eab2",
        recallRequested: "0x4ec7c15e",
        registry: "0x7b103999",
        renounceOwnership: "0x715018a6",
        requestGas: "0xbf617b2a",
        retry: "0x53ba9e79",
        transferOwnership: "0xf2fde38b",
        vault: "0xfbfa77cf",
        yieldRefs: "0xf1f65d18"
      }
    },
    IdleYieldManager: {
      abi: "IdleYieldManager.abi.json",
      runtimeBytes: 3783,
      linkedLibraries: {},
      events: {},
      functions: {
        deliver: "0x9bbedbbc",
        invest: "0x653ac422",
        redeem: "0x020a60cd",
        vault: "0xfbfa77cf"
      }
    },
    MockERC4626YieldVault: {
      abi: "MockERC4626YieldVault.abi.json",
      runtimeBytes: 5217,
      linkedLibraries: {},
      events: {
        Approval: "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925",
        Deposit: "0xdcbc1c05240f31ff3ad067ef1ee35ce4997762752e3a095284754544f4c709d7",
        OwnershipTransferred: "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0",
        Transfer: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
        UtilizationUpdated: "0x7135c0b3f67027fa462f613f07eee90376e3b1008afc5e30871412e664e7b566",
        Withdraw: "0xfbde797d201c681b91056529119e0b02407c7bb96a4a2c75c01fc9667232c8db"
      },
      functions: {
        allowance: "0xdd62ed3e",
        approve: "0x095ea7b3",
        asset: "0x38d52e0f",
        balanceOf: "0x70a08231",
        configureLiquidity: "0x02b14b65",
        convertToAssets: "0x07a2d13a",
        convertToShares: "0xc6e6f592",
        decimals: "0x313ce567",
        deposit: "0x6e553f65",
        liquidAssets: "0xe492cdce",
        maxDeposit: "0x402d267d",
        maxMint: "0xc63d75b6",
        maxRedeem: "0xd905777e",
        maxWithdraw: "0xce96cb77",
        mint: "0x94bf804d",
        name: "0x06fdde03",
        owner: "0x8da5cb5b",
        previewDeposit: "0xef8b30f7",
        previewMint: "0xb3d7f6b9",
        previewRedeem: "0x4cdad506",
        previewWithdraw: "0x0a28a477",
        redeem: "0xba087652",
        redemptionOffline: "0xe740897f",
        renounceOwnership: "0x715018a6",
        symbol: "0x95d89b41",
        totalAssets: "0x01e1d114",
        totalSupply: "0x18160ddd",
        transfer: "0xa9059cbb",
        transferFrom: "0x23b872dd",
        transferOwnership: "0xf2fde38b",
        withdraw: "0xb460af94"
      }
    },
    UniswapV2Adapter: {
      abi: "UniswapV2Adapter.abi.json",
      runtimeBytes: 1947,
      linkedLibraries: {},
      events: {},
      functions: {
        pair: "0xa8aa1b31",
        quoteExactIn: "0xcc71d38d",
        swapExactIn: "0x5376019b"
      }
    },
    ExecutionControlLib: {
      abi: "ExecutionControlLib.abi.json",
      runtimeBytes: 3662,
      linkedLibraries: {},
      events: {},
      functions: {
        depth: "0x18dab705",
        quote: "0x9cd35834",
        risk: "0x2e13e614",
        validate: "0x9e8b30e9"
      }
    },
    BucketAccounting: {
      abi: "BucketAccounting.abi.json",
      runtimeBytes: 2768,
      linkedLibraries: {},
      events: {
        RawYieldSharesClaimed: "0x8484481c1bcac219b67440b27c09af252cd7ea0657162effaa60080de1355f49",
        RedemptionDeferred: "0x3b51abe38a471f03060778d80b32f9a6f8fa336c9f4302e36597c6289c2e93c2",
        YieldDeposited: "0x5e5cc5edd2d62adb06b8af5869702ede5ccbe0360f2d2958e47f065adc78c67b",
        YieldRedeemed: "0xe9b865749a2b695aacff2ecd4c7dd8ad502631b15f8ccb9fad05a1e744bfda89"
      },
      functions: {}
    },
    PolicyStore: {
      abi: "PolicyStore.abi.json",
      runtimeBytes: 1723,
      linkedLibraries: {},
      events: {},
      functions: {}
    }
  }
};

// ../contracts/artifacts-v2/policy-vectors.json
var policy_vectors_default = {
  domain: "StrategyGuardian.V2.1",
  chainId: 31337,
  vault: "0x00000000000000000000000000000000000004d2",
  abiTuple: {
    name: "p",
    type: "tuple",
    internalType: "struct StrategyParams",
    components: [
      {
        name: "rules",
        type: "tuple",
        internalType: "struct StrategyConfig",
        components: [
          {
            name: "amountPerExecution",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxTotalSpend",
            type: "uint128",
            internalType: "uint128"
          },
          {
            name: "maxExecutions",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "minInterval",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "minReserve0Floor",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "minReserve1Floor",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxReserveDropBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "slippageBps",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxReferenceAge",
            type: "uint32",
            internalType: "uint32"
          },
          {
            name: "maxConsecutiveFailures",
            type: "uint16",
            internalType: "uint16"
          },
          {
            name: "maxWhaleSellAmount",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "maxWhaleBuyAmount",
            type: "uint112",
            internalType: "uint112"
          },
          {
            name: "pauseOnWhaleBuy",
            type: "bool",
            internalType: "bool"
          },
          {
            name: "maxMonitoredEvents",
            type: "uint32",
            internalType: "uint32"
          }
        ]
      },
      {
        name: "tokenIn",
        type: "address",
        internalType: "address"
      },
      {
        name: "tokenOut",
        type: "address",
        internalType: "address"
      },
      {
        name: "rollingWindowBlocks",
        type: "uint8",
        internalType: "uint8"
      },
      {
        name: "maxPoolImpactBps",
        type: "uint16",
        internalType: "uint16"
      },
      {
        name: "effectiveFeeBps",
        type: "uint16",
        internalType: "uint16"
      },
      {
        name: "limitsVersion",
        type: "uint16",
        internalType: "uint16"
      },
      {
        name: "pair",
        type: "address",
        internalType: "address"
      },
      {
        name: "adapter",
        type: "address",
        internalType: "address"
      },
      {
        name: "yieldAdapter",
        type: "address",
        internalType: "address"
      },
      {
        name: "hotBufferSlices",
        type: "uint16",
        internalType: "uint16"
      },
      {
        name: "yieldPerformanceFeeBps",
        type: "uint16",
        internalType: "uint16"
      },
      {
        name: "maxNetSellRaw",
        type: "uint112",
        internalType: "uint112"
      },
      {
        name: "maxGasPriceWei",
        type: "uint96",
        internalType: "uint96"
      },
      {
        name: "maxCronTriggers",
        type: "uint32",
        internalType: "uint32"
      },
      {
        name: "partnerId",
        type: "bytes32",
        internalType: "bytes32"
      },
      {
        name: "partnerShareBps",
        type: "uint16",
        internalType: "uint16"
      }
    ]
  },
  cases: [
    {
      name: "escrow",
      policy: {
        rules: {
          amountPerExecution: "100000000",
          maxTotalSpend: "2000000000",
          maxExecutions: 20,
          minInterval: 0,
          minReserve0Floor: "1",
          minReserve1Floor: "1",
          maxReserveDropBps: 2e3,
          slippageBps: 100,
          maxReferenceAge: 1e4,
          maxConsecutiveFailures: 3,
          maxWhaleSellAmount: "1000000000000000000",
          maxWhaleBuyAmount: "1000000000000000000",
          pauseOnWhaleBuy: false,
          maxMonitoredEvents: 100
        },
        tokenIn: "0x0000000000000000000000000000000000000001",
        tokenOut: "0x0000000000000000000000000000000000000002",
        rollingWindowBlocks: 40,
        maxPoolImpactBps: 100,
        effectiveFeeBps: 10,
        limitsVersion: 1,
        pair: "0x0000000000000000000000000000000000000003",
        adapter: "0x0000000000000000000000000000000000000004",
        yieldAdapter: "0x0000000000000000000000000000000000000000",
        hotBufferSlices: 0,
        yieldPerformanceFeeBps: 0,
        maxNetSellRaw: "2000000000000000000",
        maxGasPriceWei: "1000000000",
        maxCronTriggers: 50,
        partnerId: "0x0000000000000000000000000000000000000000000000000000000000000000",
        partnerShareBps: 0
      },
      encoded: "0x2aa22776c59776b3b2581cfeffdf7a087da85b8a4d5d083871d8b826745fa6280000000000000000000000000000000000000000000000000000000000007a6900000000000000000000000000000000000000000000000000000000000004d20000000000000000000000000000000000000000000000000000000005f5e1000000000000000000000000000000000000000000000000000000000077359400000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000007d00000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000271000000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a7640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000280000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000300000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001bc16d674ec80000000000000000000000000000000000000000000000000000000000003b9aca00000000000000000000000000000000000000000000000000000000000000003200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
      hash: "0xfa23c9f934d14829b86dc0849dbb28e6fd0074e8b3243952479f80b33a4b43f9"
    },
    {
      name: "optIn",
      policy: {
        rules: {
          amountPerExecution: "100000000",
          maxTotalSpend: "2000000000",
          maxExecutions: 20,
          minInterval: 0,
          minReserve0Floor: "1",
          minReserve1Floor: "1",
          maxReserveDropBps: 2e3,
          slippageBps: 100,
          maxReferenceAge: 1e4,
          maxConsecutiveFailures: 3,
          maxWhaleSellAmount: "1000000000000000000",
          maxWhaleBuyAmount: "1000000000000000000",
          pauseOnWhaleBuy: false,
          maxMonitoredEvents: 100
        },
        tokenIn: "0x0000000000000000000000000000000000000001",
        tokenOut: "0x0000000000000000000000000000000000000002",
        rollingWindowBlocks: 40,
        maxPoolImpactBps: 100,
        effectiveFeeBps: 10,
        limitsVersion: 1,
        pair: "0x0000000000000000000000000000000000000003",
        adapter: "0x0000000000000000000000000000000000000004",
        yieldAdapter: "0x0000000000000000000000000000000000000005",
        hotBufferSlices: 2,
        yieldPerformanceFeeBps: 1e3,
        maxNetSellRaw: "2000000000000000000",
        maxGasPriceWei: "1000000000",
        maxCronTriggers: 50,
        partnerId: "0x0000000000000000000000000000000000000000000000000000000000000000",
        partnerShareBps: 0
      },
      encoded: "0x2aa22776c59776b3b2581cfeffdf7a087da85b8a4d5d083871d8b826745fa6280000000000000000000000000000000000000000000000000000000000007a6900000000000000000000000000000000000000000000000000000000000004d20000000000000000000000000000000000000000000000000000000005f5e1000000000000000000000000000000000000000000000000000000000077359400000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000007d00000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000271000000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a7640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000280000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000300000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000005000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000003e80000000000000000000000000000000000000000000000001bc16d674ec80000000000000000000000000000000000000000000000000000000000003b9aca00000000000000000000000000000000000000000000000000000000000000003200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
      hash: "0xb1e6b0064685de32f7d8f0c49b77021e9c540cf734cba9ef18f26e38ed38c83c"
    },
    {
      name: "largePartner",
      policy: {
        rules: {
          amountPerExecution: "100000000",
          maxTotalSpend: "2000000000",
          maxExecutions: 20,
          minInterval: 0,
          minReserve0Floor: "1",
          minReserve1Floor: "1",
          maxReserveDropBps: 2e3,
          slippageBps: 100,
          maxReferenceAge: 1e4,
          maxConsecutiveFailures: 3,
          maxWhaleSellAmount: "1000000000000000000",
          maxWhaleBuyAmount: "1000000000000000000",
          pauseOnWhaleBuy: false,
          maxMonitoredEvents: 100
        },
        tokenIn: "0x0000000000000000000000000000000000000001",
        tokenOut: "0x0000000000000000000000000000000000000002",
        rollingWindowBlocks: 40,
        maxPoolImpactBps: 100,
        effectiveFeeBps: 10,
        limitsVersion: 1,
        pair: "0x0000000000000000000000000000000000000003",
        adapter: "0x0000000000000000000000000000000000000004",
        yieldAdapter: "0x0000000000000000000000000000000000000000",
        hotBufferSlices: 0,
        yieldPerformanceFeeBps: 0,
        maxNetSellRaw: "2000000000000000000",
        maxGasPriceWei: "79228162514264337593543950335",
        maxCronTriggers: 50,
        partnerId: "0xabababababababababababababababababababababababababababababababab",
        partnerShareBps: 2500
      },
      encoded: "0x2aa22776c59776b3b2581cfeffdf7a087da85b8a4d5d083871d8b826745fa6280000000000000000000000000000000000000000000000000000000000007a6900000000000000000000000000000000000000000000000000000000000004d20000000000000000000000000000000000000000000000000000000005f5e1000000000000000000000000000000000000000000000000000000000077359400000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000007d00000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000271000000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a7640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000280000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000300000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001bc16d674ec800000000000000000000000000000000000000000000ffffffffffffffffffffffff0000000000000000000000000000000000000000000000000000000000000032abababababababababababababababababababababababababababababababab00000000000000000000000000000000000000000000000000000000000009c4",
      hash: "0x367c0ca8cac29c82249c4285ccae0c9ffdfc74ff055442fdbfe72845605b624b"
    },
    {
      name: "singleField",
      policy: {
        rules: {
          amountPerExecution: "100000000",
          maxTotalSpend: "2000000000",
          maxExecutions: 20,
          minInterval: 0,
          minReserve0Floor: "1",
          minReserve1Floor: "1",
          maxReserveDropBps: 2e3,
          slippageBps: 100,
          maxReferenceAge: 1e4,
          maxConsecutiveFailures: 3,
          maxWhaleSellAmount: "1000000000000000000",
          maxWhaleBuyAmount: "1000000000000000000",
          pauseOnWhaleBuy: false,
          maxMonitoredEvents: 100
        },
        tokenIn: "0x0000000000000000000000000000000000000001",
        tokenOut: "0x0000000000000000000000000000000000000002",
        rollingWindowBlocks: 40,
        maxPoolImpactBps: 100,
        effectiveFeeBps: 10,
        limitsVersion: 1,
        pair: "0x0000000000000000000000000000000000000003",
        adapter: "0x0000000000000000000000000000000000000004",
        yieldAdapter: "0x0000000000000000000000000000000000000000",
        hotBufferSlices: 1,
        yieldPerformanceFeeBps: 0,
        maxNetSellRaw: "2000000000000000000",
        maxGasPriceWei: "1000000000",
        maxCronTriggers: 50,
        partnerId: "0x0000000000000000000000000000000000000000000000000000000000000000",
        partnerShareBps: 0
      },
      encoded: "0x2aa22776c59776b3b2581cfeffdf7a087da85b8a4d5d083871d8b826745fa6280000000000000000000000000000000000000000000000000000000000007a6900000000000000000000000000000000000000000000000000000000000004d20000000000000000000000000000000000000000000000000000000005f5e1000000000000000000000000000000000000000000000000000000000077359400000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000007d00000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000271000000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000de0b6b3a76400000000000000000000000000000000000000000000000000000de0b6b3a7640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000280000000000000000000000000000000000000000000000000000000000000064000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000300000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001bc16d674ec80000000000000000000000000000000000000000000000000000000000003b9aca00000000000000000000000000000000000000000000000000000000000000003200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
      hash: "0x270dc69cc1e888c159630d3dc95d907719b44ab22bc7a305e8292b38b2e7b1e1"
    }
  ]
};

// ../frontend/src/core/adapters/run003Evidence.ts
import { decodeAbiParameters } from "viem";

// ../frontend/src/frozen/evidence/runs/run-003-full-mvp/completion-subscriptions.json
var completion_subscriptions_default = {
  tool: "list_subscriptions",
  network: "lasna",
  verdict: "OK_SUBSCRIBED",
  confidence: "proven",
  summary: "1 active subscription(s).",
  findings: [
    {
      stage: "subscription",
      verdict: "OK_SUBSCRIBED",
      confidence: "proven",
      summary: "1 filter(s) include this contract: 1 active, 0 inactive.",
      evidence: [
        {
          kind: "rnk_getFilters",
          ref: "0x5d5c04ea0b2666cddca52c6d3ec44725",
          note: 'active: {"chain":"Base Sepolia (84532)","contract":"0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe","topic0":"0xa9175241f844529e38609be3f1911aad61413e0650cfc8cf15c801a77028f09b","topic1":"any","topic2":"any","topic3":"any"}'
        }
      ]
    }
  ],
  fix: [],
  limits: [],
  data: {
    filtersVersion: 12733,
    totalFilters: 7576,
    subscriptions: [
      {
        filterId: "0x5d5c04ea0b2666cddca52c6d3ec44725",
        active: true,
        chain: "Base Sepolia (84532)",
        contract: "0xd9A4A9826384B8366c5599FECF2BAda30B98bDBe",
        topic0: "0xa9175241f844529e38609be3f1911aad61413e0650cfc8cf15c801a77028f09b",
        topic1: "any",
        topic2: "any",
        topic3: "any"
      }
    ],
    subscriptionsTotal: 1,
    subscriptionsTruncated: false,
    history: [
      {
        kind: "Unsubscribe",
        block: 9069602,
        tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
        filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
      },
      {
        kind: "Unsubscribe",
        block: 9069602,
        tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
        filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
      },
      {
        kind: "Unsubscribe",
        block: 9069602,
        tx: "0xfae5924fc777c53f3fafe1363eb1e90f2bc82a336a4b4c9c4b66cd5db222b86d",
        filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
      },
      {
        kind: "Subscribe",
        block: 9069571,
        tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
        filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
      },
      {
        kind: "Subscribe",
        block: 9069571,
        tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
        filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
      },
      {
        kind: "Subscribe",
        block: 9069571,
        tx: "0xeadf8ac2856c9bd28ced5fed94c66a66161e9734498ac845c2dc3b909050bed3",
        filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
      },
      {
        kind: "Unsubscribe",
        block: 9069402,
        tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
        filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
      },
      {
        kind: "Unsubscribe",
        block: 9069402,
        tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
        filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
      },
      {
        kind: "Unsubscribe",
        block: 9069402,
        tx: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2",
        filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
      },
      {
        kind: "Subscribe",
        block: 9068205,
        tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
        filterId: "0xf74c7d802fb5750b736ed794c8068a0a"
      },
      {
        kind: "Subscribe",
        block: 9068205,
        tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
        filterId: "0x1dc757fe8a8cd4eaf11694115b9f6913"
      },
      {
        kind: "Subscribe",
        block: 9068205,
        tx: "0x531abdab97f3861848feda79d1366795a8091c836ece6673b0fdc09cc3bccede",
        filterId: "0x735f6a6aa93f6d26e12d13fb76b4fd7c"
      }
    ],
    historyTotal: 12,
    historyTruncated: false,
    rpcRequests: 2
  }
};

// ../frontend/src/frozen/evidence/runs/run-003-full-mvp/drain-reactive-trace.json
var drain_reactive_trace_default = {
  tool: "trace_origin_event",
  network: "lasna",
  verdict: "SEQUENCED_NOT_REACTED",
  confidence: "cannot_prove",
  summary: "The log was processed but not carried: at that moment no active subscriber matched it. Likely causes: the contract was in debt (inactive) then.",
  findings: [
    {
      stage: "sequencing",
      verdict: "SEQUENCED_NOT_CARRIED",
      confidence: "proven",
      summary: "Origin block 62643275 was processed in Reactive block 9068328; the log was NOT carried: no active subscriber matched it at that moment, or it was dropped by a block budget.",
      evidence: [
        {
          kind: "rnk_getBlockSequences",
          ref: "9068328",
          note: "certificate only"
        }
      ]
    },
    {
      stage: "filter",
      verdict: "SUBSCRIPTION_INACTIVE_DEBT",
      confidence: "proven",
      summary: "Now: 1 filter match(es) for the origin log(s), 0 active.",
      evidence: [
        {
          kind: "filter",
          ref: "0x1dc757fe8a8cd4eaf11694115b9f6913",
          note: 'log 17: INACTIVE {"chain":"Base Sepolia (84532)","contract":"0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E","topic0":"0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1 (Sync(uint112,uint112))","topic1":"any","topic2":"any","topic3":"any"}'
        }
      ]
    },
    {
      stage: "reaction",
      verdict: "SEQUENCED_NOT_REACTED",
      confidence: "cannot_prove",
      summary: "The log was processed but not carried: at that moment no active subscriber matched it. Likely causes: the contract was in debt (inactive) then.",
      evidence: [
        {
          kind: "origin receipt",
          chainId: 84532,
          ref: "0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425",
          note: "block 62643275, status 0x1, 4 log(s)",
          url: "https://sepolia.basescan.org/tx/0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425"
        }
      ]
    }
  ],
  fix: [
    "The matching subscription is inactive now, which happens when the contract is in debt. Run get_rc_health and deposit with depositTo(address)."
  ],
  limits: [],
  data: {
    originLogs: {
      items: [
        {
          logIndex: 14,
          address: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
          topic0: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          topics: 3
        },
        {
          logIndex: 15,
          address: "0x39817778c761021C5FFeaC3BEd8c5FECB43Ce77f",
          topic0: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          topics: 3
        },
        {
          logIndex: 16,
          address: "0x08aA546Db7C206061f430426a5c08B0a99dD03Dd",
          topic0: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          topics: 3
        },
        {
          logIndex: 17,
          address: "0x86a484B2cf895E7E7aB9a0bBeb52551aC75D135E",
          topic0: "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1",
          topics: 1
        }
      ],
      total: 4,
      truncated: false
    },
    processedInBlock: 9068328,
    rpcRequests: 69
  }
};

// ../frontend/src/frozen/evidence/runs/run-003-full-mvp/recovery-unsubscribe-receipt.json
var recovery_unsubscribe_receipt_default = { blockHash: "0x6533beb26cf098ae50db675e8727ccba6542ad44fe8bf835671333fb50d577e2", blockNumber: "0x8a635a", contractAddress: null, cumulativeGasUsed: "0x0", effectiveGasPrice: null, err: null, from: "0x038e06667e42782e571eab20432b9237f9bd6b82", gasUsed: "0x24c9e", logs: [{ address: "0x8888888888888888888888888888888888888888", topics: ["0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944", "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd", "0x0000000000000000000000000000000000000000000000000000000000014a34", "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"], data: "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad", blockNumber: "0x8a635a", transactionHash: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2", transactionIndex: "0x1", blockHash: "0x6533beb26cf098ae50db675e8727ccba6542ad44fe8bf835671333fb50d577e2", blockTimestamp: "0x0", logIndex: "0x1", removed: false }, { address: "0x8888888888888888888888888888888888888888", topics: ["0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944", "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd", "0x0000000000000000000000000000000000000000000000000000000000014a34", "0x00000000000000000000000086a484b2cf895e7e7ab9a0bbeb52551ac75d135e"], data: "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad", blockNumber: "0x8a635a", transactionHash: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2", transactionIndex: "0x1", blockHash: "0x6533beb26cf098ae50db675e8727ccba6542ad44fe8bf835671333fb50d577e2", blockTimestamp: "0x0", logIndex: "0x2", removed: false }, { address: "0x8888888888888888888888888888888888888888", topics: ["0x15fca4b8348be4e206988055f4ba52d98f0ba260e633cf0968042fcfb004a944", "0x00000000000000000000000008aa546db7c206061f430426a5c08b0a99dd03dd", "0x0000000000000000000000000000000000000000000000000000000000512577", "0x0000000000000000000000000000000000000000000000000000000000ffffff"], data: "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70a65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ada65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad", blockNumber: "0x8a635a", transactionHash: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2", transactionIndex: "0x1", blockHash: "0x6533beb26cf098ae50db675e8727ccba6542ad44fe8bf835671333fb50d577e2", blockTimestamp: "0x0", logIndex: "0x3", removed: false }], logsBloom: "0x00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000", refChainId: "0x14a34", refEventIndex: "0xc", refFilterId: "0x5d5c04ea0b2666cddca52c6d3ec44725", refSeqNumber: "0xab70025", refTx: "0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc", rnkTxType: "r", root: "0xb1a49887c7ec91593d1777fa91fee5063fafd6fb3c021b403d2260d0e0a49b8a", status: "0x1", to: "0x8888888888888888888888888888888888888888", transactionHash: "0xc422ad49c89189dc007721b513a6cb0b4176396e50141ac731230abbfbb0cfe2", transactionIndex: "0x1", type: "0x2" };

// ../frontend/src/core/adapters/run003Evidence.ts
function archiveTanks(path2) {
  const { baseChain: baseChain2, lasnaChain, run: run2 } = archiveInput;
  const make = (chainId, block, provider, payer, reserves, debt, nativeBalance) => ({
    chainId,
    blockNumber: block,
    provider,
    payer,
    reserves,
    debt,
    nativeBalance,
    known: true,
    nativeBalanceKnown: nativeBalance !== null
  });
  if (path2 === "A") {
    const read2 = (chain, provider, payer) => {
      const line = run2.after.match(
        new RegExp(
          "chain/block " + chain + " (\\d+)\\s+provider \\S+\\s+payer \\S+\\s+balance/reserves (\\d+) (\\d+)\\s+debt (\\d+)"
        )
      );
      if (!line) throw Error("Incomplete Run 003 after snapshot");
      return make(chain, line[1], provider, payer, line[3], line[4], line[2]);
    };
    return {
      base: read2(baseChain2, networks_default.baseSepolia.callbackProxy, vault),
      lasna: read2(lasnaChain, networks_default.reactiveLasna.systemContract, guardian)
    };
  }
  const read = (section, label, chain, provider, payer) => {
    const number = (field) => {
      const m = section.match(new RegExp(field + ":\\s*(\\d+)"));
      if (!m) throw Error("Incomplete Run 003 final snapshot");
      return m[1];
    };
    return make(
      chain,
      number("Observed Block"),
      provider,
      payer,
      number(label + "\\.reserves\\([^)]+\\)"),
      number(label + "\\.debt\\([^)]+\\)"),
      null
    );
  };
  const [b, l] = run2.final.split("[Reactive Lasna");
  return {
    base: read(
      b,
      "Proxy",
      baseChain2,
      networks_default.baseSepolia.callbackProxy,
      vault
    ),
    lasna: read(
      l,
      "System",
      lasnaChain,
      networks_default.reactiveLasna.systemContract,
      guardian
    )
  };
}
function archiveFilters(path2) {
  const logs = path2 === "A" ? recovery_unsubscribe_receipt_default.logs : archiveInput.run.sellSystem;
  const events2 = logs.filter((l) => l.data.length === 258 && l.topics.length === 4).map((l) => {
    const topics = decodeAbiParameters(
      [
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint256" }
      ],
      l.data
    );
    return {
      eventTopic: l.topics[0],
      tuple: [BigInt(l.topics[2]), "0x" + l.topics[3].slice(-40), ...topics],
      blockNumber: BigInt(l.blockNumber),
      txHash: l.transactionHash,
      logIndex: Number(l.logIndex)
    };
  });
  return {
    source: path2 === "A" ? "recovery-unsubscribe-receipt.json" : "sell-system-logs.json",
    events: events2,
    completion: path2 === "A" ? completion_subscriptions_default.data : null
  };
}

// src/archive.ts
import { formatUnits as formatUnits3 } from "viem";

// src/schema.ts
import { z as z2 } from "zod";
import { isAddress as isAddress5 } from "viem";
var addr = z2.custom(
  (v) => typeof v === "string" && isAddress5(v)
);
var address = z2.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((v) => addr.parse(v));
var digits = z2.string().regex(/^(0|[1-9]\d{0,77})$/);
var uint = digits.transform(BigInt);
var idV1 = z2.string().regex(/^0x[0-9a-fA-F]{64}$/);
var version = z2.enum(["V1", "V2.1"]);
var path = z2.enum(["RUN003_PATH_A", "RUN003_PATH_B"]);
var cost = z2.strictObject({
  grossRaw: uint,
  monitoringAndCallbackRaw: uint,
  estimatedFills: uint,
  gasPriceWei: uint,
  gasUnits: uint,
  replenishGasUnits: uint,
  replenishEvery: uint,
  tokenRawPerNative: uint,
  feeBps: uint,
  partnerShareBps: uint,
  dexImpactRaw: uint,
  maxGasPriceWei: uint,
  maxExecCostBps: uint
});
var forecast = z2.strictObject({
  periods: z2.int().min(1).max(1e4),
  hotBufferSlices: z2.int().nonnegative(),
  orderRaw: uint,
  intervalSeconds: uint,
  apyBps: uint,
  performanceFeeBps: uint,
  depositGasRaw: uint,
  redeemGasRaw: uint
});
var coordinate = z2.strictObject({
  chainId: z2.int().positive(),
  blockNumber: digits.nullable(),
  timestamp: digits.nullable()
});
var snapshot = z2.strictObject({
  reserve0: uint,
  reserve1: uint,
  decimals: z2.int().min(0).max(255),
  coordinate
});
var claim = z2.strictObject({
  strategyId: z2.string(),
  vault: address,
  owner: address,
  status: z2.int().min(0).max(6),
  remainingTokenIn: digits,
  claimableTokenOut: digits,
  idleShares: digits.optional()
});
var monitor = z2.strictObject({
  id: digits,
  version: digits,
  seq: digits,
  pending: z2.boolean(),
  riskRequestId: z2.string(),
  active: z2.boolean(),
  dynamicSubscriptions: z2.boolean(),
  debt: digits.nullable(),
  credit: digits.nullable(),
  nativeBalance: digits.nullable(),
  coordinate
});
var spec = z2.strictObject({
  name: z2.string(),
  chainId: digits,
  target: address,
  topic0: digits,
  topic1: digits,
  topic2: digits,
  topic3: digits
});
var simulated = z2.strictObject({
  base: z2.strictObject({
    id: digits,
    version: digits,
    seq: digits,
    status: z2.int().min(0).max(6),
    debt: digits.nullable(),
    credit: digits.nullable(),
    nativeBalance: digits.nullable().optional(),
    hotBufferInRaw: digits,
    idleShares: digits,
    idlePrincipalCostRaw: digits,
    estimatedIdleAssetsRaw: digits.nullable(),
    estimateKnown: z2.boolean(),
    claimableInRaw: digits,
    claimableOutRaw: digits,
    coordinate
  }).nullable(),
  lasna: monitor.nullable(),
  filterSpecs: z2.array(spec).max(8).optional()
});
var ruleForm = z2.strictObject({
  amountPerExecution: z2.string(),
  maxTotalSpend: z2.string(),
  maxExecutions: z2.string(),
  minInterval: z2.string(),
  minReserve0Floor: z2.string(),
  minReserve1Floor: z2.string(),
  maxReserveDropBps: z2.string(),
  slippageBps: z2.string(),
  maxReferenceAge: z2.string(),
  maxConsecutiveFailures: z2.string(),
  maxWhaleSellAmount: z2.string(),
  maxWhaleBuyAmount: z2.string(),
  pauseOnWhaleBuy: z2.boolean(),
  maxMonitoredEvents: z2.string()
});
var small = z2.int().nonnegative();
var raw = z2.union([digits, small]);
var policy = z2.strictObject({
  rules: z2.strictObject({
    ...Object.fromEntries(
      Object.keys(ruleForm.shape).filter((k) => k !== "pauseOnWhaleBuy").map((k) => [k, raw])
    ),
    pauseOnWhaleBuy: z2.boolean()
  }),
  tokenIn: address,
  tokenOut: address,
  rollingWindowBlocks: raw,
  maxPoolImpactBps: raw,
  effectiveFeeBps: raw,
  limitsVersion: raw,
  pair: address,
  adapter: address,
  yieldAdapter: address,
  hotBufferSlices: raw,
  yieldPerformanceFeeBps: raw,
  maxNetSellRaw: raw,
  maxGasPriceWei: raw,
  maxCronTriggers: raw,
  partnerId: idV1,
  partnerShareBps: raw
});
function need(v, field) {
  if (v === void 0) throw Error("Required: " + field);
  return v;
}
function json(value) {
  return JSON.stringify(
    value,
    (_, v) => typeof v === "bigint" ? v.toString() : v
  );
}
function envelope(dataSource, protocolVersion, observations, payload) {
  return {
    dataSource,
    protocolVersion,
    observedAt: (/* @__PURE__ */ new Date()).toISOString(),
    observations,
    ...payload
  };
}

// src/archive.ts
function audit(path2, format) {
  const { statement, brief } = settleAndReport({ archivePath: path2 });
  const risk = statement.rows.find((r) => r.group === 1);
  const receipt2 = archiveInput.receipt(
    path2 === "A" ? "recovery-pause-receipt" : "sell-risk-receipt"
  );
  const start = archiveInput.receipt(
    path2 === "A" ? "drain-receipt" : "sell-swap-receipt"
  );
  const incident = {
    riskRequestId: path2 === "A" ? null : receipt2.events.find((e) => e.name === "StrategyControl")?.args.riskRequestId,
    evidence: brief.evidence,
    hops: risk.hops,
    protectedRaw: risk.protected,
    protectedDisplay: risk.protected === null ? null : usdText(risk.protected),
    protectedMUSDC: risk.protected === null ? null : formatUnits3(risk.protected, 6),
    debitRaw: risk.cash,
    feeRaw: risk.fee,
    latencySeconds: path2 === "B" && receipt2.timestamp !== null && start.timestamp !== null ? receipt2.timestamp - start.timestamp : null
  };
  const window = Object.fromEntries(
    [archiveInput.baseChain, archiveInput.lasnaChain].map((chain) => {
      const blocks = statement.observations.filter((o) => o.chainId === chain && o.blockNumber !== null).map((o) => BigInt(o.blockNumber)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      return [chain, { from: blocks[0], to: blocks.at(-1) }];
    })
  );
  const common = { strategyId: statement.id, window, incident, format };
  if (format === "CSV") {
    const cols = [
      "strategyId",
      "tag",
      "principalDeltaRaw",
      "assetDeltaRaw",
      "feeRaw",
      "coordinates",
      "dataSource",
      "window"
    ];
    const rows = statement.rows.map((r) => [
      r.id,
      r.tag,
      r.cash,
      r.output,
      r.fee,
      json(r.hops),
      "ARCHIVE_RUN003",
      json(window)
    ]);
    const csv = [cols, ...rows].map(
      (row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(",")
    ).join("\r\n");
    return envelope("ARCHIVE_RUN003", "V1", statement.observations, {
      ...common,
      csv
    });
  }
  return envelope("ARCHIVE_RUN003", "V1", statement.observations, {
    ...common,
    ...format === "JSON" ? { rows: statement.rows, brief } : { brief }
  });
}
function archiveState(path2) {
  const statement = buildLedger(path2 === "B", archiveInput);
  const book = archiveInput.event(
    path2 === "A" ? "fill-1" : "sell-cancel",
    "StrategyControl"
  );
  const tanks = archiveTanks(path2);
  const base = {
    id: statement.id,
    status: statement.status,
    seq: String(book.controlSeq),
    version: String(book.configVersion),
    debt: tanks.base.debt
  };
  const dual = observeStrategy(base, {
    id: base.id,
    version: base.version,
    seq: null,
    active: false,
    dynamicSubscriptions: false,
    pending: false,
    riskRequestId: "",
    nativeBalance: tanks.lasna.nativeBalance,
    credit: tanks.lasna.reserves,
    debt: tanks.lasna.debt
  });
  return envelope(
    "ARCHIVE_RUN003",
    "V1",
    [
      ...statement.observations,
      ...Object.values(tanks).map((t) => ({
        chainId: t.chainId,
        blockNumber: t.blockNumber,
        timestamp: null
      }))
    ],
    {
      strategyId: statement.id,
      base,
      dual,
      tanks,
      filterEvidence: archiveFilters(path2),
      pauseWindow: path2 === "A" ? readRun003().window : null
    }
  );
}
function proof(path2) {
  return {
    ...audit(path2, "JSON"),
    origin: archiveInput.receipt(
      path2 === "A" ? "drain-receipt" : "sell-swap-receipt"
    ),
    confirmation: archiveInput.receipt(
      path2 === "A" ? "recovery-pause-receipt" : "sell-risk-receipt"
    ),
    trace: path2 === "A" ? drain_reactive_trace_default : archiveInput.run.calls.find((c) => c.method === "onRiskAlert"),
    filters: archiveFilters(path2)
  };
}

// src/index.ts
var server = new McpServer({
  name: "defi-strategy-guardian",
  version: "1.0.0"
});
var baseChain = networks_default.baseSepolia.chainId;
var boundaries = "\u9ED8\u8BA4\u7EAF\u6258\u7BA1\u3002\u98CE\u63A7\u53EF\u51BB\u7ED3\u5C1A\u672A\u82B1\u8D39\u7684\u672C\u91D1\uFF0C\u4E0D\u80FD\u4FDD\u8BC1\u6D88\u606F\u51C6\u65F6\u5230\u8FBE\u6216\u4EA4\u6613\u65E0\u635F\u3002\u5DF2\u8D2D\u8D44\u4EA7\u7531\u7528\u6237\u627F\u62C5\u4EF7\u683C\u98CE\u9669\uFF0C\u4E0D\u4EE3\u5BA2\u5356\u5E01\uFF0C\u4E0D\u80FD\u8BC6\u522B\u6216\u963B\u6B62\u4EE3\u7801\u7EA7\u8C94\u8C85\u3002\u4E3B\u52A8\u542F\u7528\u751F\u606F\u53EF\u80FD\u4E8F\u635F\u6216\u6682\u65F6\u65E0\u6CD5\u8D4E\u56DE\uFF1B\u7EC8\u6001\u53EF\u5148\u9886\u53D6\u53EF\u7528\u8D44\u4EA7\uFF0C\u518D\u8865\u9886\u6216\u9886\u53D6\u539F\u59CB\u4EFD\u989D\u3002";
function result(value) {
  const text = json(value);
  return {
    content: [{ type: "text", text }],
    structuredContent: JSON.parse(text)
  };
}
var register = (name, description, schema, handle) => {
  server.registerTool(
    name,
    {
      description,
      inputSchema: schema,
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const output = await handle(args);
        if (name === "guardian_prepare_transaction") {
          const {
            dataSource,
            protocolVersion,
            observedAt,
            observations,
            ...transaction
          } = output;
          return {
            ...result(transaction),
            _meta: { dataSource, protocolVersion, observedAt, observations }
          };
        }
        return result(output);
      } catch (error) {
        const a = args;
        const archived = String(a.mode ?? a.path).startsWith("RUN003") || name === "guardian_scan_pool" && (!a.mode || a.mode === "ARCHIVE");
        const source = archived ? "ARCHIVE_RUN003" : a.mode === "LIVE" ? "ONCHAIN_LIVE" : "SIMULATED";
        const message = error instanceof Error && !error.message.includes("http") ? error.message.slice(0, 500) : "Read or validation failed";
        return {
          ...result(
            envelope(
              source,
              a.protocolVersion === "V2.1" || a.mode === "SIMULATED" ? "V2.1" : "V1",
              [],
              { error: message }
            )
          ),
          isError: true
        };
      }
    }
  );
};
register(
  "guardian_scan_pool",
  "Inspect a V2 pair. Raw amounts use the corresponding token's smallest unit.",
  z3.strictObject({
    protocolVersion: version.default("V1"),
    mode: z3.enum(["ARCHIVE", "SNAPSHOT", "LIVE"]).default("ARCHIVE"),
    pair: address.optional(),
    chainId: z3.int().positive().default(baseChain),
    snapshot: snapshot.optional(),
    orderRaw: uint.optional(),
    cost: cost.optional(),
    yield: forecast.optional()
  }),
  async (a) => {
    const target = a.mode === "ARCHIVE" ? a.pair ?? pair : need(a.pair, "pair");
    let pool, observation, source;
    if (a.mode === "ARCHIVE") {
      if (target.toLowerCase() !== pair.toLowerCase() || a.chainId !== baseChain || a.protocolVersion !== "V1")
        throw Error("Run 003 is a V1 Base Sepolia controlled pool");
      const c = archiveInput.event("start", "StrategyControl"), r = archiveInput.receipt("start");
      pool = {
        reserve0: BigInt(String(c.baselineReserve0)),
        reserve1: BigInt(String(c.baselineReserve1)),
        decimals: 18
      };
      observation = {
        chainId: baseChain,
        blockNumber: String(r.block),
        timestamp: String(r.timestamp)
      };
      source = "ARCHIVE_RUN003";
    } else if (a.mode === "SNAPSHOT") {
      pool = need(a.snapshot, "snapshot");
      if (pool.coordinate.chainId !== a.chainId)
        throw Error("Snapshot chain mismatch");
      observation = pool.coordinate;
      source = "SIMULATED";
    } else {
      pool = await readPool(target, a.chainId);
      observation = {
        chainId: a.chainId,
        blockNumber: pool.blockNumber,
        timestamp: pool.timestamp
      };
      source = "ONCHAIN_LIVE";
    }
    const metrics = scanPool(
      pool.reserve0,
      pool.reserve1,
      pool.decimals,
      a.orderRaw
    );
    return envelope(source, a.protocolVersion, [observation], {
      pair: target,
      pool,
      metrics,
      recommendedThreshold: {
        basis: "post-trade spot down 2%",
        sellRaw: metrics.postTradeSpot2pct,
        dataSource: "ESTIMATED"
      },
      cost: a.cost ? executionEconomics(a.cost) : null,
      yield: a.yield ? yieldBreakEven(a.yield) : null
    });
  }
);
var compileSchema = z3.strictObject({
  protocolVersion: version,
  vault: address,
  chainId: z3.int().positive().default(baseChain),
  direction: z3.enum(["ACCUMULATE", "DISTRIBUTE"]).optional(),
  route: z3.strictObject({
    pair: address,
    token0: address,
    token1: address,
    riskAsset: address,
    yieldAsset: address.optional()
  }).optional(),
  intent: z3.string().min(1).max(256).optional(),
  form: ruleForm.optional(),
  maxCronTriggers: uint.optional(),
  watchedSources: z3.array(z3.strictObject({
    originChainId: uint,
    sourceContract: address,
    sourceKind: z3.int().min(0).max(4),
    guardAction: z3.int().min(1).max(3),
    threshold: uint,
    reference0: uint.prefault("0"),
    reference1: uint.prefault("0"),
    vesting: z3.boolean().default(false),
    startAfterBlock: uint
  })).max(4).optional(),
  policy: policy.optional(),
  depositRaw: uint.optional(),
  activationFeeWei: uint.prefault("0"),
  cost: cost.optional(),
  yield: forecast.optional()
});
function compile(a) {
  assertStructuredIntent(a.intent);
  const intentDirection = a.intent?.trim().toUpperCase();
  const explicit = intentDirection === "ACCUMULATE" || intentDirection === "DISTRIBUTE" ? intentDirection : void 0;
  const direction = a.direction ?? explicit;
  if (explicit && direction !== explicit || direction === "DISTRIBUTE" && a.intent && !explicit)
    throw Error("Conflicting direction");
  if (a.protocolVersion === "V1") {
    if (a.watchedSources?.length) throw Error("Watched sources require V2.1 with Sentinel extension");
    if (direction === "DISTRIBUTE")
      throw Error("DISTRIBUTE requires an independent V2.1 route");
    if (a.chainId !== baseChain) throw Error("V1 targets Base Sepolia");
    const c2 = compilePolicyAndPrepare(
      {
        version: "V1",
        form: need(a.form, "form"),
        maxCronTriggers: need(a.maxCronTriggers, "maxCronTriggers")
      },
      a.vault
    );
    const cost2 = a.cost ? executionEconomics({
      ...a.cost,
      grossRaw: c2.rules.amountPerExecution,
      feeBps: 10n,
      partnerShareBps: 0n
    }) : null;
    return {
      policyHash: c2.hash,
      normalized: c2.rules,
      cost: cost2,
      forecast: null,
      allowed: !cost2 || cost2.costAllowed && cost2.gasAllowed
    };
  }
  const depositRaw = need(a.depositRaw, "depositRaw");
  let policy2 = compileV2(need(a.policy, "policy"), depositRaw);
  if (direction || policy2.pair.toLowerCase() === pair.toLowerCase()) {
    const route = policy2.pair.toLowerCase() === pair.toLowerCase() ? { pair, token0: usd, token1: weth, riskAsset: weth } : need(a.route, "route");
    if (direction === "DISTRIBUTE" && route.token0.toLowerCase() === usd.toLowerCase())
      throw Error(
        "PAIR_DIRECTION_MISMATCH: distribution requires the asset as input"
      );
    policy2 = directionalPolicy(policy2, direction ?? "ACCUMULATE", route);
  }
  const c = compilePolicyAndPrepare(
    {
      version: "V2.1",
      chainId: a.chainId,
      watchedSources: a.watchedSources,
      policy: policy2,
      depositRaw: need(a.depositRaw, "depositRaw"),
      activationFeeWei: a.activationFeeWei,
      cost: a.cost,
      yield: a.yield
    },
    a.vault
  );
  return {
    policyHash: c.hash,
    crossChainBundleHash: c.crossChainBundleHash,
    watchedSources: c.watchedSources,
    direction: direction ?? "ACCUMULATE",
    pressureAsset: policy2.tokenOut,
    pressureConvention: "The frozen Guardian measures net sales in pair token1 units. Configure whale thresholds in the actual pair orientation.",
    normalized: c.policy,
    cost: c.cost ?? null,
    forecast: c.forecast ?? null,
    allowed: c.transaction !== null
  };
}
register(
  "guardian_compile_policy",
  "Compile a structured policy. For a frozen vector supply its exact chainId and vault. Cost and yield are estimates only when assumptions are provided.",
  compileSchema,
  (a) => envelope(
    "SIMULATED",
    a.protocolVersion,
    [{ chainId: a.chainId, blockNumber: null, timestamp: null }],
    {
      ...compile(a),
      boundaries,
      assumptions: "Absent projections are unknown. V1 is pure escrow."
    }
  )
);
register(
  "guardian_get_strategy_state",
  "Read archived paths, live V1 historical IDs, or supplied V2.1 simulated chain observations. Null chain inputs represent a timeout.",
  z3.strictObject({
    mode: z3.enum(["RUN003_PATH_A", "RUN003_PATH_B", "LIVE", "SIMULATED"]),
    strategyId: z3.string().optional(),
    snapshot: simulated.optional(),
    fuelPerCycle: z3.strictObject({ base: uint, lasna: uint }).optional(),
    reanchor: z3.strictObject({
      vault: address,
      pausedAt: uint,
      reserve0: uint,
      reserve1: uint,
      floor0: uint,
      floor1: uint,
      netSell: uint,
      maxNetSell: uint
    }).optional()
  }),
  async (a) => {
    if (a.reanchor && a.mode !== "SIMULATED")
      throw Error("Reanchor requires V2.1 Base snapshot");
    if (a.mode.startsWith("RUN003")) {
      const path2 = a.mode === "RUN003_PATH_A" ? "A" : "B";
      return {
        ...archiveState(path2),
        runway: fuelRunways(archiveTanks(path2), a.fuelPerCycle)
      };
    }
    if (a.mode === "SIMULATED") {
      const { base: b2, lasna: l2 } = need(a.snapshot, "snapshot");
      if (b2 && l2 && b2.id !== l2.id || a.strategyId && [b2, l2].some((x) => x && x.id !== a.strategyId))
        throw Error("Strategy ID mismatch");
      if (b2 && b2.coordinate.chainId !== baseChain || l2 && l2.coordinate.chainId !== networks_default.reactiveLasna.chainId)
        throw Error("Snapshot chain mismatch");
      const tanks2 = {
        base: {
          nativeBalance: b2?.nativeBalance ?? null,
          reserves: b2?.credit ?? null,
          debt: b2?.debt ?? null,
          known: b2?.credit != null && b2.debt !== null
        },
        lasna: {
          reserves: l2?.credit ?? null,
          debt: l2?.debt ?? null,
          nativeBalance: l2?.nativeBalance ?? null,
          known: l2?.credit != null && l2.debt !== null
        }
      };
      return envelope(
        "SIMULATED",
        "V2.1",
        [
          b2?.coordinate ?? { chainId: baseChain, available: false },
          l2?.coordinate ?? {
            chainId: networks_default.reactiveLasna.chainId,
            available: false
          }
        ],
        {
          dual: observeStrategy(b2, l2),
          base: b2 && {
            ...b2,
            estimatedIdleAssetsRaw: b2.estimateKnown ? b2.estimatedIdleAssetsRaw : null
          },
          lasna: l2,
          tanks: tanks2,
          runway: fuelRunways(tanks2, a.fuelPerCycle),
          reanchor: a.reanchor && b2?.coordinate.timestamp ? reanchorProposal(BigInt(b2.id), a.reanchor.vault, b2.status, {
            ...a.reanchor,
            nowTimestamp: BigInt(b2.coordinate.timestamp)
          }) : null,
          filterEvidence: l2 ? a.snapshot?.filterSpecs ?? null : null
        }
      );
    }
    const id = idV1.parse(a.strategyId);
    const [b, l] = await Promise.all([
      baseState(null, id).catch(() => null),
      lasnaState().catch(() => null)
    ]);
    const filters = l ? await readFilterSpecs(l.blockNumber).catch(() => null) : null;
    const dual = observeStrategy(
      b?.strategy ? {
        id,
        version: String(b.strategy.configVersion),
        seq: String(b.seq),
        status: b.strategy.status,
        debt: b.debt?.toString() ?? null
      } : null,
      l ? {
        ...l,
        version: String(l.version),
        seq: String(l.seq),
        debt: l.debt?.toString() ?? null,
        credit: l.credit?.toString() ?? null,
        nativeBalance: l.nativeBalance?.toString() ?? null
      } : null
    );
    const tanks = {
      base: {
        payer: vault,
        nativeBalance: b?.nativeBalance ?? null,
        provider: networks_default.baseSepolia.callbackProxy,
        reserves: b?.credit ?? null,
        debt: b?.debt ?? null,
        known: b?.known ?? false
      },
      lasna: {
        payer: guardian,
        provider: networks_default.reactiveLasna.systemContract,
        nativeBalance: l?.nativeBalance ?? null,
        reserves: l?.credit ?? null,
        debt: l?.debt ?? null,
        known: l?.known ?? false
      }
    };
    return envelope(
      "ONCHAIN_LIVE",
      "V1",
      [
        b?.observation ?? { chainId: baseChain, available: false },
        l?.observation ?? {
          chainId: networks_default.reactiveLasna.chainId,
          available: false
        }
      ],
      {
        strategyId: id,
        base: b?.strategy ?? null,
        lasna: l,
        dual,
        filterEvidence: filters,
        tanks,
        runway: fuelRunways(tanks, a.fuelPerCycle)
      }
    );
  }
);
register(
  "guardian_get_audit_statement",
  "Export a Run 003 statement with exact raw integers and chain-specific evidence.",
  z3.strictObject({
    path,
    format: z3.enum(["JSON", "CSV", "MORNING_BRIEFING"]).default("JSON")
  }),
  (a) => audit(a.path === "RUN003_PATH_A" ? "A" : "B", a.format)
);
register(
  "guardian_prepare_transaction",
  "Encode one unsigned Base Sepolia call. Claims require matching owner and terminal strategy evidence.",
  z3.strictObject({
    protocolVersion: version,
    action: z3.enum([
      "depositTo",
      "approve",
      "create",
      "topUpStrategy",
      "pause",
      "resume",
      "cancel",
      "withdrawFunds",
      "claimRawYieldShares"
    ]),
    vault: address.optional(),
    side: z3.enum(["base", "lasna"]).optional(),
    deployment: z3.strictObject({ registry: address, guardian: address }).optional(),
    token: address.optional(),
    amount: uint.optional(),
    strategyId: z3.string().optional(),
    owner: address.optional(),
    claimSnapshot: claim.optional(),
    create: compileSchema.optional()
  }),
  async (a) => {
    if (a.action === "depositTo") {
      const tx = prepareFuelDeposit(
        a.protocolVersion,
        need(a.side, "side"),
        need(a.amount, "amount"),
        a.deployment
      );
      return envelope(
        "SIMULATED",
        a.protocolVersion,
        [{ chainId: tx.chainId, blockNumber: null, timestamp: null }],
        tx
      );
    }
    if (!a.vault) throw Error("Required: vault");
    let fn, to = a.vault, args, value = 0n, hash, source = "SIMULATED";
    const observations = [
      { chainId: baseChain, blockNumber: null, timestamp: null }
    ];
    if (a.action === "approve") {
      fn = "approve";
      to = need(a.token, "token");
      args = [a.vault, need(a.amount, "amount")];
    } else if (a.action === "create") {
      const draft = need(a.create, "create");
      if (draft.protocolVersion !== a.protocolVersion || draft.chainId !== baseChain || draft.vault.toLowerCase() !== a.vault.toLowerCase())
        throw Error("Create domain mismatch");
      const c = compile(draft);
      if (!c.allowed) throw Error("Cost gate blocked");
      hash = c.policyHash;
      const v1 = a.protocolVersion === "V1";
      fn = v1 ? "createAndActivateStrategy" : "createStrategy";
      args = v1 ? [c.normalized] : [c.normalized, need(draft.depositRaw, "depositRaw")];
      value = v1 ? 0n : draft.activationFeeWei;
    } else {
      const raw2 = need(a.strategyId, "strategyId"), id = a.protocolVersion === "V1" ? idV1.parse(raw2) : uint.parse(raw2);
      fn = {
        pause: "pauseStrategy",
        resume: "resumeStrategy",
        cancel: "cancelStrategy"
      }[a.action] ?? a.action;
      args = a.action === "topUpStrategy" ? [id, need(a.amount, "amount")] : [id];
      if (fn === "withdrawFunds" || fn === "claimRawYieldShares") {
        const owner = need(a.owner, "owner");
        let claim2 = a.claimSnapshot;
        if (!claim2 && a.protocolVersion === "V1" && a.vault.toLowerCase() === vault.toLowerCase()) {
          const b = await baseState(null, id);
          source = "ONCHAIN_LIVE";
          observations[0] = b.observation;
          if (b.strategy)
            claim2 = {
              strategyId: raw2,
              vault: a.vault,
              owner: b.strategy.owner,
              status: b.strategy.status,
              remainingTokenIn: String(b.strategy.remainingTokenIn),
              claimableTokenOut: String(b.strategy.claimableTokenOut)
            };
        }
        if (!claim2 || claim2.strategyId.toLowerCase() !== raw2.toLowerCase() || claim2.vault.toLowerCase() !== a.vault.toLowerCase())
          throw Error("Matching historical claim evidence required");
        const balance = fn === "claimRawYieldShares" ? {
          ...claim2,
          remainingTokenIn: claim2.idleShares ?? "0",
          claimableTokenOut: "0"
        } : claim2;
        if (!canClaim(balance, owner))
          throw Error(
            "Owner, terminal status or claimable balance check failed"
          );
      }
    }
    return envelope(source, a.protocolVersion, observations, {
      ...unsignedCall(a.protocolVersion, to, fn, args, value),
      policyHash: hash,
      warnings: [
        "Unsigned. Verify chain, recipient, current state and allowances before wallet confirmation."
      ]
    });
  }
);
var resources = [
  ["path-a", "guardian://proofs/run003/path-a", () => proof("A")],
  ["path-b", "guardian://proofs/run003/path-b", () => proof("B")],
  [
    "manifest",
    "guardian://contracts/v2.1/manifest",
    () => ({
      manifest: manifest_default,
      vectors: {
        chainId: policy_vectors_default.chainId,
        vault: policy_vectors_default.vault,
        domain: policy_vectors_default.domain,
        cases: policy_vectors_default.cases.map(({ name, hash }) => ({ name, hash }))
      }
    })
  ],
  ["safety", "guardian://specs/safety-boundaries", () => ({ boundaries })]
];
for (const [name, uri, read] of resources)
  server.registerResource(name, uri, { mimeType: "application/json" }, () => ({
    contents: [{ uri, mimeType: "application/json", text: json(read()) }]
  }));
server.registerPrompt(
  "morning_safety_briefing",
  {
    description: "Three evidence-bound sentences",
    argsSchema: { path }
  },
  ({ path: path2 }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Call guardian_get_audit_statement for ${path2}, MORNING_BRIEFING. Translate as a read-only reporter in exactly three sentences: observed fills, protection, and evidence limits. Copy the amounts, source and window; never invent amounts or causation.`
        }
      }
    ]
  })
);
server.registerPrompt(
  "pre_trade_risk_check",
  { description: "Inspect, compile and prepare without signing" },
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: "Use guardian_scan_pool \u2192 guardian_compile_policy \u2192 guardian_prepare_transaction in that order. Respect the cost gates and read guardian://specs/safety-boundaries. Stop on missing evidence or a rejected policy. Return only the unsigned proposal for wallet review."
        }
      }
    ]
  })
);
await server.connect(new StdioServerTransport());
