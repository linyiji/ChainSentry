# ChainSentry
## Stop the next order when liquidity disappears

A scheduled buy can remain due after someone removes a pool’s liquidity. A proportional withdrawal can even leave the quoted spot price nearly unchanged. ChainSentry watches the reserves and gives the Base vault a second opportunity to stop before it spends.

**Public testnet result — Run 004 completed one of three planned scenarios.** The experiment used controlled test pools and test tokens. On the Unichain → Reactive Lasna → Base route, a 22% reserve withdrawal triggered a hard pause with zero installment spend. The source and destination block timestamps differ by one second. This is one sample, not a latency guarantee. [Origin Sync](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) · [Lasna dispatch](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) · [Base pause](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a)

| Controlled test | What the receipts establish | Outstanding criterion |
|---|---|---|
| A · reserve withdrawal | Base paused the affected strategy and spent zero on the installment | Complete |
| B · yield utilization reached 92% | 100 mUSDC returned to the hot buffer in two seconds of block time. The strategy stayed active | Subsequent same-version DCA delivery failed. [Recall](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195) · [Cycle 34](https://sepolia.basescan.org/tx/0xd6cf6722cb0bf277267881240b8182410111c56b6da76c6ed9821e6e0132c876) |
| C · transient local shock | Base cleared the alert. One later tick was skipped. Owner nonce stayed at three and the watch reference stayed at one through the shock | The public round did not confirm budget exhaustion. [Local recheck](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662) · [Skip](https://sepolia.basescan.org/tx/0x7883ad5b642a55cb76b38bd164e135c6d62f3a87bd3971cf955864e82ba44b41) · [Cycle 67](https://sepolia.basescan.org/tx/0x1a660f50a034fe0929df3091269f27389d037a84c21f94f4fd96909b537a8e12) |

### What Reactive does

An existing source pool emits its normal event. Lasna’s reactive contract matches the chain, emitter and event signature and requests a callback. The Base router checks the service provider and authorized sender, the strategy version and the bound monitoring commitment. The vault owns the final decision and can check local reserve depth before executing a scheduled trade. A hard risk pause requires the owner to resume. An eight-second polling comparison in the demo is a model. [Raw per-hop receipts](../../evidence/run-004/benchmark-raw.json)

### Funds, operations and agent integrations

The depositor approves a defined amount. The Base vault accounts for the input, purchased output and any yield shares by strategy. Only the owner can withdraw eligible balances. Three service payers have separate native-currency accounts. The finalized close records zero debt for all three, eight cleared dynamic filters and a surviving control listener. The cost ledger covers 155 transactions with zero unexplained wei across four wallets. [Finalized close and block coordinates](../../evidence/run-004/finalized-close.json) · [Cost ledger](../../evidence/run-004/cost-ledger.json)

Agents can inspect pools, compile a policy and prepare unsigned calldata through the bundled MCP stdio service. The wallet controls signing. V2.2 product signing remains locked. Local 750k replay results and the Run 004B rehearsal are simulation evidence. Wallet-resident protection, Safe modules, four roles and automatic yield re-entry are future public deployment goals. [MCP tools](../../mcp-server/README.md) · [Callback gas diagnostic](../run-004/callback-gas-diagnostic.md)

**Demo entry points** — Open the homepage, choose **Launch Workbench** for the inspector and simulated workflow, or **Archived Run 003** for the earlier evidence.
