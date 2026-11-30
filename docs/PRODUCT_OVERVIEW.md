# ChainSentry product overview / 产品蓝皮书

ChainSentry gives an investor, treasury or trading agent a way to specify **when the next trade must stop**. A pool can lose liquidity on one chain while an order remains due on another. The project starts with that narrow failure mode, records what happened to one installment, then reuses the same subscriptions and enforcement contracts for other strategies.

「一根针扎透，一张网铺开」在这里有具体含义：先证明一次撤池后，Base 可以在花钱之前停手。再让多条策略共享 Lasna 的事件监听，并按各自的版本、阈值与资金账户处理。Run 004 里，三条策略各投入 120 mUSDC，面对的风险不同，结案时合计领回 360 mUSDC。[实盘账本](../evidence/run-004/cost-ledger.json)

## Users and decisions / 谁在使用

| User | Decision | Product path |
|---|---|---|
| Individual investor | Can I schedule purchases while limiting exposure to a thinning pool? | Inspect the pool, choose a budget and schedule, preview guardrails, then simulate and inspect claims. |
| DAO treasury | Can I stage sales and document price impact, spending limits and governance? | Compare a bulk sale with installments, rehearse Safe 2/3 approval and examine the ledger. The simulated Safe is a design preview. |
| Trading-agent integrator | Can my agent explain a policy and prepare a bounded action without holding a signing key? | Inspect → compile → prepare unsigned calldata via MCP. The external owner decides whether to sign. |

## The seven workspaces / 七个工作区

| Workspace | What the user can inspect or change | Assistance and evidence |
|---|---|---|
| Treasury overview / 金库总览 | Compare strategy direction, execution chain, sources, exposure and guardrails. Clone a configuration. | Inline portfolio attribution explains which draft inputs differ. |
| Strategy management / 策略管理 | Inspect an individual strategy, lifecycle, custody and withdrawal rights. Promote a simulated configuration to the live checklist. | Simulated wallet actions carry session labels. |
| Create / 创建策略 | Configure Buy DCA or treasury Sell, hot-buffer slices, optional yield and risk limits. Publish to simulation, stress test or deployment review. | Inline intent fill and parameter audit expose a reviewable draft. |
| Pool library / 观察池库 | Inspect liquidity, direction and sensitivity to order size. Carry the selected pool into a draft. | Inline pool diagnosis explains the basis for a threshold. |
| Sentinel / 跨链哨兵 | Follow an origin log through Lasna to Base, inspect gas replays, subscriptions and service payers. | Public receipts and local replay tables identify their sources separately. |
| Stress drills / 压力演练 | Apply a controlled shock to a local session and inspect the per-shock cost comparison. | Any simulated saving depends on the modeled trade. |
| Ledger / 资金账单 | Inspect Run 004 settlement and residuals, the four Run 003 event groups, or simulated activity. | Full precision and transaction links are available in the evidence view. |

The bilingual prototype uses four embedded assistance functions: intent compilation, draft audit, pool diagnosis and portfolio comparison. Contract eligibility and custody remain deterministic. 用户可以检查、改写或放弃建议；助手没有成交签名权。[Assistance module](../frontend/src/lib/ai-assist.ts) · [MCP tools](../mcp-server/README.md) · [Workbench](../frontend/README.md)

## Where the money goes / 资金与授权

**V2.2 escrow.** The application prepares an allowance for the chosen amount. A Base vault holds strategy assets and accounts separately for unspent input, purchased output and yield shares under a strategy ID. The owner can pause, cancel and claim eligible holdings directly through the contract. Base verifies the callback authority and strategy state before spending. A hard risk pause requires an owner resume. The current public product write gate is locked.

**Wallet-resident execution is a design extension.** Funds would stay with the wallet or Safe. An allowlisted target, a limited allowance per installment and a Guard/Module would enforce spending discipline. This route needs its own integration, tests and deployment before it can protect a wallet. [Custody and deployment scope](../docs/dorahacks/BUIDL_EN.md)

## Three stages of operation / 冷启动、运行、恢复

1. **Fund and bind.** In local V3, an initial token allowance to Permit2 precedes a one-use witness. Base funding, creation and source binding succeed or revert together. The strategy waits for a separate Lasna attachment acknowledgement.
2. **Monitor and execute.** Lasna listens to events and schedules tickets. Base checks authorization, versions, deadlines, current reserves and available budget. Repeated sources can share a physical subscription. Shared monitoring still incurs service charges.
3. **Recover or exit.** A transient alert can clear on Base with the rule still attached. Local V3 may redeposit eligible idle funds only after checking strategy state, fresh adapter health, redemption capacity, share price and hot-buffer coverage. A hard pause requires the funder. The operator monitors and refuels each chain in its own native currency.

持续运行依赖订阅有效、服务余额充足、回调 gas 够用且健康观测新鲜。Run 004B 的预算预检就因为多等一轮可能超支而在签名前停止。[Preflight calculation](../evidence/run-004b/preflight-budget.json)

## V3 authority and gas / 四角色与服务费

| Role | Local V3 authority |
|---|---|
| Author | Signs the policy when distinct from the funder. Changing a signed monitoring commitment can require a new signature. |
| Funder | Commits the exact deposit and controls pause, resume, cancellation and exit. Unspent principal belongs to the funder. |
| Executor | Authenticated router and callback identities enforce the signed policy. Execution settles into the vault. |
| Recipient | Receives purchased output and realized net yield at the signed destination. A zero recipient resolves to the funder before hashing. |

Each chain's SharedFeePoolV3 funds its local provider using native currency. Token fees, shares and gas reserves have different owners and units. Converting token revenue into future gas is an operator treasury decision. [Permissions, invariants and local caveats](v3-local.md)

## Unit economics and alternatives / 单位经济与替代方案

A successful 10 mUSDC Run 003 installment incurred a 0.01 mUSDC protocol fee and a 0.02997 mUSDC modeled pool fee on the 9.99 input. Price impact and transaction costs are separate. An avoided or reverted trade has no successful-swap protocol fee, although monitoring and delivery can still cost gas. A user evaluating a small order should compare those costs with expected yield over the actual holding interval. [Fee model and assumptions](fee-model.md)

In Run 004, three-chain deployment fees were 0.000000698 ETH on Unichain, 0.000102853 ETH on Base and 0.7394475 lREACT on Lasna (rounded). Service net consumption was 0 ETH, 0.000023209263 ETH and 1.6703084 lREACT respectively. A service deposit can leave reusable credit. Allocating the entire deposit or the whole deployment cost to a single successful pause would overstate its marginal cost. [Raw costs and attribution windows](../evidence/run-004/cost-ledger.json)

A polling keeper suits teams that already operate an indexer and signer. Application messaging suits systems that control the source sender. ChainSentry's distinguishing integration is the ability to observe an existing pool event, apply a Solidity policy on Lasna and independently enforce spending limits on Base. The eight-second polling benchmark is modeled. No live competitor latency was measured. [Four-dimensional architecture comparison](../README.md#why-reactive)

## Release path / 演进路线

| Stage | Verification | Next acceptance boundary |
|---|---|---|
| V1 / Run 003 | Public proof of a remote pause and a separate Base reserve fallback | Archived reference for source-to-callback tracing |
| V2.2 / Run 004 | Public 1/3, all strategies settled | Preserve B/C failures and signed evidence |
| Run 004B | Local 3/3 at 750k Primary / 500k Sentinel. Public attempts 0 | Sufficient authorized budget, independent finalized receipts, reconciled claims and four matching deployment identities |
| V3 | Local tests in an independent namespace, vault runtime 17,738 B | Public adapter, Permit2, funding, recovery and authority verification plus independent security review |
