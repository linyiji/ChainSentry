# run-004b benchmark

Percentiles use nearest rank across completed rounds of the same branch. Completion counts include every armed attempt. Signed block-time deltas include cross-chain clock skew. Observer deltas use first-seen logs on one monotonic clock and include polling and RPC delay.

| Branch | Completed / attempted | Completion | Block seconds p50 / p90 / p95 | Observer ms p50 / p90 / p95 |
|---|---:|---:|---|---|
| A | 1/1 | 100.0% | 1 / 1 / 1 | 25 / 25 / 25 |
| B | 1/1 | 100.0% | 2 / 2 / 2 | 0 / 0 / 0 |
| C | 1/1 | 100.0% | 2 / 2 / 2 | 0 / 0 / 0 |

## drain-01 · Branch A

Matched all branch conditions.

- [Hop 1 · chain 1301 · block 69420830 · log 0](https://unichain-sepolia.blockscout.com/tx/0xa788ecdf86b50d090ac99b56dc17cc0adee7b40eb5ad542a77a03e0986393f1c)
- [Hop 2 · chain 5318007 · block 9828580 · log 3](https://lasna.reactscan.net/tx/0xf156b59bd86211b8452eb02d141b816934700be17de8b5304a5f025dcd08d135)
- [Hop 3 · chain 84532 · block 66756954 · log 2](https://sepolia.basescan.org/tx/0x37fae5e5a049eedf041afd3fbef7d76517dbecf30a937c52934292ec765634c7)

Simulated 8 s poller, slice 3.5 s after drain. Net input 9990000, pre-drain quote 908759373833830746, drained quote 723352113541582286, difference 185407260292248460 output base units. Guard observed ahead of modeled slice: true. Modeled bad fills avoided: 1. Actual Base gross spend change across the armed window: 0 input base units. The comparison prices a hypothetical trade in the origin reserve curve. Real Base execution and origin liquidity are independent.

## recall-01 · Branch B

Matched all branch conditions.

- [Hop 1 · chain 84532 · block 66758600 · log 5](https://sepolia.basescan.org/tx/0x5817424c53fcef0f43b7c9bb67ea2c5a13dda11900a5bf85b1be93c364565e71)
- [Hop 2 · chain 5318007 · block 9828880 · log 9](https://lasna.reactscan.net/tx/0x8d830e2246f636162dff33c68cd814969b0e84f9a888096fa8d58ed76bd79f1e)
- [Hop 3 · chain 84532 · block 66758606 · log 11](https://sepolia.basescan.org/tx/0x05f5db876486e0ed02e0d6f0c7d8c681708f0924a949a20dfdaa44d9139623c4)
- Observer interrupted (round driver exited 1). Read-only collection resumed at 2026-12-03T05:17:46.593Z within the original window. [Interrupted sample](../../evidence/run-004b/observer-interruptions/recall-01.json).
- Net redeemed to hot bucket: 100000000 input base units. [Subsequent fill, cycle 34](https://sepolia.basescan.org/tx/0xf68b9d91245025cfd6646b4dc1c1d4f86ad3bd360b0d53c53ec77909a5f06c60).

## recover-01 · Branch C

Matched all branch conditions.

- [Hop 1 · chain 84532 · block 66776737 · log 22](https://sepolia.basescan.org/tx/0xd80a08f74d5baeae0b500b56f50980ba7f2204f87b71980432412fce1357ec49)
- [Hop 2 · chain 5318007 · block 9832211 · log 2](https://lasna.reactscan.net/tx/0xcaf62e61429866d86efee462599d0b19e2f4318422087a40172bbfcb19a912ac)
- [Hop 3 · chain 84532 · block 66776746 · log 18](https://sepolia.basescan.org/tx/0xcf415a6f22ecb0f27e97a9b20f7929e3438e7dae8179426aca0b76a2845dfa0d)
- Soft skips consumed in cycles 67. [Budget reached](https://sepolia.basescan.org/tx/0x6b8f41af6e7f0aaddf50f31781d855645f59325d107f6e5ea5c5b68220114f5b). Watch refs 1 → 1. Base owner nonce 8 → 8.

## On-chain cost and settlement

| Chain | Deployment fee (wei) | Service consumption (wei) |
|---|---:|---:|
| 1301 | 272359547407 | 0 |
| 84532 | 109244760940352 | 40270025400000 |
| 5318007 | 766310800007663108 | 2478279300000000000 |

204 receipts reconciled. See [per-token claims and realized fills](../../evidence/run-004b/cost-ledger.json).
