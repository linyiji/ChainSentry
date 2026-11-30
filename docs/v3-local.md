# V3 local protocol verification

V3 runs in an independent Solidity namespace. It has local protocol tests and no public deployment, product write route or public fee forecast. The product still uses the V2.2 release gate.

## Permissions and custody

| Role | Authority | Destination fixed by policy |
|---|---|---|
| Author | Signs the policy hash when different from funder. A changed monitoring policy requires renewed author authorization on resume. | No withdrawal authority from authorship |
| Funder | Signs an exact Permit2 witness; controls pause, resume, cancel and exit. May trigger an output claim. | Unspent input and principal shares to funder |
| Executor | Bound router accepts Primary callbacks only through the configured proxy and primary sender. Sentinel signals and binding acknowledgments require the proxy and an authorized shard. | A trade settles into the vault |
| Recipient | May claim acquired output and realized net yield. A zero recipient normalizes to the funder before hashing. | Always the recipient fixed in the signed policy |

The policy binds chain, vault, router, roles, tokens, deposit, execution rules and source commitments. The first ERC-20 approval to Permit2 is required. The witness permits exactly one deposit under its nonce and deadline. Token transfer, vault creation and Base binding revert together on failure. The contract checks the runtime hash supplied for Permit2. [Policy](../contracts/src/v3/PolicyLibV3.sol) · [Pinned Base runtime and observation block](../config/networks.json) · [Read-only deployment verifier](../contracts/script/v3/VerifyPermit2V3.s.sol)

**Binding lifecycle.** Base publishes the canonical sources and records a versioned commitment. Trading remains pending until the operator attaches the matching configuration on Lasna and calls `acknowledgeAttached`. That call verifies actual owned references and requests an Omni callback. Confirmation and retry are idempotent for the same version. Use the Primary for scheduled tickets and an approved shard for external signals. Local tests cover a real Omni-format acknowledgment through the mock proxy and refusal after detachment. V3 operator automation and public relay latency remain to be validated.

## Cash, shares and recovery

- Input cash backs the sum of hot balances and realized net gains awaiting claim. Output-token cash backs purchased output. Adapter share balances back recorded shares. Published yield estimates belong to a separate valuation column.
- Gross order input includes the 10-bps execution fee, paid only following a successful atomic swap. Upon redemption, return cost basis before assigning realized profit. Positive gains split between the recipient and performance fees. A realized loss reduces principal. A terminal raw-share exit splits shares by the adapter conversion, rounding principal up. This split requires a usable conversion view even if redemptions are offline.
- The router applies local reserve checks and target/epoch/version/cycle/expiry checks. Hard risk pause requires a funder resume after the cooldown. A yield recall has a separate state and may leave trading active. A hard external shock marks only the bound position for recall, including when its adapter is temporarily offline. A paginated adapter recall processes at most two positions per callback; a failed redemption emits a retry signal.
- Recovery requires an active, confirmed strategy, approved adapter, elapsed cooldown, an observation at or after the shock within the signed freshness window, healthy utilization, an unimpaired share price, sufficient redeemability and retained hot slices. Repeated or stale recoveries cannot invest more funds. A later Primary tick can attempt the same permissionless recovery.
- Each chain has its own native fee pool and local provider. Refueling uses `depositTo(payer)`, checks the final reserve and debt, and leaves token fees separately accounted. Conversion of fee tokens to network gas is a treasury operation. For a future deployment, `node scripts/v3-payer-health.mjs config.json` reads each chain at its own finalized block. Supply an object keyed by each configured chain ID with `pool` and `payers`.

## Measured deployed runtime

| Component | Bytes |
|---|---:|
| StrategyVaultV3 | 17,738 |
| SentinelRouterV3 | 15,297 |
| BindingSentinelV3 | 13,352 |
| PolicyLibV3 | 1,595 |
| ExecutionLibV3 | 2,061 |
| YieldRecoveryLibV3 | 3,796 |
| SharedFeePoolV3 | 2,419 |

The test suite uses the pinned public Permit2 runtime on a local EVM, dedicated funder/author keys from Foundry’s test fixture, a controlled token pair, a simulating ERC-4626 adapter and a mock Omni delivery service. The four-role and yield-recovery roadmap on the homepage refers to future **public** deployment. Provider behavior, adapter health attestation, dynamic subscription billing, gas ceilings and four-role operation still need public integration tests and independent review. [V3 tests](../contracts/test/v3/StrategyV3.t.sol) · [V3 contracts](../contracts/src/v3)

The Reactive static checker flags three address-first methods in the router. The shard configuration entry point enforces Ownable. Binding confirmation and signal delivery enforce the official proxy plus the authorized-shard mapping. The negative authorization tests exercise all three paths. Primary callbacks use the SDK's dedicated sender modifier.
