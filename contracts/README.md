# Contract versions

Base holds the user assets and makes the last eligibility check. Lasna observes events and requests actions. All public pool experiments use controlled fixtures.

| Generation | Main contracts and runtime | Verification |
|---|---|---|
| Spike | Base endpoint 1,748 B and Lasna receiver 2,881 B in [src/spike](src/spike/) | [Run 001 public round trip](../evidence/runs/run-001-spike/README.md) |
| V1 | [StrategyVault](src/vault/StrategyVault.sol) 12,854 B and [StrategyGuardianReactive](src/reactive/StrategyGuardianReactive.sol) 9,233 B | Run 003. Local pre-swap reserve check, single active strategy, versioned callbacks and matching subscription filters. |
| V2.1 | [StrategyVaultV2](src/v2/vault/StrategyVaultV2.sol) 24,419 B, shared Primary 18,882 B, pool registry 10,771 B | Strategy accounting, hot and yield buckets, adapter and execution libraries. [ABI and policy vectors](artifacts-v2/README.md) |
| V2.2 | [SentinelVault and Router](src/v22/SentinelSignalRouter.sol) 24,534 B / 22,313 B. [CrossChainSentinelReactive](src/v22/CrossChainSentinelReactive.sol) 12,787 B. | Run 004 closed 1/3. [Run 004B](../docs/run-004b/BENCHMARK.md) finalized 3/3 with a 750k Primary and 500k Sentinel. [Deployed runtime sizes](../evidence/run-004b/verified-deployment.json) |
| V3 | [StrategyVaultV3](src/v3/StrategyVaultV3.sol) 17,738 B, Router 15,297 B, binding Sentinel 13,352 B | Local Permit2 witness with separate Lasna confirmation, four roles, guarded yield recovery, per-chain fee pool. [Tests and runtime breakdown](../docs/v3-local.md) |

[Complete implementation and library size table](#archived-contract-runtime-sizes) · [Network configuration](../config/networks.json) · [Deployment registry](../evidence/deployments.json)

From the repository root, initialize dependencies and run the pinned compiler with Foundry. Once Solidity 0.8.29 is cached, add `--offline` to build and test.

```sh
git submodule update --init --recursive
(cd contracts && forge build --sizes && forge test --fuzz-seed 0x4001)
(cd contracts && forge test --match-path 'test/v3/*.t.sol' --fuzz-seed 0x4001)
python3 scripts/run004-sealed.py --portable | diff - docs/run-004b/portable-digests.txt
```

The digest covers historical Run 004, frozen sources, exported vectors and compiler objects including ABI and link references. The root gitlinks pin Forge Std, OpenZeppelin and the Omni SDK. [Submodule origins](../.gitmodules) · [Compiler configuration](foundry.toml)

## Archived contract runtime sizes

These are historical measurements predating the local attach-operator upgrade. Measured deployed bytecode with Solidity 0.8.29, Cancun, optimizer 200. The EIP-170 ceiling is 24,576 bytes. Interfaces and abstract storage definitions have no deployable runtime.

| Version or role | Component | Runtime bytes |
|---|---|---:|
| V2.2 | [CrossChainSentinelReactive](src/v22/CrossChainSentinelReactive.sol) | 12,459 |
| V2.2 | [SentinelSignalRouter](src/v22/SentinelSignalRouter.sol) | 22,313 |
| V2.2 | [SentinelVault](src/v22/SentinelSignalRouter.sol) | 24,534 |
| V2.2 | [SentinelPolicy](src/v22/SentinelTypes.sol) | 85 |
| V2.2 base and dependencies | [UniswapV2Adapter](src/v2/adapters/UniswapV2Adapter.sol) | 1,947 |
| V2.2 base and dependencies | [PoolGuardianReactiveV2](src/v2/guardian/PoolGuardianReactiveV2.sol) | 18,882 |
| V2.2 base and dependencies | [MockERC4626YieldVault](src/v2/mocks/MockERC4626YieldVault.sol) | 5,217 |
| V2.2 base and dependencies | [PoolRiskRegistry](src/v2/registry/PoolRiskRegistry.sol) | 10,771 |
| V2.2 base and dependencies | [ExecutionControlLib](src/v2/types/ExecutionControlLib.sol) | 3,662 |
| V2.2 base and dependencies | [PolicyStore](src/v2/types/StrategyTypesV2.sol) | 1,723 |
| V2.2 base and dependencies | [Tanks](src/v2/types/StrategyTypesV2.sol) | 85 |
| V2.2 base and dependencies | [StrategyVaultV2](src/v2/vault/StrategyVaultV2.sol) | 24,419 |
| V2.2 base and dependencies | [IdleYieldManager](src/v2/yield/IdleYieldManager.sol) | 3,783 |
| V2.2 base and dependencies | [BucketAccounting](src/v2/yield/YieldBuckets.sol) | 2,768 |
| Controlled pools and assets | [MockERC20](src/amm/MockERC20.sol) | 1,896 |
| Controlled pools and assets | [TestAMMPair](src/amm/TestAMMPair.sol) | 5,297 |
| V2.2 origin fixtures | [RehearsalPool](script/v22/TriggerL1ShockRehearsal.s.sol) | 1,133 |
| V2.2 origin fixtures | [RehearsalVesting](script/v22/TriggerL1ShockRehearsal.s.sol) | 550 |
| V3 local | [BindingSentinelV3](src/v3/BindingSentinelV3.sol) | 13,352 |
| V3 local | [ExecutionLibV3](src/v3/ExecutionLibV3.sol) | 2,061 |
| V3 local | [PolicyLibV3](src/v3/PolicyLibV3.sol) | 1,595 |
| V3 local | [SentinelRouterV3](src/v3/SentinelRouterV3.sol) | 15,297 |
| V3 local | [SharedFeePoolV3](src/v3/SharedFeePoolV3.sol) | 2,419 |
| V3 local | [StrategyVaultV3](src/v3/StrategyVaultV3.sol) | 17,738 |
| V3 local | [YieldRecoveryLibV3](src/v3/YieldRecoveryLibV3.sol) | 3,796 |
