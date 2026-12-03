# ChainSentry

![Powered by Reactive Network](https://img.shields.io/badge/Powered_by-Reactive_Network-406C4C) ![Solidity tests · 158](https://img.shields.io/badge/Solidity_tests-158-34513F) ![Frontend tests · 83](https://img.shields.io/badge/Frontend_tests-83-34513F) [![MIT License](https://img.shields.io/badge/License-MIT-58605C)](LICENSE)

**Reactive Cross-Chain Risk Guardrails for Autonomous DeFi Vaults**

**基于 Reactive Network 的原生跨链风控哨兵。用户本金留在 Base，池事件与风控指令跨链。**

ChainSentry subscribes to an existing pool’s reserve logs, evaluates each strategy on Reactive Lasna and pauses the next eligible Base order when its threshold is crossed. Users fund a single non-custodial vault on Base. The protocol funds the Lasna sentinels.

In public Run 004 branch A a 22% reserve drain produced a **1 s source-to-Base block timestamp difference** and **0 mUSDC spent on the paused installment**. Separately, the closing ledger reconciled **155 transactions across four accounts with 0 wei unexplained**. [Block receipts](JUDGE.md) · [Ledger](evidence/run-004/cost-ledger.json)

[Hosted website](https://chain-sentry-azure.vercel.app/) · [Hosted workbench](https://chain-sentry-azure.vercel.app/prototype) · [中文完整产品报告](docs/PRODUCT_STATUS_ZH.md) · [Documentation index](#documentation)

## Architecture in 30 seconds · 三链分工

```mermaid
flowchart LR
  U["Unichain Sepolia · external pool"] -->|Sync log| S["Lasna · CrossChainSentinelReactive"]
  B["Base pool"] -->|Pool event| S
  Y["Base yield adapter"] -->|Utilization event| G["Lasna · PoolGuardianReactiveV2"]
  C["Lasna Cron"] --> G
  S -->|react · threshold crossed| P["Base Callback Proxy"]
  G -->|Scheduled or yield action| P
  subgraph Base["Base Sepolia · custody and execution"]
    P --> R["SentinelSignalRouter"]
    R -->|Authenticated strategy action| V["SentinelVault / StrategyVaultV2"]
    W["Owner wallet"] ==>|Principal| V
    V ==>|Claim| W
  end
```

Unichain supplies the signal. Lasna subscribes, filters and pays for callbacks. The Base router authenticates the sender and strategy binding, and the vault checks local liquidity before a swap. The bold arrows show the owner’s funds. 用户无需向 Unichain 或 Lasna 转币。 [V2.2 contract roles](docs/sentinel-v22.md)

## Why Reactive Network? · 五维对比

| Design question | ChainSentry on Reactive | CCIP / LayerZero messaging | Oracle / Keeper | Centralized polling bot |
|---|---|---|---|---|
| Existing pool, zero changes | Subscribe directly to its existing Sync log | An application or observer must initiate a message | Configure a matching feed or log-triggered upkeep | Observe the pool through RPC |
| Event + Cron | Pool events and native Cron reach Reactive contracts | Add a trigger for event observation and scheduled work | Time, log and custom upkeeps are available. Remote action needs delivery | Schedule reads and operate the event loop |
| Where is fan-out filtered? | Compare thresholds in Solidity on Lasna before requesting Base callbacks | Application chooses which messages to send | Implement per-strategy checks and connect cross-chain delivery | The worker filters and submits qualifying transactions |
| Audit trail | Link the pool log, dispatch and Base receipt | Trace message and delivery receipts | Inspect feed updates and upkeep transactions | Reconcile operator logs with submitted transactions |
| Custody and least privilege | Base authenticates the route, version and action. Owner controls claims | Receiver must enforce trusted peers and limit actions | Vault must scope the executor | Vault must scope the bot’s signing account |

ChainSentry needs to observe pools it cannot modify. Reactive combines this subscription, scheduled checks and Solidity filtering in one deployment model. Other designs allocate those jobs differently. Only ChainSentry was measured in the controlled run. [Reactive contracts](https://dev.reactive.network/reactive-contracts) · [CCIP](https://docs.chain.link/ccip/evm/getting-started) · [LayerZero](https://docs.layerzero.network/v2/concepts/layerzero-protocol-architecture) · [Chainlink Automation triggers](https://docs.chain.link/chainlink-automation/overview/automation-compatible-contracts)

## Core capabilities · 能力与权限

- **Non-custodial vault.** The owner approves the input token and creates the policy on Base. The risk callback can pause a strategy, skip an eligible cycle or recall idle yield to its Base hot buffer. Recipient selection and owner claims stay outside that authority.
- **Defense in depth.** Lasna checks the remote risk threshold. The vault independently checks eligibility and local depth before spending. A missed or delayed remote event can still be caught by the Base check when local conditions warrant it. [Run 003 evidence](evidence/runs/run-003-full-mvp/README.md)
- **Scoped binding.** The owner configures an `attachOperator`. Base membership comes through authenticated control events. The relay verifies the committed sources and attaches the current strategy version on Lasna. The operator can bind monitoring under the contract’s checks. Vault ownership, policy signing and withdrawals remain with their respective owners. [Operator verification](docs/milestone-2-local-review.md)
- **Agent tools.** `guardian_scan_pool` reads reserves and models risk. `guardian_compile_policy` compiles rules and computes the policy fingerprint. `guardian_prepare_transaction` returns unsigned calldata for wallet review. [MCP inputs and examples](mcp-server/README.md)

## Run 005 differential fan-out test · 同池双策略

One controlled Unichain pool emits one Sync after a **22%** proportional withdrawal. The local contract test binds two strategies to that pool. Lasna requests exactly **one protective callback**, then each strategy receives its next eligible tick.

| Local result | S1 · 15% threshold | S2 · 35% threshold |
|---|---|---|
| Lasna decision | Dispatch hard stop | Filter out the event |
| Base result | PAUSED_RISK · 0 mUSDC spent | Remains eligible · 100 mUSDC spent on one installment |

The differential test is included in the Solidity regression suite. In the local workbench choose **一键体验沙盒演示 / Play sandbox demo** to replay the sequence without a wallet. Public Run 005 is pending. [Solidity assertions](contracts/test/v22/Sentinel.t.sol) · [Order size](contracts/test/v2/V2Fixture.sol)

## Quick start · 本地启动与验证

From the repository root, use Node.js 22.13+ and npm. For contracts, install Foundry, initialize the pinned submodules and make the configured Solidity compiler available locally.

```sh
npm ci --prefix frontend
npm --prefix frontend run dev
```

Open [the local homepage](http://localhost:3000/) or [the local workbench](http://localhost:3000/prototype). The sandbox demo uses browser state. The verification panel reads the server’s health endpoint. [Frontend routes and archived evidence](frontend/README.md)

For MCP stdio, install the frontend dependencies above first. In a second terminal at the repository root run

```sh
npm ci --prefix mcp-server
npm --prefix mcp-server run build
node mcp-server/dist/index.js
```

Point an MCP client at the absolute path to that entry point. [Client configuration](mcp-server/README.md)

To reproduce the milestone’s frontend and contract checks, run the following from the repository root

```sh
git submodule update --init --recursive
npm --prefix frontend test && npm --prefix frontend run lint && npm --prefix frontend run build && (cd contracts && forge test --offline)
```

The combined command uses a POSIX shell. In PowerShell, run the three npm commands separately, then run `forge test --offline` from `contracts`. To isolate the differential case add `--match-test testRun005SamePoolDifferentialDrain`. Additional repository checks include `npm --prefix mcp-server test`, `node --test scripts/*.test.mjs`, `node frontend/scripts/frozen-inputs.mjs --check` and `bash scripts/compliance_check.sh`. [Run 004B local reproduction](docs/run-004b/README.md)

## Verification log & current release gate · 实证与签名门禁

<!-- run004-status-start -->
**Run 004 is PARTIAL_LIVE (1/3). Product signing is locked.** All three demo strategies closed, users claimed 360 mUSDC, and 155 transactions reconciled across four accounts with zero unexplained wei. All three service payers had zero debt at their respective closing blocks. [Benchmark](docs/run-004/BENCHMARK.md) · [Finalized close](evidence/run-004/finalized-close.json) · [Transaction ledger](evidence/run-004/cost-ledger.json)
<!-- run004-status-end -->

| Release | Evidence | What it establishes |
|---|---|---|
| Run 001 | Public testnets | A ping, a Lasna dispatch and a Base callback link to one counter increment. [Spike](evidence/runs/run-001-spike/README.md) |
| Run 003 | Public testnets, archived | A sell shock paused the strategy in 1 s with 10.00 mUSDC remaining. A separate 25% proportional drain went unforwarded. Base's local reserve check stopped the next order. [Both paths](evidence/runs/run-003-full-mvp/README.md) |
| Run 004 | Public testnets, A complete, B/C partial | Three strategies used controlled pools and test tokens. Branch A completed. B/C have partial receipts. [Evidence directory](evidence/run-004/) |
| Run 004B | Local Anvil, 3/3 | Primary callback allowance 750k per ticket, Sentinel 500k. The public preflight stopped before signing. The Lasna planning scenario cost 3.1814932 lREACT against a 3.10 cap. Zero public transactions. [Local receipts](evidence/run-004b/SIMULATED/) · [Quote](evidence/run-004b/preflight-budget.json) |
| Run 005 | Local Foundry differential | One source log and one protection callback. Public execution awaits an upgraded, verified deployment. [Local gate review](docs/milestone-2-local-review.md) |
| V3 | Local protocol tests | 17,738-byte vault, four roles, Permit2 witness, guarded yield recovery and per-chain fee pools. Public deployment is pending. [V3 verification](docs/v3-local.md) |

**V3.0 · LegacyGuard DCA.** In the local rehearsal, a 5% rise buys one installment and a 3% drop sells half the position under the routine gas cap. At a 5% drop, the emergency gas cap applies and the strategy sells the remaining position, redeems idle yield and pauses. After 180 days without a fill or a funder heartbeat, a 14-day veto window precedes six installments to beneficiary B. [Replay the 39 contract snapshots](https://chain-sentry-azure.vercel.app/prototype?workspace=legacy)

| LegacyGuard release checks | Foundry | Frontend | Public LegacyGuard transactions |
|---|---:|---:|---:|
| Local verification | 158/158 | 83/83 | 0 |

The workbench reads `/api/health/onchain` for the current release status, callback allowances and signing blockers. A local pass does not change the public signing gate. [Recorded health response](docs/milestone-2-local-review.md)

### Three risks, three different responses

The middle column describes the exposure without the Reactive action. The experiment collected protected testnet receipts. The unprotected trade and an eight-second polling interval are counterfactuals.

| Controlled scenario | Without a response | With ChainSentry, public Run 004 |
|---|---|---|
| A · Unichain pool reserves drop 22% | A scheduled order can remain eligible while remote liquidity has fallen, even at a similar spot price. | Lasna dispatched a hard stop. Base paused strategy 1 and debited 0 mUSDC. Full round passed, 1 s block-time difference. |
| B · Base yield pool reaches 92% utilization | Idle principal can remain exposed to redemption pressure. | 100 mUSDC moved to the hot buffer in 2 s, strategy still active. Subsequent cycles 34 and 66 failed under the fixed 500k callback allowance. |
| C · Transient Base shock clears | A hard pause can require an owner to resume and bind new monitoring rules. | Base cleared the alert in 1 s and skipped cycle 35. Owner nonce stayed 3 and reference count stayed 1. Cycle 67 failed. Hourly budget exhaustion remains unverified publicly. |

The measured seconds come from linked block timestamps on separate chains. Full-branch percentiles have one completed A sample and zero B/C samples. [Raw observations](evidence/run-004/benchmark-raw.json) · [Gas diagnostic](docs/run-004/callback-gas-diagnostic.md)

### Testnet wallet and operator configuration

In the prototype, choose **Base Sepolia 测试网**, connect a browser wallet, then open a strategy draft's deployment review. The compiler can check the model fingerprint while public signing is locked. For a released deployment, select the actual execution pool, yield adapter when applicable, and observation addresses; the live fingerprint uses the Base chain ID and deployed vault. Base approvals and creation are signed in the browser. Preserve browser storage and the Base creation and binding receipts when resuming.

Both Lasna contracts expose an owner-configured `attachOperator`. Primary receives strategy membership through authenticated Base control events. Sentinel attaches the version and observer commitment. The relay reports the actual Sentinel receipt; `primaryTxHash` is null for this operation. Use independent online keys `LASNA_ATTACH_OPERATOR_KEY` and `FAUCET_MINTER_KEY`, the public `LASNA_ATTACH_OPERATOR_ADDRESS`, and the release's `BASE_FAUCET_TOKEN` and `LASNA_SENTINEL_DEPLOYMENT_BLOCK`. Keep the owner keystore offline. Production requires healthy Upstash REST credentials. The faucet defaults to 500 mUSDC, one claim per address and three per IP in a rolling 24 hours.

The six HTTP endpoints share [api-contracts.ts](frontend/src/lib/api-contracts.ts). `policyCommitment` in a bind request means the vault's **core policy hash**. The relay independently verifies the router's full source commitment against Lasna. A compact form compiles in the model domain; a live preview supplies the actual vault, chain, full policy and raw deposit. Reserve baselines and source coordinates are resolved before signing. Gas estimation covers the transaction currently executable by the owner. Bind gas depends on the mined strategy ID.

For an isolated upgrade rehearsal use `node contracts/scripts/upgrade-preflight.mjs --dry-run`. To save a new local manifest append `--manifest <new-file>`. The simulation deploys both contracts, configures the attach operator, and checks callback allowances and mock service debt. Public release evidence is produced separately.

With the frontend running, `node scripts/testnet-preflight.mjs` reads the three chain heads, payer balances, service reserves/debt, observed bytecode hashes and callback allowances. Set each chain's `*_PAYER_ADDRESS` and `*_MIN_WEI` using its RPC environment prefix, plus the independently verified runtime hashes in `EXPECTED_VAULT_CODE_HASH`, `EXPECTED_ROUTER_CODE_HASH`, `EXPECTED_SENTINEL_CODE_HASH` and `EXPECTED_PRIMARYGUARDIAN_CODE_HASH`. Missing observations or mismatches fail the check. This command is read-only.

### Archived contract runtime sizes

These are historical measurements predating the local attach-operator upgrade. Measured deployed bytecode with Solidity 0.8.29, Cancun, optimizer 200. The EIP-170 ceiling is 24,576 bytes. Interfaces and abstract storage definitions have no deployable runtime.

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

### Documentation

| Reader | Start here |
|---|---|
| Judges | [90-second walkthrough](JUDGE.md) · [DoraHacks submission](docs/dorahacks/BUIDL_EN.md) · [Video script](docs/dorahacks/VIDEO_SCRIPT_EN.md) |
| Users and partners | [Product overview](docs/PRODUCT_OVERVIEW.md) · [中文产品报告](docs/PRODUCT_STATUS_ZH.md) · [Fee model](docs/fee-model.md) |
| Developers | [Contract versions](contracts/README.md) · [Frontend](frontend/README.md) · [MCP server](mcp-server/README.md) |
| Auditors | [Evidence index](evidence/README.md) · [Frozen V2 interfaces](contracts/artifacts-v2/README.md) · [V2.2 bindings](docs/sentinel-v22.md) · [Local V3 protocol](docs/v3-local.md) |
