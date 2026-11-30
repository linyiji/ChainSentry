# Evidence index

Use the run ID to identify the deployment and the data source to identify what was observed. A frozen snapshot of a public receipt keeps its original observation coordinates. A local replay has a separate source even when it replays a public transaction.

| Run | Source | Start here | Inspect |
|---|---|---|---|
| 001 | ONCHAIN_LIVE | [Ping/pong acceptance](runs/run-001-spike/README.md) | Source, dispatch, callback, counter delta and provider/payer debt at identified blocks |
| 002 | Deployment package | [Scope and acceptance](runs/run-002-dca-cron/README.md) | Earlier DCA package and operator instructions |
| 003 | ONCHAIN_LIVE, rendered as ARCHIVE_RUN003 | [Run and transaction index](runs/run-003-full-mvp/README.md) | Sell-shock three-hop pause with 10 mUSDC left. Drain log unforwarded, later Base reserve guard. Debt as cause of non-delivery is inferred. |
| 004 | ONCHAIN_LIVE, PARTIAL_LIVE | [Public benchmark](../docs/run-004/BENCHMARK.md) · [Raw samples](run-004/benchmark-raw.json) | A 1/1, B 0/1, C 0/1. [155 transactions](run-004/cost-ledger.json) and [finalized close](run-004/finalized-close.json) |
| 004B | SIMULATED | [Three-node Anvil benchmark](run-004b/SIMULATED/BENCHMARK.md) · [Local settlement](run-004b/SIMULATED/cost-ledger.json) | All three scenarios completed locally with Primary 750k and Sentinel 500k |
| 004B preflight | ESTIMATED, including pinned ONCHAIN_LIVE reads | [Budget components and chain heads](run-004b/preflight-budget.json) | 3.1814932 lREACT modeled against 3.10 authorized. Public transactions and public rounds attempted both zero. |

For an individual round, match source, Lasna dispatch and Base action by event coordinates and strategy/version. Read the failed destination receipts as well as successful calls. For settlement, compare native balances, service deposits and service consumption by payer and block, then reconcile each claimed token independently. Test-token principal, purchased tokens, yield shares and gas credits have different units. [Run 004 failure replay](../docs/run-004/callback-gas-diagnostic.md) · [Release and reconciliation procedure](../docs/run-004b/README.md)
