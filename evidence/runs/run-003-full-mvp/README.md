# Run 003 · Track 2 全链路验收

本地验证与测试网验证分别记录。部署使用受控测试 AMM；mUSDC 为 token0（6 位），mWETH 为 token1（18 位）。Run 002 未广播。当前实盘证据待采集。

本地 Foundry 33 项测试通过（见 [local-tests.txt](local-tests.txt)）。两个独立 Anvil 节点使用模拟 System/Proxy，实际运行部署、接线、只读验证和两个独立 06 场景。drain 前储备为 100000000000 / 50000000000000000000，后为 75000000001 / 37500000000000005591；两次打印的价格均为 2000000000 个 mUSDC 最小单位每 mWETH。

## 部署

从仓库根目录用 Bash 执行。D3 keystore 签名时由 Foundry 提示输入密码。每条成功交易写入 Foundry 的 broadcast 目录。若中断，先从已确认的回执恢复地址，从未完成步骤继续。01 至 03 只执行一次，04 按目标余额补差。

```bash
set -euo pipefail
set -a
source .env.example
[ ! -f .env ] || source .env
set +a
ACCOUNT=d3-test-v2
: "${SHOCK_ACCOUNT:?set the separate Foundry shock account}"
export SHOCK_ACTOR=$(cast wallet address --account "$SHOCK_ACCOUNT")
export DEPLOYER=$(cast wallet address --account "$ACCOUNT")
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

| 要求 | 回执或区块观察 | 实盘结果 |
|---|---|---|
| 部署与接线 | 两链 Chain ID、commit、合约与 signer 地址、初始资金、永久 Control 六元组 | 待填 |
| 课程 A 两次真实 DCA | 两个 origin Cron、Lasna 请求、Base 成交；逐笔 strategyId/version/cycleId、9.99/0.01 mUSDC、mWETH 到账 | 待填 |
| 课程 B 市场风险 | 独立 drain/sell 的 Base 源事件坐标、两侧储备、LP 总量及 actor 份额、Lasna 转发、Base 确认、riskRequestId | 待填 |
| Track 2 暂停期与恢复 | 暂停观察两链区间、真实后续 Cron、三项退订和 Control 存续、请求/成交/费用增量、恢复前后基准及计数 | 待填 |
| 终结及结算 | COMPLETE、退订、剩余本金与 mWETH 提取、feeAdmin 提费、钱包与合约资产前后余额 | 待填 |
| 服务费用及债务 | 两链原生币消耗、每笔 gas 与时间戳、端到端延迟、Proxy.debt(Vault) 和 System.debt(Guardian) 的地址/区块/值 | 待填 |
| 本地池深护栏与确认后迟到回调 | 分别引用 FullGuardianLifecycleTest 的两个独立用例；真实运行若有相同顺序再附回执 | 本地模拟 |
| 课程接受证据复用 | 课程 A/B 各自正式要求及认可情况 | 待确认 |
