# DeFi Sentry 架构与接口审计
2026-11-29，审计对象为本地工作树，含未跟踪文件。未广播、未重新构建，未将离线结果作为 testnet 验收。

## 风险与处置

|级别|结论与证据|期限|
|---|---|---|
|P0|静态审阅未确认直接失窃路径或暴露的生产密钥。|不构成链上或历史密钥审计证明。|
|P1|README.md 的 Reproduce locally 所需 frontend/package.json、mcp-server/package.json、scripts/compliance_check.sh、contracts/src/v22/SentinelSignalRouter.sol 均未进入 Git 索引。|11 月 30 日先确认演示机有完整工作树，12 月 5 日前从干净克隆复现。|
|P1|frontend/src/frozen/evidence/run-004/summary.json.status 为 PARTIAL_LIVE；recall-01 未完成。docs/run-004/callback-gas-diagnostic.md 的 750k 成功只覆盖单票本地重放。|演示保留 V2.2 写门禁，展示失败回执，004B 独立验收。|
|P1|frontend/src/lib/workstation-deployment.ts 的 resolveDeployment 比对 vault/router，Lasna shard 只检查非零，primaryGuardian 没有交叉核对。混用两轮注册表有可能解锁错误部署。|开放签名前验证双链全部绑定。|
|P2|frontend/src/components/workstation/Run004Evidence.tsx 的 Run004Rounds 将冻结收据表标为 ONCHAIN_LIVE，固定标题路线还用于起源于 Base 的 B/C。|演示说明读取时间，提交前逐轮展示路线。|

## 目录、所有权与数据流

|生产者|职责与消费者|
|---|---|
|config/networks.json|链 ID、rpcEnv、系统/代理、gas 默认值；工作树没有 config/deployments/。|
|contracts/src、contracts/script、contracts/test|Base 最终授权与会计，Lasna 请求行动；Foundry 脚本、模拟与验收分层。TestAMMPair 是受控 V2 兼容池。|
|scripts、evidence|Node 操作与采证驱动消费 Foundry ABI、网络表及前端安装的 viem。evidence/deployments.json 是项目地址表；runs 是历史轮次，run-004 是新轮次采证。|
|frontend/scripts/frozen-inputs.mjs|mirror 逐字节复制公共输入，projectRun004 投影 summary；--check 检查漂移。|
|frontend/src、mcp-server/src|Next 页面、共享 core 和钱包客户端。stdio 实际目录是 mcp-server；index.ts 复用 core。|
|analytics、docs、JUDGE.md、Makefile|离线对比、运行手册、评审入口、sync-abis 包装。|

421614 出现在 contracts/test/fixtures/sentinel-vectors.json、scripts/sentinel-ops.test.mjs 和 scripts/compliance_check.sh：历史复算、测试及防止重新启用的断言。contracts/lib/forge-std/src/StdChains.sol 属第三方。V1 仍由 LiveWorkstation 的 V1 target 和 Run003 归档使用。frontend/public/run-003 和 evidence/runs/run-003-full-mvp 面向不同消费者。疑似孤儿 docs/*.textClipping；忽略的 chainsentry-v2.2-bundle.zip 属打包副本。未证实可安全删除业务实现。evidence/run-004/benchmark-raw.json.lock 应先核实生成进程。

## 前端

frontend/src/app/page.tsx 与 workstation/page.tsx 是页面入口。frontend/src/components/workstation/ChainSentryWorkstation.tsx 的 ledgerSource 在 INITIAL_LEDGER 和 sessionLedger 二选一，Drill 写 SIMULATED_SESSION。StrategyCard、MilestoneTrack、SlideOverDrawer 承载策略卡、五节点进程与 Proof/Protection 详情，WatchlistAndLedger 切换账本。LiveWorkstation 在 accountsChanged/chainChanged 递增 generation 并清空数据；inspectWalletPool、liveOperation、refuel 位于 frontend/src/lib/workstation-live.ts。BaseScan Write 链接来自 resolveDeployment.ready，打开链接不等于签名。Run004Evidence 只读 run004-evidence.ts 的快照。归档与演练账本隔离；ONCHAIN_LIVE 在展示层表达收据来源，无法表明页面重新读取了 RPC。MCP 的 SIMULATED 与 UI 的 SIMULATED_SESSION 不宜直接按字符串连接；schema.ts 还定义 ESTIMATED。

## 冻结合约与扩展

SentinelVault 定义于 contracts/src/v22/SentinelSignalRouter.sol:9，继承 StrategyVaultV2，覆写 _applyBudgetStop。scripts/compliance_check.sh 的 sealed size mismatch 固定 24534 / 24419 字节，余量 42 / 157。SentinelSignalRouter.bindSources/applySignal 绑定风险源并接收回调，CrossChainSentinelReactive 管理异链监听。_recovered 仅复核风险。

config/networks.json:14 的 baseSepolia.defaultCallbackGasLimit 是 500000；contracts/script/spike/SpikeScript.sol:47 读取该字段。Primary 的 contracts/src/v2/guardian/PoolGuardianReactiveV2.sol:111–114 接受构造参数并赋值 immutable callbackGas；owner 重试沿用 requestGas[key]。contracts/script/v2/lean-run.mjs:150 模拟 Primary 用 1000000n，:162 的 500000n 属于 shard。004B 应改变新 Primary 的构造输入，重新部署并核实绑定，生成独立轮次证据，更新 evidence/deployments.json 和前端冻结副本。旧实例无法靠改默认配置升级。当前历史部署命令不能仅由默认值推断。

v3.0 若要无人值守恢复 PAUSED_RISK，首先需修改 AGENTS.md 所定 owner-only 语义。contracts/src/v2/vault/StrategyVaultV2.sol 的 resumeStrategy 使用 byOwner；保留 owner 确认可复用它。contracts/src/v2/interfaces/Extensions.sol 的 ISignalAdapter.readSignal、ISafeStrategyModule.encodeAction、IBatchExecutor.quoteBatch 只提供观测、编码与报价。新授权、版本失效和基线重置协议确定前，无法承诺最小自动执行实现集。

## 接口与产物

ACTIVE 表示已有实现，GATED 表示有环境或授权前提，LEGACY 表示仍可复算的历史接口，RESERVED_STUB 表示只存在声明。V1 ABI 在 frontend/src/lib/abis；V2.1 在 contracts/artifacts-v2；resolveDeployment 将 sentinelVault 映射为 strategyVaultV2，地址别名不能证明完整 ABI 相同。V2.2 写入 GATED。RunEvidence 为 PENDING / PARTIAL_LIVE / FINALIZED_LIVE。扩展接口仅有声明的部分为 RESERVED_STUB。

### Next 与 MCP

Next route.ts 的导出处理函数见下表。compile-rule 的 formSchema/preset 支持模型不可用时回退。explain-risk 用于事后解释。MCP register 通过 Zod 校验，result 返回文本及 structuredContent；guardian_prepare_transaction 返回未签名参数，来源在 _meta。

- `frontend/src/app/api/compile-rule/route.ts` · POST
- `frontend/src/app/api/explain-risk/route.ts` · POST
- `frontend/src/app/api/live/route.ts` · dynamic, GET
- `frontend/src/app/api/pool/route.ts` · dynamic, getReserves, token0, token1, symbol, decimals, GET
Server Action 指令命中 []

#### ACTIVE guardian_scan_pool

Inspect a V2 pair. Raw amounts use the corresponding token's smallest unit.

输入声明

```ts
  z.strictObject({
    protocolVersion: s.version.default("V1"),
    mode: z.enum(["ARCHIVE", "SNAPSHOT", "LIVE"]).default("ARCHIVE"),
    pair: s.address.optional(),
    chainId: z.int().positive().default(baseChain),
    snapshot: s.snapshot.optional(),
    orderRaw: s.uint.optional(),
    cost: s.cost.optional(),
    yield: s.forecast.optional(),
  }),
```

#### ACTIVE guardian_compile_policy

Compile a structured policy. For a frozen vector supply its exact chainId and vault. Cost and yield are estimates only when assumptions are provided.

输入声明

```ts
  compileSchema,
```

#### ACTIVE guardian_get_strategy_state

Read archived paths, live V1 historical IDs, or supplied V2.1 simulated chain observations. Null chain inputs represent a timeout.

输入声明

```ts
  z.strictObject({
    mode: z.enum(["RUN003_PATH_A", "RUN003_PATH_B", "LIVE", "SIMULATED"]),
    strategyId: z.string().optional(),
    snapshot: s.simulated.optional(),
    fuelPerCycle: z.strictObject({ base: s.uint, lasna: s.uint }).optional(),
    reanchor: z
      .strictObject({
        vault: s.address,
        pausedAt: s.uint,
        reserve0: s.uint,
        reserve1: s.uint,
        floor0: s.uint,
        floor1: s.uint,
        netSell: s.uint,
        maxNetSell: s.uint,
      })
      .optional(),
  }),
```

#### ACTIVE guardian_get_audit_statement

Export a Run 003 statement with exact raw integers and chain-specific evidence.

输入声明

```ts
  z.strictObject({
    path: s.path,
    format: z.enum(["JSON", "CSV", "MORNING_BRIEFING"]).default("JSON"),
  }),
```

#### ACTIVE guardian_prepare_transaction

Encode one unsigned Base Sepolia call. Claims require matching owner and terminal strategy evidence.

输入声明

```ts
  z.strictObject({
    protocolVersion: s.version,
    action: z.enum([
      "depositTo",
      "approve",
      "create",
      "topUpStrategy",
      "pause",
      "resume",
      "cancel",
      "withdrawFunds",
      "claimRawYieldShares",
    ]),
    vault: s.address.optional(),
    side: z.enum(["base", "lasna"]).optional(),
    deployment: z
      .strictObject({ registry: s.address, guardian: s.address })
      .optional(),
    token: s.address.optional(),
    amount: s.uint.optional(),
    strategyId: z.string().optional(),
    owner: s.address.optional(),
    claimSnapshot: s.claim.optional(),
    create: compileSchema.optional(),
  }),
```
### 运维入口与运行约定

以下摘录 CLI 分派、文件名和环境变量。RPC 来自 config/networks.json 各链 rpcEnv。operator 受 RUN004_LIVE_SIGNOFF 和签名账户门禁。

- `scripts/run004-benchmark.mjs` ACTIVE · slowControl, assess, summary, stats, snapshot, refs, getReserves, capture, poll, render, receipts, main。环境 —。CLI ---, --driver。文件 benchmark-raw.json

- `scripts/run004-benchmark.test.mjs` ACTIVE · raw。环境 —。CLI —。文件 —

- `scripts/run004-driver.mjs` GATED · keyLogs, fixture。环境 —。CLI —。文件 —

- `scripts/run004-finalize.mjs` ACTIVE · must, validate, confirm, finalize。环境 —。CLI --apply。文件 evidence/deployments.json, frontend/src/frozen/evidence/deployments.json, evidence/run-004/benchmark-raw.json

- `scripts/run004-finalize.test.mjs` ACTIVE · fixture。环境 —。CLI —。文件 evidence/deployments.json, frontend/src/frozen/evidence/deployments.json

- `scripts/run004-local.mjs` ACTIVE · rehearse, notify, relay。环境 —。CLI —。文件 operator.json, terminal.json, evidence/benchmark-raw.json

- `scripts/run004-operator.mjs` GATED · until, operator, bridge, send, controlled。环境 RUN004_LIVE_SIGNOFF。CLI --value, --from, --account, --rpc-url, --chain, --json。文件 —

- `scripts/run004-preflight.mjs` ACTIVE · debt, inspect, attempt。环境 DEPLOYER_ADDR, OPERATOR_ADDR。CLI —。文件 —

- `scripts/run004-prepare.mjs` GATED · prepare。环境 —。CLI --driver。文件 active.json

- `scripts/run004-rpc.mjs` ACTIVE · client。环境 —。CLI --silent, --show-error, --max-time, --data-binary, --url。文件 ../frontend/package.json, ../config/networks.json

- `scripts/sentinel-ops.mjs` ACTIVE · getReserves, reserves, debt, requireLiveOrigin, verifyAnchor, readPayer, logs, chooseShard, commandRunner, operate, main。环境 OPERATOR_ACCOUNT。CLI --submit, --value, --chain, --rpc-url, --account, --from, --json。文件 ../frontend/package.json, ../config/networks.json

- `scripts/sentinel-ops.test.mjs` ACTIVE · fixture。环境 —。CLI —。文件 ../frontend/package.json, ../config/networks.json, ../contracts/out/CrossChainSentinelReactive.sol/CrossChainSentinelReactive.json

finalized-close.json 和 cost-ledger.json 均未出现于 evidence/run-004；frozen-inputs.mjs.optional 允许两者缺席。实际样本字段如下。
- evidence/run-004/preflight.json · 数组，元素字段 chainId, provider, errors, wallets, latest, finalized, balanceBlock, codeBytes, historicalBlock, historicalDebt, ready
- frontend/src/frozen/evidence/run-004/summary.json · failureUrl, replay, accounting, status, vault, router, primaryGuardian, rounds, branches
- evidence/deployments.json · baseSepolia, reactiveLasna

### 工作台组件与前端签名入口索引

- `frontend/src/components/workstation/BuilderView.tsx` · BuilderView
- `frontend/src/components/workstation/ChainSentryWorkstation.tsx` · ChainSentryWorkstation
- `frontend/src/components/workstation/LiveWorkstation.tsx` · LiveWorkstation, run, action
- `frontend/src/components/workstation/MilestoneTrack.tsx` · MilestoneTrack
- `frontend/src/components/workstation/Run004Evidence.tsx` · Run004Rounds, Run004Evidence, GuardrailRules
- `frontend/src/components/workstation/SlideOverDrawer.tsx` · SlideOverDrawer
- `frontend/src/components/workstation/StrategyCard.tsx` · StrategyCard
- `frontend/src/components/workstation/TopologyStrip.tsx` · TopologyStrip
- `frontend/src/components/workstation/TreasuryView.tsx` · TreasuryView
- `frontend/src/components/workstation/WatchlistAndLedger.tsx` · WatchlistView, StatementsView
- `frontend/src/lib/workstation-live.ts` · token0, token1, getReserves, vault, sentinel, bindSources, registry, dexFor, activationFeeWei, smallThreshold, inspectWalletPool, decodeSources, verifyDeployment, liveOperation, refuel, draftFromPool

## 公开发布卫生

.gitignore 忽略 .env、.env.*、Foundry broadcast/cache/out。发现 .env.example 与 frontend/.env.example。常见带标签 key 赋值扫描未命中自有可搜索文本；未排除无标签密钥、二进制或 Git 历史泄露。scripts/compliance_check.sh 仅扫描 staged 差异。mcp-server/README.md 与 frontend/public/run-003/{drain,sell}.txt、evidence/runs/run-003-full-mvp/{drain,sell}.txt 命中本机路径，提交前处理公开副本并保留原始证据可验证性。README.md 的 forge/npm/node 入口存在于工作树；未验证干净克隆或运行测试。当前 shell 无 node，未完成 frozen-inputs --check。
