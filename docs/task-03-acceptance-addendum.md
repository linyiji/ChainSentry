# Task #03 补充验收条款

附在原任务单末尾。每项结果须注明「本地模拟」或「测试网已核验」。涉及交易顺序的本地测试应显式控制投递先后；测试网只记录实际观察到的顺序。以下五项以同一受控测试池、同一策略版本为比较单位。

## P0 · 1. 分开证明成交前池深护栏与迟到回调拦截

两个用例独立初始化。各自构造已到执行时间、未超过 deadline 的 Cron，记录其 strategyId、configVersion、cycleId、源交易和日志序号。投递前后比较 remainingTokenIn、totalSpent、successfulExecutions、claimableTokenOut 和 accruedProtocolFees[tokenIn]；两例所有增量均须为零，均无 StrategyExecuted 或本次定投的 Pair Swap。

| 用例 | 投递前必须成立 | 投递后的判据 |
|---|---|---|
| A．Base 先看到撤池 | 保留已发出的 Cron；Base 上撤池已确认，风险回调尚未交付。Vault 仍为 ACTIVE，版本匹配，回调和周期均未消费，预算和次数充足，参考价有效。双边储备仍高于绝对底线，但相对基准的双边跌幅达到阈值。 | Cron 自身的回执发出 StrategyPaused，原因为 LIQUIDITY_DROP_A1，并发出一次 PAUSE_RISK 控制事件，版本增加 1。缺少该原因、仅出现 CallbackIgnored 或一直保持 ACTIVE，均判失败。 |
| B．Base 已确认暂停 | 单独启动策略，保存当时有效的 Cron。先交付风险回调并确认 PAUSED_RISK、暂停原因和新版本，再交付旧 Cron。该 Cron 仍在期限内，callbackId 和 cycleId 均未使用。 | 核对旧 Cron 的 CallbackIgnored 及其 callbackId，记录投递版本、当前版本和状态。暂停事件数、controlSeq、configVersion 均不变。 |

用例 A 增设同初态对照：不撤池时，相同到期条件下 Cron 应成功成交。证据表分别链接对照成交、A 的本地暂停、B 的暂停确认与迟到忽略。

## P0 · 2. 风险请求可重试，Base 只生效一次

- Guardian 在退订时持久保存待确认请求，包括 riskRequestId、策略、版本、风险类型、观测值、阈值和原始源日志坐标。重试复用原始载荷和身份，沿用同一 Base callbackId；每次传输可有独立交易哈希。重试期间三项动态订阅保持撤销，Control 保持有效。
- Base 的风险暂停控制事件或同交易的确认事件须能关联 riskRequestId、策略及原版本。Guardian 在收到匹配确认后清除待确认状态。旧策略或旧请求的确认不得清除新的请求。若用户先手动暂停或取消，以 Vault 的新版本控制事件结束旧版本等待，并保留「用户操作已取代待确认请求」的可查记录。
- 测试先令首次投递失败，验证 Base 仍为 ACTIVE、Guardian 可从保存的请求重试。恢复投递后再重复交付同一请求，核对 Base 仅一次暂停、一次版本递增、一次暂停控制事件。重复交付确认也只能清理一次。另测待确认期间用户在 Base 手动暂停、取消，以及随后迟到的重试对新状态无影响。

## P0 · 3. START / RESUME 划定 Pair 日志生效边界

每次接受新的 START 或 RESUME 时保存该 Base 控制日志的 (blockNumber, logIndex) 和新基准。仅处理来自配置中 Base 链及 Pair、事件类型匹配、坐标按字典序严格晚于边界的日志。按 (chainId, contractAddress, txHash, logIndex) 去重，过滤旧日志和重复日志后才增加 monitoredEventsCount。controlSeq 只用于排序控制事件。

| 投递场景 | 预期 |
|---|---|
| 恢复前发生的 Swap 在恢复后送达 | 新版本计数增量为 0，无暂停请求 |
| 同一区块内依次产生 Pair 日志、RESUME、Pair 日志；两条 Pair 日志均在 RESUME 后投递 | 仅处理 logIndex 大于 RESUME 的那条 |
| 同一有效日志投递两次 | 只计一次，只消耗一次预算，最多发起一个风险请求 |

## P1 · 4. 每条日志独立判定，并固定预算边界

- Sync 先判任一侧绝对底线，再判双边跌幅；两项同中记录 RESERVE_FLOOR_A1。Swap 按 token0/token1 和实际输入方向判定 WHALE_SELL_B1 或 WHALE_BUY_B2。同一交易的 Sync 与 Swap 可分开、乱序到达，记录首条触发暂停的源日志坐标；该版本后续日志不能覆盖主因或再次首次派发。
- 本补充采用「前 N 条完整评估」口径，N 为每次激活的有效 Pair 日志预算。第 N 条仍执行市场规则；若安全则继续等待。第 N+1 条有效日志将计数记为 N+1，并以 EVENT_BUDGET_C2 发起暂停，即使该条也符合市场阈值，预算仍为主因。预算耗尽进入 PAUSED_ERROR；市场风险进入 PAUSED_RISK。新风险枚举追加在现有值之后。
- 分别测试第 N 条命中市场风险、第 N 条安全且第 N+1 条安全、第 N+1 条同时命中市场风险。每例断言计数、主因、源日志和请求次数；pendingRiskPause 后的新日志不再消耗预算。对原请求的显式重试单独计数。

## P1 · 5. 固定撤池分母、整数误差与演示参数

仅针对本次部署的 TestAMMPair。撤池前记录全池 LP 总量 S、操作者 LP 余额和双边储备 R0、R1。取 q = floor(S/4)，要求 q > 0 且操作者余额至少为 q；不足时脚本在提交前退出。用撤池交易前状态逐侧计算实际应转出的 floor(Ri × q / S)，精确核对两侧余额与 Sync 储备。将 LP 取整和代币最小单位取整分别列出，避免将实测值直接写成精确 25%。

Base 和 Lasna 共用 RiskMath.calcDualSideLiquidityDropBps。单侧取 floor(10000 × (baseline − current) / baseline)，零基准或储备未下降时该侧为 0；双侧取两侧最小值。创建和恢复须拒绝零基准。

| 受控演示参数 | 固定值与判据 |
|---|---|
| 池与定投 | token0 = mUSDC（6 位），token1 = mWETH（18 位）；初始池 100,000 mUSDC / 50 mWETH。每笔毛额 10 mUSDC，费率 10 bps，净输入 9.99 mUSDC。正常首笔的 Sync 与 Swap 均不触发暂停。 |
| 深度规则 | 两侧底线分别为 50,000 mUSDC 和 25 mWETH，双边跌幅阈值 2000 bps。以实际 START / RESUME 基准计算，首笔后撤走全池约四分之一应单独命中 LIQUIDITY_DROP_A1。 |
| 独立卖压样本 | 使用同池的独立策略及新基准。以输入量判定，买入 mWETH 的门槛为 1,000 mUSDC，卖出 mWETH 的门槛为 1 mWETH，等于门槛即命中。受控 sell 使用 1 mWETH；检查对应 Swap 命中 WHALE_SELL_B1，同笔 Sync 未触及底线或双边跌幅。两组市场场景的事件预算固定为 20，确保预算尚有余量。 |

## 暂停观察窗口与证据复用

- **暂停期零空转**：分别固定两链观察区间的起止区块。从 Lasna 确认退订后开始，记录 Cron100、Pair Sync、Pair Swap 三组精确六参数退订及对应 System 订阅状态；记录永久 Control 仍有效。窗口须包含至少一个后续真实 Cron100 发射日志，并持续至相关在途请求可核对。分别统计窗口内新发的执行请求、Base 新成交、累计计提协议费增量，预期均为 0。窗口前发出而窗口内到达的回调逐笔列出结果；若出现成交则该窗口不通过。运行期如有提费，按成交事件重建新增费用，避免将提费与计提抵消。
- **同一套部署复用证据**：在 Run 003 的索引中逐行列出课程 A、课程 B 和 Track 2 的具体要求、部署地址、strategyId、交易或区块区间及已验证结果。若课程 A 要求连续两次 Cron 成交，而主剧情中途暂停，在同一 Guardian、Vault 和 Pair 上结束前一策略后另建无冲击策略，保存两笔成交、COMPLETE、退订和提现证据。课程对证据复用的认可单列为待确认。
