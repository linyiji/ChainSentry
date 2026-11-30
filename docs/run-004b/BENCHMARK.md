# Run 004B benchmark

**Public benchmark stopped before signing on 30 November 2026.** All three finalized balance checks passed. The authorized Lasna cap is 3.10 lREACT. The serial benchmark quote including one additional slot rotation is 3.1814932 lREACT before further retries or unused closing deposits. Public attempts and transactions are both zero. There are no Run 004B payers, claims, public latency samples or close receipts. V2.2 signing remains locked.

| Lasna quote component | lREACT | Basis |
|---|---:|---|
| Direct signer fees | 1.0463772 | Historical Run 004 direct transaction fees across deployment, funding, operations and cleanup |
| Service on the ideal schedule | 1.6292056 | 63 Run 004B Anvil deliveries, 9,992,056 receipt gas, priced using the observed Lasna tariff at block 9,572,487 |
| Waiting for one more rotation | 0.5059104 | 32 ticks at 0.0158097 each, measured by the historical Primary Guardian’s reserve changes at blocks 9,466,801, 9,466,901 and 9,467,001 |
| **Serial run estimate** | **3.1814932** | **0.0814932 above the approved cap** |

The local sequence reaches B’s fill at cycle 2 and C’s first skip at cycle 3. In the public sequence C binds on Base after B fills, and Lasna attachment waits for the Base binding to become safe. The sampled Base safe head trailed latest by 238 seconds. The last two measured 32-tick windows took 3,476 and 3,490 seconds, about 109 seconds per tick. Missing the adjacent slot is therefore a material budget exposure. The extra rotation is a planning scenario. Actual safe lag, phase alignment and billed gas vary. Service consumption is counted once even when prepaid. Each additional retry or unused deposit requires additional budget.

[Finalized balance checks, tariff, block samples and quote in wei](../../evidence/run-004b/preflight-budget.json)

| Scenario | Local Anvil result | Public finalized result |
|---|---|---|
| A · hard liquidity stop | Three matched hops, paused, zero installment spend | Pending |
| B · yield recall | Net redemption of 100 mUSDC and a subsequent same-version purchase | Pending |
| C · transient shock | Local clearance, soft skip, budget event, unchanged watch reference and owner nonce | Pending |

[Local-only three-hop traces and benchmark](../../evidence/run-004b/SIMULATED/BENCHMARK.md) · [Local settlement and reconciliation](../../evidence/run-004b/SIMULATED/cost-ledger.json) · [Deployment and publication checklist](README.md) · [Historical Run 004 public benchmark](../run-004/BENCHMARK.md)
