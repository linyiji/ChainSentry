# Run 004 observation protocol

The [preflight readings](../../evidence/run-004/preflight.json) are pinned public RPC observations. The 0.02 ETH, 0.05 ETH and 0.5 lREACT floors are preparation targets. Requote the complete deployment and callback workload before signing. The historical debt query tests RPC capability using the wallet address. Terminal service debt must later be checked separately for each deployed payer.

From the repository root, install the frontend dependencies and build the Foundry artifacts. Node 22, curl and Foundry are required.

```sh
node scripts/run004-preflight.mjs "$DEPLOYER_ADDR" "$OPERATOR_ADDR"
node --test scripts/*.test.mjs
node contracts/script/v2/lean-run.mjs --sentinel-ops
```

The operator address is optional for a shared account. Set UNICHAIN_SEPOLIA_RPC, BASE_SEPOLIA_RPC and REACTIVE_LASNA_RPC to select endpoints. The tools also support the RPC environment names in config/networks.json, public defaults and HTTPS_PROXY.

## Capturing approved live rounds

Extend the private sentinel-ops config with the initial shard address in `sentinel`, a poll interval in `pollMs`, and an ordered `rounds` array. The existing `allowedSources` map must contain the actual controlled emitters, including the Base yield adapter and recovered pair. Prepare an ACTIVE, bound and attached strategy before each round arms. Use a separate fresh strategy/version for each hard stop. Use one active yield adapter cohort for the utilization round; its recall latch is adapter-wide. Set a timeout long enough for the subsequent eligible Cron slots in B and C.

Example round definitions (replace address placeholders with deployed contracts; net input is in the origin model's token base units):

```json
[
  {"label":"drain-01","branch":"A","id":"1","version":1,"source":"<Unichain controlled pool>","originEvent":"Sync","tokenInIndex":0,"netInputRaw":"9990000","timeoutMs":180000},
  {"label":"recall-01","branch":"B","id":"2","version":1,"source":"<Base yield adapter>","timeoutMs":1800000},
  {"label":"recover-01","branch":"C","id":"3","version":1,"source":"<Base controlled pair>","timeoutMs":3600000}
]
```

Run `node scripts/run004-benchmark.mjs "$OPS_CONFIG"`. Wait for the round's **ARMED** message before sending its stimulus from the separate authorized operator session. For an automated Step 3B session only, an explicit `--driver /absolute/operator-program` launches the operator's executable with the config path and round label after the observer arms. The observer uses read-only RPC methods. It does not deploy, sign, retry callbacks, or unlock a registry.

- **A.** Drain the controlled origin pool or release from a controlled vesting source (`originEvent: VestingReleased`). The matcher requires the source tx/log/block, dispatch for the configured strategy/version, Router coordinate and matching guard plus Vault pause in the same Base receipt. Soft or independently local pauses are retained separately. An optional `originTx` restricts matching.
- **B.** Trigger utilization of at least 9000 bps. Match the Guardian's source coordinate and request key, the Router recall receipt, net redemption into this strategy's hot bucket and a later positive same-version DCA fill. Leave sufficient remaining budget so the proof window ends ACTIVE.
- **C.** Trigger a transient Base Sync, restore reserves before callback, then drive the bound soft rule across eligible slices until the rolling budget is reached. The scenario must fit the configured cap and hour. The observer verifies the dismissed coordinate, consumed soft skips, cap event, stable ACTIVE version/control sequence and retained Sync watch count. Use a dedicated strategy-owner EOA and a separate shock operator for C. An unchanged Base owner nonce at both pinned blocks proves zero mined transactions from that EOA in the window.
- **Retries and gaps.** Run the existing sync-retry operator path when needed. Dispatch/retry hashes, observed logs and timeouts stay in the denominator. Preserve a distinct label for each attempt. Keep traffic isolated to the rehearsal sources. If interrupted, inspect the partial raw round and release a stale process lock only after confirming the observer has stopped.
- **Timing and comparison.** The observer captures block timestamps and first-seen log times on one monotonic clock. It archives canonical receipt checks at collection time; confirm finality again before registry sign-off. Read-only RPC polling and load balancing contribute observation error. The 8 s control assumes its last poll was immediately before the shock and its scheduled slice is 3.5 s later. The integer 997/1000 AMM quote uses the origin pool's prior-block and post-event reserves. Isolate each drain in its own block. The report distinguishes modeled output shortfall from actual Base gross spend. A remote drain alone establishes no measured cash saving on Base.

Raw rounds are checkpointed in `evidence/run-004/benchmark-raw.json`; `docs/run-004/BENCHMARK.md` is generated from those samples. The read-only preflight and mock tests do not create live latency evidence.

## Driver, owner isolation and publication

To reproduce preparation, A/B/C driver invocation, evidence rendering and cleanup without funds, run `node contracts/script/v2/lean-run.mjs --run004-rounds`. The three nodes are ephemeral Anvils with the production testnet chain IDs. The local transport delivers mined logs to the contracts and injects Cron100 only when the driver is waiting for an eligible slot. Evidence is tagged SIMULATED and written under a fresh temporary directory removed on exit.

For the subsequent signed deployment, use the origin script's `fixtures()` on Unichain and `baseRecoveryFixtures()` on Base. The Base fixtures are a controlled reserve emitter with atomic drain/restoration and a separate vesting emitter for Action 1. The executable verifies deployed fixture runtime code. The A drain check requires a single Sync of that controlled pool in its block. Unrelated public traffic can share that block.

Extend the operator JSON with these fields before preparing:

| Field | Value |
|---|---|
| `originPool`, `originVesting` | Deployed Unichain fixtures for the registry |
| `policy`, `depositRaw`, optional `activationFeeWei` | Full V2 policy tuple with deployed input/output tokens, approved execution pair and DEX adapter, deposit in input base units, exact activation fee |
| `operator`, `strategyOwner`, `accounts` | Operator, separate Branch C EOA and map from lowercase public address to Foundry keystore alias |
| `terminalPath` | Absolute path to evidence/run-004/terminal.json |
| `rounds[].source`, C `softSource` | A controlled Unichain pool or vesting emitter, B approved Base yield adapter, C Base recovery pool and separate Base vesting emitter |
| `rpcEnv`, `allowedSources` | Per-chain environment variable names and exact allowed addresses, including both C emitters |

Leave id/version unset for new strategies. The helper checkpoints the creation receipt and assigns them from Base. It snapshots finalized source reserves, pre-installs the primary filters and uses the normal verified sync-attach workflow. The C owner stipend tops the account up to 0.003 Base ETH, and preparation sets the dedicated rehearsal Router's rolling skip cap to one. Cleanup restores its original cap. Give B and C a timeout covering actual slot cadence (C needs two eligible slots less than one hour apart); prepare fresh strategies close to the stimuli. Public Cron is generated by Lasna, so neither signer can force an early slot. Only controlled test tokens are minted when balances are insufficient.

After **separate Step 3B sign-off**, signing helpers require `RUN004_LIVE_SIGNOFF=STEP_3B`. Run from the repository root:

```sh
node scripts/run004-prepare.mjs "$OPS_CONFIG" sequence
node scripts/run004-prepare.mjs "$OPS_CONFIG" cleanup
node scripts/run004-finalize.mjs "$OPS_CONFIG"
```

The sequence prepares and arms one round at a time so that a drain cannot prematurely pause future rounds sharing its source. The prepare-only subcommand and direct observer invocation remain available for isolated/manual rounds.

The final command checks the public archive and terminal evidence against finalized receipts and state from the canonical public endpoints independently of the driver RPC configuration. It prints the proposed registry and flags retries/fallbacks. After review, adding `--apply` writes the registry, refreshes frontend frozen inputs and publishes the README evidence link. Keep the signer configuration private. Rerun the frontend build before publishing the unlocked interface.
