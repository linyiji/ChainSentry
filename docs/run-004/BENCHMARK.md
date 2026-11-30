# Run 004 benchmark

Percentiles use nearest rank across completed rounds of the same branch. Completion counts include every armed attempt. Signed block-time deltas include cross-chain clock skew. Observer deltas use first-seen logs on one monotonic clock and include polling and RPC delay.

| Branch | Completed / attempted | Completion | Block seconds p50 / p90 / p95 | Observer ms p50 / p90 / p95 |
|---|---:|---:|---|---|
| A | 1/1 | 100.0% | 1 / 1 / 1 | -640 / -640 / -640 |
| B | 0/1 | 0.0% | — / — / — | — / — / — |
| C | 0/1 | 0.0% | — / — / — | — / — / — |

## drain-01 · Branch A

Matched all branch conditions.

- [Hop 1 · chain 1301 · block 69024036 · log 0](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049)
- [Hop 2 · chain 5318007 · block 9462970 · log 3](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce)
- [Hop 3 · chain 84532 · block 64772984 · log 2](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a)

Simulated 8 s poller, slice 3.5 s after drain. Net input 9990000, pre-drain quote 908759373833830746, drained quote 723352113541582286, difference 185407260292248460 output base units. Guard observed ahead of modeled slice: false. Modeled bad fills avoided: unproven. Actual Base gross spend change across the armed window: 0 input base units. The comparison prices a hypothetical trade in the origin reserve curve. Real Base execution and origin liquidity are independent.

## recall-01 · Branch B

Yield redeemed. The subsequent same-version DCA ticket failed at the Base Callback Proxy.

- [Observed transaction](https://lasna.reactscan.net/tx/0x8f33287c3c1b5ff483ed2ecef3ea9831d56be0d6de1335840f50b162a5aa863b)
- [Observed transaction](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14)
- [Observed transaction](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195)
- [Observed transaction](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6)
- [Observed transaction](https://lasna.reactscan.net/tx/0x095aa723143cac9711f249c3b1582129e97e5905f390c9003dcdb2ec61bc03b7)
- [Observed transaction](https://lasna.reactscan.net/tx/0xdbafafa329b9edb9a57d05dd4cd2f4e5d71c2e44e8ef5a3ddcebf36622362c35)
- [Observed transaction](https://lasna.reactscan.net/tx/0x14254b267c4d8345d0a99fe8293181925b2c5a140f030668a857812174ab4998)

## recover-01 · Branch C

Local risk cleared and the first soft skip was consumed. The budget-limit ticket failed at the Base Callback Proxy.

- [Observed transaction](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612)
- [Observed transaction](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662)
- [Observed transaction](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f)
- [Observed transaction](https://lasna.reactscan.net/tx/0xdde6cd267fa3a6d3f1bb152d498b00a0d424fd4d443fe4876e7812f58f1bb4f9)
- [Observed transaction](https://sepolia.basescan.org/tx/0xdd07a181533ea5a3b4649c9300c95f328afc8ba3d55778c5bd8e19eb5acf5daf)
- [Observed transaction](https://sepolia.basescan.org/tx/0x7883ad5b642a55cb76b38bd164e135c6d62f3a87bd3971cf955864e82ba44b41)
- [Observed transaction](https://lasna.reactscan.net/tx/0xa52d76024fd4a4f38c67287c273dbfe5a4609483d54a88db4ffdaf352aa4bddc)
- [Observed transaction](https://lasna.reactscan.net/tx/0xb72666a8a48f476ac19716e460126cd19b3d2e8acc5b81f518721c9abaf88c4c)
- [Observed transaction](https://sepolia.basescan.org/tx/0x8a9a3eeb9f6da7673c84d60b8e510e4f4ac55890aa4aa2dca49fb97aae3a1613)
- [Observed transaction](https://lasna.reactscan.net/tx/0x84694b2c8984a50ae003ec8504def7d444c29a0a181c3f2a075b914815e0f6d6)
- [Observed transaction](https://lasna.reactscan.net/tx/0xecb46c9be29fa1d15cf65bab57b236cfd3efd4c6d94006b5fbd5dc8d7a4c469f)
- [Observed transaction](https://lasna.reactscan.net/tx/0x79aa65423b318921367edbfd092bd7679268c74b75fcb4c13128ea74c69c4a41)
- [Observed transaction](https://lasna.reactscan.net/tx/0xcb6e1bab8322f8c0c4e5219c5d90898355ca5746d3a70a813920ebf46a8af8e6)
- [Observed transaction](https://lasna.reactscan.net/tx/0x05ba08edc23a341f0c9bd58fcc1e9e9d4e2b541de0970a57b111522086c840bd)
- [Observed transaction](https://lasna.reactscan.net/tx/0xb3f3c3f75004c7573a78297600bc926016e09533b08330e09fa87d74f839388b)
- [Observed transaction](https://lasna.reactscan.net/tx/0x9f2a1a86119998513cebceecdae2572721562ab274611447885b7417d1079b3b)
- [Observed transaction](https://lasna.reactscan.net/tx/0x0afabd8a46e4e0d2ab27aa72d88bb009ae0af24f35e0f8ef04dc890c756f6e38)
- [Observed transaction](https://lasna.reactscan.net/tx/0x5195daac41fabca84d67709145a94810d663c9eee72a2c752cdd0ee688ef0012)
- [Observed transaction](https://lasna.reactscan.net/tx/0xce1107f5457f5838cac737e6796d77a7d0514425106699ecf9bef37498540485)
- [Observed transaction](https://lasna.reactscan.net/tx/0xab779a6945ecf6e5df47cba297f15709ff8e0848ab8282f7ed7d84a7097edcdc)
- [Observed transaction](https://lasna.reactscan.net/tx/0xe631171e17f9db2fc33b8a2ca5f6284244241b8e1334139406cfd8adc827ef5e)
- [Observed transaction](https://lasna.reactscan.net/tx/0xd7621e640fcdfc41180fffeea86cb3e969b96444b9f171bd37b2ee1fe309abc7)
- [Observed transaction](https://lasna.reactscan.net/tx/0x2acb9781ed562dee040cbb1eeb86c2915dbeaab61c634cadc8b5e468aa87f3d7)
- [Observed transaction](https://lasna.reactscan.net/tx/0xc281c0dcbd634eccd53889e37e9ea1dcc82183d31395cb2a2b741a9313ef54f0)
- [Observed transaction](https://lasna.reactscan.net/tx/0x034ca68a00ab0145e2b483ea43b1e850dbdb46b7949dba730e5d2db82e434768)
- [Observed transaction](https://lasna.reactscan.net/tx/0xdd50a6efa8d4d182c1f47057f08048dfbab51e85cb8a686cf7eb4016a8fe641b)
- [Observed transaction](https://lasna.reactscan.net/tx/0x352555b6ae26c08001be00826561bc2293197dda6697fda4cb0b2509e4898edf)
- [Observed transaction](https://lasna.reactscan.net/tx/0xa88490c9b63600b879faf9084f4ebd2064e8fb4df3cac36cc9049a1ef5627bd0)
- [Observed transaction](https://lasna.reactscan.net/tx/0x2aa3095c7a1367f5541a249e5dd5803095cb6eedf23042d7a888bdf7218cb4ae)
- [Observed transaction](https://lasna.reactscan.net/tx/0x1d868bafa27047e5034f405d963afa3856da8cb5529a2984cacbbe03aaf3f3dc)
- [Observed transaction](https://lasna.reactscan.net/tx/0xb49c4413d33f04a9652a9f2ed013ff4c4735b630ad25ff312442edc9947b10c0)
- [Observed transaction](https://lasna.reactscan.net/tx/0x4db05334524786c55154096fe15c2b7a02250d7a82f84c44d83472f65766691a)
- [Observed transaction](https://lasna.reactscan.net/tx/0x0ccd020d5f370adaadd9c6c6b0a93d9762a9e64f677e474da34ce105e1227530)
- [Observed transaction](https://lasna.reactscan.net/tx/0x7de6859480f9b4f0d7764f9ccdff16b8552e3ac9c74360e9ebbba37c63d9030f)
- [Observed transaction](https://lasna.reactscan.net/tx/0x9cf2169a0ee02656538c5d0adfa182af20483da71f8c0fd765d459e88f425a7c)
- [Observed transaction](https://lasna.reactscan.net/tx/0x6130d07579b95e44544c61e941830fea0812d127527873b81ccf689584ed1783)
- [Observed transaction](https://lasna.reactscan.net/tx/0x5dc3ed95194a0d00ec98baabf9af70bd1d8d756a05c808645cf090138bf30806)
- [Observed transaction](https://lasna.reactscan.net/tx/0x434edf99b5387422058d0181771c99e51cc96faa7b38562283c95539f8ab477d)
- [Observed transaction](https://lasna.reactscan.net/tx/0x8678659e92b61ab72931ba0fcb462b50c7bc7a2e71c4ebed699c7c3ef1c0a46d)

## Run 004 On-Chain Cost & Unit Economics

Operator and strategy-owner outlays are reported in each network’s native currency. Amounts below use finalized receipts and block-pinned payer balances. [Full transaction ledger](../../evidence/run-004/cost-ledger.json).

| Cost | Unichain ETH | Base ETH | Lasna lREACT |
|---|---:|---:|---:|
| One-time deployment and wiring | 0.000000697853530212 | 0.000102853354216355 | 0.7394475 |
| Funding transaction fees | 0 | 0.000000581214858688 | 0.013824900000034683 |
| Cleanup transaction fees | 0 | 0.000003413927241552 | 0 |
| Principal deposited to the three payers | — | 0.0002 | 1.93 |
| Net service credit consumed | — | 0.000023209263 | 1.6703084 |
| Closing service reserves | — | 0.000176790737 | 0.2596916 |

| Matched-event marginal mean | Completed / attempted | Unichain ETH | Base ETH | Lasna lREACT |
|---|---:|---:|---:|---:|
| Branch A | 1 / 1 | 0.000000045113619815 | 0.0000019704102 | 0.0213177 |
| Branch B | 0 / 1 | — | — | — |
| Branch C | 0 / 1 | — | — | — |

The mean includes direct stimulus signer fees and the observed net service debit on distinct matched decision and fulfillment blocks. Whole-window movements, including idle Cron and concurrent preparation, are reported separately in the JSON. Charges within a shared block cannot be split by individual event. The underlying ledger preserves full wei precision and all armed attempts.

| Wallet | Chain | Opening | Closing | Net change | Reconciliation residual (wei) |
|---|---:|---:|---:|---:|---:|
| Deployer | 1301 | 0.022 | 0.021999257032849973 | -0.000000742967150027 | 0 |
| Deployer | 84532 | 0.056949333900925531 | 0.041629616062556126 | -0.015319717838369405 | 0 |
| Branch C owner | 84532 | 0 | 0.002993341724854449 | 0.002993341724854449 | 0 |
| Deployer | 5318007 | 1.997391919994973919 | 0.221014719992008188 | -1.776377200002965731 | 0 |

The Base opening balance was observed at nonce 29. Nonce 28 was the preceding Base bridge deposit, already included in that balance. The 0.012 Base ETH faucet request and its 1.2 lREACT credit are recorded as a cross-chain funding transfer.
The separate Branch C owner received 0.003 Base ETH, paid 0.000006658275145551 ETH in transaction fees, and held 0.002993341724854449 ETH at block 64809840.

### Branch B · partial live evidence

[84532 tx](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14) → [5318007 tx](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6) → [84532 tx](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195). Block timestamp delta 2 s. Observer polling delta 0 ms. This measures the linked three-hop substep. Full-branch latency percentiles exclude incomplete rounds.

The 9,200 bps utilization event redeemed 100.00 mUSDC into the hot bucket. At the closing observation, strategy 2 was at version 1 with gross spent 0 base units. No later same-version fill was proven. The original three-hop poll and subsequent RPC interruption are preserved in the [observer checkpoint](../../evidence/run-004/benchmark-interruption-recall-01.json).

[Failed delivery receipt and matching Lasna dispatch](../../evidence/run-004/branch-b-slot34-callback.json).

[Failed delivery receipt and matching Lasna dispatch](../../evidence/run-004/branch-b-slot66-callback.json).

### Branch C · partial live evidence

[84532 tx](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612) → [5318007 tx](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f) → [84532 tx](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662). Block timestamp delta 1 s. Observer polling delta 0 ms. This measures the linked three-hop substep. Full-branch latency percentiles exclude incomplete rounds.

LocalRiskCleared was delivered. Consumed soft-skip cycles: . Rolling limit event observed: false. Strategy owner nonce 3 → 3. Source refcount 1 → 1.

[Failed delivery receipt and matching Lasna dispatch](../../evidence/run-004/branch-c-slot67-callback.json).

The first Branch C soft skip consumed a real, unexpired cycle 35 ticket after an owner-authorized Guardian retry. The original tick had failed before the shock. The deployment operator signed the retry on Lasna. [Original and retry receipts](../../evidence/run-004/branch-c-slot35-retry.json).

The deployed Guardian uses a fixed 500,000 gas limit per ticket. [Pinned fork gas diagnostic](callback-gas-diagnostic.md).

| Actual attempt cost, including matched failed tickets | Completed | Unichain ETH | Base ETH | Lasna lREACT |
|---|---|---:|---:|---:|
| drain-01 | true | 0.000000045113619815 | 0.0000019704102 | 0.0213177 |
| recall-01 | false | 0 | 0.000007457401706934 | 0.0966419 |
| recover-01 | false | 0 | 0.000011862304942935 | 0.131635000000061774 |

Failed delivery charges are included in the attempt. Base proxy charges, Lasna service charges and the direct stimulus fees are measured independently. Full execution means exclude incomplete attempts.

## Public deployments and settlement

| Chain ID | Contract | Public address |
|---:|---|---|
| 1301 | Controlled origin pool | [0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918](https://unichain-sepolia.blockscout.com/address/0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918) |
| 1301 | Controlled origin vesting | [0x3C120b65E5CD6cDBeB9dDcB0741665F0b6a1fEa6](https://unichain-sepolia.blockscout.com/address/0x3C120b65E5CD6cDBeB9dDcB0741665F0b6a1fEa6) |
| 84532 | SentinelSignalRouter | [0x71F83556b969cac3fD7092cA847dc389E2391B72](https://sepolia.basescan.org/address/0x71F83556b969cac3fD7092cA847dc389E2391B72) |
| 84532 | SentinelVault | [0xcc3A84D51125617aDA7e9683a22e29aA9c69513B](https://sepolia.basescan.org/address/0xcc3A84D51125617aDA7e9683a22e29aA9c69513B) |
| 5318007 | Cross-chain Sentinel | [0xAe1E00AC039a96727682f7829B1f4087017469E7](https://lasna.reactscan.net/address/0xAe1E00AC039a96727682f7829B1f4087017469E7) |
| 5318007 | Primary Guardian | [0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5](https://lasna.reactscan.net/address/0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5) |

| Payer | Chain ID | Deposit | Net service consumed | Closing reserves | Closing debt | Finalized block |
|---|---:|---:|---:|---:|---:|---:|
| SentinelSignalRouter | 84532 | 0.0002 | 0.000023209263 | 0.000176790737 | 0 | 64809840 |
| Primary Guardian | 5318007 | 1.6 | 1.4323031 | 0.1676969 | 0 | 9470961 |
| Cross-chain Sentinel | 5318007 | 0.33 | 0.2380053 | 0.0919947 | 0 | 9470961 |

Payer amounts use ETH on Base and lREACT on Lasna. Each strategy returned 120 mUSDC, for 360 mUSDC across the three claims. All dynamic filters were cleared, the permanent Control filter remained active, and the independent owner reached nonce 5 after cleanup. [Finalized terminal verification](../../evidence/run-004/finalized-close.json).

## Final verification

Foundry 121, Frontend/Core 33, MCP stdio 10, Operator/Finalizer 13. Total: 177 passing, zero failures. The Foundry fuzz seed was `0x4001`. The compliance check, frontend ESLint, TypeScript, frozen-input check and Next.js production build passed. The finalizer dry run rejected the incomplete branch set. The V2.2 signing registry remains locked.
