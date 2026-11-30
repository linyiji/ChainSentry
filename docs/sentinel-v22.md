# V2.2 跨链观察后端

验收环境为本地 Foundry 和 MCP stdio。Ethereum Sepolia、Unichain Sepolia、Lasna 和 Base Sepolia 的链号来自 config/networks.json。演练中的 L1 池和解锁合约只产生受控事件。公共网络尚无本次部署或回执。

## 授权与生命周期

新部署使用 SentinelVault 和 SentinelSignalRouter。Router 同时承担这套 Vault 的 PoolRiskRegistry 职责。原始 Guardian 保留 Cron 和本地池风险路径，新增 Sentinel 的回调只能进入 applySignal。Base Proxy must supply an authorized Sentinel RVM ID. The initial shard is authorized during construction. The Router owner manages additional shards using setSentinel。只有策略所有者可以在 Base 为当前活跃版本绑定组合哈希，只有 Sentinel 所有者可以在 Lasna 为同一策略版本登记观察源。两端使用相同的 corePolicyHash 和规范化源数组。每次恢复后需要重新绑定新版本，并选取新的源链快照。

物理订阅按 (originChainId, sourceContract, topic0) 共享。阈值和动作属于策略。每策略最多四条观察规则，每个物理订阅最多四个活跃规则。暂停、取消和完成的 Base Control 日志能卸载相应版本，Control 订阅持续存在。强动作派发后保留规则并记录最近的请求哈希，直到匹配版本的 Base Control 确认关闭。Action 1 按观察规则与来源块合并；默认每策略滚动一小时最多实际消耗三次软跳过。Router 所有者可调整全局限额（0–16），每个策略保留独立的消费历史。Base 本地储备与脱锚规则在回调时复核；已恢复的坐标消费一次，发出 LocalRiskCleared，后续新观察仍可触发。跨链失败时，Lasna 所有者可以用 Dispatch 日志中的原始 Signal 调用 retry。Base 使用版本、来源和事件坐标校验并防重。追踪时用 Lasna 交易回执定位 Dispatch，再用 Base SignalCoordinate 与 CrossChainGuardTriggered 关联源交易和日志序号。

| sourceKind | 输入及阈值单位 |
|---|---|
| 0 | V2 Sync。以 reference0/1 为同一源区块的原始储备，两侧相对跌幅均达到 threshold bps 时命中 |
| 1 | V2 Swap。卖出方向固定为 token1 输入。单笔卖量或含当前块在内最近 40 个源链块的净卖量达到 threshold，单位为 token1 最小单位 |
| 2 | V2 Sync。以 reference1/reference0 表示原始单位下的锚定比例。绝对偏离严格超过 threshold bps 时命中；分母归零按风险处理 |
| 3 | ERC-20 Transfer 的 from 为零，或 vesting=true 时的 VestingReleased(address indexed beneficiary,uint256 amount)。阈值为原始数量 |
| 4 | UtilizationUpdated(uint16)。阈值与事件数值均为 bps |

startAfterBlock 是已核验的源链快照高度。每条规则只接收该块之后、比上次接受坐标更新的日志。40 个源块的实际时间随源链变化。Base 风险冷却使用其原有的 10 秒时间戳校验。外链消息丢失期间，本地 Option A 继续检查执行池储备；对于仅发生在外链的风险，保护起点取决于实际回调到达时间。

动作 1 合并为当前版本一个待跳过的有效执行周期；重复票据不能补做该周期。动作 2 进入 PAUSED_RISK。动作 3 同时请求赎回该策略的闲置份额；资产到账以 YieldRedeemed 和热桶余额为凭。底层缺乏可赎回资产时，RedemptionDeferred 或剩余份额可供对账。readSignal(pair) 报告该执行池最近一次应用的观察值和 Base 区块；每条源链坐标保存在事件中。

## MCP 与向量

guardian_compile_policy 在 V2.1 输入上接受 watchedSources。originChainId、threshold、reference0、reference1 和 startAfterBlock 用十进制字符串传入，sourceKind 与 guardAction 使用整数。输入按链号、地址、类别升序排列，同一身份只可登记一次。公开组合哈希跳过 Base 本地规则，对每个外链源的 (chainId,address,kind,threshold,action) 进行 ABI 编码并取 keccak256，再对所得 bytes32[] 的 ABI 编码取 keccak256 得到 sourcesHash。没有启用外链源时返回 corePolicyHash，否则返回 keccak256(abi.encode(corePolicyHash,sourcesHash))。Router 还单独保存完整输入的 commitment，用于验证回调中的基准储备、起始高度和本地规则。MCP 返回可原样提交的规范顺序。三个跨语言样本在 contracts/test/fixtures/sentinel-vectors.json。

## 本地复现

在仓库根目录执行以下命令。

```sh
(cd contracts && forge test --match-path 'test/v22/*' -vv)
(cd contracts && forge test --fuzz-seed 0x4001 && forge build --sizes)
(cd frontend && npm test)
(cd mcp-server && npm test)
```

DeployCrossChainSentinel 的入口顺序为 lasna()、base(sentinel,guardian)、wire(sentinel,guardian,router,vault)。verifyBase 和 verifyLasna 检查代码、网络和双向绑定。RehearsalTest 在本地实际调用这五个入口，随后部署受控 L1 事件源并执行 drain 和 release。SentinelTest 使用源日志、本地 Omni System 与 Proxy 投递回调，并读取 Vault 状态与资产余额。

在已配置执行池和策略的环境，先取得已确认的源链快照，调用 Router.bindSources，再将相同核心哈希和规则交给 Sentinel.attach。检查 refCount 后触发受控冲击。公共网演练需要独立核验来源网络转发支持、首条 Guardian START 的 gas、实际服务费用及各段交易回执。现有主 Guardian 的首次 START 限额测量见 [Lean Run 004](lean-run-004/README.md)。运维充值使用相应链服务提供方的 depositTo(payer)：Lasna 分别给 Sentinel 和主 Guardian 记账，Base 给 Router 记账。清债结果用同一 provider/payer 的区块化 debt 和 reserves 读数确认。

## 工作台

工作台位于 /workstation。交互演练只更新会话账本，归档账本从原 Run 003 收据索引产生。选择链上工作台后，由浏览器钱包提供 RPC 和签名。检查池储备与两种代币余额固定到同一观测块。已登记的 Run 003 Guardian 可以在 Lasna 选择 depositTo；V2.2 签名使用 evidence/deployments.json 内 baseSepolia.sentinelVault、baseSepolia.sentinelSignalRouter 和 reactiveLasna.crossChainSentinelReactive。运行 frontend/scripts/frozen-inputs.mjs 可同步公开清单快照。

策略所有者在 Base 核对合约绑定后，按顺序授权指定金额、创建策略、为创建回执返回的策略 ID 绑定观察源。可填写已知 ID 继续绑定或领取。Base 的 bindSources 回执和 Lasna 管理员的 attach 属于两个独立的确认步骤。公开演练中的模拟资产和策略编号不会进入链上模式。

## Live Run 004 Broadcast & Registry Unlock Checklist

1. Record the commit and obtain operator sign-off on funding and the approved origin source contracts. Build with `forge build --sizes` and test with `forge test --fuzz-seed 0x4001` inside contracts. Confirm SentinelVault 24,534 bytes and StrategyVaultV2 24,419 bytes. Run the three-node local transport rehearsal from the repository root with `node contracts/script/v2/lean-run.mjs --sentinel-ops`. First START estimates at the same historical Lasna block dropped from 1,228,740 to 571,890 total gas. The 675,000 execution-gas probe passed. [Measurement and reproduction](lean-run-004/README.md#start-gas-verification).
2. After broadcast approval, deploy the primary Guardian and Sentinel on Lasna, link the three libraries and deploy the Router and Vault on Base, then run wire and provision for the actual controlled execution pair and yield adapter. Record each transaction. Check verifyBase and verifyLasna. Before every first START or RESUME following physical removal, confirm Cron, Sync, Swap and any utilization filter are installed. Keep the persistent Control filter. If the START arrived before provisioning, provision and replay the matching Control using syncControl. Provision immediately before use because idle physical subscriptions incur fees.
3. Prepare a private operator JSON using the confirmed addresses for router, vault, primaryGuardian and operator. Set baseFrom and lasnaFrom to the respective deployment heights. Map rpcEnv by decimal chain ID to RPC environment variable names. Set allowedSources by origin chain ID to audited source addresses, reserveTargetWei.base and reserveTargetWei.lasna to decimal wei strings, and retryAfterSeconds to the delivery grace period (default 120). The origin endpoint must support historical reads and finalized blocks, or safe blocks when explicitly configured in originFinality. Use one writer per shard. Run the following previews after building contracts and installing frontend dependencies.

   ```sh
   node scripts/sentinel-ops.mjs check-payers "$OPS_CONFIG"
   node scripts/sentinel-ops.mjs sync-attach "$OPS_CONFIG"
   node scripts/sentinel-ops.mjs sync-retry "$OPS_CONFIG"
   ```

4. Check each provider/payer at the reported block, including the primary and every authorized shard on Lasna and the Router on Base. Review each suggested depositTo command against the correct chain, provider, payer and amount before funding. Recheck debt and reserves. For extra capacity deploy, wire, authorize with setSentinel, and fund another shard before binding a fifth rule to a full physical subscription.
5. Create the strategies, bind the canonical sources on Base and archive SourcesBound. Run sync-attach, inspect the verified origin block and selected shard, then use the same command with --submit and OPERATOR_ACCOUNT set to the owner keystore after approval. Repeat binding and attachment for the new version after resume. Trigger the controlled origin shock. Preserve origin transaction/log coordinate, Lasna Dispatch payload and Base SignalCoordinate and CrossChainGuardTriggered receipts. Use sync-retry after the grace period and review its plan before submitting. Verify Base state, amounts and replay suppression. Verify final physical filter counts and all payer debts at named blocks after withdrawal and cleanup.
6. Archive new addresses, receipts, funding, terminal readings and observation blocks under a new Run 004 archive. Sign off on the deployed code and end-to-end receipts before enabling baseSepolia.sentinelVault, baseSepolia.sentinelSignalRouter and reactiveLasna.crossChainSentinelReactive in evidence/deployments.json. Sync the frontend snapshot with `node frontend/scripts/frozen-inputs.mjs`, rebuild, and verify wallet network and displayed destinations before releasing signing access.

Operator: __________  Deployment commit: __________  Evidence directory: __________  Approval time (UTC): __________
