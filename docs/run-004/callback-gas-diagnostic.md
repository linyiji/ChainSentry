# Run 004 callback gas diagnostic

The Base Callback Proxy recorded `CallbackFailure` for strategy 2, version 1, cycle 34. The outer transaction succeeded and consumed 385,999 gas. No DCA event survived. The payload contains the same cycle and origin key as the Primary Guardian’s dispatch. [Lasna dispatch](https://lasna.reactscan.net/tx/0xbf6d6bfd5b1c3d0499910ee95363057496a6fd1e2832c7dfb58ab485f6f833c9) · [Base receipt](https://sepolia.basescan.org/tx/0xd6cf6722cb0bf277267881240b8182410111c56b6da76c6ed9821e6e0132c876).

## Isolated fork replay · SIMULATED

The replay used the actual Base Callback Proxy, the original relay calldata and the state at Base Sepolia block 64790569. At the deployed ceiling it reproduced the recorded outer gas usage exactly. The vault exhausted its forwarded gas during execution. The router then exhausted its remaining gas while resetting the reentrancy guard. The proxy recorded the failure and charged the payer. Higher-ceiling rows below are local diagnostics only.

| Requested and outer transaction gas limit | Outer gas used | Proxy CallbackFailure | Vault DcaExecuted |
|---:|---:|---|---|
| 500,000 | 385,999 | true | false |
| 600,000 | 405,761 | false | true |
| 750,000 | 405,761 | false | true |
| 900,000 | 405,761 | false | true |

`PoolGuardianReactiveV2.callbackGas` is immutable. Its owner retry uses the originally recorded `requestGas[key]`. For a replacement deployment, 750,000 is a tested constructor value for this single-ticket path. Its public performance and multi-ticket gas requirements remain unverified.

## Branch C budget-limit ticket

The isolated fork replay of cycle 67 reached the budget-limit branch and attempted to emit `SoftSkipBudgetReached(3, 67)`. The subsequent cold DCA exhausted the forwarded gas. The router reverted and rolled back that log. The public proxy receipt records `CallbackFailure` and 385,999 gas used. This run proved the first soft skip and unchanged owner nonce. Public acceptance of the budget-limit event remains open. [Base cycle 67 receipt](https://sepolia.basescan.org/tx/0x1a660f50a034fe0929df3091269f27389d037a84c21f94f4fd96909b537a8e12).
