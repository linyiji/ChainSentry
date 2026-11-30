# ChainSentry

[Live Website](https://chain-sentry-azure.vercel.app/) · [Interactive Workbench](https://chain-sentry-azure.vercel.app/prototype)

[中文完整产品报告](docs/PRODUCT_STATUS_ZH.md) · [90-second evidence guide](JUDGE.md) · [Product overview / 产品蓝皮书](docs/PRODUCT_OVERVIEW.md) · [Documentation index](#documentation)

ChainSentry protects the **next scheduled trade**. When liquidity leaves a pool on another chain, Reactive Lasna can ask a Base vault to stop spending. The vault also checks local reserves before each swap. In one controlled Unichain Sepolia withdrawal, Base paused the strategy with **zero installment spend**. The source and destination block timestamps were **one second apart**. [Three transaction receipts](JUDGE.md)

## Verification status

<!-- run004-status-start -->
**Run 004 is PARTIAL_LIVE (1/3). Product signing is locked.** All three demo strategies closed, users claimed 360 mUSDC, and 155 transactions reconciled across four accounts with zero unexplained wei. All three service payers had zero debt at their respective closing blocks. [Benchmark](docs/run-004/BENCHMARK.md) · [Finalized close](evidence/run-004/finalized-close.json) · [Transaction ledger](evidence/run-004/cost-ledger.json)
<!-- run004-status-end -->

| Release | Evidence | What it establishes |
|---|---|---|
| Run 001 | Public testnets | A ping, a Lasna dispatch and a Base callback link to one counter increment. [Spike](evidence/runs/run-001-spike/README.md) |
| Run 003 | Public testnets, archived | A sell shock paused the strategy in 1 s with 10.00 mUSDC remaining. A separate 25% proportional drain went unforwarded. Base's local reserve check stopped the next order. [Both paths](evidence/runs/run-003-full-mvp/README.md) |
| Run 004 | Public testnets, A complete, B/C partial | Three strategies used controlled pools and test tokens. The recorded outcomes appear below. [Evidence directory](evidence/run-004/) |
| Run 004B | Local Anvil, 3/3 | Primary callback allowance 750k per ticket, Sentinel 500k. The public preflight stopped before signing. The Lasna planning scenario cost 3.1814932 lREACT against a 3.10 cap. Zero public transactions. [Local receipts](evidence/run-004b/SIMULATED/) · [Quote](evidence/run-004b/preflight-budget.json) |
| V3 | Local protocol tests | 17,738-byte vault, four roles, Permit2 witness, guarded yield recovery and per-chain fee pools. Public deployment is pending. [V3 verification](docs/v3-local.md) |

## Three risks, three different responses

The middle column describes the exposure without the Reactive action. The experiment collected protected testnet receipts. The unprotected trade and an eight-second polling interval are counterfactuals.

| Controlled scenario | Without a response | With ChainSentry, public Run 004 |
|---|---|---|
| A · Unichain pool reserves drop 22% | A scheduled order can remain eligible while remote liquidity has fallen, even at a similar spot price. | Lasna dispatched a hard stop. Base paused strategy 1 and debited 0 mUSDC. Full round passed, 1 s block-time difference. |
| B · Base yield pool reaches 92% utilization | Idle principal can remain exposed to redemption pressure. | 100 mUSDC moved to the hot buffer in 2 s, strategy still active. Subsequent cycles 34 and 66 failed under the fixed 500k callback allowance. |
| C · Transient Base shock clears | A hard pause can require an owner to resume and bind new monitoring rules. | Base cleared the alert in 1 s and skipped cycle 35. Owner nonce stayed 3 and reference count stayed 1. Cycle 67 failed. Hourly budget exhaustion remains unverified publicly. |

The measured seconds come from linked block timestamps on separate chains. Full-branch percentiles have one completed A sample and zero B/C samples. [Raw observations](evidence/run-004/benchmark-raw.json) · [Gas diagnostic](docs/run-004/callback-gas-diagnostic.md)

## Why Reactive?

| Design question | ChainSentry on Reactive | Operator-run polling bot | Application messaging via CCIP / LayerZero |
|---|---|---|---|
| What starts the workflow? | A subscribed pool log or Cron event | A scheduled RPC read or log query | A source application initiates a message |
| Where does the threshold run? | Solidity in the reactive execution environment | Operator process | Application-defined source or destination logic |
| Who delivers the action? | Reactive requests a callback through the destination proxy | A funded submitter sends a transaction | The configured messaging protocol delivers to the receiver |
| What must the vault still do? | Authenticate the route, match the strategy version and recheck eligibility and local depth | Authorize the submitter and apply vault rules | Authorize the message origin and apply vault rules |

Reactive lets this deployment subscribe to existing pool events without adding a sender to the pool. The table describes integration responsibilities. Only the ChainSentry path was benchmarked here. [Reactive contracts](https://dev.reactive.network/reactive-contracts) · [CCIP sender and receiver](https://docs.chain.link/ccip/evm/getting-started) · [LayerZero OApps](https://docs.layerzero.network/v2/concepts/layerzero-protocol-architecture)

```mermaid
flowchart LR
  U["Unichain controlled pool"] -->|Sync| S["Lasna shared Sentinel"]
  P["Base local pool"] -->|Risk event| S
  Y["Base yield adapter"] -->|Utilization| G["Lasna Primary Guardian"]
  C["Lasna Cron"] --> G
  S -->|Authorized shard callback| R["Base callback proxy and Router"]
  G -->|Authorized Primary callback| R
  R --> V["Base SentinelVault · final spend decision"]
  V -->|StrategyControl confirmation| S
  V -->|Lifecycle| G
  A["User or trading agent"] --> M["MCP · inspect, compile, prepare"]
  M -->|Unsigned calldata| W["Owner wallet · product signing gated"]
  W -.-> V
```

## Open the workbench

From a clone with Node 22.13+ and npm, run the following command. The landing page and recorded evidence open without credentials.

```sh
npm ci --prefix frontend && npm --prefix frontend run dev
```

Open [the local landing page](http://localhost:3000/), [bilingual workbench](http://localhost:3000/prototype) or [Run 003 archive](http://localhost:3000/archive). The prototype has seven workspaces: treasury overview, strategy management, creation, pool library, cross-chain Sentinel, stress drills and ledger. The wallet simulation is local. The product routes start at `/strategies`. For an agent client, run `npm ci --prefix mcp-server && npm --prefix mcp-server run build && node mcp-server/dist/index.js` after installing frontend dependencies. [Frontend routes and offline export](frontend/README.md) · [MCP client configuration](mcp-server/README.md)

## Contract runtime sizes

Measured deployed bytecode with Solidity 0.8.29, Cancun, optimizer 200. The EIP-170 ceiling is 24,576 bytes. Interfaces and abstract storage definitions have no deployable runtime.

| Version or role | Component | Runtime bytes |
|---|---|---:|
| V2.2 | [CrossChainSentinelReactive](contracts/src/v22/CrossChainSentinelReactive.sol) | 12,459 |
| V2.2 | [SentinelSignalRouter](contracts/src/v22/SentinelSignalRouter.sol) | 22,313 |
| V2.2 | [SentinelVault](contracts/src/v22/SentinelSignalRouter.sol) | 24,534 |
| V2.2 | [SentinelPolicy](contracts/src/v22/SentinelTypes.sol) | 85 |
| V2.2 base and dependencies | [UniswapV2Adapter](contracts/src/v2/adapters/UniswapV2Adapter.sol) | 1,947 |
| V2.2 base and dependencies | [PoolGuardianReactiveV2](contracts/src/v2/guardian/PoolGuardianReactiveV2.sol) | 18,882 |
| V2.2 base and dependencies | [MockERC4626YieldVault](contracts/src/v2/mocks/MockERC4626YieldVault.sol) | 5,217 |
| V2.2 base and dependencies | [PoolRiskRegistry](contracts/src/v2/registry/PoolRiskRegistry.sol) | 10,771 |
| V2.2 base and dependencies | [ExecutionControlLib](contracts/src/v2/types/ExecutionControlLib.sol) | 3,662 |
| V2.2 base and dependencies | [PolicyStore](contracts/src/v2/types/StrategyTypesV2.sol) | 1,723 |
| V2.2 base and dependencies | [Tanks](contracts/src/v2/types/StrategyTypesV2.sol) | 85 |
| V2.2 base and dependencies | [StrategyVaultV2](contracts/src/v2/vault/StrategyVaultV2.sol) | 24,419 |
| V2.2 base and dependencies | [IdleYieldManager](contracts/src/v2/yield/IdleYieldManager.sol) | 3,783 |
| V2.2 base and dependencies | [BucketAccounting](contracts/src/v2/yield/YieldBuckets.sol) | 2,768 |
| Controlled pools and assets | [MockERC20](contracts/src/amm/MockERC20.sol) | 1,896 |
| Controlled pools and assets | [TestAMMPair](contracts/src/amm/TestAMMPair.sol) | 5,297 |
| V2.2 origin fixtures | [RehearsalPool](contracts/script/v22/TriggerL1ShockRehearsal.s.sol) | 1,133 |
| V2.2 origin fixtures | [RehearsalVesting](contracts/script/v22/TriggerL1ShockRehearsal.s.sol) | 550 |
| V3 local | [BindingSentinelV3](contracts/src/v3/BindingSentinelV3.sol) | 13,352 |
| V3 local | [ExecutionLibV3](contracts/src/v3/ExecutionLibV3.sol) | 2,061 |
| V3 local | [PolicyLibV3](contracts/src/v3/PolicyLibV3.sol) | 1,595 |
| V3 local | [SentinelRouterV3](contracts/src/v3/SentinelRouterV3.sol) | 15,297 |
| V3 local | [SharedFeePoolV3](contracts/src/v3/SharedFeePoolV3.sol) | 2,419 |
| V3 local | [StrategyVaultV3](contracts/src/v3/StrategyVaultV3.sol) | 17,738 |
| V3 local | [YieldRecoveryLibV3](contracts/src/v3/YieldRecoveryLibV3.sol) | 3,796 |

## Reproduce the four regression suites

Initialize the pinned submodules with `git submodule update --init --recursive`. Install Foundry and make the pinned Solidity compiler available. From the repository root:

```sh
(cd contracts && forge test --fuzz-seed 0x4001 && forge build --sizes)
(cd frontend && npm ci && npm test && npm run lint && npm run build && ./node_modules/.bin/tsc --noEmit)
(cd mcp-server && npm ci && npm test)
node --test scripts/*.test.mjs && node frontend/scripts/frozen-inputs.mjs --check && bash scripts/compliance_check.sh
```

The verified baseline is 144 Foundry, 62 frontend/core, 10 MCP stdio and 17 operator/finalizer tests. To run the three-node **local** benchmark separately, use `node contracts/script/v2/lean-run.mjs --run004b-rounds` after the build. [Run 004B reproduction and budget](docs/run-004b/README.md)

## Documentation

| Reader | Start here |
|---|---|
| Judges | [90-second walkthrough](JUDGE.md) · [DoraHacks submission](docs/dorahacks/BUIDL_EN.md) · [Video script](docs/dorahacks/VIDEO_SCRIPT_EN.md) |
| Users and partners | [Product overview](docs/PRODUCT_OVERVIEW.md) · [中文产品报告](docs/PRODUCT_STATUS_ZH.md) · [Fee model](docs/fee-model.md) |
| Developers | [Contract versions](contracts/README.md) · [Frontend](frontend/README.md) · [MCP server](mcp-server/README.md) |
| Auditors | [Evidence index](evidence/README.md) · [Frozen V2 interfaces](contracts/artifacts-v2/README.md) · [V2.2 bindings](docs/sentinel-v22.md) · [Local V3 protocol](docs/v3-local.md) |
