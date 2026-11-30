# ChainSentry · 90 秒验真手册

从官网打开 **Launch Workbench**，在双语终端的「跨链哨兵」选择公网 Run 004。源池是受控测试池。下列秒数取自源链与目标链区块时间戳；浏览器显示的单链确认速度是另一项指标。

## 0–35 秒 · 验证 Run 004 如何保护三条策略

| 分支 | 用户资金与策略结果 | 三跳浏览器回执 |
|---|---|---|
| A | 撤储 22%，1 秒后暂停，扣款 0 mUSDC。整轮通过。 | [源事件](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) → [Lasna 派发](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) → [Base 动作](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a) |
| B | 利用率 92%，2 秒净赎回 100 mUSDC，策略保持 ACTIVE。34/66 期后续成交失败。 | [源事件](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14) → [Lasna 派发](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6) → [Base 动作](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195) |
| C | 1 秒到 LocalRiskCleared，第 35 期软跳过。Owner nonce 3 → 3，监听引用 1 → 1。第 67 期回调失败。 | [源事件](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612) → [Lasna 派发](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f) → [Base 动作](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662) |

在「资金账单」核对三条策略合计领回 **360 mUSDC**。155 笔交易、四账户各 0 wei 未归因差额、三付款方在各自终态区块均零欠款。三分支只有 A 达到整轮标准，V2.2 产品签名保持锁定。[结案核验](evidence/run-004/finalized-close.json) · [全精度账本](evidence/run-004/cost-ledger.json)

## 35–55 秒 · 比较 Run 003 的两条路径

**路径 B，跨链主动暂停。** 在 Base 的 Swap 日志定位卖压，在 Lasna 回调载荷核对源交易，再在 Base 确认暂停。源交易与确认交易时间戳相差 **1 秒**，保住 **10.00 mUSDC**。下面依次是三跳交易哈希。

1. [0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923](https://sepolia.basescan.org/tx/0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923)
2. [0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf](https://lasna.reactscan.net/tx/0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf)
3. [0x267ed6b9a7ef3e1cdbab0573edc1eb8aed803781fae8cac28fcd01105df4fa24](https://sepolia.basescan.org/tx/0x267ed6b9a7ef3e1cdbab0573edc1eb8aed803781fae8cac28fcd01105df4fa24)

**路径 A，本地兜底。** 撤池日志未被转发属于 proven；同期欠费导致失活属于 inferred。后续 Cron 到达，Vault 本地拒绝成交，扣款和新增协议费均为零。[撤池 0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425](https://sepolia.basescan.org/tx/0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425) · [投递追踪](evidence/runs/run-003-full-mvp/drain-reactive-trace.json) · [拦截 0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc](https://sepolia.basescan.org/tx/0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc)

## 55–75 秒 · 查看 500k 失败与 750k 本地重放

在「跨链哨兵」打开 gas 复盘。旧公网 B、C 都有 CallbackFailure。B 的前序块本地重放中，500k 失败，600k、750k、900k 成交。独立 Run 004B Anvil 用 750k Primary 与 500k Sentinel 完成 3/3。公网预检的 Lasna 整轮估算 3.1814932 超过 3.10 lREACT 预算，首笔签名前停止。004B 公网尝试数为零。[Gas 复盘](docs/run-004/callback-gas-diagnostic.md) · [本地三分支](evidence/run-004b/SIMULATED/BENCHMARK.md) · [预算原始数据](evidence/run-004b/preflight-budget.json)

## 75–90 秒 · 检查 V3 的本地验证范围

本地 StrategyVaultV3 运行时为 17,738 B。检查四角色权限、精确限额 Permit2 witness、Base 建仓与绑定原子性、Lasna 异步确认、闲置收益恢复和逐链服务费池。V3 仍待公网部署。[权限和不变量](docs/v3-local.md) · [V3 测试](contracts/test/v3/)

用已安装的 Foundry、Node 22.13+、npm 从仓库根目录复验，默认运行本地测试和模拟。

```sh
git submodule update --init --recursive && npm ci --prefix frontend && (cd contracts && forge build && forge test --match-path 'test/v3/*.t.sol' --fuzz-seed 0x4001) && node contracts/script/v2/lean-run.mjs --run004b-rounds
```

[四组全量回归命令](README.md#reproduce-the-four-regression-suites) · [评委英文材料](docs/dorahacks/BUIDL_EN.md)
