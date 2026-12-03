# Run 004B operator and evidence guide

**Public testnet evidence finalized.** All three branches passed, the four deployment identities matched and the four wallet ledgers balanced. [Receipts and closing state](BENCHMARK.md) · [Current service health](https://chain-sentry-azure.vercel.app/api/health/onchain)

## Local reproduction

Use Node 22 or later from the repository root. The existing Desktop runtime on the rehearsal Mac is also available by adding `$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin` to PATH in the current shell.

```sh
(cd contracts && forge build --offline && forge test --offline --fuzz-seed 0x4001)
node contracts/script/v2/lean-run.mjs --run004b-rounds --archive-simulated
node contracts/script/v2/lean-run.mjs --run004-rounds
python3 scripts/run004-sealed.py --portable | diff - docs/run-004b/portable-digests.txt
node frontend/scripts/frozen-inputs.mjs --check
```

The portable digest verifies exact creation and runtime bytecode, link references, immutable patch groups, ABI, sealed sources and the historical archive. The [original build-session digest](frozen-digests.txt) also includes compiler-assigned source and AST IDs, which can differ between compilations.

The Primary Guardian reads `baseSepolia.primaryGuardianCallbackGasLimit` (750,000 per ticket). The Sentinel uses `defaultCallbackGasLimit` (500,000). The original public deployment can be reproduced with `DeployCrossChainSentinel.lasnaLegacy004()`. The legacy Anvil fixture retains its original local allowance. [Deployment entry points](../../contracts/script/v22/DeployCrossChainSentinel.s.sol)

| Tickets routed in one slot | Requested gas | Gas around the mock proxy delivery, including the proxy call | Fills |
|---:|---:|---:|---:|
| 1 | 750,000 | 495,153 | 1 |
| 2 | 1,500,000 | 794,806 | 2 |
| 3 | 2,250,000 | 1,095,358 | 3 |
| 4 | 3,000,000 | 1,396,757 | 4 |

The slot tests activate strategies spaced 32 IDs apart. Each test asserts that the Guardian requested the stated limit and each target strategy executed exactly once. The three-node scenario independently reads both deployed getters and records callback gas, ticket count and status for each local delivery. [Slot test](../../contracts/test/v22/CallbackGas004B.t.sol) · [Delivery records](../../evidence/run-004b/SIMULATED/anvil.json)

### Local settlement by asset

| Strategy | Input claimed (mUSDC) | Purchased output claimed (mWETH) | Residual shares |
|---|---:|---:|---:|
| A | 120 | 0 | 0 |
| B | 100 | 0.009958044859424986 | 0 |
| C | 110 | 0.004977532900900798 | 0 |

Three fills spent 30 mUSDC gross, including 0.03 mUSDC in execution fees. The final claims reconcile to 330 mUSDC plus 0.014935577760325784 mWETH. Three payer debts are zero in the mock provider. The ledger for the simulated sequence and cleanup opens **after** local deployment. The Base Anvil accounting fixture explicitly uses an Ethereum-family Prague EVM. The default Base-family Anvil charged a native rollup component absent from its raw receipts. Public accounting uses actual inclusion prices and L1 fees and refuses unexplained wallet residuals. Local fees and latency are unsuitable for a public quote. [Simulated ledger](../../evidence/run-004b/SIMULATED/cost-ledger.json) · [Scenario receipts](../../evidence/run-004b/SIMULATED/benchmark-raw.json) · [Terminal state](../../evidence/run-004b/SIMULATED/terminal.json)

## Public sign-off and order of operations

1. Confirm the deployer, independent Branch C owner, attempt count, maximum spend and a fresh quote covering deployment, deposits, service usage, waiting, retries and cleanup. Run `node scripts/run004-preflight.mjs "$DEPLOYER_ADDR"` at current finalized heads. A positive per-chain balance check alone does not establish the full budget.
2. Set `runId` to `run-004b`, `dataSource` to `ONCHAIN_LIVE`, and `terminalPath` to this repository’s absolute `evidence/run-004b/terminal.json` in the new operator config. Record operator, distinct strategyOwner and RPC environment variable names. Run `node scripts/run004-accounting.mjs open "$OPS_CONFIG"` **before the first transaction** to capture four balances/nonces. Opening is write-once. Save the baseline directory digest.
3. Deploy or verify the controlled Unichain sources, Base dependencies, new vault and router, and new Lasna shard and Primary Guardian. Complete Base/Lasna binding, pool provisioning and three same-chain payer deposits. Save deployment and funding transaction hashes, including reverted attempts. Run `node scripts/run004-accounting.mjs verify "$OPS_CONFIG"` after the blocks finalize. The verifier checks runtime against local artifacts, recursively verifies linked library code and checks both directional bindings, caller identities and both gas getters.
4. Only after separate authorization, the public command session uses `RUN004_LIVE_SIGNOFF=RUN_004B`. Run `node scripts/run004-prepare.mjs "$OPS_CONFIG" sequence` with fresh round labels. A requires hard pause and zero debit. B requires positive redemption and a later same-version fill. C requires local clearance, an attributable skip, budget exhaustion, retained references and an unchanged owner nonce in the observation window. Capture every attempt. A failed attempt remains in the archive.
5. Run `node scripts/run004-prepare.mjs "$OPS_CONFIG" cleanup`. Collect each token’s claim, remaining shares, active filters, persistent control listener, provider, payer and observation block. Record any service top-up or off-script transfer. Stop if any user entitlement remains.
6. Under `evidence/run-004b/`, create `transaction-inventory.json` from this run’s receipts with the same runId, dataSource, vault, router, sentinel and primaryGuardian as the operator config. Its `transactions` array holds `{chainId, txHash, stage}` for deployment, external funding, direct transfers and any manually submitted transactions. Accepted stages are deploy, funding, branchA, branchB, branchC and cleanup. Normal operator submissions also append a run-tagged receipt journal. Reconcile any unclassified contract logs or missing nonces with an identified receipt. Run `node scripts/run004-accounting.mjs close "$OPS_CONFIG"`. It writes the ledger, per-token claims, fees, fixed block terminal state and cost report. External/internal native movements that cannot be attributed leave an explicit residual and block release.
7. Run `node scripts/run004-finalize.mjs "$OPS_CONFIG"` for a read-only dry-run. The finalizer checks canonical receipts and state, all four identities, full branch coverage, the finalized close, settled ledger and prospective frontend projection. Following sign-off, `--apply` synchronizes the registry, README and selected snapshot under a release lock. A synchronization error restores the prior files. Confirm the live product gate and independently open historical Run 004 and the simulated prototype.

### Resume a read-only observation after a client outage

If the Branch B client exits while waiting for its eligible slot, first verify the original observer recorded utilization, dispatch, recall and redemption. While the original observation window is still open, run `node scripts/run004-resume-recall.mjs "$OPS_CONFIG" recall-01`. This resumes receipt collection for the same funded strategy, version and stimulus. It preserves the interrupted sample under `observer-interruptions/`. Later logs carry their collection time and the three-hop observer delta uses only timestamps recorded by the original observer. Acceptance still requires the subsequent public fill, an unchanged control sequence and canonical receipts.

Public evidence belongs directly under `evidence/run-004b/`. Its report belongs under `docs/run-004b/`. The historical Lasna supplemental receipt and the 500k–900k gas replay remain exclusively under Run 004. The frontend publishes a per-run summary plus `evidence/current.json` for the product gate. [Historical callback diagnostic](../run-004/callback-gas-diagnostic.md)
