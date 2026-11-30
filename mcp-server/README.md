# Guardian MCP Server

Guardian 通过 stdio 提供池深体检、规则编译、双链观察、Run 003 对账和无签名 calldata。服务直接加载前端共享内核，构建时打包冻结的 ABI、指纹向量和归档证据。启动后可从任意工作目录调用。

## 安装与验证

需要 Node.js 22 或以上及 npm。在仓库根目录执行：

```sh
npm ci --prefix frontend
npm ci --prefix mcp-server
npm run build --prefix mcp-server
npm test --prefix mcp-server
npm test --prefix frontend
npm run build --prefix frontend
```

协议测试使用 SDK Client 启动独立的编译产物，通过 stdio 发现和调用接口。手动启动可用 `npm start --prefix mcp-server`。服务运行时需要保留 `mcp-server/node_modules`。

## Claude Desktop 与 Cursor

将以下条目合并到 Claude Desktop 的 `~/Library/Application Support/Claude/claude_desktop_config.json`，或 Cursor 的项目级 `.cursor/mcp.json`。两个客户端均可使用本机配置：

```json
{
  "mcpServers": {
    "guardian": {
      "command": "node",
      "args": ["/absolute/path/to/ChainSentry/mcp-server/dist/index.js"]
    }
  }
}
```

将示例入口替换为本机仓库的绝对路径。若桌面客户端的 PATH 中没有 Node，用 `node -p process.execPath` 的输出替换 `command`。重启客户端后可用 `guardian_scan_pool` 携带空对象读取 Run 003 起始池储备。

## 工具与输入

| 工具 | 使用方式 |
|---|---|
| `guardian_scan_pool` | 默认 `ARCHIVE`。用 `SNAPSHOT` 提供 pair、两侧原始储备、token1 小数位和坐标，或用 `LIVE` 提供 pair 和 chainId。支持 Ethereum、Base 主网和 Base Sepolia 的恒定乘积 V2 池。orderRaw 使用 token0 最小单位，两种卖压阈值使用 token1 最小单位，模型采用 0.30% 费率。 |
| `guardian_compile_policy` | V1 接收工作台 14 字段 form 和实际部署的 maxCronTriggers，返回建仓 calldata 的链下指纹。V2.1 接收原始 policy、depositRaw、vault 和 chainId，按冻结 Solidity 域计算哈希。冻结 optIn 向量使用 chainId 31337、vault `0x00000000000000000000000000000000000004d2`。可选 watchedSources 返回规范顺序与 crossChainBundleHash，Base 本地观察项不进入这个公开哈希；完整绑定仍校验起始区块和储备基准。可选 cost、yield 提供摩擦与收益估算假设，缺失时结果为 null。 |
| `guardian_get_strategy_state` | mode 取 RUN003_PATH_A、RUN003_PATH_B、LIVE 或 SIMULATED。LIVE 按 bytes32 strategyId 读取已部署 V1 Vault 的历史策略和当前 Guardian。SIMULATED 接收 V2.1 的 base、lasna 观察，单端缺失传 null。保留每条链自己的区块、油箱、债务、可领取额与估算额。 |
| `guardian_get_audit_statement` | 提供 path 和可选 format，支持 JSON、CSV、MORNING_BRIEFING。window 按 chainId 分开。路径 A 的 proven 和 inferred 单列，路径 B 的 incident 返回三跳、保护额和延迟。 |
| `guardian_prepare_transaction` | 指定 protocolVersion、vault、action。approve 另传 token 和 amount，create 传同域编译输入 create，管理操作传 strategyId，V2.1 topUpStrategy 另传 amount。withdrawFunds 和 claimRawYieldShares 需 owner 与匹配的终态余额证据。V1 ID 为 bytes32，V2.1 ID 为十进制字符串。 |

只读 RPC 可通过客户端配置的 env 覆盖：`BASE_SEPOLIA_RPC_URL`、`LASNA_RPC_URL`、`BASE_MAINNET_RPC_URL`、`ETHEREUM_MAINNET_RPC_URL`。归档、编译、模拟及使用快照的编码可离线运行。实时策略查询读取两个链头，坐标独立。路径 B 终态仅记录 Lasna 储备和债务，原生余额返回 null。模拟输入仅说明指定假设下的状态。

领取快照字段为 strategyId、vault、owner、status、remainingTokenIn、claimableTokenOut，领取原始份额另提供 idleShares。已部署的 V1 Vault 省略快照时会按传入 ID 从 Base 读取。V2.1 使用调用方提供的模拟快照。原始数量和输出 wei 使用十进制字符串。交易工具将 dataSource、protocolVersion、observedAt、observations 放在 MCP 结果的 `_meta`，`structuredContent` 只包含无签名交易字段。其他工具在 `structuredContent` 中返回溯源信息。

## 证据与提示词

- `guardian://proofs/run003/path-a` 提供撤池追踪、恢复回执和本地拦截对账。
- `guardian://proofs/run003/path-b` 提供卖压触发到跨链暂停的证据链。
- `guardian://contracts/v2.1/manifest` 提供冻结清单、指纹域及四个测试向量的哈希。
- `guardian://specs/safety-boundaries` 说明纯托管、风险暂停及原始份额领取边界。
- `morning_safety_briefing` 接收 path，要求客户端基于该路径的审计结果生成三句话简报。
- `pre_trade_risk_check` 引导客户端依次体检、编译、准备交易。服务无需签名账户。

## Batch C 输入

- V2.1 编译支持 direction 为 ACCUMULATE 或 DISTRIBUTE。自定义池随附 route（pair、token0、token1、riskAsset，以及可选的 yieldAsset）。token0 必须是输入币。离场模式下仅当生息资产匹配输入币才保留生息设置。自报路由属于模拟输入。
- 状态工具的 fuelPerCycle 接收 base 和 lasna 两侧的每周期原生币最小单位估算。各链单列可用周期，小于三期标为 LOW_RUNWAY。缺测返回 UNKNOWN，观察到未结清债务返回 DEBT_STARVED。
- SIMULATED 模式可传 reanchor（vault、pausedAt、reserve0、reserve1、floor0、floor1、netSell、maxNetSell）。当前时间取 Base 快照坐标的 timestamp。满足风险暂停、10 秒冷却和企稳条件才生成单参数 resumeStrategy 的 owner 提案。
- 交易工具选择 action 为 depositTo，side 为 base 或 lasna，amount 为原生币最小单位字符串。V1 使用已归档付款人，V2.1 需提供 deployment.registry 和 deployment.guardian。Base 充值到 Callback Proxy，Lasna 充值到 System Contract。交易后应重读同一付款人的 debt 和 reserves。[官方运行资金说明](https://dev.reactive.network/economy)
