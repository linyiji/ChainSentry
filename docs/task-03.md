# Task #03: 动态 Pair 订阅、三维风控引擎与 Track 2 完整闭环（兼课程 B 与最终提交底座）

## 前置依赖与上下文
本任务基于已通过全部 21 项测试与双 Anvil 脚本验证的 **Task #02 V2**（提交 `289934c`）继续开发。开工前请先阅读根目录 `AGENTS.md`、`docs/state-machine.md` 以及 `contracts/src/` 下现有接口，确保字段与事件签名严格对齐。

## 本任务目标
1. **升级 `StrategyGuardianReactive.sol`（Reactive Lasna）至完整版**：在保留 Task #02 全部 Cron100 与乱序控制逻辑的基础上，新增对目标 `TestAMMPair` 的 **`Swap` 与 `Sync` 动态订阅与精确 6 参数退订**，实现完整的**三维风控矩阵（`A+1+二` / `B+1+二` / `B+2+一/二` / `C+2+二`）**。
2. **同步补齐 `StrategyVault.sol` 与 `StrategyTypes.sol` 的风控配置字段**（如 `maxWhaleSellAmount`、`maxWhaleBuyAmount`、`pauseOnWhaleBuy`、`maxMonitoredEvents`），并更新 `docs/state-machine.md`。
3. **编写正交市场冲击脚本 `contracts/script/06_SimulateShock.s.sol`**：严格区分**单边巨鲸砸盘（`sell`）**与**双边按比例撤池 25%（`drain`）**两个独立可验收动作。
4. **编写完整的 Track 2 端到端本地模拟集成测试 `contracts/test/integration/FullGuardianLifecycle.t.sol`**：完整跑通「创建 → Cron #1 成交 → 撤池 25% 触发跨链熔断与退订 → 暂停期零空转及乱序拦截 → 人工恢复重置基准 → Cron #2 成交 → 自动完成与退订 → 用户提现与协议费提取」。
5. **生成最终实盘验收包 `evidence/runs/run-003-full-mvp/README.md`**：一份实盘运行同时覆盖课程 A、课程 B 与 Hackathon Track 2 所需的全部交易回执、延迟、费用与双链 `debt == 0` 证据。

**严格边界（本任务不要做）**：暂不开发 Next.js 前端与 Python 历史回测脚本（留给 Task #04）。

---

## 核心交付清单

### 1. 风控配置与事件解码规范
- **在 `StrategyTypes.sol` 与 `StrategyVault.sol` 中确认以下阈值字段随策略配置存储**：
  - `minReserve0Floor`、`minReserve1Floor`（绝对深度底线，各自代币最小单位）
  - `maxReserveDropBps`（双边按比例撤池跌幅阈值，如 `2000` = 20%）
  - `maxWhaleSellAmount`（单笔卖出目标代币 `tokenOut` 的异常砸盘阈值）
  - `maxWhaleBuyAmount`（单笔买入目标代币 `tokenOut` 消耗 `tokenIn` 的异常拉盘阈值）
  - `pauseOnWhaleBuy`（`bool`：`true` 时触发 `WHALE_BUY_B2` 熔断；`false` 时仅在 Lasna 发出预警日志 `WhaleActivityObserved`，不中断定投，由 Base 端参考价滑点兜底）
  - `maxMonitoredEvents`（单个活跃周期允许处理的 Pair 事件上限，防高频刷事件抽干 `lREACT`）
- **标准 Uniswap V2 事件解码（Lasna `react()` 内执行）**：
  - 统一通过 `log.contractAddress`、链 ID 与 `topic0` 识别事件：
    - `Sync(uint112 reserve0, uint112 reserve1)`：解码 `(uint112 reserve0, uint112 reserve1)`。
    - `Swap(address indexed sender, uint amount0In, uint amount1In, uint amount0Out, uint amount1Out, address indexed to)`：解码 `log.data` 中的 `(uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out)`。
  - 根据策略配置的 `tokenIn` / `tokenOut` 与 Pair 的 `token0` / `token1` 映射关系，精确判断资金方向：
    - **砸盘卖压（Sell Shock）**：`tokenOut` 流入池子（`amountOutTokenIn > 0`），即大户向池子抛售用户正在定投买入的资产。
    - **拉盘买压（Buy Shock）**：`tokenIn` 流入池子（`amountInTokenIn > 0`），即大户抢买推高价格。

### 2. 完整版 `StrategyGuardianReactive.sol`（Reactive Lasna）
- **三组订阅生命周期严格管理**（每组显式保存完整的 6 项 `SubscriptionSpec`）：
  1. `controlSubSpec`（永久订阅 Base `StrategyVault` 的 `StrategyControl`，**严禁退订**）。
  2. `cronSubSpec`（动态订阅 Lasna `Cron100`）。
  3. `pairSwapSubSpec` & `pairSyncSubSpec`（动态订阅 Base `TestAMMPair` 的 `Swap` 与 `Sync`）。
- **订阅启停不变量**：
  - 收到 `START` 或 `RESUME`（且 `controlSeq > lastAppliedControlSeq`）：更新 `activeStrategyId`、`activeConfigVersion`、锚定 `baselineReserve0/1`（直接读取 `StrategyControl` 事件携带的 Base 确认储备，确保 `RESUME` 后基准立刻重置）、重置 `monitoredEventsCount = 0`、`isStrategyActive = true`、`pendingRiskPause = false`，并开启 `Cron100`、`Pair Swap`、`Pair Sync` 三项动态订阅。
  - 收到 `PAUSE_*` / `COMPLETE` / `CANCEL`（且 `controlSeq > lastAppliedControlSeq` 且 `strategyId == activeStrategyId`）：置 `isStrategyActive = false`、`pendingRiskPause = false`，并使用精确 6 参数**同时退订 `Cron100`、`Pair Swap` 与 `Pair Sync`**（保留 `controlSubSpec`）。
- **Pair 事件三维风控判定（`react()` 收到 `Sync` 或 `Swap` 时）**：
  - 若 `!isStrategyActive || pendingRiskPause`：确保相关动态订阅已关闭并 `return`。
  - 递增 `monitoredEventsCount++`：若 `monitoredEventsCount > maxMonitoredEvents`，以 `CRON_BUDGET_C2`（或 `EVENT_BUDGET_C2`）触发熔断。
  - **`Sync` 判定（按优先级顺序）**：
    1. 绝对底线（`RESERVE_FLOOR_A1`）：`reserve0 < minReserve0Floor || reserve1 < minReserve1Floor` → 命中！
    2. 双边按比例撤池（`LIQUIDITY_DROP_A1`）：`RiskMath.calcDualSideLiquidityDropBps(base0, base1, reserve0, reserve1) >= maxReserveDropBps` → 命中！
  - **`Swap` 判定（按优先级顺序）**：
    1. 极端砸盘（`WHALE_SELL_B1`）：卖入池子的目标资产数量 `>= maxWhaleSellAmount` → 命中！
    2. 极端拉盘（`WHALE_BUY_B2`）：买入消耗的 `tokenIn` 数量 `>= maxWhaleBuyAmount` → 若 `pauseOnWhaleBuy == true` 则命中熔断；否则仅发出链上预警事件 `WhaleActivityObserved` 并继续运行。
  - **一旦命中熔断条件（单笔事件若同时触发多条规则，严格按 `RESERVE_FLOOR_A1 > LIQUIDITY_DROP_A1 > WHALE_SELL_B1 > WHALE_BUY_B2` 取最高优先级主原因）**：
    - 立即在 Lasna 本地置 `isStrategyActive = false`、`pendingRiskPause = true`。
    - 立即使用精确 6 参数**退订 `Cron100`、`Pair Swap` 与 `Pair Sync`**（实现真实零空转）。
    - 调用 `SYSTEM.requestCallbackV_1_0(...)` 派发 `onRiskAlert(address(0), activeStrategyId, activeConfigVersion, activePair, uint8(primaryRisk), observedValue, threshold, ...)` 至 Base `StrategyVault`。

### 3. 正交市场冲击脚本：`contracts/script/06_SimulateShock.s.sol`
- 仅允许操作 `evidence/deployments.json` 中记录的受控 `TestAMMPair`（地址不匹配直接 revert）。
- 支持通过环境变量 `SHOCK_MODE` 切换两种正交冲击动作，并打印冲击前后的 `(reserve0, reserve1)`、现货价格变化与 LP 份额变化：
  - **`SHOCK_MODE=sell`（测试 `WHALE_SELL_B1`）**：向 `TestAMMPair` 卖出大额 `mWETH`（超过 `maxWhaleSellAmount`），触发 `Swap` 价格冲击，同时验证双边流动性跌幅未达到 `LIQUIDITY_DROP_A1`。
  - **`SHOCK_MODE=drain`（测试 `LIQUIDITY_DROP_A1`）**：调用 `removeLiquidity` 按比例撤走 25% 的 LP 份额，使双边储备同步下降 25%（触发 `Sync` 深度熔断），同时验证现货价格几乎不变（证明 `Sync` 监控独立于价格波动）。

### 4. Foundry 单元测试与完整集成测试（全部必须跑绿，0 warning / 0 error）
1. **扩展 `contracts/test/unit/GuardianReactive.t.sol`**：
   - 验证 `START` / `RESUME` 同时开启 Cron + Pair Swap + Pair Sync 3 项动态订阅；触发风险或暂停/完成后精确 6 参数退订全部 3 项，且 `StrategyControl` 订阅始终保留。
   - 验证 `Sync` 双边撤池 25% 触发 `LIQUIDITY_DROP_A1`，而单边大额卖出触发 `WHALE_SELL_B1`（不会误报成双边撤池）。
   - 验证单笔交易同时突破底线与跌幅时，主原因严格遵循 `RESERVE_FLOOR_A1 > LIQUIDITY_DROP_A1 > WHALE_SELL_B1`。
   - 验证 `pauseOnWhaleBuy == false` 时大额买入仅发预警日志而不熔断；`pauseOnWhaleBuy == true` 时触发 `WHALE_BUY_B2` 熔断。
   - 验证 `monitoredEventsCount` 超过 `maxMonitoredEvents` 时自动熔断并退订，防止高频事件耗尽 `lREACT`。
2. **新增 `contracts/test/integration/FullGuardianLifecycle.t.sol`（标明本地模拟集成测试）**：
   - 完整执行 Track 2 标准演示剧情：
     1. 部署并绑定 Guardian + Vault + TestAMMPair（按 Lasna-first 顺序）。
     2. 创建策略（`10 mUSDC` × 2 次，10 bps 费率，20% 双边撤池阈值，砸盘阈值）。
     3. 触发 Cron #1 → 成功买入第 1 笔（`9.99 mUSDC` 入池，`0.01 mUSDC` 协议费）。
     4. 执行 25% 按比例撤池 → `Sync` 事件送达 Lasna `react()` → 触发 `LIQUIDITY_DROP_A1`、退订 Cron & Pair、发送 `onRiskAlert` → Base 转入 `PAUSED_RISK`。
     5. 暂停期间验证：后续 Cron 触发零派发；同时模拟一笔在途旧 Cron 乱序到达 Base，被本地池深复核拦截（扣款 = `0`、协议费 = `0`、`remainingTokenIn` 仍为 `10 mUSDC`）。
     6. 用户调用 `resumeStrategy()` → `configVersion` 递增、`totalSpent`（`10 mUSDC`）与 `successfulExecutions`（`1`）严格保留、`baselineReserve` 重置为撤池后的最新储备 → Lasna 收到 `RESUME` 后重新订阅 Cron & Pair，且下一笔正常 `Sync` 不会二次误熔断。
     7. 触发 Cron #2 → 成功买入第 2 笔 → Vault 自动进入 `COMPLETED` → Lasna 精确退订 Cron & Pair（保留 Control）。
     8. 用户调用 `withdrawFunds()` 一次性领回全部已购 `mWETH`（剩余 `mUSDC` 为 `0`）；`feeAdmin` 调用 `withdrawProtocolFees()` 领走 `0.02 mUSDC`。

### 5. 更新文档与最终实盘验收包
- 同步更新 `docs/state-machine.md` 补充 `Swap`/`Sync` 动态订阅与三维风控规则细节。
- 创建 `evidence/runs/run-003-full-mvp/README.md`，汇总完整的部署脚本命令（`01` → `02` → `03` → `04` → `05` → 创建策略 → 观察 Cron #1 → 执行 `06_SimulateShock.s.sol` `drain` → 观察自动熔断与退订 → 观察下一周期零扣款 → `resumeStrategy` → 观察 Cron #2 完成与退订 → `withdrawFunds`）及双链 `debt == 0` 核验模板，并标注该运行同时作为**课程 A、课程 B 与 Hackathon Track 2 实盘交付证据**。


补充验收条款以 [Task #03 验收补充](task-03-acceptance-addendum.md) 为准。
