# AGENTS.md — DeFi Strategy Guardian Engineering Constitution

This file is the binding engineering specification for all coding agents (Codex / AI assistants) working on **DeFi Strategy Guardian** (Reactive Omni Buildathon 2026 · Track 2: *Set It and Forget It*).

## 1. Product Scope & MVP Boundaries
- **Core Product**: Liquidity-aware automated DCA vault on Base Sepolia protected by an on-chain Reactive circuit breaker on Reactive Lasna.
- **MVP Scope Lock**: **Single DEX Pool, Single Active Strategy** per deployment for the demo. Do not implement multi-strategy shared-pair subscription reference counting in V1.
- **Non-Goals**: No cross-chain arbitrage, no MEV front-running, no AI-driven trade execution during runtime. AI is strictly confined to frontend pre-deployment rule compilation (with preset fallback if LLM API is unavailable) and post-incident log explanation.
- **Test Environment Transparency**: If using self-deployed `TestAMMPair`, label it clearly as a controlled Uniswap V2-compatible test environment in code comments, scripts, and docs. Never misrepresent it as a third-party public DEX.

## 2. Single Source of Truth for Networks & SDK
- **NEVER hardcode network addresses** across contracts, scripts, tests, or frontend. All addresses and chain IDs must reference `config/networks.json` (static infra) and `evidence/deployments.json` (deployed project contracts).
- **SDK**: Use `Reactive-Network/reactive-lib-omni` pinned to an exact commit hash in `contracts/foundry.toml` / git submodules.
- **Critical Address Separation (Do NOT confuse these)**:
  - `reactiveLasna.systemContract`: Reactive Omni System Contract (`0x8888888888888888888888888888888888888888` — verify against live Lasna RPC / Reactive MCP during Task #01).
  - `reactiveLasna.cronEmitter`: Cron Event Emitter (`0x0000000000000000000000000000000000fffFfF` — distinct from `systemContract`).
  - `baseSepolia.callbackProxy`: Base Sepolia Omni Callback Proxy (`0x476F44b11F5C942c58f4c8E3d0300E5710743585`).

## 3. Dual-Chain Ownership & Async Invariants (Non-Negotiable)
1. **State Authority**:
   - `StrategyVault` (Base Sepolia) is the **Single Source of Truth (SSOT)** for user funds, strategy state, budgets, execution counts, and final swap authorization.
   - `StrategyGuardianReactive` (Lasna) is the single unified automation brain handling Cron, Pair monitoring, and persistent Control subscriptions. **Lasna requests actions; Base decides whether an action can execute.**
2. **Stale & Out-of-Order Callback Protection (Option A — Locked)**:
   - Every Cron execution callback MUST carry `(strategyId, configVersion, cycleId, deadline)`.
   - Before executing any swap, `StrategyVault` MUST verify: state is `ACTIVE`, `configVersion` matches current version, `cycleId` has not been executed, `block.timestamp <= deadline`, `block.timestamp >= nextExecutionAt`, remaining budget & execution count are sufficient.
   - **Local Pool Depth Re-Check**: Proportional LP removal (e.g., removing 25% of both reserves) barely moves spot price, so `amountOutMin` alone cannot block an in-flight Cron swap when a pause callback is still in transit. `StrategyVault` MUST store `baselineReserve` and locally re-verify current pool reserve depth against `maxReserveDropBps` immediately before swapping.
3. **Subscription Lifecycle & Gas Hygiene**:
   - **Cron Billing Fact**: Reactive charges Lasna `lREACT` on every Cron trigger even if `react()` returns immediately. True zero-idle requires calling `SYSTEM.unsubscribe(...)` upon `PAUSED_*`, `COMPLETED`, or `CANCELLED`.
   - **Exact 6-Parameter Match**: Every `unsubscribe()` call MUST pass the exact same 6 filter parameters (`chainId, contract, topic0, topic1, topic2, topic3`) used during `subscribe()`. Store subscription specs explicitly to prevent mismatch.
   - **Persistent Control Channel**: NEVER unsubscribe the `StrategyVault` `StrategyControl` listener.
4. **Resume Invariants**:
   - `PAUSED_RISK` can NEVER auto-resume; only the strategy owner can call `resumeStrategy()`.
   - Resuming MUST preserve `totalSpent` and `successfulExecutions`, MUST increment `configVersion` (invalidating any in-flight stale callbacks), and MUST reset `baselineReserve` on both Base and Lasna to prevent immediate secondary false-triggering.
5. **Fee & Security Guardrails**:
   - Protocol fee: `10 bps` (0.10%) deducted from `amountPerExecution`, accrued to `accruedProtocolFees[tokenIn]` ONLY when the DEX swap succeeds. Zero fee on revert, slip failure, pause, or cancel/refund.
   - Hardcode `uint256 public constant MAX_PROTOCOL_FEE_BPS = 50;`.
   - `react()` MUST use `onlySystem` and the pinned SDK's `LogRecord.contractAddress`. Identify Cron100 by chain, emitter and topic0. When the payload is unnecessary, leave it undecoded. Preserve observed encoding in `contracts/test/fixtures/lasna-cron100.json`.
   - Base callback receivers MUST enforce `onlyServiceProvider` + `onlyCallbackSender` + `nonReentrant` + idempotency key `callbackId = keccak256(abi.encode(reactive_, sourceChainId_, sourceTxHash_, sourceLogIndex_, actionType))` with `address(0)` placeholder in the first callback payload argument.
   - External DEX swaps MUST be wrapped in `try/catch` so execution failures increment failure counters and enter `PAUSED_ERROR` at threshold without rolling back audit state.

## 4. Controlled AMM & Testing Standards
- **Two Orthogonal Market Shocks**:
  - `TestAMMPair` MUST perform real ERC-20 transfers, reserve updates, and LP share accounting, emitting exact Uniswap V2 `Swap` and `Sync` signatures.
  - Shock scripts (`06_SimulateShock.s.sol`) MUST only target the deployment's `TestAMMPair` and strictly separate:
    1. **Sell Shock (`B+1+二`)**: Selling large `mWETH` to trigger abnormal `Swap` & price impact.
    2. **Proportional Liquidity Drain (`A+1+二`)**: Removing 25% of LP shares proportionally so reserves drop 25% while spot price remains nearly unchanged, proving `Sync` depth monitoring works independently of price.
- **Foundry Test Strategy**:
  - Check whether official `reactive-test-lib` matches Omni (`0x8888...8888` + `requestCallbackV_1_0`). If `reactive-test-lib` still targets legacy contracts/events, build a minimal Omni test adapter in `contracts/test/mocks/` rather than hacking legacy assumptions.
  - `RiskMath.sol` unit tests MUST explicitly cover 6/18 token decimal scaling, rounding direction, zero-reserve guards, and threshold boundary values.
  - Local integration tests (`FullLifecycle.t.sol`) MUST cover: duplicate callback replay, stale `configVersion`, out-of-order Cron arriving before Pause during a 25% LP drain, `PAUSED_RISK` resume baseline reset, and exact 6-param unsubscribe. Clearly label local tests as simulated; testnet receipts are verified separately.

## 5. Deployment, Verification & Evidence Rules
- **Mandatory Read-Only Check**: Every deployment pipeline MUST include a read-only verification script (`05_VerifyDeployment.s.sol`) checking both Chain IDs, deployed bytecode, Vault-to-Guardian binding, Callback Proxy address, and contract balances.
- **Evidence Archiving**:
  - Store active addresses in `evidence/deployments.json` (consumed by `frontend/`).
  - Archive every live testnet run under `evidence/runs/{run-id}/` containing: deployment commit/addresses, Origin Tx, Lasna Reactive Tx, Base Callback Tx, before/after token & gas balances, observed block numbers, and `debt == 0` verification (explicitly naming queried contract and block number).
- **Secrets Hygiene**: Never hardcode or commit private keys or API keys. Read from `.env` or Foundry keystore (`--account`).


## Task #01 and Task #02 deployment and acceptance

Deploy the Lasna Guardian with subscriptions disabled. Deploy the Base Endpoint (Task #01) or Vault (Task #02) with the configured callback proxy and the deployed Guardian as the immutable callback sender. Credit the Base contract directly or use the proxy's `depositTo(baseContract)` and verify its reserves. The Guardian owner then binds that Base address and activates the relevant subscriptions.

Record local and testnet acceptance separately. Start Task #02 after a verified Task #01 testnet run. Require three successful receipts matching the deployed emitters, runId, nonce and origin chain/transaction/log index, a Base pongCount increase of exactly one, and zero debt at identified blocks for both provider/payer pairs.
