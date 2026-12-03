# ChainSentry

Cross-chain liquidity guardrails for the next scheduled trade.

## The Problem

A pool can lose a quarter of its liquidity without moving its spot price. Withdraw the same fraction of both reserves and their ratio stays the same. A buyer still sees the old price, but the next installment consumes a larger share of the pool. A minimum-output limit can reject a sufficiently bad quote. It cannot tell a strategy that its liquidity assumption has already broken.

Idle capital faces a different risk. When utilization rises in a lending-backed yield vault, less cash may be available for redemption just when the next installment comes due. We tested that decision at **92% utilization** in a controlled ERC-4626 fixture.

## What ChainSentry Does

The owner funds a strategy on Base. A hot buffer holds capital for upcoming trades. An optional ERC-4626 bucket holds eligible idle funds. Reactive Lasna watches the chosen event sources. Base decides what happens to each strategy's money.

In Run 004, a remote reserve drain **paused** strategy 1 before it spent anything. High utilization **recalled** strategy 2's yield allocation while leaving it active. A transient alert prompted Base to **recheck** strategy 3 and keep its watch attached. These actions have costs: pausing can miss a buying opportunity, recalling capital gives up potential yield, and monitoring consumes service credit. The run used 1.6703084 lREACT of Lasna service credit and 0.000023209263 ETH of Base service credit. [Cost ledger](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/cost-ledger.json)

**Public acceptance is PARTIAL_LIVE, 1/3.** Only the hard-pause branch met every criterion. Two later execution paths encountered the deployed Primary Guardian's fixed 500,000-gas allowance. V2.2 product signing remains locked. [Public benchmark](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004/BENCHMARK.md)

## How It Uses Reactive

| Event stream | Decision and destination |
|---|---|
| Unichain Sepolia · pool `Sync` | The shared Sentinel subscribes to the existing reserve event. The pool needs no ChainSentry-specific send call. Lasna compares reserves with the bound reference and dispatches a strategy-specific signal to Base. |
| Base Sepolia · `UtilizationUpdated` | The yield adapter emits utilization. The Primary Guardian evaluates the configured threshold and requests a recall. Base redeems the available shares into the hot buffer. |
| Reactive Lasna · `Cron100` | On a scheduling tick the Primary Guardian selects eligible strategy tickets. Base checks version, cycle, deadline, available funds and local reserves before executing an order. |
| Base Sepolia · `StrategyControl` | Base reports the resulting strategy state back to Lasna. A hard stop detaches the affected rule after confirmation. A shared physical filter remains subscribed while its reference count is positive. The permanent control listener stays available for lifecycle changes. |

This return path matters when delivery fails or a shock clears in transit. Lasna can request a stop. The authoritative record of spending and strategy state lives in the Base vault. [Sentinel implementation](https://github.com/linyiji/ChainSentry/blob/main/contracts/src/v22/CrossChainSentinelReactive.sol) · [Base router and vault](https://github.com/linyiji/ChainSentry/blob/main/contracts/src/v22/SentinelSignalRouter.sol)

## Make It Yours

Open the bilingual workbench without connecting a wallet. In **Sentinel**, select Run 004 A and follow the origin log through dispatch to the Base receipt. In **Ledger**, check how much the owner could claim. Then try a different threshold in the isolated stress drill. The seven workspaces cover treasury overview, strategy management, creation, pool inspection, Sentinel, drills and ledger. The builder previews recurring buys or staged DAO sales, six guardrail dimensions and inline AI intent fill. [Live website](https://chain-sentry-azure.vercel.app/) · [Interactive workbench](https://chain-sentry-azure.vercel.app/prototype)

Trading agents can use the same domain core through the bundled MCP stdio server. Its **five tools, four resources and two prompts** support pool inspection, policy compilation, strategy observation, audit statements and unsigned transaction preparation. The owner retains signing authority. [MCP setup and tool reference](https://github.com/linyiji/ChainSentry/blob/main/mcp-server/README.md)

## Security & Testing

- Base requires the configured Callback Proxy plus the authorized Primary sender or an allowlisted Sentinel shard. Version and replay checks bind a callback to the intended strategy and event.
- Before a swap, Base checks reserve depth again against the strategy's anchor. This local check can protect an installment while the remote alert is still in transit.
- The client prepares an exact deposit allowance. The vault accounts by strategy ID. The owner can cancel and claim eligible balances directly through the verified Base contract if the frontend is unavailable. [Custody and self-rescue](https://github.com/linyiji/ChainSentry/blob/main/docs/PRODUCT_OVERVIEW.md)
- **Run 004B baseline · 233 local regression tests passed**: 144 Foundry including V3, 62 frontend/core, 10 MCP stdio and 17 operator/finalizer. The separate public ledger reconciles 155 transactions with zero unexplained wei for each of four accounts. [Reproduction commands](https://github.com/linyiji/ChainSentry/blob/main/README.md#reproduce-the-four-regression-suites) · [Finalized payer checks](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/finalized-close.json)

## Tech Stack

Solidity 0.8.29 and Foundry for contracts and Anvil rehearsal, Reactive Network Omni subscriptions, Cron100 and callback delivery across Unichain Sepolia, Lasna and Base Sepolia, ERC-4626 yield adapters, Next.js 16, React 19 and viem for the workbench, the TypeScript MCP SDK over stdio for agents, and Python for synthetic stress comparisons. Permit2 is exercised in the local V3 suite.

## Deployed Contracts

Core Run 004 public testnet contracts. The Unichain pool is a controlled source fixture. The manifest includes the other fixtures, linked libraries, code hashes and verification blocks. [Verified deployment](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/verified-deployment.json)

| Network | Contract | Explorer |
|---|---|---|
| Reactive Lasna (5318007) | CrossChainSentinelReactive | [0xAe1E00AC039a96727682f7829B1f4087017469E7](https://lasna.reactscan.net/address/0xAe1E00AC039a96727682f7829B1f4087017469E7) |
| Reactive Lasna (5318007) | PoolGuardianReactiveV2 | [0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5](https://lasna.reactscan.net/address/0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5) |
| Base Sepolia (84532) | SentinelSignalRouter | [0x71F83556b969cac3fD7092cA847dc389E2391B72](https://sepolia.basescan.org/address/0x71F83556b969cac3fD7092cA847dc389E2391B72) |
| Base Sepolia (84532) | SentinelVault | [0xcc3A84D51125617aDA7e9683a22e29aA9c69513B](https://sepolia.basescan.org/address/0xcc3A84D51125617aDA7e9683a22e29aA9c69513B) |
| Unichain Sepolia (1301) | RehearsalPool | [0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918](https://unichain-sepolia.blockscout.com/address/0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918) |

## Full Loop Live on Public Testnet

**A · Hard stop, 1/1.** A proportional 22% withdrawal on Unichain triggered a pause on Base. Strategy 1 retained its 120 mUSDC and the installment spent **0 mUSDC**. The two endpoint block timestamps differ by **one second** in this sample.

| Hop | Block · log index | Transaction |
|---|---|---|
| Unichain · Sync | 69,024,036 · 0 | [0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) |
| Lasna · Dispatch | 9,462,970 · 3 | [0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) |
| Base · PAUSED_RISK | 64,772,984 · 2 | [0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a) |

**B · Yield recall, 0/1 full rounds.** At 92% utilization, strategy 2 moved **100 mUSDC** into its hot buffer in **2 s** and stayed active. Its later same-version purchases failed at cycles 34 and 66. A fork replay of cycle 34 reproduced failure at 500k and filled the order at 600k and 750k. Those fills occurred locally. [Origin](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14) → [Dispatch](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6) → [Base receipt](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195) · [Cycle 34](https://sepolia.basescan.org/tx/0xd6cf6722cb0bf277267881240b8182410111c56b6da76c6ed9821e6e0132c876) · [Cycle 66](https://sepolia.basescan.org/tx/0xc38a5842998be22497c7b53d4e7bc9c42c2159ea1b8e60f8f7243fc314058051) · [Gas replay](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004/callback-gas-diagnostic.md)

**C · Transient shock, 0/1 full rounds.** Base emitted `LocalRiskCleared` after **1 s**. Cycle 35 skipped an installment. Across the shock window the owner nonce stayed **3 → 3** and the subscription reference stayed **1 → 1**. Cycle 67 failed, leaving hourly skip-budget exhaustion unconfirmed publicly. [Origin](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612) → [Dispatch](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f) → [Base receipt](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662) · [Cycle 35 skip](https://sepolia.basescan.org/tx/0x7883ad5b642a55cb76b38bd164e135c6d62f3a87bd3971cf955864e82ba44b41) · [Cycle 67](https://sepolia.basescan.org/tx/0x1a660f50a034fe0929df3091269f27389d037a84c21f94f4fd96909b537a8e12)

**Settlement.** Owners claimed **360 mUSDC** in total. Eight dynamic filters cleared and the permanent control listener remained. The Router's debt was zero at Base block **64,809,840**. Both the Primary and the Sentinel had zero debt at Lasna block **9,470,946**. [Closing observations](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/finalized-close.json)

Earlier, Run 003 recorded a sell shock that paused in one second with **10.00 mUSDC** remaining. In a separate 25% drain the origin log went unforwarded. Base caught the loss of depth on a later tick and charged zero principal and zero new protocol fee. The trace establishes non-delivery. Debt as its cause remains an inference. [Run 003 archive](https://chain-sentry-azure.vercel.app/archive)

## Roadmap: ChainSentry V3

LegacyGuard DCA buys at +5% and sells half the position at −3% under its routine gas cap, then exits the remaining position, redeems idle yield and pauses at −5% under an emergency cap. After 180 days without a fill or funder heartbeat, the funder has 14 days to veto six scheduled payments to beneficiary B. The workbench replays 39 local contract snapshots from the release verified by 158/158 Foundry and 83/83 frontend tests, with zero public LegacyGuard transactions. [Try LegacyGuard DCA](https://chain-sentry-azure.vercel.app/prototype?workspace=legacy)

The V3 vault measures **17,738 runtime bytes** and has passed local protocol tests. It has no public deployment. The next milestones are:

1. **Qualify the execution budget publicly.** Run 004B completed A/B/C locally with a 750k Primary and a 500k Sentinel. Public preflight stopped before signing: the estimate with one additional slot rotation was **3.1814932 lREACT** against a **3.10** cap. Public transactions: **0**. Release requires the complete finalized evidence and all four matching deployment identities. [004B benchmark](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004b/BENCHMARK.md)
2. **Pilot single-chain onboarding and role separation.** After the initial ERC-20 approval to Permit2, one signed witness binds the exact deposit and policy. Funding, creation and Base binding are atomic. Lasna attachment is acknowledged asynchronously. Author, Funder, Executor and Recipient can be distinct, so a DAO can separate policy design, spending authority and receipt of assets.
3. **Validate recovery and service funding.** On an active strategy, `tryRecoverFromDeRisk` can redeposit eligible idle principal after fresh utilization, share-price, redeemability and buffer checks. A hard pause still requires the funder. Each `SharedFeePoolV3` refuels its local payer. More monitoring creates demand for Lasna service credit. Converting execution or realized-yield fees into native gas remains a treasury operation. [Local V3 tests and boundaries](https://github.com/linyiji/ChainSentry/blob/main/docs/v3-local.md)
4. **Extend custody options.** Pilot an allowlisted wallet-resident Safe Guard/Module and an integration for existing vaults. Both require integration testing and security review before handling public funds.

## Links

- [GitHub repository](https://github.com/linyiji/ChainSentry)
- [Live website](https://chain-sentry-azure.vercel.app/)
- [Interactive workbench](https://chain-sentry-azure.vercel.app/prototype)
- [Archived Run 003](https://chain-sentry-azure.vercel.app/archive)
- [90-second judge guide](https://github.com/linyiji/ChainSentry/blob/main/JUDGE.md)
- Demo Video: [TBD]
