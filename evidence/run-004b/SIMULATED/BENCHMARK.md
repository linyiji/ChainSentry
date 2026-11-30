> SIMULATED · three local Anvil nodes

# run-004b benchmark

Percentiles use nearest rank across completed rounds of the same branch. Completion counts include every armed attempt. Signed block-time deltas include cross-chain clock skew. Observer deltas use first-seen logs on one monotonic clock and include polling and RPC delay.

| Branch | Completed / attempted | Completion | Block seconds p50 / p90 / p95 | Observer ms p50 / p90 / p95 |
|---|---:|---:|---|---|
| A | 1/1 | 100.0% | 23 / 23 / 23 | -2 / -2 / -2 |
| B | 1/1 | 100.0% | 1 / 1 / 1 | 0 / 0 / 0 |
| C | 1/1 | 100.0% | 1 / 1 / 1 | 0 / 0 / 0 |

## drain-01 · Branch A

Matched all branch conditions.

- [Hop 1 · chain 1301 · block 163 · log 0](#anvil-1301-0x5da952a4ecd8eb36b7bbd11091a9ee29f8e0a59f4c6c4e86500e599f1fa3d7c2)
- [Hop 2 · chain 5318007 · block 173 · log 0](#anvil-5318007-0x20f358bf93042e1715049383aa3921545ac59575f20adadadd1c29158f7a633f)
- [Hop 3 · chain 84532 · block 187 · log 2](#anvil-84532-0x62e075a2d41aa8374d05aa7727454eac19bf8fb2406e95c88398aed7a1066107)

Simulated 8 s poller, slice 3.5 s after drain. Net input 9990000, pre-drain quote 908759373833830746, drained quote 723352113541582286, difference 185407260292248460 output base units. Guard observed ahead of modeled slice: false. Modeled bad fills avoided: unproven. Actual Base gross spend change across the armed window: 0 input base units. The comparison prices a hypothetical trade in the origin reserve curve. Real Base execution and origin liquidity are independent.

## recall-01 · Branch B

Matched all branch conditions.

- [Hop 1 · chain 84532 · block 352 · log 0](#anvil-84532-0x87920adc1d1613f2657403d864c4230407e203365263f396595c2eef0563cf19)
- [Hop 2 · chain 5318007 · block 342 · log 4](#anvil-5318007-0x0c3cdab35728fe98259c3c623949b5a15e197da4b653cf2da3d9351904a43b7e)
- [Hop 3 · chain 84532 · block 353 · log 3](#anvil-84532-0x83c6be0d22bdccde485dd5f12b099cf3be987eaf5b4f706bf032cf2b4953e0d8)
- Net redeemed to hot bucket: 100000000 input base units. [Subsequent fill, cycle 2](#anvil-84532-0x91e5b239002ea4494a556bf7ba77cee011e458aa4158f0c6830490813f59519f).

## recover-01 · Branch C

Matched all branch conditions.

- [Hop 1 · chain 84532 · block 523 · log 0](#anvil-84532-0xa7422c4618cc82b03c356517821b3040e674c61309bb68a3207cb5d3b1bcbe7f)
- [Hop 2 · chain 5318007 · block 516 · log 0](#anvil-5318007-0x125f7311a8ba3289ad31c772c756787495d178107b546c2ea50be91e800ef5fa)
- [Hop 3 · chain 84532 · block 524 · log 0](#anvil-84532-0x48cba8335e8c27b39895a60909643cd5aa27d3725509c2f2d9c776439736f6c8)
- Soft skips consumed in cycles 3. [Budget reached](#anvil-84532-0x9fac4a766e8990e00bdd9965ec4da67cb1db8e16b2e04a9895cc855b5628dff2). Watch refs 1 → 1. Base owner nonce 3 → 3.

