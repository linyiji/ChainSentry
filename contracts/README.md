# Contract versions

Base holds the user assets and makes the last eligibility check. Lasna observes events and requests actions. All public pool experiments use controlled fixtures.

| Generation | Main contracts and runtime | Verification |
|---|---|---|
| Spike | Base endpoint 1,748 B and Lasna receiver 2,881 B in [src/spike](src/spike/) | [Run 001 public round trip](../evidence/runs/run-001-spike/README.md) |
| V1 | [StrategyVault](src/vault/StrategyVault.sol) 12,854 B and [StrategyGuardianReactive](src/reactive/StrategyGuardianReactive.sol) 9,233 B | Run 003. Local pre-swap reserve check, single active strategy, versioned callbacks and matching subscription filters. |
| V2.1 | [StrategyVaultV2](src/v2/vault/StrategyVaultV2.sol) 24,419 B, shared Primary 18,882 B, pool registry 10,771 B | Strategy accounting, hot and yield buckets, adapter and execution libraries. [ABI and policy vectors](artifacts-v2/README.md) |
| V2.2 | [SentinelVault and Router](src/v22/SentinelSignalRouter.sol) 24,534 B / 22,313 B. [CrossChainSentinelReactive](src/v22/CrossChainSentinelReactive.sol) 12,459 B | Frozen protocol. Run 004 public 1/3. Run 004B changes the deployment allowance for the Primary. |
| V3 | [StrategyVaultV3](src/v3/StrategyVaultV3.sol) 17,738 B, Router 15,297 B, binding Sentinel 13,352 B | Local Permit2 witness with separate Lasna confirmation, four roles, guarded yield recovery, per-chain fee pool. [Tests and runtime breakdown](../docs/v3-local.md) |

[Complete implementation and library size table](../README.md#contract-runtime-sizes) · [Network configuration](../config/networks.json) · [Deployment registry](../evidence/deployments.json)

From the repository root, initialize dependencies and run the pinned compiler with Foundry. Once Solidity 0.8.29 is cached, add `--offline` to build and test.

```sh
git submodule update --init --recursive
(cd contracts && forge build --sizes && forge test --fuzz-seed 0x4001)
(cd contracts && forge test --match-path 'test/v3/*.t.sol' --fuzz-seed 0x4001)
python3 scripts/run004-sealed.py --portable | diff - docs/run-004b/portable-digests.txt
```

The digest covers historical Run 004, frozen sources, exported vectors and compiler objects including ABI and link references. The root gitlinks pin Forge Std, OpenZeppelin and the Omni SDK. [Submodule origins](../.gitmodules) · [Compiler configuration](foundry.toml)
