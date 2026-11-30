# Run 004 工作台数据约定

工作台默认读取该次测试网运行的冻结快照。模拟资产页位于 `/workstation?mode=demo`，钱包页位于 `/workstation?mode=live`。

| 页面内容 | 导入来源 | 展示规则 |
|---|---|---|
| 策略状态与热缓冲 | `benchmark-raw.json` 各轮的 `before` 与 `after`，部分完成时取 `partialProof.state` | 保留原始整数。显示时按 mUSDC 的 6 位精度换算。缺少观测时省略对应比较。 |
| 池深变化 | 与本轮策略、来源链、来源合约、来源区块及 Base 回执坐标匹配的 Router 储备告警 | 将 observedValue 的基点数换算为百分比。 |
| 赎回与软跳过 | 净赎回字段、Router 的策略级事件、所有者 nonce、监听引用数 | 按独立事实展示。部分成功仍保留失败回执与整轮验收结果。 |
| 因果链与时间 | 从每轮 hops 或 partialProof.hops 生成浏览器链接 | 来源链 → Lasna → Base。首页报告两端区块时间差；轮询发现时间与仅含完整样本的分位数放在明细中。 |
| 收尾与重放 | finalized-close、cost-ledger、基准报告中的领取合计、分叉诊断报告 | 区分本金、费用、债务与退款。分叉重放显式标记 SIMULATED。 |

在仓库根目录运行 `node frontend/scripts/frozen-inputs.mjs` 生成快照。CI 可运行同一命令加 `--check` 核对快照。签名门禁独立校验完整验收状态与双链部署身份。
