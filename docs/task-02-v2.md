# Task #02 (V2): 受控 AMM、StrategyVault 完整金库与 Cron 真实测试币定投闭环（兼课程 A 交付）

## 前置门禁（必须满足后方可广播测试网）
- Task #01 已完成**测试网实盘验证**（三笔关联 Tx + `pongCount` 增量 = 1 + 双链指定区块 `debt == 0`）。
- 严格遵循 `AGENTS.md` 及锁定版 `reactive-lib-omni` (`3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8`) 实际签名：
  - `AbstractCallback` 构造函数固定 `callbackProxy` 与 `immutable` `callbackSender`，回调修饰符使用 `onlyCallbackSender(reactive_)`。
  - `react(LogRecord calldata log)` 使用 `onlySystem` 与 `log.contractAddress`；Cron100 仅按 `(chainId, cronEmitter, cron100Topic0)` 识别，不依赖 `data` 解码，测试直接复用 `contracts/test/fixtures/lasna-cron100.json`。
  - 部署顺序严格执行：**先部署未开启订阅的 Lasna Guardian → 再部署 Base Vault（构造注入 Guardian）→ 通过 `depositTo(vault)` 充值 Base 代理储备 → 最后由 Guardian owner 绑定 Vault 并开启控制订阅**。

## 架构定位与范围边界
- **Task #03 演进策略**：因 `callbackSender` 不可变，**明确允许 Task #03 重新部署一套新的 Guardian + Vault 配套合约**，两次实盘各自独立归档于 `evidence/runs/run-002-dca-cron/` 与 `evidence/runs/run-003-risk-guard/`。
- 本任务聚焦两笔成功定投成交与一次明确风险/滑点拦截；暂不在 Guardian 中开启 Pair 的 `Swap`/`Sync` 监听（留给 Task #03），但 `StrategyVault` 的 `onRiskAlert`、本地双边池深复核与基准重置逻辑在本任务完整实现并通过单元测试。
- 同步更新 `docs/state-machine.md` 以反映以下全部 V2 规则（含 `configVersion` 与 `controlSeq` 分离、Pull 提现模型、参考价口径及拦截金额口径）。

---

## 核心交付清单

### 1. 类型与数学库
- **`contracts/src/libraries/StrategyTypes.sol`**：
  - `StrategyStatus`: `NONE, ACTIVE, PAUSED_USER, PAUSED_RISK, PAUSED_ERROR, COMPLETED, CANCELLED`
  - `ControlAction`: `START, PAUSE_USER, PAUSE_RISK, PAUSE_ERROR, RESUME, COMPLETE, CANCEL`
  - `RiskType`: `NONE, RESERVE_FLOOR_A1, LIQUIDITY_DROP_A1, WHALE_SELL_B1, WHALE_BUY_B2, CRON_BUDGET_C2, REFERENCE_EXPIRED, LOCAL_DEPTH_GUARD`
    - 优先级约定（多规则同时命中时记录主原因）：`RESERVE_FLOOR_A1 > LIQUIDITY_DROP_A1 > WHALE_SELL_B1`。
  - `SubscriptionSpec`: 显式保存 6 项过滤参数 `(chainId, target, topic0, topic1, topic2, topic3)`。
  - `StrategyConfig` 新增/明确字段：`minReserve0Floor`（`token0` 最小单位）、`minReserve1Floor`（`token1` 最小单位）、`maxReserveDropBps`、`slippageBps`、`maxReferenceAge`（参考价有效期秒数）、`maxConsecutiveFailures`。
- **`contracts/src/libraries/RiskMath.sol`**：
  - `calcProtocolFee(uint256 grossAmountIn, uint256 feeBps)` → 返回 `(fee, netAmountIn)`（向下取整）。
  - `getAmountOutFromReserves(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)` → 标准 V2 常数乘积公式（`997/1000`），任一储备为 0 时 revert。
  - `calcAmountOutMin(uint256 referenceOut, uint256 slippageBps)` → 校验 `slippageBps <= 1000`。
  - `calcReserveDropBps(uint256 baseline, uint256 current)` → `baseline == 0` 或 `current >= baseline` 返回 0，否则返回向下取整跌幅 BPS。
  - `calcDualSideLiquidityDropBps(uint256 base0, uint256 base1, uint256 cur0, uint256 cur1)` → 返回 `min(drop0Bps, drop1Bps)`，用于精确区分**双边按比例撤池**与**单边大额成交**。

### 2. 受控测试网 AMM 环境（Controlled Uniswap V2-Compatible Testnet AMM）
- **`contracts/src/amm/MockERC20.sol`**：支持自定义 `decimals`（`mUSDC` = 6，`mWETH` = 18）与 `mint`。
- **`contracts/src/amm/TestAMMPair.sol`**：
  - 真实 ERC-20 转账、真实 LP 份额（`totalSupply` / `balanceOf`）与真实储备更新。
  - `addLiquidity` / `removeLiquidity` 按比例转出双边代币并抛出标准 `Sync(uint112 reserve0, uint112 reserve1)`。
  - `swapExactTokensForTokens` 按 $x \cdot y = k$ 扣除 0.3% 手续费，严格校验 `amountOut >= amountOutMin` 与 `block.timestamp <= deadline`，更新储备并抛出标准 `Swap` 与 `Sync` 事件。

### 3. 核心金库：`contracts/src/vault/StrategyVault.sol`（Base Sepolia）
- 继承 `AbstractCallback` + `ReentrancyGuard` + `Ownable` + `SafeERC20`。
- **角色分离**：
  - 每个 `strategyId` 记录独立的 `strategy.owner`、`remainingTokenIn`、`claimableTokenOut`、`totalSpent`、`successfulExecutions`。
  - 独立的 `feeAdmin`（可由合约 owner 设置）负责调用 `withdrawProtocolFees(address token, address to)` 提取 `accruedProtocolFees[token]`，与用户策略资金严格隔离。
- **双序号机制**：
  - `configVersion`：策略内版本号，`START` 置为 `1`，每次 `PAUSE_USER` / `PAUSE_RISK` / `PAUSE_ERROR` / `RESUME` / `CANCEL` 严格 `+1`，使所有旧版本的在途回调失效。
  - `controlSeq`：Vault 全局单调递增控制事件序号（`++controlSeq`），随每条 `StrategyControl` 发出，供 Lasna 忽略乱序到达的旧控制事件。
- **统一事件**：
  ```solidity
  event StrategyControl(
      bytes32 indexed strategyId,
      uint8 action,
      uint256 configVersion,
      uint256 controlSeq,
      address indexed pair,
      uint112 baselineReserve0,
      uint112 baselineReserve1,
      uint256 timestamp
  );
  ```
- **核心函数规范**：
  1. `createAndActivateStrategy(...)`：
     - MVP 单活跃策略锁：不允许存在另一条状态为 `ACTIVE` 或 `PAUSED_*` 的未终结策略（但允许旧策略处于 `COMPLETED` / `CANCELLED` 且尚未提现时创建新策略，资金按 `strategyId` 完全隔离）。
     - 读取 `pair.getReserves()`，**若 `reserve0 == 0 || reserve1 == 0` 必须 revert**；若当前储备已低于 `minReserve0Floor` / `minReserve1Floor` 必须 revert。
     - 转入 `maxTotalSpend` 计入 `strategy.remainingTokenIn`，锚定 `baselineReserve0/1` 与 `baselineTimestamp = block.timestamp`，`configVersion = 1`，发出 `StrategyControl(START, ...)`。
  2. `onCronTick(address reactive_, bytes32 strategyId_, uint256 configVersion_, uint256 cycleId_, uint256 deadline_, uint256 sourceChainId_, uint256 sourceTxHash_, uint256 sourceLogIndex_)`：
     - 修饰符：`onlyServiceProvider` + `onlyCallbackSender(reactive_)` + `nonReentrant`。
     - 幂等防重放：`callbackId = keccak256(abi.encode(reactive_, sourceChainId_, sourceTxHash_, sourceLogIndex_, uint8(1)))`；命中已处理直接发出 `CallbackIgnored` 并 `return`（不扣款）。
     - 前置校验：状态 `ACTIVE`、`configVersion_ == strategy.configVersion`、`!cycleExecuted[strategyId_][cycleId_]`、`block.timestamp <= deadline_`、`block.timestamp >= nextExecutionAt`、`successfulExecutions < maxExecutions`、`remainingTokenIn >= amountPerExecution`。任一不满足即发出 `CallbackIgnored` 并 `return`。
     - **Option A 本地池深与参考价有效期复核（成交前）**：
       - 读取实时 `(r0, r1) = pair.getReserves()`。
       - 检查绝对底线：`r0 < minReserve0Floor || r1 < minReserve1Floor` → 切 `PAUSED_RISK`（`RESERVE_FLOOR_A1`），`configVersion++`，发 `StrategyControl(PAUSE_RISK)`，`return`（扣款 = 0，协议费 = 0）。
       - 检查双边按比例撤池：`calcDualSideLiquidityDropBps(base0, base1, r0, r1) >= maxReserveDropBps` → 切 `PAUSED_RISK`（`LIQUIDITY_DROP_A1`），`configVersion++`，发 `StrategyControl(PAUSE_RISK)`，`return`（扣款 = 0，协议费 = 0）。
       - 检查参考价有效期：若 `maxReferenceAge > 0 && block.timestamp > baselineTimestamp + maxReferenceAge` → 切 `PAUSED_ERROR`（`REFERENCE_EXPIRED`），`configVersion++`，发 `StrategyControl(PAUSE_ERROR)`，`return`。
     - **真实参考价滑点保护与执行**：
       - 标记 `cycleExecuted[strategyId_][cycleId_] = true`（**失败亦消耗本周期，防止同笔失败回调被无限重放；重试由下一周期 `cycleId + 1` 触发**），`executionAttempts++`。
       - 按 `protocolFeeBps`（默认 `10`）拆分 `(fee, netAmountIn)`（例如 `10_000_000` → `fee = 10_000`, `netAmountIn = 9_990_000`）。
       - 基于**策略锚定的 `baselineReserve0/1`** 计算基准预期输出：`referenceOut = RiskMath.getAmountOutFromReserves(netAmountIn, baselineIn, baselineOut)`，再计算 `amountOutMin = RiskMath.calcAmountOutMin(referenceOut, slippageBps)`。
       - 使用 `try this._executeSwapInternal(...)` 执行兑换（仅允许 `msg.sender == address(this)`）：
         - **成功**：`consecutiveFailures = 0`、`remainingTokenIn -= amountPerExecution`、`totalSpent += amountPerExecution`、`claimableTokenOut += amountOut`、`accruedProtocolFees[tokenIn] += fee`、`successfulExecutions++`、`nextExecutionAt = block.timestamp + minInterval`，发出 `StrategyExecuted`。若 `successfulExecutions >= maxExecutions || remainingTokenIn < amountPerExecution`，状态置 `COMPLETED`，发出 `StrategyControl(COMPLETE)`。
         - **失败（catch）**：将对 Pair 的 `approve` 归零、**不扣 `remainingTokenIn`、不计提 `accruedProtocolFees`**、`consecutiveFailures++`，发出 `StrategyExecutionFailed`；若 `consecutiveFailures >= maxConsecutiveFailures`，置 `PAUSED_ERROR`、`configVersion++`，发出 `StrategyControl(PAUSE_ERROR)`。
  3. `onRiskAlert(address reactive_, bytes32 strategyId_, uint256 configVersion_, address pair_, uint8 riskType_, uint256 observedValue_, uint256 threshold_, uint256 sourceChainId_, uint256 sourceTxHash_, uint256 sourceLogIndex_)`：
     - `onlyServiceProvider` + `onlyCallbackSender(reactive_)` + `nonReentrant` + `callbackId`（`actionType = 2`）幂等校验。
     - 仅在 `ACTIVE` 且 `configVersion_` 匹配时生效：若 `riskType_ == CRON_BUDGET_C2` 转入 `PAUSED_ERROR`，其余风险转入 `PAUSED_RISK`；`configVersion++`；发出 `RiskAlert`、`StrategyPaused`、`StrategyControl(...)`。
  4. `pauseStrategy(bytes32 strategyId)`：仅 `strategy.owner` 在 `ACTIVE` 可调，置 `PAUSED_USER`、`configVersion++`，发 `StrategyControl(PAUSE_USER)`。
  5. `resumeStrategy(bytes32 strategyId)`：仅 `strategy.owner` 在 `PAUSED_*` 可调；校验 `successfulExecutions < maxExecutions && remainingTokenIn >= amountPerExecution`；读取最新储备并**拒绝零储备或低于底线储备**；**严禁重置 `totalSpent` 与 `successfulExecutions`**；`configVersion++`、`consecutiveFailures = 0`、更新 `baselineReserve0/1` 与 `baselineTimestamp`、置 `ACTIVE`，发出带新基准的 `StrategyControl(RESUME)`。
  6. `cancelStrategy(bytes32 strategyId)`：**纯状态终止（Pull 模式，不直接转账）**。仅 `strategy.owner` 在 `ACTIVE` / `PAUSED_*` 可调；置 `CANCELLED`、`configVersion++`，发 `StrategyControl(CANCEL)`。
  7. `withdrawFunds(bytes32 strategyId)`：**唯一用户领款入口**。仅 `strategy.owner` 在 `COMPLETED` 或 `CANCELLED` 状态可调；`nonReentrant` + CEI 先清零 `remainingTokenIn` 与 `claimableTokenOut`，一次性转出剩余 `tokenIn` 与已购 `tokenOut`（若两者均为 0 则 revert `NothingToWithdraw`），发出 `FundsWithdrawn`。

### 4. 自动化大脑（Stage 1）：`contracts/src/reactive/StrategyGuardianReactive.sol`（Reactive Lasna）
- 继承 `AbstractReactive`，部署时**不开启任何订阅**。
- 提供 `bindVaultAndActivateControl(address vault_)`（仅 owner 一次性调用）：绑定 Base Sepolia `StrategyVault` 地址，保存并开启永久 `StrategyControl` 订阅（**严禁退订**）。
- 本地状态：`activeStrategyId`、`activeConfigVersion`、`lastAppliedControlSeq`、`isStrategyActive`、`pendingRiskPause`、`isCronSubscribed`、`cronCycleCounter`、`maxCronTriggers`（必须 `>= maxExecutions`，推荐如 `maxExecutions + 3`）、`SubscriptionSpec cronSubSpec`。
- 处理 `StrategyControl`（通过 `log.contractAddress == vault` 识别）：
  - **乱序拦截**：若 `controlSeq <= lastAppliedControlSeq`，直接忽略并 `return`。
  - **跨策略隔离**：收到 `PAUSE_* / COMPLETE / CANCEL` 时，若 `strategyId != activeStrategyId`，直接忽略（防止策略 B 启动后被策略 A 迟到的 `COMPLETE` 误停）。
  - 更新 `lastAppliedControlSeq = controlSeq`：
    - `START` / `RESUME`：更新 `activeStrategyId`、`activeConfigVersion`、`baselineReserve0/1`、`isStrategyActive = true`、`pendingRiskPause = false`、`cronCycleCounter = 0`（或由配置重置触发预算）；若未订阅 Cron100，保存 6 参数 `cronSubSpec` 并订阅。
    - `PAUSE_*` / `COMPLETE` / `CANCEL`：置 `isStrategyActive = false`、`pendingRiskPause = false`；若 `isCronSubscribed`，用保存的 `cronSubSpec` 精确 6 参数调用 `SYSTEM.unsubscribe(...)` 并置 `isCronSubscribed = false`。
- 处理 `Cron100`（仅按 `log.chainId == block.chainid && log.contractAddress == cronEmitter && log.topic0 == cron100Topic0` 识别，**不解码 `data`**）：
  - 若 `!isStrategyActive || pendingRiskPause`：立刻确保 Cron 退订并返回。
  - 若 `cronCycleCounter >= maxCronTriggers`：立刻退订 Cron、置 `pendingRiskPause = true`，派发 `onRiskAlert(address(0), activeStrategyId, activeConfigVersion, activePair, CRON_BUDGET_C2, cronCycleCounter, maxCronTriggers, ...)` 通知 Base 显式转入 `PAUSED_ERROR` 后返回。
  - 正常派发：`cronCycleCounter++`，计算 `deadline`，构造 `onCronTick(address(0), activeStrategyId, activeConfigVersion, cronCycleCounter, deadline, ...)` payload 并调用 `SYSTEM.requestCallbackV_1_0(...)`。

### 5. Foundry 测试矩阵（全部必须跑绿，0 warning / 0 error）
1. **`contracts/test/unit/RiskMath.t.sol`**：6/18 位精度、向下舍入、零储备 revert、`calcDualSideLiquidityDropBps` 区分双边撤池 vs 单边砸盘、阈值刚好命中 vs 差 1 bps。
2. **`contracts/test/unit/StrategyVault.t.sol`**：
   - **精确金额闭环**：2 次 `10 mUSDC` 定投（10 bps），断言每笔 `netAmountIn == 9_990_000`、`protocolFee == 10_000`，2 次后累计 `accruedProtocolFees == 20_000`、自动 `COMPLETED`、`withdrawFunds` 一次领齐剩余 `mUSDC` + 全部 `mWETH`。
   - **真实滑点拒单测试**：在外部先向池子大买 `mWETH` 推高价格超出 `slippageBps`（偏离基准参考价），再投递 `onCronTick` → 断言 `TestAMMPair` 真实拒单、`try/catch` 捕获、扣款 = `0`、协议费 = `0`、`cycleId` 被标记已消耗。
   - **可控连续失败暂停测试**：连续两次失败（如滑点超限或可控失败池）→ 断言 `consecutiveFailures == 2` → 转入 `PAUSED_ERROR` 并发出 `StrategyControl(PAUSE_ERROR)`，累计协议费仍为 `0`。
   - **Option A 乱序撤池拦截**：LP 按比例撤池 25%（现货价格几乎不变），在途 `onCronTick` 先于暂停回调到达 → 断言 Base 命中 `LIQUIDITY_DROP_A1` 拦截成交、扣款 = `0`、协议费 = `0`、`remainingTokenIn` 不变、状态切为 `PAUSED_RISK`。
   - **零储备拒绝**：创建或恢复时池子任一储备为 0 → revert。
   - **Pull 提现与跨策略资金隔离**：旧策略 `CANCELLED`/`COMPLETED` 且**未提现**时创建并执行新策略 → 分别测试旧策略提现、重复提现（revert）、新策略提现与 `feeAdmin` 提取协议费，断言各策略余额与协议费零串账。
   - **幂等与旧版本拦截**：重复 `callbackId`、重复 `cycleId`、以及 `pause`/`resume`/`cancel` 后迟到的旧 `configVersion` 回调均被忽略，余额零变化。
3. **`contracts/test/integration/CronDcaLifecycle.t.sol`（标明为本地模拟集成测试）**：
   - 正常 2 次 Cron100（使用 `contracts/test/fixtures/lasna-cron100.json` 原始编码）→ 2 笔成功 Swap → Base 发出 `COMPLETE` → Lasna 精确 6 参数退订 Cron → 第 3 次 Cron 不再派发。
   - **跨链控制事件乱序测试**：
     1. Lasna 先收到 `RESUME(controlSeq=3)`，后收到迟到的旧 `PAUSE(controlSeq=2)` → 断言旧暂停被忽略，策略保持活跃。
     2. 策略 B 启动后，Lasna 才收到策略 A 迟到的 `COMPLETE` → 断言策略 B 不受影响，Cron 订阅不被误退。
   - **Cron 触发预算耗尽恢复测试**：Base 前几次拒绝成交导致 Lasna 触达 `maxCronTriggers` → Lasna 退订并发送 `CRON_BUDGET_C2` 使 Base 转入 `PAUSED_ERROR` → 用户在 Base 手动 `resumeStrategy` 或 `cancelStrategy` + `withdrawFunds` 正常闭环。

### 6. 部署、只读校验与实盘验收模板
按修正后的 Lasna-first 顺序编写脚本：
- `contracts/script/01_DeployTestAMM.s.sol`（Base Sepolia：部署 `mUSDC`、`mWETH`、`TestAMMPair` 并注入初始流动性，如 `100,000 mUSDC + 50 mWETH`）
- `contracts/script/02_DeployReactive.s.sol`（Reactive Lasna：部署未开启订阅的 `StrategyGuardianReactive`）
- `contracts/script/03_DeployVault.s.sol`（Base Sepolia：构造注入 `callbackProxy` 与不可变的 `StrategyGuardianReactive` 地址）
- `contracts/script/04_WireAndFund.s.sol`（Base 通过 `callbackProxy.depositTo(vault)` 充值回调储备 + Lasna 给 Guardian 充 `lREACT` + Guardian owner 绑定 Vault 并开启永久 `StrategyControl` 订阅）
- `contracts/script/05_VerifyDeployment.s.sol`（只读校验双链 Chain ID、合约代码、Vault 不可变 `callbackSender`、Proxy 下 `vault` 储备、Guardian 控制订阅参数、初始池深与双端 `debt`）
- 写入 `evidence/runs/run-002-dca-cron/README.md`（**课程 A 实盘验收模板**，拆分「本地测试通过」与「测试网验证通过」，记录 2 次真实 Cron 定投 Tx、9.99/0.01 mUSDC 账目核对、自动 `COMPLETE` 与退订记录、提取资产 Tx 及指定区块双链 `debt == 0`）。
