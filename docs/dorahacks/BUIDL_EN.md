# ChainSentry

Cross-chain liquidity guardrails for the next scheduled trade.

## The Problem

A pool can lose a quarter of its liquidity without moving its spot price. Withdraw the same fraction of both reserves and their ratio stays the same. A buyer still sees the old price, but the next installment consumes a larger share of the pool. A minimum-output limit can reject a sufficiently bad quote. It cannot tell a strategy that its liquidity assumption has already broken.

Idle capital faces a different risk. When utilization rises in a lending-backed yield vault, less cash may be available for redemption just when the next installment comes due. We tested that decision at **92% utilization** in a controlled ERC-4626 fixture.

## What ChainSentry Does

The owner funds a strategy on Base. A hot buffer holds capital for upcoming trades. An optional ERC-4626 bucket holds eligible idle funds. Reactive Lasna watches the chosen event sources. Base decides what happens to each strategy's money.

In Run 004, a remote reserve drain **paused** strategy 1 before it spent anything. High utilization **recalled** strategy 2's yield allocation while leaving it active. A transient alert prompted Base to **recheck** strategy 3 and keep its watch attached. These actions have costs: pausing can miss a buying opportunity, recalling capital gives up potential yield, and monitoring consumes service credit. The run used 1.6703084 lREACT of Lasna service credit and 0.000023209263 ETH of Base service credit. [Cost ledger](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/cost-ledger.json)

The archived Run 004 qualified one of three full scenarios. The fixed 500,000-gas Primary produced two follow-up failures. [Archived public benchmark](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004/BENCHMARK.md)

## Run 004B public testnet release

The release verifier checked the four deployed identities, replayed all three receipt chains and accepted the finalized close. The Primary allows 750,000 gas per ticket and the Sentinel allows 500,000. Public wallet access also requires a healthy operator and funded service payers. [Current signing health](https://chain-sentry-azure.vercel.app/api/health/onchain)

| Strategy and measured result | Source → Lasna → Base |
|---|---|
| A · A 22% reserve drain paused strategy 1 in 1 s of block time. The armed shock window opened with 110 mUSDC and spent 0 mUSDC. | [Source](https://unichain-sepolia.blockscout.com/tx/0xa788ecdf86b50d090ac99b56dc17cc0adee7b40eb5ad542a77a03e0986393f1c) → [Lasna dispatch](https://lasna.reactscan.net/tx/0xf156b59bd86211b8452eb02d141b816934700be17de8b5304a5f025dcd08d135) → [Base protection](https://sepolia.basescan.org/tx/0x37fae5e5a049eedf041afd3fbef7d76517dbecf30a937c52934292ec765634c7) |
| B · A 92% utilization signal returned 100 mUSDC in 2 s. The active strategy then [filled in cycle 34](https://sepolia.basescan.org/tx/0xf68b9d91245025cfd6646b4dc1c1d4f86ad3bd360b0d53c53ec77909a5f06c60) at version 1. | [Source](https://sepolia.basescan.org/tx/0x5817424c53fcef0f43b7c9bb67ea2c5a13dda11900a5bf85b1be93c364565e71) → [Lasna dispatch](https://lasna.reactscan.net/tx/0x8d830e2246f636162dff33c68cd814969b0e84f9a888096fa8d58ed76bd79f1e) → [Base protection](https://sepolia.basescan.org/tx/0x05f5db876486e0ed02e0d6f0c7d8c681708f0924a949a20dfdaa44d9139623c4) |
| C · Base cleared the alert in 2 s. With a cap of 1 skip per rolling hour it skipped cycle 67 and emitted [SoftSkipBudgetReached](https://sepolia.basescan.org/tx/0x6b8f41af6e7f0aaddf50f31781d855645f59325d107f6e5ea5c5b68220114f5b). Owner nonce 8 → 8, reference count 1 → 1. | [Source](https://sepolia.basescan.org/tx/0xd80a08f74d5baeae0b500b56f50980ba7f2204f87b71980432412fce1357ec49) → [Lasna dispatch](https://lasna.reactscan.net/tx/0xcaf62e61429866d86efee462599d0b19e2f4318422087a40172bbfcb19a912ac) → [Base protection](https://sepolia.basescan.org/tx/0xcf415a6f22ecb0f27e97a9b20f7929e3438e7dae8179426aca0b76a2845dfa0d) |

During activation, Base executed the [first 10 mUSDC installment](https://sepolia.basescan.org/tx/0xe465692559109185be81d01ae34fa8711ab489e886e5bb706d01d3ed3895511e) after Base binding and before the [Lasna attachment receipt](https://lasna.reactscan.net/tx/0xdc0fe4b343ac561d42be18b9d8bd4a70b2852839dc8a34282822acca823c4ebb). The zero debit in A measures the later, armed drain window. [Activation coordinates](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004b/branch-a-activation-order.json)

Owners claimed 320 mUSDC and 0.019912118038274235 mWETH. The 204-transaction ledger reconciled all four accounts to zero unexplained wei. Three service payers had zero debt at the recorded closing blocks. [Final balances](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004b/finalized-close.json) · [Per-token claims and fees](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004b/cost-ledger.json)

- [Base Vault 0xbF04F07C43555A19BDd74FccaA0623EAeB2A9341](https://sepolia.basescan.org/address/0xbF04F07C43555A19BDd74FccaA0623EAeB2A9341)
- [Base Router 0x02672F6226225BdD88F6c6764f319115cbF6c4a6](https://sepolia.basescan.org/address/0x02672F6226225BdD88F6c6764f319115cbF6c4a6)
- [Lasna Primary 0x2EF8a2E28f5618cdF22D6905c9E37dcB49Dd2B4e](https://lasna.reactscan.net/address/0x2EF8a2E28f5618cdF22D6905c9E37dcB49Dd2B4e)
- [Lasna Sentinel 0xBcEF90cD479923D01B6B1C4a2C39d8796a1542B3](https://lasna.reactscan.net/address/0xBcEF90cD479923D01B6B1C4a2C39d8796a1542B3)


## Run 005 public differential

The same controlled pool lost 22% of both reserves. The 15% rule paused strategy #4 with zero spending during the shock. Strategy #5 kept its 35% rule and filled its next eligible installment. The shared watch went from two references to one and reached zero after both owners’ claims. [Pool drain](https://unichain-sepolia.blockscout.com/tx/0x13c8db8bb8c54e070f3954d7a7136da8f50193145cbee906387248ac44201619) → [Lasna dispatch](https://lasna.reactscan.net/tx/0x6e5e0647c5c7ef5fe968d98cf9c0bca8c8cf2087b636f9a861d0c0096fe8bba3) → [Base pause](https://sepolia.basescan.org/tx/0xfd32b9744a15b56a664691ccb4acc97c4e0d3473601400b77651b42db3d56ed4) · [Other strategy’s fill](https://sepolia.basescan.org/tx/0x0a4541a93d154a2bcb88931e4d349f2f203978261f2aae3400c0ce5a911d4f4e) [Finalized accounts and subscription reads](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-005/differential.json).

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
- The release passed 274 local regression tests (158 Foundry, 87 frontend/core, 10 MCP stdio and 19 operator, RPC and finalizer tests). The Run 004B public ledger reconciles 204 transactions across four accounts to zero unexplained wei. [Reproduction commands](https://github.com/linyiji/ChainSentry/blob/main/README.md#reproduce-the-four-regression-suites) · [Finalized payer checks](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004b/finalized-close.json)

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

1. **Expand public coverage.** The 750k Primary and 500k Sentinel deployment qualified A, B and C in Run 004B. Add more market conditions and longer-lived cohorts. [Recorded latency and costs](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004b/BENCHMARK.md)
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
