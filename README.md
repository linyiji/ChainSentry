# ChainSentry

![Powered by Reactive Network](https://img.shields.io/badge/Powered_by-Reactive_Network-406C4C) ![Foundry tests](https://img.shields.io/badge/Foundry_tests-158-34513F) [![Guardian CI](https://github.com/linyiji/ChainSentry/actions/workflows/ci.yml/badge.svg)](https://github.com/linyiji/ChainSentry/actions/workflows/ci.yml) [![MIT License](https://img.shields.io/badge/License-MIT-58605C)](LICENSE)

**A non-custodial DeFi strategy workstation for individuals, DAO treasuries and trading agents.** Schedule buys or treasury sales, rehearse liquidity shocks and give the vault rules for the next trade. Principal stays on Base. Reactive Network carries market signals and protective instructions across chains.

**非托管链上策略工作台。** 编排分批买入或国库减持，入金前推演冲击，在运行中按规则跳过、撤回生息或暂停，事后逐笔核验资金。

[Launch Workstation · 进入策略工作台](https://chain-sentry-azure.vercel.app/terminal) · [Website](https://chain-sentry-azure.vercel.app/) · [Judge guide](JUDGE.md)

In a controlled public testnet sample, a 22% reserve drain led to a Base pause with a **1 s** difference between block timestamps. Closing reconciliation covered **155 transactions across three chains**, with **0 wei unexplained** in all four accounts. [Receipts and accounting](#public-testnet-evidence)

## What you can do · 策略工作流

| Step | What the user does | What to verify |
|---|---|---|
| Inspect and configure | Choose a pool and direction, size installments and set a cash buffer. Eligible idle principal can earn yield in an approved Base ERC-4626 vault. | Pool depth, order impact, fees and yield assumptions. |
| Stress-test | Rehearse six shocks covering slippage, gas spikes, remote drains, cumulative selling, yield stress and a local drain during a relay outage. | Which installment skips, which funds move and which strategy pauses. |
| Publish and bind | Review a workstation or MCP draft, approve the exact amount, create the strategy on Base and bind its observation sources. | Base creation, strategy ID, source binding and Lasna confirmation are separate checkpoints. Public signing follows the [release gate](https://chain-sentry-azure.vercel.app/api/health/onchain). |
| Execute and reconcile | Once monitoring is active, contracts process installments and protective actions around the clock. | Per-token balances, owner claims, callback receipts and service charges. |

Seven workspaces cover **Vault overview, Strategies, Builder, Pool library, Sentinel, Stress lab and Ledger**. The MCP stdio service exposes the same rule compiler and unsigned transaction preparation to trading agents. [MCP integration](mcp-server/README.md)

## Why use the workstation? · 工具对比

| Decision | ChainSentry | Standard scheduled DEX order | Hosted trading bot | Slippage limit or manual alert |
|---|---|---|---|---|
| Assess before funding | Pool inspection and six stress scenarios | Set pair, amount and schedule | Check the provider’s risk model | Estimate tolerances manually |
| Put idle capital to work | Keep a hot buffer and opt into yield | Reserve funds for upcoming orders | Venue and mandate determine use | Deposit and redeem separately |
| Detect a proportional drain | Compare reserves to the strategy baseline before spending | Needs a separate depth check | Add a reserve watcher | Spot price can be unchanged and minimum output can still pass |
| Handle transient and lasting risk | Skip one tick, recall yield or pause | Fill, retry or fail per order terms | Operator implements recovery | Interpret the alert and intervene |
| Verify permissions and cash flows | Owner withdrawals and receipt-level accounting | Inspect approvals and fills | Review custody, key access and exports | Reconcile wallet and swap records |

These are common integration patterns. A particular venue or bot may implement additional controls.

## Powered by Reactive Network · 资金与信号分离

```mermaid
flowchart LR
  W[Owner wallet] -->|Exact token allowance and deposit| V[Base strategy vault]
  V <-->|Idle deposits and redemptions| Y[Approved Base yield vault]
  V -->|Eligible swap| D[Base execution pool]
  U[External pool] -->|Reserve or swap log| S[Reactive Lasna Sentinel]
  Y -->|Utilization log| S
  C[Lasna Cron] --> G[Primary Guardian]
  S -->|Scoped protection request| R[Base callback proxy and router]
  G -->|Scheduled tick| R
  R -->|Authenticated instruction| V
  V -->|Control event| S
```

- **Observe an existing pool.** Subscribe to compatible reserve, swap and utilization events emitted by the source contract. The user can monitor another chain while keeping the strategy assets on Base.
- **Respond between installments.** Cron supplies scheduled ticks. Source logs can trigger a protection request between ticks, even while the workstation is closed.
- **Share observation, isolate decisions.** In the local Run 005 rehearsal, one pool lost 22% of its reserves. The 15% strategy paused, and the 35% strategy completed its eligible installment. The last rule releases its six-field dynamic subscription, ending future trigger charges for that filter. The Control channel stays open. [Differential test](contracts/test/v22/Sentinel.t.sol)
- **Decide at the vault.** Base authenticates the callback, checks the strategy ID, version, cycle and deadline, then rechecks local depth. A protective callback cannot redirect a withdrawal. Local V3 tests also cover Author, Funder, Executor and Recipient, Permit2 witness funding on Base and asynchronous Lasna confirmation. [V3 verification](docs/v3-local.md)

| Responsibility | ChainSentry on Reactive | CCIP / LayerZero | Oracle / Keeper | Polling service |
|---|---|---|---|---|
| Source integration | Subscribe to existing pool events | App or adapter originates the message | Register a feed, log or upkeep condition | Worker queries RPC |
| Trigger | Market event or native Cron | Application provides the trigger | Time, log or conditional upkeep | Poll interval |
| Per-strategy filtering | Evaluate on Lasna before requesting a callback | Implement in the sending or receiving application | Supply filtering and cross-chain delivery | Evaluate policies in the worker |
| Audit trail | Origin, dispatch and Base protection receipts | Message and delivery records | Feed updates and upkeep transactions | Service logs and submitted transactions |

Integration references · [Reactive](https://dev.reactive.network/reactive-contracts) · [CCIP](https://docs.chain.link/ccip/concepts/architecture) · [LayerZero](https://docs.layerzero.network/v2/concepts/layerzero-protocol-architecture) · [Automation](https://docs.chain.link/data-streams/architecture)

<a id="public-testnet-evidence"></a>

## Typical risk scenarios · 公网广播实证

| Market event | What happened to the user's strategy | Receipts |
|---|---|---|
| External pool reserves fell 22% | Lasna requested a hard stop. Base paused the next installment in **1 s** of block time, debited **0 mUSDC** and preserved the 120 mUSDC buffer. The owner later claimed the funds. | [Source](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) → [Lasna](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) → [Base](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a) |
| Yield utilization reached 92% | **100 mUSDC** net returned to the Base buffer in **2 s**. The strategy stayed active. Later purchases at cycles 34 and 66 failed under the 500k callback allowance. | [Source](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14) → [Lasna](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6) → [Base](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195) · [Failure diagnosis](docs/run-004/callback-gas-diagnostic.md) |
| A transient alert cleared | Base emitted LocalRiskCleared in **1 s**, then skipped cycle 35. Owner nonce stayed at 3 and the rule reference count stayed at 1. The skip-budget endpoint was unconfirmed after cycle 67 failed. | [Source](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612) → [Lasna](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f) → [Base](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662) · [Cycle 35](https://sepolia.basescan.org/tx/0x7883ad5b642a55cb76b38bd164e135c6d62f3a87bd3971cf955864e82ba44b41) |
| A 25% drain went unforwarded | In Run 003 a later Cron callback reached Base. The vault checked local depth and refused the order, spending zero principal and charging zero new protocol fees. | [Source drain](https://sepolia.basescan.org/tx/0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425) · [Base refusal](https://sepolia.basescan.org/tx/0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc) · [Relay trace](evidence/runs/run-003-full-mvp/drain-reactive-trace.json) |

<!-- run004-status-start -->
Run 004 closed **1/3 full rounds** on public testnets. All three strategies closed and owners claimed **360 mUSDC**. **155 transactions** reconciled with **0 wei unexplained** for four accounts. All three service payers recorded **zero debt** at their respective closing blocks. [Benchmark](docs/run-004/BENCHMARK.md) · [Pinned closing reads](evidence/run-004/finalized-close.json) · [Cost ledger](evidence/run-004/cost-ledger.json)
<!-- run004-status-end -->

The public samples used controlled Uniswap V2-compatible test fixtures on Base Sepolia and Unichain Sepolia with dispatch on Reactive Lasna. Seconds measure the sampled source and destination block timestamps. Run 004B passed all three scenarios **locally**, with a 750k Primary and 500k Sentinel callback allowance. Public V2.2 signing awaits finalized evidence and matching deployment identities. [Runtime health](https://chain-sentry-azure.vercel.app/api/health/onchain) · [004B verification](docs/run-004b/README.md) · [Run 003 archive](evidence/runs/run-003-full-mvp/README.md)

**LegacyGuard DCA · local V3 rehearsal.** A 5% rise buys one installment, a 3% drop sells half, and a 5% drop uses the emergency gas cap to exit and redeem idle yield. After 180 days without a fill or funder heartbeat, a 14-day veto window precedes six installments to the beneficiary. The rehearsal offers 39 contract snapshots and used zero public transactions. [Try LegacyGuard](https://chain-sentry-azure.vercel.app/terminal?workspace=legacy)

## Quick start · 本地运行

Use Node.js 22.13+ and npm. From the repository root:

```sh
npm ci --prefix frontend
npm --prefix frontend run dev
```

Open [the local terminal](http://localhost:3000/terminal). For a local wallet publication rehearsal, see the [workspace command](frontend/package.json). The [release configuration and operator checks](docs/milestone-2-local-review.md) describe public signing requirements.

For MCP, install the frontend dependencies above, then run:

```sh
npm ci --prefix mcp-server
npm --prefix mcp-server run build
node mcp-server/dist/index.js
```

Connect a stdio client to that entry point. The sequence is `guardian_scan_pool → guardian_compile_policy → guardian_prepare_transaction → owner wallet approval`. [Client configuration](mcp-server/README.md)

### Reproduce the four regression suites

Local verification of this workstation revision passed 158 Foundry and 86 frontend/core tests, including the homepage’s receipt and navigation checks.

Initialize the pinned submodules and install the Foundry toolchain and configured Solidity compiler. Once dependencies and the compiler are cached:

```sh
git submodule update --init --recursive
(cd contracts && forge test --offline --fuzz-seed 0x4001)
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix mcp-server test
node --test scripts/*.test.mjs
node frontend/scripts/frozen-inputs.mjs --check
bash scripts/compliance_check.sh
```

## Documentation

| Audience | Start here |
|---|---|
| Strategy users | [Workstation guide](frontend/README.md) · [Chinese product overview](docs/PRODUCT_STATUS_ZH.md) · [Judge guide](JUDGE.md) |
| Integration developers | [MCP tools and resources](mcp-server/README.md) · [State machine](docs/state-machine.md) · [Networks](config/networks.json) |
| Protocol auditors and operators | [Evidence index](evidence/README.md) · [Contract versions and runtime sizes](contracts/README.md) · [Operator review](docs/milestone-2-local-review.md) · [Protocol documentation](docs/) |
