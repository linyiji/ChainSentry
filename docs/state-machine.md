# DeFi Strategy Guardian — 双链状态转换与异步控制规范

## 1. 权威性原则
- **唯一状态真源（SSOT）**：Base Sepolia 上的 `StrategyVault` 是所有资金、策略状态、预算、执行次数与最终成交授权的唯一真源。
- **异步镜像与请求者**：Reactive Lasna 上的 `StrategyGuardianReactive` 仅维护轻量执行上下文并派发跨链回调请求；**Lasna 请求动作，Base 决定动作能否生效**。
- **版本隔离**：每条策略在 START 时版本为 1。每次暂停、恢复或取消时，`configVersion` 严格递增（`+1`），所有携带旧 `configVersion` 的在途回调一律被 Base 以 `CallbackIgnored` 记录并忽略。

---

## 2. 双链状态转换矩阵

| 触发事件 / 动作 | 发起方 | 有权改状态的链 | 前置条件（Base 校验） | 状态转换 | 失败 / 异常边界处理 | 链上发出事件 | Lasna 订阅动作 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `createAndActivateStrategy()` | 用户钱包 | Base | 无其他 ACTIVE 或 PAUSED_* 策略；双边储备均非零且达到各自底线；参数在安全范围；用户已转入 `maxTotalSpend` 本金 | `NONE` → `ACTIVE` | 参数越界或余额不足直接 `revert`；锚定当前 Pair `baselineReserve0/1` 和 `baselineTimestamp` | `StrategyControl(START, configVersion, pair)` | 保持 Control 订阅；**开启 Cron100 订阅**（Task #03 同步开启 Pair 订阅） |
| `onCronTick(strategyId, configVersion, cycleId, deadline)` | Lasna Callback | Base | `onlyServiceProvider` + `onlyCallbackSender`；`callbackId` 未消费；状态为 `ACTIVE`；`configVersion` 一致；`cycleId` 未执行；`now <= deadline`；`now >= nextExecutionAt`；剩余次数与预算充足 | `ACTIVE` → 尝试成交 → `ACTIVE` 或 `COMPLETED` 或 `PAUSED_ERROR` 或 `PAUSED_RISK` | 1. 鉴权失败 `revert`<br>2. 状态非 `ACTIVE` / 版本过期 / 已执行 / 超时：发出 `CallbackIgnored` 并 `return`（**不扣款、不重放**）<br>3. 本地池深复核触发跌幅阈值（Option A）：直接转 `PAUSED_RISK`（**不成交**）<br>4. Swap 滑点失败（`try/catch`）：不扣协议费、`consecutiveFailures++`，达上限转 `PAUSED_ERROR` | 成功：`StrategyExecuted`（达上限追加 `StrategyControl(COMPLETE)`）<br>失败：`StrategyExecutionFailed`（达上限追加 `StrategyControl(PAUSE_ERROR)`）<br>池深拦截：`StrategyPaused(RISK)` + `StrategyControl(PAUSE_RISK)` | 若收到 `COMPLETE` / `PAUSE_ERROR` / `PAUSE_RISK`：使用精确 6 参数**退订 Cron100（及 Pair）**，保留 Control |
| `onRiskAlert(strategyId, configVersion, pair, riskType, observed, threshold)` | Lasna Callback | Base | `onlyServiceProvider` + `onlyCallbackSender`；`callbackId` 未消费；状态为 `ACTIVE`；`configVersion` 一致 | `ACTIVE` → `PAUSED_ERROR` 或 `PAUSED_RISK` | CRON_BUDGET_C2 转 PAUSED_ERROR，其他风险转 PAUSED_RISK。若策略已非 `ACTIVE` 或版本过期：仅记录 `CallbackIgnored` 并 `return`，不重复修改状态 | `RiskAlert` + `StrategyPaused` + 对应的 `StrategyControl` | 触发风险时 Lasna 本地先设暂停并立刻执行精确 6 参数**退订 Cron100 与 Pair**，保留 Control |
| `pauseStrategy()` | 用户钱包 | Base | `msg.sender == owner`；状态为 `ACTIVE` | `ACTIVE` → `PAUSED_USER` | 非 owner 或非 `ACTIVE` 直接 `revert` | `StrategyPaused(USER)` + `StrategyControl(PAUSE_USER)` | 收到控制事件后，精确 6 参数**退订 Cron100 与 Pair**，保留 Control |
| `resumeStrategy()` | 用户钱包 | Base | `msg.sender == owner`；状态为 `PAUSED_USER` / `PAUSED_RISK` / `PAUSED_ERROR`；剩余次数 `> 0` 且剩余预算 `>= amountPerExecution` | `PAUSED_*` → `ACTIVE` | **严禁重置** `totalSpent` 与 `successfulExecutions`；`configVersion++`；**重置 `baselineReserve0/1`** 为当前最新池子储备；拒绝零储备或低于底线的储备；刷新 baselineTimestamp，清零 `consecutiveFailures` | `StrategyControl(RESUME, newConfigVersion, pair)` | 收到 `RESUME` 后更新 `configVersion`，清空旧储备基准，**重新订阅 Cron100（及 Pair）** |
| `cancelStrategy()` | 用户钱包 | Base | `msg.sender == owner`；状态为 `ACTIVE` 或 `PAUSED_*` | `*` → `CANCELLED` | `configVersion++`；保留本策略的 remainingTokenIn 和 claimableTokenOut 供 owner 提取，本次转账为 0，协议费为 0 | `StrategyControl(CANCEL, newConfigVersion, pair)` | 精确 6 参数**退订 Cron100 与 Pair**，保留 Control |
| `withdrawFunds()` | 用户钱包 | Base | `msg.sender == owner`；状态为 `COMPLETED` 或 `CANCELLED` | 状态不变 | 遵循 CEI 模式 + `nonReentrant`，先清零两个可提余额，再一次性转账；均为零则 revert NothingToWithdraw | `FundsWithdrawn` | 无动作 |

---

## 3. 跨链回调乱序处理（Option A 锁定口径）

| 乱序场景 | 发生时序 | 系统行为 | 资金结果 |
| :--- | :--- | :--- | :--- |
| **场景 1：Cron 在途 + 按比例撤池 25% + Pause 迟到** | `t0` Cron 发出买单 → `t1` LP 按比例撤池 25%（现价未变）→ `t2` Cron 买单先于 Pause 到达 Base | `StrategyVault.onCronTick` 执行 Swap 前强制读取 `pair.getReserves()` 并与本地 `baselineReserve` 对比，检出跌幅 `>= maxReserveDropBps`，**当场阻断成交并直接转入 `PAUSED_RISK`** | **本次扣款 = 0，协议费 = 0，remainingTokenIn 不变** |
| **场景 2：用户手动暂停/取消后，旧 Cron 迟到** | `t0` Cron 发出 → `t1` 用户在 Base `pause/cancel`（`configVersion++`）→ `t2` 旧 Cron 到达 | Base 校验 `status != ACTIVE` 且 `configVersion` 不匹配，记录 `CallbackIgnored` 后返回 | **扣款 = 0** |
| **场景 3：同一周期重复投递** | Callback Proxy 或网络异常导致同一 `cycleId` 或 `callbackId` 投递两次 | Base 命中 `processedCallbacks[callbackId]` 或 `cycleExecuted[strategyId][cycleId]` 拦截 | **余额仅变化 1 次** |
| **场景 4：Pause 确认后恢复，旧周期晚到** | 恢复时 `configVersion` 已递增，旧周期的 Cron 或旧 RiskAlert 迟到 | Base 校验 `configVersion` 不一致，直接忽略 | **不误扣款、不二次误熔断** |

---

## 4. 前端 UI 状态映射规范（消除异步体感困惑）

| 链上可观测条件 | 前端展示状态 | 徽章颜色 | 用户可见提示与操作 |
| :--- | :--- | :--- | :--- |
| Base `status == ACTIVE` 且 Lasna 无待确认熔断 | **运行中 (Active)** | 绿色 | 显示下次预计定投倒计时、剩余受保护本金；可点击「暂停」「取消」 |
| Lasna 已发出 `CallbackRequested(RISK)`，但 Base `status` 仍为 `ACTIVE` | **暂停确认中 (Pause Pending)** | 琥珀色（闪烁） | 提示“Lasna 已检测到盘口异常，正在跨链同步熔断状态（本地池深护栏已实时生效）”；暂时禁用重复操作 |
| Base `status == PAUSED_RISK` | **风险已熔断 (Paused · Risk)** | 红色 | 高亮展示熔断原因、受保护剩余本金、双链 Tx 链接；开放「人工复核并恢复（将重置流动性基准）」「取消并提现」 |
| Base `status == PAUSED_USER` | **已手动暂停 (Paused · User)** | 灰色 | 开放「恢复」「取消并提现」 |
| Base `status == PAUSED_ERROR` | **执行异常暂停 (Paused · Error)** | 橙色 | 展示连续失败原因（如滑点超限），开放「恢复」「取消并提现」 |
| Base `status == COMPLETED` | **已完成 (Completed)** | 蓝色 | 展示累计成交、均价、总协议费、Cron 自动退订证据；开放「提取资产」 |
| Base `status == CANCELLED` | **已终止 (Cancelled)** | 灰色 | 显示待领本金与已购代币，开放「提取资产」；领取后展示提现记录 |

## 5. V2 实施口径

- **控制事件顺序**。每条 StrategyControl 携带 strategyId、action、configVersion、Vault 全局递增的 controlSeq、pair、双边基准和 timestamp。COMPLETE 也消耗一个 controlSeq。Guardian 忽略 controlSeq 不大于 lastAppliedControlSeq 的事件，并过滤其他策略的暂停或终结事件，仅对已接受事件推进游标。
- **Cron 生命周期**。Guardian 初始无订阅。owner 一次绑定 Vault 后永久监听 Control。START / RESUME 应用事件中的新基准、重置触发预算并开启 Cron100。暂停或终结按保存的六项参数退订。Task #02 的 Pair 监听延至 Task #03。Cron100 通过链、contractAddress 和 topic0 识别。用尽 maxCronTriggers 后，Guardian 退订并请求 CRON_BUDGET_C2，等待 Base 确认 PAUSED_ERROR。
- **成交前检查顺序**。先按各代币最小单位检查双边绝对底线，再以两侧相对基准跌幅 BPS 的较小值检查双边撤池，等于阈值即命中。主原因优先级为 RESERVE_FLOOR_A1、LIQUIDITY_DROP_A1、WHALE_SELL_B1。若 maxReferenceAge 大于零且当前时间超过 baselineTimestamp + maxReferenceAge，则以 REFERENCE_EXPIRED 转入 PAUSED_ERROR。上述拦截均使本次扣款和协议费为零。
- **滑点与失败记账**。用净输入额及创建或恢复时锚定的输入、输出储备按 V2 的 997/1000 公式计算 referenceOut，再以 slippageBps 折减为 amountOutMin。进入兑换前消耗 cycleId 并增加 executionAttempts。失败清零授权，保留本金与既有费用累计，下一周期可再尝试。成功时才从 remainingTokenIn 扣除毛额，将输出计入 claimableTokenOut，并按默认 10 bps 计提协议费。每笔 10 mUSDC 对应净输入 9.99 mUSDC、协议费 0.01 mUSDC。
- **资金隔离**。终结即释放单策略锁，允许旧策略尚未提现时启动新策略。withdrawFunds 是用户唯一领款入口，仅限该策略 owner 在终结后调用。feeAdmin 仅能提取 accruedProtocolFees 中已计提的费用。
- **恢复后的周期编号**。触发预算计数可在 RESUME 时归零；传给 Base 的 cycleId 须在同一 strategyId 内保持唯一，避免与已消费的周期冲突。可将预算计数与单调递增的周期编号分别保存。

## 6. Task #03 市场风险与请求确认

START/RESUME 的 StrategyControl 携带完整 StrategyConfig、锚定储备和控制日志坐标（坐标取自 LogRecord）。Guardian 同时启用 Cron100、Pair Swap 和 Pair Sync；版本边界以前或已消费的 Pair 日志不计数。前 N 条有效日志逐条判定，第 N+1 条以 EVENT_BUDGET_C2 请求 PAUSED_ERROR。Sync 优先检查双边绝对底线，再复用 RiskMath 的双边最小跌幅；Swap 中 token1 输入判卖压、token0 输入判买压。买压可仅发 WhaleActivityObserved。

首次命中后 Guardian 保存原始请求并立即撤销三项动态订阅，永久保留 Control。owner 可按 riskRequestId 重发原载荷。Base 使用原始链、交易及日志序号生成幂等键，风险确认控制事件携带相同 ID；Guardian 的 RiskResolved 记录匹配确认或由较新 Base 状态取代。手动暂停、取消、恢复和终结均以 Base 状态为准。暂停期验收须覆盖一个真实后续 Cron100，分别记录在途回调和新增请求。参见 [Task #03 补充验收条款](task-03-acceptance-addendum.md)。
