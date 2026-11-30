# Run 001 · Spike 测试网验证通过

部署提交 `43a7c183b60bcb7d21bbb7adb45ee750c9e19891`，Omni SDK `3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8`。Lasna 接线交易见 wiring-lasna.json。Foundry 本地 Cancun 分叉通过 04 验证。

runId `0x21ac0ec1785c94e94144413d2354bb2767cde3c7a52c5a33dcb6c37557c69afd`，nonce 1，Base 源日志索引 9。已核对两个后续事件、源交易坐标及 callbackId。Base 区块 62616750 至 62616758 的 pongCount 从 0 到 1，增量 1。端到端区块时间差 1 秒。

| 阶段 | 交易 | 区块 | 执行费用（原生币最小单位） | L1 数据费（如有） |
|---|---|---:|---:|---:|
| Origin | [0xe052c3da8ec18ed8f9258ea732bf743522c50b592b4e5369d6031205b320ccc8](https://sepolia.basescan.org/tx/0xe052c3da8ec18ed8f9258ea732bf743522c50b592b4e5369d6031205b320ccc8) | 62616751 | 145518000000 | 94 |
| Lasna | [0x9827b33cc2c23d8341c410b1301d6475b77a0151fb6461013511f3cc3360aacf](https://lasna.reactscan.net/tx/0x9827b33cc2c23d8341c410b1301d6475b77a0151fb6461013511f3cc3360aacf) | 9063329 | RPC 未返回有效 gas 价格 | 0 |
| Callback | [0x2d97bfebaf318a2b5b72f0bab2611c319744a03f656cbf8d572fee899299cecc](https://sepolia.basescan.org/tx/0x2d97bfebaf318a2b5b72f0bab2611c319744a03f656cbf8d572fee899299cecc) | 62616758 | 809688000000 | 211 |

| 链及观察点 | 区块 | 查询合约 | 计费对象 | debt | reserves | 合约原生余额 | 部署者原生余额 |
|---|---:|---|---|---:|---:|---:|---:|
| Base Sepolia · 前 | 62616261 | 0x476F44b11F5C942c58f4c8E3d0300E5710743585 | 0x3c120b65e5cd6cdbeb9ddcb0741665f0b6a1fea6 | 0 | 5000000000000000 | 0 | 20090659341236328 |
| Base Sepolia · 后 | 62617296 | 0x476F44b11F5C942c58f4c8E3d0300E5710743585 | 0x3c120b65e5cd6cdbeb9ddcb0741665f0b6a1fea6 | 0 | 4998952679000000 | 0 | 20090513823236234 |
| Lasna · 前 | 9063239 | 0x8888888888888888888888888888888888888888 | 0xdae6d3b4cff63d448f6f0eef34b2741ef351e3e0 | 0 | 0 | 100000000000000000 | 596576519997465765 |
| Lasna · 后 | 9063438 | 0x8888888888888888888888888888888888888888 | 0xdae6d3b4cff63d448f6f0eef34b2741ef351e3e0 | 0 | 0 | 85885900000000000 | 596576519997465765 |

余额单位均为各链原生币的最小单位。本次未转移 ERC-20。

Lasna 的 react 回执未提供 effectiveGasPrice。按相邻区块读数，Guardian 原生余额在区块 9063328 为 0.1 lREACT，9063329 为 0.0858859 lREACT，当块实际净支出 0.0141141 lREACT。Base Endpoint 在 Proxy 下的储备减少了 1,047,321,000,000 wei。表内 Base 交易费用取自各自回执。
