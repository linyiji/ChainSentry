# Lean Run 004 · D1 预算与执行边界

The provisioned first START passes the 900,000 execution-gas limit in local rehearsal and a historical Lasna state-override call. Run 004 public execution and pricing still require operator sign-off. See the [live checklist](../sentinel-v22.md#live-run-004-broadcast--registry-unlock-checklist).

## START gas verification

| Lasna at block 9,288,117 | Original START | Provisioned START |
|---|---:|---:|
| RPC estimate including intrinsic gas, real System | 1,228,740 | 571,890 |
| RPC estimate including intrinsic gas, zero-cost System | 1,202,304 | 571,890 |
| Execution budget of 675,000 (25% margin) | Exceeds even 900,000 | Pass |

The calldata incurs 27,380 intrinsic gas. The new real-System estimate implies 544,510 execution gas and 39.50% headroom. A separate Anvil receipt measured 566,229 total gas for the first START. The operator paid the cold filter installation upfront in three local transactions (Cron 250,845 gas, pair 400,329, yield 219,319). System writes explain part of the old cost. The zero-cost comparison also captures the large cost of initializing local storage. It does not isolate individual storage writes. [Original probe](cap-probe.json) and [provisioned probe](provisioned-cap-probe.json).

Run the current strict rehearsal and reproduce the pinned read-only probe from the repository root.

```sh
LEAN_START_PROBE=/tmp/provisioned-start.json node contracts/script/v2/lean-run.mjs
python3 contracts/script/v2/probe-cap.py /tmp/provisioned-start.json 9288117
node contracts/script/v2/lean-run.mjs --sentinel-ops
```

## Historical V2.1 budget and failure analysis

The remainder of this report records the original unprovisioned deployment and historical fee quote. Requote gas, service fees, balances and the additional shard before funding a live deployment.

## 报价与方法

| 只读观测 | Base Sepolia | Reactive Lasna |
|---|---:|---:|
| 区块 | 63,824,563 | 9,288,117 |
| 部署账户余额 | 0.014949333900925531 ETH | 0.947391919994973919 lREACT |
| eth_gasPrice（wei） | 6,000,000 | 112,000,000,000 |
| 区块 base fee（wei） | 5,000,000 | 100,000,000,000 |
| 服务系数 / 额外 gas / 收款 gas 配额 | 1100/1000 · 80,000 · 50,000 | 1000/1000 · 100,000 · 50,000 |

报价来自部署钱包、V1 付款人和两个服务商。在指定区块读取余额、债务、储备与服务参数；gasPrice 是同次采样的节点即时建议值。服务费模型使用 max(gasPrice, baseFee) × 系数 × (执行 gas + 额外 gas)。未来价格、投递次数和实际计费 gas 均会变化。[报价原始数据](quote.json) · [Reactive 官方费率与限额](https://dev.reactive.network/economy)

**Run 003 对照。** 对 deployment-receipts.json 的 Base 回执求和，执行费加 L1 数据费为 0.000034068191735293 ETH；Base 回调组归档合计 0.000007326276620287 ETH。Lasna 首次激活区块的实际服务消耗为 0.0718768 lREACT，首个 Cron 请求区块消耗 0.0223329 lREACT。V1 的历史低部署费和 Lasna 零价用户回执均不足以给 V2 当前运行定价。V1 的 Proxy 储备归属于 V1 Vault，V2 使用独立 Registry。[历史账本](../fee-model.md)

## 双链费用估算

下列完整旅程金额用于评估资金压力。模拟传输允许首条 START 超额执行才能采集后续步骤。实际严格运行会更早停止。

| 项目 | 数量与口径 | 报价时金额 |
|---|---|---:|
| Base 三库 | ExecutionControlLib 845,115、PolicyStore 425,534、BucketAccounting 652,016 gas | 0.000011535990 ETH |
| Base Registry + Vault | 2,428,897 + 6,250,391 gas，Vault 构造包括 IdleYieldManager | 0.000052075728 ETH |
| Base 独立测试环境 | 两个 MockERC20 各 520,814、Pair 1,280,298、DEX 497,257、ERC-4626 1,291,013 gas | 0.000024661176 ETH |
| **Base 部署小计** | **14,712,149 gas** | **0.000088272894 ETH** |
| Base 运营交易与 V2 油箱充值执行费 | 策略、冲击与退出等 2,535,362 gas；另计空付款人充值估算 52,066 gas | 0.000015524568 ETH |
| Base L1 数据费预算 | 按每笔 calldata 字节数加 128 字节交易信封，逐笔查询所选区块的 GasPriceOracle.getL1FeeUpperBound；同块 operator fee 为零 | 0.000953691194101524 ETH |
| Base Proxy 运行资金 | 6 次回调按本地实耗加额外 gas 估算为 0.0000127725774 ETH。按每次完整请求的 1,000,000 gas 另加 80,000 gas 的条件上界预充 | **0.000042768 ETH** |
| **Base 钱包需求** | 含上述预充和 L1 上界；回调测算不重复相加 | **0.001100256656101524 ETH** |
| Lasna Guardian 部署 | 公共 RPC 对实际 initcode 的 eth_estimateGas 为 4,040,696 | 0.452557952 lREACT |
| Lasna bind | 本地含系统替身订阅的 276,593 gas | 0.030978416 lREACT |
| Lasna 运行服务资金 | 两次 START、利用率触发、撤回进度、撤池 Sync、两个 Cron、成交 Sync/Swap、暂停与退出等共 12 次 react；用本地整笔 gas 作为计费执行 gas 的代理 | 0.616489776 lREACT |
| Lasna 两笔充值执行费 | V2 新付款人估算 51,972 gas；V1 清债估算 57,747 gas | 0.005820864 + 0.006467664 lREACT |
| V1 独立注资 | 0.0098909 清债，0.0101091 进入 V1 储备 | 0.020000000 lREACT |
| **Lasna 钱包需求（放宽限额模型）** | 假设各步只执行一次、没有重试或额外 Cron，已计 V1 注资、V2 服务资金与两笔充值手续费 | **1.132314672 lREACT** |

当前 Lasna 比模型少 **0.184922752005026081 lREACT**。Ethereum Sepolia 块 12,215,781 的钱包余额为 0.004999745493405229 SepETH，0.0035 SepETH 的水龙头请求经只读估算为 25,769 gas。本轮未兑换。若 0.35 lREACT 到账，理论余额为 **1.297391919994973919 lREACT**，比模型多 **0.165077247994973919**。即使价格保持稳定，当前字节码与策略顺序仍无法据此给出“安全跑完”的最小预算。Proxy 预充的条件上界限于 6 次投递、给定 gas 报价和回调请求参数；失败重试或延迟退出会改变笔数。[逐笔本地测量](rehearsal.json) · [机器可读汇总](budget.json)

## 时序与限额验证

两条本地链分别使用真实链 ID。依 Foundry linkReferences 填入三库地址，部署 Guardian、Registry、Vault 和独立池；注入受控的系统传输和 Cron100。验证 NUM_SLOTS=32、cycle 初值 0、两个策略分别为 ID 1 和 2。受控调度下，先触发 9200 bps 撤回，确认 #1 仍 ACTIVE、闲置份额为零；再撤全池 22% LP，确认只有一次撤池风险广播。cycle 1 拦截 #1，cycle 2 让 #2 成交。两次历史 ID 领取及退订后仍保留 Control。真实 Cron 与 Base 写入异步，不能保证冲击准备好之前尚未进入 cycle 1。

**严格测试在首条 START 停止。** 用本地新部署后绑定的 Guardian 运行时代码和初始状态做 Lasna RPC state override。在块 9,288,117，给交易 927,380 gas（含 27,380 intrinsic，留给执行 900,000），公共节点返回 out of gas。提高总 gas 至 2,000,000 后调用成功；真实 System 下节点估算为 **1,228,740 gas**。再把 System 替换为零成本 STOP，该限额仍失败。这个实验没有部署合约或改变公共链状态。调大 Base callbackGas 不改变 Lasna 的 react 限额。[原始探针结果](cap-probe.json)

**V1 清债可独立执行。** 只读 call 成功，真实 Lasna 状态分叉在块 9,288,305 验证 0.02 lREACT depositTo 后 debt 为零，储备为 0.0101091，分叉回执耗 52,220 gas。按线上 estimate 和本次报价，付款钱包准备 **0.026467664 lREACT** 即覆盖本次模型支出；实际发送前脚本重读债务。线上 V1 欠费仍以 live 读数为准。[分叉结果](refuel-fork.json)

## 本地复现

在仓库根目录执行。需要 Foundry、Node 22+、Python 3、jq、curl，以及 frontend 的 npm 依赖。默认 lean-run 只连接自己启动的两条临时 Anvil，在发现首条 START 超限时返回非零退出码。显式指定 model-only 才会继续采集假设性完整轨迹。

```sh
(cd contracts && forge build && forge test --fuzz-seed 0x4001)
(cd frontend && npm ci)
export DEPLOYER_ADDR=0x5bF39BD507E8a3c5f6514A4f660C5a7De6FcD330
contracts/script/v2/refuel-v1.sh --dry-run
python3 contracts/script/v2/refuel-fork.py "$DEPLOYER_ADDR" 9288305
node contracts/script/v2/lean-run.mjs
```

复算费率与替代情景：

```sh
node contracts/script/v2/lean-run.mjs --model-only > /tmp/lean-steps.json
python3 contracts/script/v2/quote.py "$DEPLOYER_ADDR" > /tmp/lean-prices.json
python3 contracts/script/v2/budget.py /tmp/lean-prices.json /tmp/lean-steps.json
LEAN_START_PROBE=/tmp/lean-probe.json node contracts/script/v2/lean-run.mjs --model-only --free-service > /tmp/lean-floor.json
python3 contracts/script/v2/probe-cap.py /tmp/lean-probe.json 9288117
```

没有为本次受限的 V2 路径启用公网广播入口。refuel-v1 的真实执行入口另需明确选择广播模式和 Foundry keystore。Run 003 历史记录与封版 Solidity 保持原样。
