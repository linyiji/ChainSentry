# ChainSentry · English demo recording

Target **2:40**. Hard stop **2:45**. A timed read of the complete narration using Samantha at 144 wpm took **2:00.89**. The remaining **39.11 seconds** cover clicks and silent holds. A human presenter can shorten the holds to match their pace.

Use English in the workbench. Keep the Run 004 public evidence tab selected for the inspector and ledger. Show the MCP request with signing disabled.

## 0:00–0:17

**Picture.** Show an order due immediately after a proportional liquidity withdrawal.

**Voice.** Imagine your treasury buys a token every week. A few seconds before the next purchase, someone withdraws liquidity. The spot price can look almost unchanged. Would your scheduled trade still go through?

## 0:17–0:40

**Picture.** Open the homepage and point to the completed-round count.

**Voice.** This is ChainSentry. The homepage shows what actually happened on three public test networks. We used controlled pools and test tokens. Of three planned scenarios, one passed every requirement. The other two each proved a protective action and exposed a limit.

## 0:40–1:09

**Picture.** Open Workbench → Sentinel. Select A. Open each of the three event coordinates.

**Voice.** Open the inspector and choose A. On the left, a Unichain pool reports its reserves after a twenty-two percent withdrawal. In the middle, Reactive Lasna matches the pool event and dispatches a callback. On the right, the Base vault pauses the strategy. The installment spent zero. The source and destination block timestamps differ by one second in this sample.

## 1:09–1:28

**Picture.** Select B. Show the redemption and the failed follow-up receipt.

**Voice.** Now select B. Utilization reached ninety-two percent. One hundred test dollars came back from the yield pool into the cash buffer. The strategy remained active. The later purchase failed at the original callback gas ceiling.

## 1:28–1:46

**Picture.** Select C. Highlight the owner nonce, watch reference and the outstanding criterion.

**Voice.** In C, Base checked the recovered pool itself and cleared the warning. The owner's wallet nonce stayed at three. The watch stayed attached. We observed a skipped installment, while the hourly limit still needs a public retest.

## 1:46–2:09

**Picture.** Open the Run 004 ledger. Show all four residuals, then the three payer records.

**Voice.** Open the ledger. Each number links back to a receipt or a fixed block. The four wallet balances reconcile across one hundred and fifty-five transactions. The three service payers ended with zero debt. This is also where you can distinguish deployment fees from service consumption.

## 2:09–2:40

**Picture.** Show the unsigned MCP output, then the custody and roadmap panel. Hold the final frame.

**Voice.** An external trading agent can use the same policy compiler over M C P. Inspect a pool, compile the rules, then prepare an unsigned transaction. Only the wallet decides whether to sign. The vault keeps separate balances for each strategy, and the owner controls withdrawals. Public signing stays locked until the next run satisfies all three scenarios.

## Evidence for the recording

[A origin, relay and Base receipts; B recall and failure; C clearance, skip and failure](BUIDL_EN.md) · [Full block-pinned end state](../../evidence/run-004/finalized-close.json) · [Full per-transaction ledger](../../evidence/run-004/cost-ledger.json) · [Gas replay](../run-004/callback-gas-diagnostic.md)
