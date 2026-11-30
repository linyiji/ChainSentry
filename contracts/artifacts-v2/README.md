# Phase 4.1 本地接口交付

本目录由 V2 编译产物导出。manifest.json 登记运行时代码字节数、链接库、事件 topic0、函数 selector、枚举和 ABI 路径。policy-vectors.json 的四组输入由 viem 编码，并由 Foundry 调用 Solidity 的 computePolicyHash 逐个核对。向量中的地址仅供测试。部署信息属于后续 Run 004。

## 复验

从 contracts 目录执行以下本地命令。导出器使用 frontend 安装的 viem。

```sh
forge test --root . --fuzz-seed 0x4001
forge build --root . --sizes --skip test --skip script
forge lint --root . src/v2 --severity high
node artifacts-v2/export.mjs
```

## 给 L4 的读取约定

- Base 读取 getVaultHealthSnapshot(id)。hotBufferInRaw 是 Vault 中归属该策略的输入币；claimableInRaw 和 claimableOutRaw 是当前可直接提取的两币金额。idlePrincipalCostRaw 是剩余份额对应的历史投入。estimatedIdleAssetsRaw 是按份额预估的赎回毛额，须连同 estimateKnown 解读。三者不能相加当作可提现余额。
- Base 返回的 callbackTank 使用 Registry 作为付款人。Lasna getPoolMonitorSnapshot(pair,id) 返回 Guardian 作为付款人的 System 账务、自有原生币余额、控制序号与三项 DEX 过滤器。储备与债务只有在 known 为真时才是有效读数。utilization 监听由适配器共享；getSubscriptionFilter(adapter,3) 可核对其六元组。
- 市场日志按源链区块和日志序号排序。连续 40 个源块（含当前块）累计买卖。按 200 ms 出块估算约 8 秒；锁定的 LogRecord 缺少源块时间戳。PoolRiskApplied.appliedAt 和 lastAppliedAt(pair) 记录 Base 首次应用该观察的 Unix 秒数，重复消息保留首次记录，Registry 保存最近 16 个市场观察。超出历史覆盖、或拆单窗口跨越用户激活边界而无法准确归属时，成交路径返回 COVERAGE_GAP。Lasna 完全未收到的市场事件无法由 Registry 的连续序号证明；本地 Option A 在处理有效执行请求时复核当前池深。
- 风险暂停将 Base 时间写入 pausedAt，经过 cooldownSeconds（10 秒）后 owner 可恢复。minInterval、maxReferenceAge 和回调 deadline 按秒校验。监控以事件和 Cron 次数配额到期，当前版本没有独立的 leaseEnd。
- 32 个槽位每槽最多 4 条活跃策略，每次 Cron 对命中槽发一个回调。空槽不发回调。消息派发、Base 应用、实际成交分别使用 Dispatch、CronTicketApplied 和 DcaExecuted 核验。延迟或重复的批次允许按原载荷重试。重试中已应用的 ticket 保持幂等。
- 收到白名单适配器首次利用率 ≥ 9000 bps 的信号后，Guardian 改监听 Base 的分页回执，Registry 冻结后续滚入。每页最多处理两个持仓，下一页由真实的 YieldRecallPage 回执驱动。一轮结束后卸载分页监听。yieldRecalled 表示撤回已启动，剩余份额仍应以 idleShares 和 getRecallProgress 查询。流动性恢复后可继续赎回；取消策略的 owner 可领取可用资产，或直接领取剩余份额。
- 毛成交额按 10 bps 计费，再从成交费中分配渠道份额。生息绩效费仅从本次已实现的正收益中提取；部分赎回的本金成本向上取整，末次赎回结清剩余成本。直接领取份额不会产生已实现赎回收益。激活费为独立原生币支付，归入 Registry 运行资金。
