# ChainSentry

在下一笔定投成交前，用跨链流动性护栏保护未花本金。

## 1. 问题

一个池子即使被撤走四分之一的流动性，现货价格也可能几乎不动。两侧储备按相同比例下降，储备比值保持不变，但同一笔定投将占用更大比例的流动性。最低成交量约束可以拒绝太差的报价，却无法单独表达用户建仓时对池深的要求。

闲置本金也面临风险。生息库利用率上升时，可供即时赎回的流动资金可能减少，下一期定投却照常到期。我们在受控 ERC-4626 生息库中把利用率调至 **92%**，检验策略能否及时把钱取回。

## 2. ChainSentry 如何保护资金

用户在 Base 为策略存入预算。热缓冲保留下几期交易所需的资金，可选的 ERC-4626 生息桶容纳符合条件的闲置本金。Reactive Lasna 观察选定的事件源，Base 金库决定每条策略能否动用资金。

Run 004 给出了三种不同的结果。异链撤储后，策略 1 **暂停**，当期没有扣款。生息池利用率升高时，策略 2 **撤回**闲置本金，继续保持运行。短暂波动后，Base 为策略 3 **复核**风险，保留跨链监听。暂停可能错过买点，撤回会放弃后续潜在收益，持续监听也有费用。本轮 Lasna 服务净消耗 1.6703084 lREACT，Base 服务净消耗 0.000023209263 ETH。[成本账本](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/cost-ledger.json)

**公网整轮验收为 PARTIAL_LIVE，1/3。** 硬暂停分支达到了全部条件。其余两个分支的后续执行遇到已部署 Primary Guardian 固定 500,000 gas 的回调上限。V2.2 产品签名保持锁定。[公网基准报告](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004/BENCHMARK.md)

## 3. Reactive 如何参与执行

| 事件流 | 判断与执行 |
|---|---|
| Unichain Sepolia · 池子 `Sync` | 共享哨兵直接订阅已有储备事件，源池无需增加发送消息的接口。Lasna 将当前储备与绑定基准比较，向 Base 派发对应策略的风险信号。 |
| Base Sepolia · `UtilizationUpdated` | 生息适配器发出利用率事件。Primary Guardian 对照配置阈值请求撤回，Base 将可赎回的份额换回热缓冲。 |
| Reactive Lasna · `Cron100` | 每次调度时，Primary Guardian 选择轮到的策略。Base 在成交前检查版本、周期、截止时间、可用预算及本地储备。 |
| Base Sepolia · `StrategyControl` | Base 将最终策略状态回传 Lasna。硬暂停经确认后才摘除对应规则。共享物理订阅的引用计数大于零时仍然保留，永久控制监听继续接收生命周期事件。 |

这条回传路径解决了两个实际问题：暂停消息可能延迟，瞬时风险也可能在途中消失。Lasna 请求采取动作，资金支出和策略状态以 Base 金库为准。[Lasna 哨兵](https://github.com/linyiji/ChainSentry/blob/main/contracts/src/v22/CrossChainSentinelReactive.sol) · [Base Router 与金库](https://github.com/linyiji/ChainSentry/blob/main/contracts/src/v22/SentinelSignalRouter.sol)

## 4. 亲手体验

免连钱包打开双语工作台，在「跨链哨兵」选择 Run 004 A，沿源日志、Lasna 派发和 Base 回执核对资金为什么停住；再到「资金账单」查所有者领回的金额。要改变阈值或注入冲击，可以进入独立的压力演练。七个工作区覆盖金库总览、策略管理、创建策略、观察池库、跨链哨兵、压力演练和资金账单。创建页可预演分期买入或 DAO 国库分批卖出，支持六维风控参数和行内 AI 意图快填。[官网](https://chain-sentry-azure.vercel.app/) · [交互工作台](https://chain-sentry-azure.vercel.app/prototype)

外部交易智能体可通过 MCP stdio 复用同一套内核。**5 个工具、4 项资源、2 个提示词**覆盖池深检查、策略编译、状态观察、账单核验和未签名交易准备。签名权在用户钱包。[MCP 接入说明](https://github.com/linyiji/ChainSentry/blob/main/mcp-server/README.md)

## 5. 安全与测试

- Base 验证官方 Callback Proxy，以及授权 Primary 发送者或白名单 Sentinel 分片。版本与防重放检查将回调绑定到具体策略和事件。
- 每次成交前，Base 都将本地池深与策略基准再比一次。异链暂停消息尚在途中，金库也能拦截不符合条件的扣款。
- 客户端按本次存入金额准备精确授权，金库按策略 ID 隔离记账。前端不可用时，所有者仍可通过 BaseScan 上核验过的 Base 合约自行取消并领取可提资产。[资金权限与自救](https://github.com/linyiji/ChainSentry/blob/main/docs/PRODUCT_OVERVIEW.md)
- **233 项本地回归全部通过**：Foundry 144 项（含 V3），前端与内核 62 项，MCP stdio 10 项，Operator/Finalizer 17 项。公网另有 155 笔交易完成对账，四个账户各自的未归因差额均为 0 wei。[复现命令](https://github.com/linyiji/ChainSentry/blob/main/README.md#reproduce-the-four-regression-suites) · [付款方终态](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/finalized-close.json)

## 6. 技术栈

合约采用 Solidity 0.8.29 与 Foundry，Anvil 用于本地演练。Reactive Network Omni 的订阅、Cron100 和回调连接 Unichain Sepolia、Lasna 与 Base Sepolia。生息层采用 ERC-4626 适配器，工作台使用 Next.js 16、React 19 和 viem，智能体接口使用 TypeScript MCP SDK 的 stdio 传输，Python 用于合成压力对照。Permit2 已纳入 V3 本地测试。

## 7. 公网已部署合约

以下是 Run 004 公网测试的核心合约，Unichain 源池是受控演练设施。完整清单列出了其他测试设施、链接库、运行时代码哈希和核验区块。[部署核验清单](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/verified-deployment.json)

| 网络 | 合约 | 浏览器 |
|---|---|---|
| Reactive Lasna (5318007) | CrossChainSentinelReactive | [0xAe1E00AC039a96727682f7829B1f4087017469E7](https://lasna.reactscan.net/address/0xAe1E00AC039a96727682f7829B1f4087017469E7) |
| Reactive Lasna (5318007) | PoolGuardianReactiveV2 | [0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5](https://lasna.reactscan.net/address/0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5) |
| Base Sepolia (84532) | SentinelSignalRouter | [0x71F83556b969cac3fD7092cA847dc389E2391B72](https://sepolia.basescan.org/address/0x71F83556b969cac3fD7092cA847dc389E2391B72) |
| Base Sepolia (84532) | SentinelVault | [0xcc3A84D51125617aDA7e9683a22e29aA9c69513B](https://sepolia.basescan.org/address/0xcc3A84D51125617aDA7e9683a22e29aA9c69513B) |
| Unichain Sepolia (1301) | RehearsalPool | [0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918](https://unichain-sepolia.blockscout.com/address/0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918) |

## 8. 公网测试全流程实证

**A · 硬暂停，1/1。** Unichain 两侧储备等比下降 22%，Base 随后暂停策略 1。可用本金保持 120 mUSDC，本期扣款 **0 mUSDC**。该样本源链与目标链的区块时间戳相差 **1 秒**。

| 跳次 | 区块 · 日志序号 | 交易 |
|---|---|---|
| Unichain · Sync | 69,024,036 · 0 | [0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) |
| Lasna · Dispatch | 9,462,970 · 3 | [0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) |
| Base · PAUSED_RISK | 64,772,984 · 2 | [0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a) |

**B · 生息撤回，整轮 0/1。** 利用率达到 92% 时，策略 2 在 **2 秒**内将 **100 mUSDC** 净赎回至热缓冲，并保持运行。第 34、66 期的同版本定投都遇到回调失败。第 34 期前序块的本地分叉重放在 500k 时失败，在 600k 和 750k 时成交。后两次成交属于本地结果。[源事件](https://sepolia.basescan.org/tx/0x83c0f75f321d4e654a9ba4a9ccf163e21ee69c2d6212886ffaba123f7435fe14) → [派发](https://lasna.reactscan.net/tx/0x54678f407cd23a67fde1ee460d5378826af4dfed0c16224f65092342045e9ef6) → [Base 回执](https://sepolia.basescan.org/tx/0x1673fb63afb7b3b21d8b1242f48955bf464c76f2b994850c636514762774c195) · [周期 34](https://sepolia.basescan.org/tx/0xd6cf6722cb0bf277267881240b8182410111c56b6da76c6ed9821e6e0132c876) · [周期 66](https://sepolia.basescan.org/tx/0xc38a5842998be22497c7b53d4e7bc9c42c2159ea1b8e60f8f7243fc314058051) · [Gas 重放](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004/callback-gas-diagnostic.md)

**C · 瞬时波动，整轮 0/1。** **1 秒**后 Base 发出 `LocalRiskCleared`，第 35 期自动跳过。冲击窗口内，所有者 nonce **3 → 3**，监听引用 **1 → 1**。第 67 期回调失败，公网仍待验证每小时软跳过预算耗尽时的动作。[源事件](https://sepolia.basescan.org/tx/0x278c745d1fa5332c33990e91b961d40b842b877ae399fe37a40ef6c6513a1612) → [派发](https://lasna.reactscan.net/tx/0xefe0b647ee2978a6236e7e6316a51f277b5a5e31df0a54b2e2e4b509a2bc107f) → [Base 回执](https://sepolia.basescan.org/tx/0xa2d3ebd9e9496803dbeaf115d90425ec5e9da6f3b7900c9c8e0bdd880f61a662) · [第 35 期跳过](https://sepolia.basescan.org/tx/0x7883ad5b642a55cb76b38bd164e135c6d62f3a87bd3971cf955864e82ba44b41) · [周期 67](https://sepolia.basescan.org/tx/0x1a660f50a034fe0929df3091269f27389d037a84c21f94f4fd96909b537a8e12)

**收尾结算。** 三条策略合计领回 **360 mUSDC**。8 项动态过滤器清零，永久控制监听保留。Base 区块 **64,809,840** 的 Router 欠款为零；Lasna 区块 **9,470,946** 的 Primary 和 Sentinel 欠款也分别为零。[终态与核验区块](https://github.com/linyiji/ChainSentry/blob/main/evidence/run-004/finalized-close.json)

更早的 Run 003 中，一次巨鲸卖出触发了 1 秒暂停，保护了剩余 **10.00 mUSDC**。另一条路径撤池 25% 后，源日志未被转发，Base 在后续周期以本地池深复核拦下成交，扣款与新增协议费均为零。追踪证实了未转发，欠费是推定原因。[Run 003 归档](https://chain-sentry-azure.vercel.app/archive)

## 9. V3 路线图

V3 已通过本地协议测试，金库运行时代码为 **17,738 字节**。该版本尚未公网部署，后续有四个里程碑。

1. **公网验证执行预算。** Run 004B 使用 750k Primary 和 500k Sentinel，在本地完成 3/3。公网预检计入一次额外轮转后估算为 **3.1814932 lREACT**，超过 **3.10** 上限，在签名前停止，公网交易 **0 笔**。开放签名需有本轮完整终局证据以及匹配的四个部署身份。[004B 基准报告](https://github.com/linyiji/ChainSentry/blob/main/docs/run-004b/BENCHMARK.md)
2. **试点单链建仓与四角色分权。** 首次给 Permit2 做 ERC-20 授权后，一次 witness 签名即可绑定准确的出资额和策略。入金、建仓和 Base 绑定在同一交易完成，Lasna 挂载由异步回执确认。作者、出资人、执行者和收款人可以分开，方便 DAO 将规则设计、支出授权和资产归集交给不同角色。
3. **验证资金恢复与持续补给。** 策略保持运行时，`tryRecoverFromDeRisk` 检查新鲜利用率、份额价格、赎回能力及热缓冲后，可将符合条件的闲置本金重新入池。硬暂停仍需出资人恢复。各链 `SharedFeePoolV3` 为本链付款方补给。监听量增加会带来 Lasna 服务费需求，执行费或已实现正收益绩效费换成原生 gas 仍需要金库运营操作。[V3 本地验证与边界](https://github.com/linyiji/ChainSentry/blob/main/docs/v3-local.md)
4. **扩展资金托管选项。** 试点白名单钱包留币 Safe Guard/Module 和既有金库接入方案。这些扩展在承接公网资金之前还需集成测试和安全评审。

## 10. 链接

- [GitHub 仓库](https://github.com/linyiji/ChainSentry)
- [官网](https://chain-sentry-azure.vercel.app/)
- [交互工作台](https://chain-sentry-azure.vercel.app/prototype)
- [Run 003 历史归档](https://chain-sentry-azure.vercel.app/archive)
- [90 秒评委验真手册](https://github.com/linyiji/ChainSentry/blob/main/JUDGE.md)
- Demo Video: [TBD]
