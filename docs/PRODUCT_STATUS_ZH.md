# ChainSentry 产品与工程现状报告

2026 年 11 月 29 日 · Direction C 双语工作台 · V2.2 协议 · Run 004 公网测试网快照

## 1. 产品结论

**ChainSentry 让一笔自动定投在成交前再问一次：池子现在还足够深吗，这一笔现在还应当花吗？** 用户先配置执行节奏、资产和风险阈值。Reactive Lasna 持续观察指定事件，Base 金库在扣款前检查策略权限、版本、执行条件和本地池深。受控池即使等比撤储、现货价格变化很小，系统仍可识别流动性风险。

| 用户关心的问题 | 当前可以给出的答案 |
|---|---|
| 能否看懂、配置并演练一条策略？ | 七个工作区已有中英文同源实现。可创建买入或国库卖出草案、模拟审批、注入冲击、查看资金变化，并把同一份参数带入部署检核。 |
| 跨链防护真上过链吗？ | Run 004 三条策略各投入 120 mUSDC。A 在 Unichain 撤储后触发 Base 暂停；B 从收益池赎回 100 mUSDC；C 的短暂告警由 Base 复核清除。三条均保留可核对的公网测试网记录。 |
| 现在能交给用户实盘签名吗？ | 当前为 **PARTIAL_LIVE**，V2.2 产品签名锁定。三条中一条达到完整验收，另外两条的后续执行受部署时固定的回调 gas 额度限制。 |
| 资金和运行费用能对清吗？ | 三笔策略领取合计 360 mUSDC。155 笔 Run 004 交易纳入成本账本；四个链上账户口径的未归因差额均为 0 wei。 |
| 哪些内容可以交付？ | 本地及离线双语工作台、冻结证据浏览与导出、MCP stdio 服务、合约与本地测试、运维与终态校验工具。当前演示使用测试代币和受控测试池。 |

**三类使用者。** 策略创建者和 DAO 可比较买卖方向、执行成本和护栏；接入 MCP 的交易 Agent 可体检池子并准备无签名交易；研究者与运维人员可从某条策略向下追到源日志、回调字节、资金结果和付款方账本。模拟收益、归档保护金额、测试网资产各有独立数据来源。

报告以当前工作树的实现、区块固定的回执和本轮本地回归为依据。旧设计文档中“待部署”的表述按运行时序理解，Run 004 的实际执行状态以终态文件和基准报告为准。[基准报告](run-004/BENCHMARK.md) · [固定区块终态](../evidence/run-004/finalized-close.json) · [产品实现](../frontend/src/app/prototype/WorkstationPrototype.tsx)

## 2. 产品工作台与用户路径

双语演示主入口为 `/prototype`。单文件 HTML 与此路由共用 React 实现，可断网查看随包附带的回执与账本。连接演示钱包后，个人与 DAO 身份的模拟余额、签署和策略进入本机会话；点击区块浏览器外链才需要联网。

| 工作区 | 用户可以完成的操作 | 结果与证据边界 |
|---|---|---|
| 金库总览 | 切换 Run 004、Run 003、模拟钱包和沙盒；横向比较链路、标的、金额、阈值，克隆参数 | 历史领回资金、模拟估值按上下文展示。Run 004 的 360 mUSDC 已领回。 |
| 策略管理 | 查看操作前后资金、执行里程碑、护栏与失败回执；管理模拟策略，转入压测或实际投入检核 | 管理页解释合约托管、所有者领取和离线自救。公网状态只读。 |
| 创建策略 | 选择买入定投或国库分批卖出，配置源链、资产对、金额、期数、间隔、热缓冲、滑点、gas 与护栏；使用行内意图快填和参数检查 | 发布可选模拟运行、压力测试、实际投入检核。升级携带原草案与编译指纹；检核展示授权、建仓、解析 ID、绑定哨兵四步。 |
| 观察池库 | 浏览受控或模型池、执行池与观察源，查看池深和订单冲击，带入策略草案 | 池的来源、储备和模型假设决定结论；受控池是自部署的 Uniswap V2 兼容环境。 |
| 跨链哨兵与水箱 | 切换 A/B/C 样本，解码原始日志、Lasna 请求和 Base 执行；展开部署矩阵、Gas 重放、付款方与监控状态 | 区分共享 Sentinel 与 Primary Guardian。可核对真实载荷、三跳坐标与部署字节码。 |
| 压力演练 | 注入滑点偏移、gas 突刺、外部撤储、窗口净卖压、92% 利用率或中继离线撤储 | 单次影响与累计流水各自记录。EOA 签署、Safe 2/3 审批、沙盒余额均为模拟。 |
| 资金账单 | 按链、阶段、分支筛选 Run 004 的 155 笔记录，导出精确整数；切换 Run 003 的资金交割、风控、治理、引擎计费四组流水 | 来源、交易坐标、已证实事实与推断原因可回查。服务预存款与用户可领取余额分别列账。 |

**双语演示走法。** 打开 `/prototype`，在「跨链哨兵」选择 Run 004 → Branch A，依次点击源池日志、Lasna 决策、Base 执行；再切到 B 对照“暂停”和“只撤回生息资金”的区别；最后到「资金账单」查看 360 mUSDC 结算与零残差。顶栏 EN 可直接切换。原四页产品入口为 `/strategies`、`/create`、`/sentinel`、`/simulate`，`/` 默认转至策略总览，`/workstation` 保留模式重定向，`/archive` 保留历史工作台。[兼容路由](../frontend/src/app/workstation/page.tsx) · [取证工作区](../frontend/src/app/prototype/Forensics.tsx)

## 3. 总体架构与项目结构

**请求和资金分两条路径。** 界面或 Agent 提交意图，流程层调用确定性内核计算阈值和指纹。链上观察服务发出执行请求；Base 合约认证来源，再按策略状态决定是否动用本金。展示层还可以直接读取已冻结的证据，这让离线演示能够复现同一结果。

| 层级 | 路径 | 已有职责 |
|---|---|---|
| L1 接入 | `frontend/src/app/`、`frontend/src/components/`、`mcp-server/src/` | Next.js 路由、七工作区、钱包和演练交互、stdio 工具壳。应用内嵌的 AI 功能聚焦策略准备和解释。 |
| L2 流程编排 | `frontend/src/core/workflows/` | 体检与规则准备、双链观察、结算、领取资格、断点标识、付款方续航与重锚提案。 |
| L3 确定性内核 | `frontend/src/core/domain/` | 恒定乘积池计算、成本与生息估算、策略和跨链源指纹、双轨状态、账本归并和来源窗口。 |
| L4 适配与读数 | `frontend/src/core/adapters/`、`frontend/src/lib/`、`frontend/src/app/api/` | Base/Lasna 只读查询、历史日志窗口、归档读取、无签名 calldata；五个 API 覆盖池、实况、付款方健康、规则编译和风险解释。 |
| L5 链上协议 | `contracts/src/`、`contracts/src/v2/`、`contracts/src/v22/` | V1 金库与守护器，V2.1 双桶、执行库与风险注册表，V2.2 金库、Router 与跨链 Sentinel。 |

这些是职责映射。原型的会话模型、呈现辅助与模拟交互仍在 `frontend/src/app/prototype/` 和 `frontend/src/lib/`；仅凭目录分层不能推定所有页面都是薄壳。

| 仓库目录 | 找什么 |
|---|---|
| `config/`、`evidence/deployments.json` | 网络基础设施与产品采用的部署注册表。Run 004 实际部署身份另见该轮 verified-deployment；两者用途不同。 |
| `contracts/artifacts-v2/`、`contracts/test/`、`contracts/script/` | 冻结 ABI、指纹向量、单测与不变量测试，以及部署、演练和只读验证脚本。 |
| `evidence/runs/`、`evidence/run-004/` | Run 001–003 历史记录和 Run 004 原始样本、失败回执、终态与成本账本。 |
| `frontend/scripts/`、`frontend/src/frozen/` | 从原始证据生成并校验前端快照，导出同源离线 HTML。 |
| `scripts/`、`.github/workflows/` | 预检、准备、基准、归档解锁、哨兵运维和 CI。 |
| `analytics/`、`docs/`、`mcp-server/` | 合成压力 A/B 回放、设计和实测报告、Agent 服务与 stdio 集成测试。 |

代码入口：[工作流](../frontend/src/core/workflows/index.ts) · [链上状态适配](../frontend/src/core/adapters/baseReader.ts) · [冻结快照生成](../frontend/scripts/frozen-inputs.mjs) · [MCP 使用说明](../mcp-server/README.md)

## 4. 合约机制、资金位置与权限

| 组件 | 决策及权限 | 本地构建运行时 / EIP-170 余量 |
|---|---|---:|
| SentinelVault | Base 按 strategyId 记账，执行前检查本地池深和策略资格；用户资金最终由金库规则支配 | 24,534 B / 42 B |
| StrategyVaultV2 | V2.1 金库基座，维护执行预算、版本和双桶；SentinelVault 在 V2.2 Router 源文件内继承它 | 24,419 B / 157 B |
| SentinelSignalRouter | Base 认证回调、校验策略和监控承诺，执行二次复核，按风险选择软跳过、硬暂停或撤回 | 22,313 B / 2,263 B |
| CrossChainSentinelReactive | Lasna 根据源链、合约、topic0 共享物理过滤器；每条策略保留独立阈值、动作与版本 | 12,459 B / 12,117 B |
| PoolGuardianReactiveV2 | Lasna 主守护器，处理周期与本地池、收益利用率事件；本轮固定回调额度影响后续冷启动成交 | 18,882 B / 5,694 B |

**一次保护动作怎样生效。** 收到源池事件后，Lasna 解码储备或利用率，并构造发往 Base 的回调。A/C 走共享 Sentinel 的 `applySignal`，Base 检查官方 Callback Proxy、授权 RVM、策略版本、来源和重放键；B 走主守护器的 `onYieldRecall`，校验固定授权发送者。Base 可在本地确认风险已消失并发出 `LocalRiskCleared`。硬暂停后的规则摘除要等待匹配的 Control 回执；基准结束后仍保留永久 Control 监听。[Router 与 Vault](../contracts/src/v22/SentinelSignalRouter.sol) · [共享哨兵](../contracts/src/v22/CrossChainSentinelReactive.sol)

**本金在哪里。** 当前方案由前端为本次入金申请精确 allowance；ERC-20 授权作用于 owner/spender。建仓后代币进入 Base 金库，按策略分账。满足终态条件后，仅策略 owner 可领取。热缓冲可用额、生息份额估值、用户可领取额须分别读取。硬风险暂停后的恢复需要 owner 操作，新版本重锚并重新绑定观察源。

**钱包留币方案的成熟度。** 工作台已展示 Safe Module/Guard、目标白名单和每期限额的扩展设计。当前实盘证据覆盖金库模式。普通 EOA 可自行转账；扩展设计的冻结标记只能约束已委托的执行路径。模拟 Safe 多签体验不构成真实 Safe 模块部署证明。

**版本沿革。** V1 演示部署聚焦单池、单活跃策略。V2.1 加入热缓冲与 ERC-4626 生息管理。V2.2 扩展多源观察、策略独立响应和分片白名单，保留 Base 本地兜底。四组 V2.1 策略指纹与三组 V2.2 向量用于跨语言一致性检验。[V2.1 向量](../contracts/artifacts-v2/policy-vectors.json) · [V2.2 向量](../contracts/test/fixtures/sentinel-vectors.json)

## 5. 公网证据与失败边界

| 运行 | 已取得的结果 | 范围 |
|---|---|---|
| Run 001 | Base Ping → Lasna → Base Pong；匹配相同 runId 和源事件，pongCount 从 0 增到 1 | 公网跨链链路验证 |
| Run 002 | Cron100 定投部署包与本地验证 | 本轮归档标为待广播，不能计作独立公网验收 |
| Run 003 | 路径 A 的 25% 撤池日志未转发，Base 在后续执行前拦下交易，扣款与新增协议费均为零。路径 B 的卖压触发跨链暂停，保护剩余 10.00 mUSDC | 未转发与本地拦截有记录；同期欠费是可能原因。路径 A/B 与 Run 004 的 A/B 分别编号。 |
| Run 004 | 同套协议执行三条各 120 mUSDC 的测试策略，三条都取得保护动作的公网回执 | 完整验收 1/3，状态 PARTIAL_LIVE |

| Run 004 策略 | 源事件 → Lasna → Base 结果 | 后续验收 |
|---|---|---|
| #1 · A 硬熔断 | Unichain 受控池撤储 22%，共享哨兵派发暂停，Base 进入 PAUSED_RISK；三跳区块时间差 1 秒，本次扣款 0 | **1/1 完成**。本金 120 mUSDC 最终领回。 |
| #2 · B 生息撤回 | Base 收益池利用率 92%，主守护器请求赎回；2 秒后净赎回 100 mUSDC 回到热缓冲，策略仍 ACTIVE | **0/1 完成**。后续第 34/66 周期回调失败，未见要求的同版本后续成交。 |
| #3 · C 短时自愈 | Base 储备瞬降后恢复，1 秒到 LocalRiskCleared；第 35 周期软跳过，owner nonce 3 → 3，监听引用 1 → 1 | **0/1 完成**。第 67 周期回滚，公网未确认 SoftSkipBudgetReached。 |

A 仅有一个完整样本，P50/P90/P95 均为 1 秒。B/C 的 2 秒和 1 秒度量的是已完成子步骤。观察器记录的 −640 ms 反映首次采样次序和观测误差；不能作为保护延迟或稳定 SLA。三条分支的资金、状态及真实交易哈希可逐跳核对。[Run 004 原始观测](../evidence/run-004/benchmark-raw.json) · [Run 003 归档](../evidence/runs/run-003-full-mvp/README.md) · [Run 001 归档](../evidence/runs/run-001-spike/README.md)

**为何签名仍锁定。** B 第 34 周期的公网代理外层交易成功记录了 CallbackFailure，实耗 385,999 gas。以前一区块重放，500k 上限复现失败；600k、750k、900k 均成交，外层实耗 405,761 gas。当前部署的 callbackGas 为 immutable。750k 的单票重放结果仍需新的公网部署及三分支验收；多票路径需要独立测量。[Gas 诊断](run-004/callback-gas-diagnostic.md) · [四重部署身份门禁](../frontend/src/lib/workstation-deployment.ts)

## 6. 对账、成本与证据来源

Run 004 结束时，三条策略合计领回 **360 mUSDC**。用户本金、成功成交产生的协议费、链上服务付款方预存与扣费分开核算。mUSDC 是测试代币，三链原生费用各按本链币种列示。

| Run 004 成本类别 | Unichain Sepolia · ETH | Base Sepolia · ETH | Lasna · lREACT |
|---|---:|---:|---:|
| 一次性部署与接线 | 0.000000697853530212 | 0.000102853354216355 | 0.7394475 |
| 付款方服务预存 | — | 0.0002 | 1.93 |
| 服务净扣款 | — | 0.000023209263 | 1.6703084 |
| 期末可留存服务储备 | — | 0.000176790737 | 0.2596916 |

三方分别是 Base Router、Lasna Primary Guardian 与 Lasna Sentinel。归档在 Base **#64809840** 和 Lasna **#9470946** 对三方读得 debt = 0；8/8 动态监听已清零，永久 Control 监听保留。部署费与服务净扣款用途不同；充值本金同时包含已消费和期末仍可使用的储备。

| 账户观察口径 | 期初原生余额 | 期末原生余额 | 未归因差额 |
|---|---:|---:|---:|
| 部署者 · Unichain ETH | 0.022 | 0.021999257032849973 | 0 wei |
| 部署者 · Base ETH | 0.056949333900925531 | 0.041629616062556126 | 0 wei |
| 独立策略 #3 owner · Base ETH | 0 | 0.002993341724854449 | 0 wei |
| 部署者 · Lasna lREACT | 1.997391919994973919 | 0.221014719992008188 | 0 wei |

**数据怎样进入页面。** Run 004 原始基准、终态、验证部署、成本账本与失败诊断，经前端投影生成 summary 与解码器样本。生成器核对 B 的补充 Lasna 回执坐标；页面从冻结字节解码。Run 003 经归档适配器形成四组账本；沙盒从本地会话生成假设结果。实时只读 RPC 数据携带自己的观察区块，链间使用事件坐标和请求关联，各链区块高度分别定序。[冻结快照生成器](../frontend/scripts/frozen-inputs.mjs) · [成本流水](../evidence/run-004/cost-ledger.json) · [终态](../evidence/run-004/finalized-close.json)

## 7. Agent 接入、研发验收与发布状态

| MCP stdio 工具 | 外部 Agent 得到的结果 |
|---|---|
| guardian_scan_pool | 从归档、储备快照或支持的 V2 池只读查询出发，计算价格冲击、池深评级与可选经济性分析。 |
| guardian_compile_policy | 校验 V1 或 V2.1 策略，输出策略指纹；可选 watchedSources 生成跨链观察源组合哈希。 |
| guardian_get_strategy_state | 分开读取 Base 策略态与 Lasna 监控态，输出坐标、已知性、油箱和欠款。不同模式覆盖 V1 历史或实时观察、V2.1 模拟快照。 |
| guardian_get_audit_statement | 输出 Run 003 路径账单及 JSON、CSV 或晨间简报。Run 004 深度取证使用 Direction C 工作台入口。 |
| guardian_prepare_transaction | 生成授权、建仓、管理、领取或付款方补给的无签名载荷；最终授权由钱包或运维账户掌握。 |

服务另有 4 项资源、2 个提示词。行内 AI 模块提供意图编译、草案检查、池深诊断及组合对比四个接口；离线原型使用本地逻辑，前端服务端另有模型适配与预设路径。链上运行的风控按合约规则判断。[MCP 输入与版本矩阵](../mcp-server/README.md) · [行内 AI 适配器](../frontend/src/lib/ai-assist.ts)

| 2026-11-29 本地复核 | 结果 |
|---|---:|
| Foundry，离线模式，固定 fuzz seed 0x4001 | 121 / 121 |
| Frontend/Core | 61 / 61 |
| MCP stdio 协议集成 | 10 / 10 |
| Operator、Benchmark 与 Finalizer | 13 / 13 |
| **四组测试合计** | **205 通过，0 失败** |

冻结输入一致性、ESLint、TypeScript、Next.js 生产构建和合规脚本通过。方向 C 交付时已用 Chrome 在 1440×900 验证本地路由及断网 HTML 的中英文七工作区、三分支解码、筛选导出和锁定按钮。源码包重建 HTML 与交付件逐字节一致。测试通过数衡量代码回归；公网验收仍按三分支 finalized 回执单独判定。

**发布条件。** 后续 Run 004B 需以足额回调 gas 验证 B 的同版本后续成交与 C 的预算上限，重新满足完整分支、清理和最终回执条件。产品门禁还校验 Base Vault、Router、Lasna Sentinel 和 Primary Guardian 四个身份与最终证据相符。当前公开演示适合用冻结实证和模拟交互；主网资金、未部署的钱包留币模式和持续 1 秒响应均不在已验证范围。[验收器](../scripts/run004-finalize.mjs) · [CI 配置](../.github/workflows/ci.yml)

**本地启动**（仓库根目录，已安装依赖）。运行 `npm --prefix frontend run dev`，在终端输出的地址打开 `/prototype`。如需检查 Agent 接口，运行 `npm --prefix mcp-server test`。离线演示可直接打开下载目录中的 `ChainSentry-Direction-C/index.html`。
