# Run 002 · Cron100 定投（课程 A）

**本地测试通过。测试网验证待广播。** 使用自部署的受控 Uniswap V2 兼容测试池，token0 为 6 位 mUSDC，token1 为 18 位 mWETH。初始池深为 100,000 mUSDC 和 50 mWETH。

## 部署

从仓库根目录用 Bash 执行。D3 keystore 签名时由 Foundry 提示输入密码。每条成功交易写入 Foundry 的 broadcast 目录。若中断，先从已确认的回执恢复地址，从未完成步骤继续。01 至 03 只执行一次，04 按目标余额补差。

```bash
set -euo pipefail
set -a
source .env.example
[ ! -f .env ] || source .env
set +a
ACCOUNT=d3-test-v2
export DEPLOYER=$(cast wallet address --account "$ACCOUNT")
cd contracts
NET=../config/networks.json
D=../evidence/deployments.json
RUN=../evidence/runs/run-002-dca-cron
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

## 两笔成交与领款

投入 25 mUSDC，执行上限为 2 笔，每笔毛额 10 mUSDC。滑点容忍度为 100 bps，参考价最长有效期为 3600 秒，双边撤池阈值为 2500 bps。Guardian 每次激活最多派发 5 次 Cron 买单。两个 Cron 自行触发，链上成功次数达到 2 后才领款。

```bash
base_send() { cast send "$@" --rpc-url "$BASE_SEPOLIA_RPC_URL" --account "$ACCOUNT" --json; }
base_call() { cast call "$@" --rpc-url "$BASE_SEPOLIA_RPC_URL"; }
lasna_call() { cast call "$@" --rpc-url "$LASNA_RPC_URL"; }
CREATE='createAndActivateStrategy((uint112,uint128,uint32,uint32,uint112,uint112,uint16,uint16,uint32,uint16))'
BASE_START=$(cast block-number --rpc-url "$BASE_SEPOLIA_RPC_URL")
LASNA_START=$(cast block-number --rpc-url "$LASNA_RPC_URL")
base_send "$USD" 'approve(address,uint256)' "$V" 25000000 > "$RUN/approve.json"
base_send "$V" "$CREATE" '(10000000,25000000,2,1,1,1,2500,100,3600,2)' > "$RUN/start.json"
ID=$(jq -er --arg t "$(cast keccak 'StrategyControl(bytes32,uint8,uint256,uint256,address,uint112,uint112,uint256)')" '.logs[]|select(.topics[0]==$t)|.topics[1]' "$RUN/start.json")
```

在同一 shell 检查状态。保存两笔 StrategyExecuted 所在交易的完整回执，核对 Pair 的 Swap、Vault 的成功事件、第二笔的 COMPLETE。对照 Lasna 两次 CallbackRequest 的 payload 中的策略、版本、cycleId 和源日志坐标。按对应 Guardian 地址核对 System 的订阅移除日志及永久 Control 过滤器。Base 公共 RPC 单次日志查询区间上限为 200 个区块。

```bash
cast logs --json --query-size 190 --rpc-url "$BASE_SEPOLIA_RPC_URL" --address "$V" --from-block "$BASE_START" --to-block latest \
  "$(cast keccak 'StrategyExecuted(bytes32,uint256,uint256,uint256,uint256)')" "$ID" > "$RUN/fills.json"
jq -e 'length==2' "$RUN/fills.json"
for i in 0 1; do
  cast receipt "$(jq -r ".[$i].transactionHash" "$RUN/fills.json")" --rpc-url "$BASE_SEPOLIA_RPC_URL" --json > "$RUN/fill-$i.json"
done
cast logs --json --query-size 190 --rpc-url "$LASNA_RPC_URL" --address "$(jq -r .reactiveLasna.systemContract "$NET")" --from-block "$LASNA_START" --to-block latest > "$RUN/system-logs.json"
lasna_call "$G" 'controlSubSpec()(uint256,address,uint256,uint256,uint256,uint256)'
test "$(lasna_call "$G" 'isCronSubscribed()(bool)')" = false
base_call "$V" 'accruedProtocolFees(address)(uint256)' "$USD"
base_send "$V" 'withdrawFunds(bytes32)' "$ID" > "$RUN/withdraw.json"
forge script script/05_VerifyDeployment.s.sol | tee "$RUN/after.txt"
```

## 拦截样本

为独立策略验证参考价过期拦截。先确认新策略的参考价在下一次 Cron 前已超过有效期，核对 PAUSED_ERROR 原因 REFERENCE_EXPIRED、executionAttempts 为 0、剩余本金与协议费账本均无变化。取消只终结策略，随后调用 withdrawFunds 领取本金。若 Cron 在参考价仍有效时到达，以实际事件记录当次结果。

## 实盘验收记录

| 项目 | 结果 |
|---|---|
| 部署 commit、双链合约地址、初始储备、起始区块和测试钱包 | 待填 |
| START、Control 订阅、Cron 订阅的交易和过滤参数 | 待填 |
| 第一次 Cron 请求 / Base 回执 / 区块 / cycleId / mWETH 实收 | 待填 |
| 第二次 Cron 请求 / Base 回执 / 区块 / cycleId / mWETH 实收 | 待填 |
| 两笔毛额、净输入、费用（预期分别为 10 / 9.99 / 0.01 mUSDC） | 待填 |
| 累计协议费（预期 20,000 最小单位）、本金余量（预期 5 mUSDC） | 待填 |
| COMPLETE 与精确六参数退订交易、Control 保留 | 待填 |
| 用户提现回执、剩余本金与两笔买入代币到账量 | 待填 |
| 独立拦截样本、拦截原因、该次输入和协议费增量 | 待填 |
| 运行前后账户与合约的原生币、测试代币、代理储备余额 | 待填 |
| Base Proxy.debt(Vault)、Lasna System.debt(Guardian)，各列出地址与观察区块 | 待填 |
