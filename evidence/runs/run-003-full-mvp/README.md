# Run 003 · Track 2 全链路验收

本地验证与测试网验证分别记录。部署使用受控测试 AMM；mUSDC 为 token0（6 位），mWETH 为 token1（18 位）。Run 002 未广播。Run 003 已开始广播，已确认的部署与接线交易见 [部署回执](deployment-receipts.json)，合约地址见 [当前部署清单](../../deployments.json)。策略成交、暂停及恢复的证据单独记录。

本地 Foundry 33 项测试通过（见 [local-tests.txt](local-tests.txt)）。两个独立 Anvil 节点使用模拟 System/Proxy，实际运行部署、接线、只读验证和两个独立 06 场景。drain 前储备为 100000000000 / 50000000000000000000，后为 75000000001 / 37500000000000005591；两次打印的价格均为 2000000000 个 mUSDC 最小单位每 mWETH。

### 已核验的部署结果

01–04 共 13 笔成功回执。05 已确认 Base Sepolia 区块 62642136 的 Proxy.debt(Vault) 为 0、Vault 代理储备为 0.005 ETH；Lasna 区块 9068117 的 System.debt(Guardian) 为 0、Guardian 原生余额为 0.1 lREACT。初始池深为 100,000 mUSDC 和 50 mWETH。见 [双链只读核验](before.txt) 和 [部署回执](deployment-receipts.json)。

### 第一笔成交后出现 Guardian 欠费

策略启动、LP 分配及授权均已有成功回执。首笔成交见 [Base 回执](fill-0.json)，受控池按比例撤池见 [Base 撤池回执](drain-receipt.json)。Lasna 区块 9068324 的 System.debt(Guardian) 为 0.0187036 lREACT，Guardian 自身余额为 0.0057903 lREACT。此时订阅失活，跨链风险确认与暂停观察尚待核验。Reactive MCP 追踪显示，撤池日志进入处理流程时没有活跃订阅匹配，因而没有转发。见 [Reactive 追踪](drain-reactive-trace.json)。之后 Ethereum Sepolia Faucet 成功接收 0.01 SepETH，Lasna 部署钱包余额增加 1 lREACT。见 [Faucet 回执](faucet-sepolia.json)。

Lasna 区块 9069301 确认向 Guardian 充值 0.20 lREACT，清偿 0.0187036 lREACT 欠费，剩余服务储备 0.1812964 lREACT。充值后 Reactive MCP 报告 4/4 项订阅 active。[充值回执](guardian-topup.json) · [确认区块读数](guardian-topup-state.txt)

充值后的第一条执行回调在 Base 触发 LIQUIDITY_DROP_A1，池深护栏将策略从 ACTIVE 切到 PAUSED_RISK。Lasna 在区块 9069402 撤销三项动态订阅，永久 Control 仍有效。暂停观察窗口为 Lasna 9069449–9069504 和 Base 62649280–62649565，覆盖 Lasna 区块 9069500 的真实 Cron100。窗口相关 System 日志、Vault 成交和费用增量均为零。见 [Base 暂停回执](recovery-pause-receipt.json)、[订阅记录](recovery-subscriptions.json) 和 [观察窗口](recovery-pause-window.json)。

### 恢复、成交与结算

恢复后策略版本为 3。Guardian 的基准储备取撤池后的 75,007,492,501 个 mUSDC 最小单位及 37,496,265,360,721,198,152 个 mWETH 最小单位。下一次定投使用 9.99 mUSDC 净输入及 0.01 mUSDC 协议费，买入 0.004978360571847128 mWETH。完成后三项动态订阅在 Lasna 区块 9069602 整组撤销，Control 仍然有效。两笔累计买入并提取 0.009957879610257046 mWETH，已提取协议费 0.02 mUSDC。

| 操作 | Base 区块 | 证据 |
|---|---:|---|
| 第二笔定投 | 62650076 | [回执](fill-1.json) |
| 用户提取 mWETH | 62650232 | [回执](withdraw.json) |
| 协议费提取 | 62650268 | [回执](fees.json) |

逐笔 Cron 原始日志及请求见 [首笔](first-cron-trace.json)、[池深拦截](depth-guard-cron-trace.json) 和 [恢复后成交](resumed-cron-trace.json)。另见 [恢复回执](resume.json)、[最终订阅](completion-subscriptions.json) 和 [结算后双端债务](after.txt)。

本次撤池的暂停已证实由 Base 本地池深护栏触发。独立 sell 的市场日志、Lasna 请求及 Base 确认见下方路径 B。

## 部署

从仓库根目录用 Bash 执行。D3 keystore 签名时由 Foundry 提示输入密码。每条成功交易写入 Foundry 的 broadcast 目录。若中断，先从已确认的回执恢复地址，从未完成步骤继续。01 至 03 只执行一次，04 按目标余额补差。

```bash
set -euo pipefail
set -a
source .env.example
[ ! -f .env ] || source .env
set +a
ACCOUNT=d3-test-recovered-v2
SHOCK_ACCOUNT=d3-shock
export DEPLOYER=0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330
export SHOCK_ACTOR=0xb62E3307b4a020D5C10D329a8050CdFa9E3b6b4c
check_signer() {
  local actual
  actual=$(cast wallet address --account "$1") || return 1
  test "$(cast to-check-sum-address "$actual")" = "$(cast to-check-sum-address "$2")"
}
check_signer "$ACCOUNT" "$DEPLOYER"
check_signer "$SHOCK_ACCOUNT" "$SHOCK_ACTOR"
cd contracts
NET=../config/networks.json
D=../evidence/deployments.json
RUN=../evidence/runs/run-003-full-mvp
B=$(jq -r .baseSepolia.chainId "$NET")
L=$(jq -r .reactiveLasna.chainId "$NET")
send_script() {
  forge script "script/$1.s.sol" --rpc-url "$2" --sender "$DEPLOYER" --account "$ACCOUNT" --broadcast --slow
}
record() {
  jq --arg a "$2" "$1 = \$a" "$D" > "$D.tmp" && mv "$D.tmp" "$D"
}
created() {
  jq -er --arg name "$3" '[.transactions[]|select(.transactionType=="CREATE" and .contractName==$name)] | if length==1 then .[0].contractAddress else error("expected one contract") end' "broadcast/$1.s.sol/$2/run-latest.json"
}
test "$(cast to-check-sum-address "$DEPLOYER")" != "$(cast to-check-sum-address "$SHOCK_ACTOR")"
send_script 01_DeployTestAMM base_sepolia
PAIR=$(created 01_DeployTestAMM "$B" TestAMMPair)
USD=$(cast call "$PAIR" 'token0()(address)' --rpc-url "$BASE_SEPOLIA_RPC_URL")
WETH=$(cast call "$PAIR" 'token1()(address)' --rpc-url "$BASE_SEPOLIA_RPC_URL")
record .baseSepolia.testPair "$PAIR"
record .baseSepolia.mockUSDC "$USD"
record .baseSepolia.mockWETH "$WETH"
send_script 02_DeployReactive lasna
G=$(created 02_DeployReactive "$L" StrategyGuardianReactive)
record .reactiveLasna.strategyGuardian "$G"
send_script 03_DeployVault base_sepolia
V=$(created 03_DeployVault "$B" StrategyVault)
record .baseSepolia.strategyVault "$V"
send_script 04_WireAndFund base_sepolia
send_script 04_WireAndFund lasna
forge script script/05_VerifyDeployment.s.sol | tee "$RUN/before.txt"
cp "$D" "$RUN/deployments.json"
git rev-parse HEAD > "$RUN/deploy-commit.txt"
```


## 主剧情

沿用上段 Bash 会话。部署者持有初始 LP，先将全池份额的四分之一分配给独立演示账户，并确保该账户有 Base Sepolia 测试 ETH 支付 gas。首次运行保存 deployer、actor、池地址、总份额、区块和转账回执。若中断，按回执继续。

```bash
base_call() { cast call "$@" --rpc-url "$BASE_SEPOLIA_RPC_URL"; }
base_send() { cast send "$@" --rpc-url "$BASE_SEPOLIA_RPC_URL" --account "$ACCOUNT" --json; }
lasna_call() { cast call "$@" --rpc-url "$LASNA_RPC_URL"; }
supply=$(base_call "$PAIR" 'totalSupply()(uint256)' | awk '{print $1}')
quarter=$(python3 -c 'import sys; print(int(sys.argv[1])//4)' "$supply")
base_send "$PAIR" 'transfer(address,uint256)' "$SHOCK_ACTOR" "$quarter" > "$RUN/fund-lp.json"
base_send "$USD" 'approve(address,uint256)' "$V" 20000000 > "$RUN/approve.json"
BASE_START=$(cast block-number --rpc-url "$BASE_SEPOLIA_RPC_URL")
LASNA_START=$(cast block-number --rpc-url "$LASNA_RPC_URL")
CREATE='createAndActivateStrategy((uint112,uint128,uint32,uint32,uint112,uint112,uint16,uint16,uint32,uint16,uint112,uint112,bool,uint32))'
CONTROL='StrategyControl(bytes32,uint8,uint256,uint256,address,uint112,uint112,uint256,(uint112,uint128,uint32,uint32,uint112,uint112,uint16,uint16,uint32,uint16,uint112,uint112,bool,uint32),bytes32)'
base_send "$V" "$CREATE" '(10000000,20000000,2,120,50000000000,25000000000000000000,2000,100,3600,2,1000000000000000000,1000000000,false,20)' > "$RUN/start.json"
ID=$(jq -er --arg t "$(cast keccak "$CONTROL")" '.logs[]|select(.topics[0]==$t)|.topics[1]' "$RUN/start.json")
fills() {
  cast logs --json --query-size 190 --rpc-url "$BASE_SEPOLIA_RPC_URL" --address "$V" --from-block "$BASE_START" --to-block latest \
    "$(cast keccak 'StrategyExecuted(bytes32,uint256,uint256,uint256,uint256)')" "$ID"
}
fills
```

收到第一笔成功成交后执行下段。先核对第一笔的 9,990,000 净输入和 10,000 协议费，以及策略仍为 ACTIVE。两次成交之间至少相隔 120 秒；若第二笔已完成，单独建立新策略重做演示。确认三项动态订阅已被 System 撤销、Base 已出现 PAUSE_RISK，记录 Lasna 请求与 Base 回执及 riskRequestId。如果投递失败，先核对资金和债务，再由 Guardian owner 按原 ID 调用 retryRisk。

```bash
fills > "$RUN/first-fill.json"
jq -e 'length==1' "$RUN/first-fill.json"
export SHOCK_MODE=drain
forge script script/06_SimulateShock.s.sol --rpc-url base_sepolia --account "$SHOCK_ACCOUNT" --sender "$SHOCK_ACTOR" --broadcast | tee "$RUN/drain.txt"
lasna_call "$G" 'pendingRiskPause()(bool)'
lasna_call "$G" 'riskRequestId()(bytes32)'
lasna_call "$G" 'isCronSubscribed()(bool)'
lasna_call "$G" 'lastAppliedControlSeq()(uint256)'
```

**暂停观察窗口**：Lasna 从第三项退订确认后开始观察，记录首个后续真实 Cron100 的 emitter、topic、区块及交易；记录同一窗口的 Base 区块范围。查询 System 的订阅和回调请求日志，按 G、V 过滤。证明三项动态订阅消失、Control 存续、新执行请求 0、成交 0、协议费增量 0。把窗口之前发出而在窗口内到达的回调单列。两次只读状态查询不足以证明此项。确认完成后恢复。

```bash
base_send "$V" 'resumeStrategy(bytes32)' "$ID" > "$RUN/resume.json"
lasna_call "$G" 'activeConfigVersion()(uint256)'
lasna_call "$G" 'baselineReserve0()(uint112)'
lasna_call "$G" 'baselineReserve1()(uint112)'
fills
```

第二笔成功后，核对 COMPLETE、System 三项精确退订及永久 Control，保存两笔回执并领款。独立运行时用户累计净输入 19.98 mUSDC、费用 0.02 mUSDC、本金余量 0。若有其他策略，使用前后差额核对费用。

```bash
fills > "$RUN/fills.json"
jq -e 'length==2' "$RUN/fills.json"
for i in 0 1; do
  cast receipt "$(jq -r ".[$i].transactionHash" "$RUN/fills.json")" --rpc-url "$BASE_SEPOLIA_RPC_URL" --json > "$RUN/fill-$i.json"
done
test "$(lasna_call "$G" 'isCronSubscribed()(bool)')" = false
base_call "$V" 'accruedProtocolFees(address)(uint256)' "$USD"
base_send "$V" 'withdrawFunds(bytes32)' "$ID" > "$RUN/withdraw.json"
base_send "$V" 'withdrawProtocolFees(address,address)' "$USD" "$DEPLOYER" > "$RUN/fees.json"
forge script script/05_VerifyDeployment.s.sol | tee "$RUN/after.txt"
```

## 独立 sell 样本与课程证据复用

用相同部署新建策略，使用当时储备锚定基准。独立 actor 持有 1 mWETH；在绝对底线之上运行 SHOCK_MODE=sell。核对受控 Pool 的真实 Swap 及 Sync、Lasna 的 WHALE_SELL_B1 和 Base 暂停；观察、取消并提取该策略资产。以第一笔正常定投作为低于巨鲸买入门槛的对照。若课程 A 要求连续两次 Cron 成交，另建一条无冲击策略收集两笔成交、COMPLETE、退订和提现。

以下命令在主剧情完成提现后执行。独立策略使用新 strategyId；mUSDC 和 mWETH 的 mint 仅适用于本次受控测试代币。

```bash
base_send "$USD" 'mint(address,uint256)' "$DEPLOYER" 20000000 > "$RUN/sell-demo-usd.json"
base_send "$WETH" 'mint(address,uint256)' "$SHOCK_ACTOR" 1000000000000000000 > "$RUN/sell-demo-weth.json"
base_send "$USD" 'approve(address,uint256)' "$V" 20000000 > "$RUN/sell-approve.json"
base_send "$V" "$CREATE" '(10000000,20000000,2,120,50000000000,25000000000000000000,2000,100,3600,2,1000000000000000000,1000000000,false,20)' > "$RUN/sell-start.json"
SELL_ID=$(jq -er --arg t "$(cast keccak "$CONTROL")" '.logs[]|select(.topics[0]==$t)|.topics[1]' "$RUN/sell-start.json")
# 等待 Lasna 应用本策略 START 并核对 Pair 订阅，再交易。
test "$(lasna_call "$G" 'activeStrategyId()(bytes32)')" = "$SELL_ID"
test "$(lasna_call "$G" 'isCronSubscribed()(bool)')" = true
export SHOCK_MODE=sell
forge script script/06_SimulateShock.s.sol --rpc-url base_sepolia --account "$SHOCK_ACCOUNT" --sender "$SHOCK_ACTOR" --broadcast | tee "$RUN/sell.txt"
```

收到 WHALE_SELL_B1 确认后清理独立策略：

```bash
base_send "$V" 'cancelStrategy(bytes32)' "$SELL_ID" > "$RUN/sell-cancel.json"
base_send "$V" 'withdrawFunds(bytes32)' "$SELL_ID" > "$RUN/sell-withdraw.json"
forge script script/05_VerifyDeployment.s.sol | tee "$RUN/final-debt.txt"
```

## 运行索引

主策略 ID = `0x373acb4a7607dbfbbc4aa65758ec8a47777cf42b9f264d6c5894eacf3a4a7787`。独立 SELL_ID = `0x1650534a71c354c3d95aad3f545f783c7cda53153ffc16e6f14ba9c339d823ae`。

| 证明结论 | 策略 ID | 所属链 | 交易哈希或观察区块 | 核心事件与关键字段 | 原始证据文件 |
|---|---|---|---|---|---|
| A 部署与接线 | ID | Base / Lasna | 62642136 / 9068117 | 01–04 共 13 笔成功；Proxy.debt(Vault) 与 System.debt(Guardian) 均为 0 | [deployment-receipts.json](deployment-receipts.json) · [before.txt](before.txt) |
| A 首笔成交 | ID | Base / Lasna | [0x14d69db617cc0193da9aa19a1061aaa5b2f9a4413928a62f3246257bfa29d8db](https://sepolia.basescan.org/tx/0x14d69db617cc0193da9aa19a1061aaa5b2f9a4413928a62f3246257bfa29d8db) | StrategyExecuted，net 9,990,000，fee 10,000，output 0.004979519038409918 mWETH | [first-cron-trace.json](first-cron-trace.json) · [fill-0.json](fill-0.json) |
| A 独立账户撤池 | ID | Base | [0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425](https://sepolia.basescan.org/tx/0x0ee9f5dc8240880e43913bc28f1edb4385bf206285a7f0adb8bcbbc2f32e9425) | 全池 LP 的四分之一（向下取整），Sync 到达时订阅欠费失活，未转发 | [drain.txt](drain.txt) · [drain-receipt.json](drain-receipt.json) · [drain-reactive-trace.json](drain-reactive-trace.json) |
| A 补充服务储备 | ID | Ethereum Sepolia / Lasna | [0xdaa100f4f9cdb94ea8d4bbfd91d66b7cd0bff20ea044825ca665312804b8faf8](https://lasna.reactscan.net/tx/0xdaa100f4f9cdb94ea8d4bbfd91d66b7cd0bff20ea044825ca665312804b8faf8) | Faucet 支付 0.01 SepETH；充值 0.20 lREACT，清偿 0.0187036，剩余储备 0.1812964。运行记录 4/4 订阅恢复 | [faucet-sepolia.json](faucet-sepolia.json) · [guardian-funding-check.txt](guardian-funding-check.txt) · [guardian-topup.json](guardian-topup.json) · [guardian-topup-state.txt](guardian-topup-state.txt) |
| A 本地池深拦截 | ID | Base / Lasna | [0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc](https://sepolia.basescan.org/tx/0x8af2862a9549fa553f6dbfc2937c7cb35b7aac4c48962775b360027aceb4d6bc) / 9069402 | Cron → Vault 本地 LIQUIDITY_DROP_A1，PAUSED_RISK，本次扣款与新增费均为 0，三项退订 | [depth-guard-cron-trace.json](depth-guard-cron-trace.json) · [recovery-pause-receipt.json](recovery-pause-receipt.json) · [recovery-unsubscribe-receipt.json](recovery-unsubscribe-receipt.json) |
| A 暂停窗口 | ID | Lasna / Base | 9069449–9069504 / 62649280–62649565 | 经过 9069500 Cron100；新请求、成交、费用增量均为 0；永久 Control 保留 | [recovery-pause-window.json](recovery-pause-window.json) · [recovery-subscriptions.json](recovery-subscriptions.json) |
| A 人工恢复 | ID | Base | [0x6762754ff92903dc3279f9ebdf1329744550b9f67d7e6eb886bd2549dfd32275](https://sepolia.basescan.org/tx/0x6762754ff92903dc3279f9ebdf1329744550b9f67d7e6eb886bd2549dfd32275) | 版本 3，基准重锚至 75007492501 / 37496265360721198152 最小单位 | [resume.json](resume.json) |
| A 完成 | ID | Base / Lasna | [0x06fd6f9722283b9152cfd010d915354f432fcfcb75916c30268d7a86badd0478](https://sepolia.basescan.org/tx/0x06fd6f9722283b9152cfd010d915354f432fcfcb75916c30268d7a86badd0478) / 9069602 | 第二笔买入 0.004978360571847128 mWETH，COMPLETED，三项退订 | [fill-1.json](fill-1.json) · [resumed-cron-trace.json](resumed-cron-trace.json) · [completion-subscriptions.json](completion-subscriptions.json) |
| A 提取与结算 | ID | Base / Lasna | [0x148e63cad8fbd5c7a9033cd97b944d899272d413b8521819e0fbc4f263f8aa87](https://sepolia.basescan.org/tx/0x148e63cad8fbd5c7a9033cd97b944d899272d413b8521819e0fbc4f263f8aa87) / 62650274 / 9069642 | 用户领取 0.009957879610257046 mWETH；feeAdmin 领取 0.02 mUSDC；此时双端债务 0 | [withdraw.json](withdraw.json) · [fees.json](fees.json) · [after.txt](after.txt) |
| B 充值与启动 | SELL_ID | Lasna / Base | [0xf00d30a1769942eb27a93e1661cb5f45bd220eee8bbdff28c5e6e51ba1f2ada3](https://lasna.reactscan.net/tx/0xf00d30a1769942eb27a93e1661cb5f45bd220eee8bbdff28c5e6e51ba1f2ada3) / [0x89455709cc96f39f6b784b1701d39f04901eee7f8bdd67eec9347e24629a49fe](https://sepolia.basescan.org/tx/0x89455709cc96f39f6b784b1701d39f04901eee7f8bdd67eec9347e24629a49fe) | 充值 0.15 lREACT；独立 ID 的 START 后 9069905 三项 Subscribe | [sell-topup.json](sell-topup.json) · [sell-start.json](sell-start.json) · [sell-system-logs.json](sell-system-logs.json) |
| B 冲击前成交 | SELL_ID | Base | 0xcf81974e4c72a5fa94090cc00db5f25f828cb51bb1f8b7ac13653750d12d9595 | 策略曾成功成交一笔，用户取消后另领回 mWETH | [sell-fill.json](sell-fill.json) |
| B 卖出 | SELL_ID | Base | [0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923](https://sepolia.basescan.org/tx/0x7daa0724044d4fdf548c8d53287b6cb9fce004467bfce272f1590e1167391923) | 独立 actor 卖出 1 mWETH，受控 Pair 发出 Swap | [sell.txt](sell.txt) · [sell-swap-receipt.json](sell-swap-receipt.json) |
| B 跨链熔断 | SELL_ID | Lasna / Base | [0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf](https://lasna.reactscan.net/tx/0x327bd6765341f28e1f48b3cd01a5134faad9a2ed74a5f2b840a65b15c87a92cf) / [0x267ed6b9a7ef3e1cdbab0573edc1eb8aed803781fae8cac28fcd01105df4fa24](https://sepolia.basescan.org/tx/0x267ed6b9a7ef3e1cdbab0573edc1eb8aed803781fae8cac28fcd01105df4fa24) | 9070121 同笔撤销三项监听并请求 onRiskAlert；载荷含源 Swap 哈希；Base 的 RiskAlert、StrategyPaused、StrategyControl 确认 WHALE_SELL_B1；观测与阈值均为 1 mWETH | [sell-system-logs.json](sell-system-logs.json) · [sell-risk-receipt.json](sell-risk-receipt.json) |
| B 取消与领取 | SELL_ID | Base | [0x34290761b395a446966b981d77500767241c603414377e45d288cfda64aa4707](https://sepolia.basescan.org/tx/0x34290761b395a446966b981d77500767241c603414377e45d288cfda64aa4707) / [0x1ad1383bf5732c1d09a6f4b9c1cee73ada88ac03e35c7409f68273893dc67499](https://sepolia.basescan.org/tx/0x1ad1383bf5732c1d09a6f4b9c1cee73ada88ac03e35c7409f68273893dc67499) | FundsWithdrawn，本金 10 mUSDC，产出 0.004977036810308566 mWETH | [sell-cancel.json](sell-cancel.json) · [sell-withdraw.json](sell-withdraw.json) |
| B 结算后债务 | SELL_ID | Base / Lasna | 62654057 / 9070353 | Proxy.debt(Vault) = 0；System.debt(Guardian) = 0.0098909 lREACT | [final-debt.txt](final-debt.txt) · [lasna-credit-history.json](lasna-credit-history.json) |

充值金额、余额变动与实际服务扣费分别核算。Lasna 9068204–9068205 激活区块内 Guardian 自身余额减少 0.0718768 lREACT，储备与欠款均维持 0。详见[费用核算](../../../docs/fee-model.md)。
