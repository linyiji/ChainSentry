# Run 001 · Base Sepolia → Lasna → Base Sepolia

**本地测试通过。测试网验证待完成。** 以下区块只用于基础设施预检。Base 区块 62575587 和 Lasna 区块 9055618 上分别核对了配置中 Callback Proxy 和 System Contract 的字节码。项目合约地址、交易、延迟、费用和项目账户债务均待实测。

| 项目 | 实盘记录 |
|---|---|
| 项目部署 commit / 部署清单 | 待填 / deployments.json |
| reactive-lib-omni | 3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8 |
| Base endpoint / Lasna reactive | 待填 |
| runId / nonce / origin logIndex | 待填 |
| Base PingTriggered · tx / block | 待填 |
| Lasna PingForwarded · tx / block | 待填 |
| Base PongRecorded · tx / block | 待填 |
| Base pongCount · 前后区块 / 前值 / 后值 / 增量（应为 1） | 待填 |
| 回调区块时间减发起区块时间（秒） | 待填 |
| 各段 receipt 费用及单位，Base L1 data fee 单列 | 待填 |
| 双链执行前后部署者、合约原生余额与服务储备 | 待填 |
| ERC-20 余额变化 | 本 Spike 不涉及 ERC-20 |
| Base proxy.debt(endpoint) · proxy / endpoint / block / wei | 待填 |
| Lasna system.debt(reactive) · system / reactive / block / wei | 待填 |

只有三段成功回执通过下方关联校验、计数增量为 1、两链归档的债务均为零，才将测试网标记为通过并进入 Task #02。

## 部署与触发

从仓库根目录在 Bash 或 Zsh 运行。准备一个两条测试链上都有原生测试币的 Foundry keystore。下面以交互方式读取账户名。先部署 Lasna Guardian，再部署 Base Endpoint。Base 充值通过 Proxy 的 depositTo(endpoint) 记入本次 Endpoint 的储备。最后由 Guardian owner 绑定 Endpoint 并启用订阅。新的运行使用新的证据目录。充值脚本每次成功执行都充值一次，中断后先检查广播回执。

```bash
set -eu
set -a
source .env.example
[ ! -f .env ] || source .env
set +a
printf 'Foundry keystore account: '
read -r ACCOUNT
export DEPLOYER=$(cast wallet address --account "$ACCOUNT")
cd contracts
NET=../config/networks.json
ADDRESSES=../evidence/deployments.json
RUN=../evidence/runs/run-001-spike
B=$(jq -r .baseSepolia.chainId "$NET")
L=$(jq -r .reactiveLasna.chainId "$NET")
send_script() {
  forge script "script/spike/$1.s.sol" --rpc-url "$2" --sender "$DEPLOYER" --account "$ACCOUNT" --broadcast
}
record_address() {
  jq --arg a "$2" "$1 = \$a" "$ADDRESSES" > "$ADDRESSES.tmp"
  mv "$ADDRESSES.tmp" "$ADDRESSES"
}
deployed() {
  jq -er '[.transactions[] | select(.transactionType=="CREATE" and .contractName==$name)] | if length==1 then .[0].contractAddress else error("unexpected CREATE count") end' --arg name "$2" "$1"
}
send_script 01_DeploySpikeLasna lasna
RC=$(deployed "broadcast/01_DeploySpikeLasna.s.sol/$L/run-latest.json" SpikeReactiveLasna)
record_address .reactiveLasna.reactive "$RC"
send_script 02_DeploySpikeBase base_sepolia
BASE=$(deployed "broadcast/02_DeploySpikeBase.s.sol/$B/run-latest.json" SpikeEndpointBase)
record_address .baseSepolia.endpoint "$BASE"
cp "$ADDRESSES" "$RUN/deployments.json"
git rev-parse HEAD > "$RUN/deploy-commit.txt"
git diff HEAD -- ../config ../contracts > "$RUN/deploy-working-tree.patch"
send_script 03_WireAndFundSpike base_sepolia
send_script 03_WireAndFundSpike lasna
snapshot() {
  forge script script/spike/04_VerifySpikeDeployment.s.sol
  for rpc in "$BASE_SEPOLIA_RPC_URL" "$LASNA_RPC_URL"; do
    block=$(cast block-number --rpc-url "$rpc")
    echo "deployer $DEPLOYER chain $(cast chain-id --rpc-url "$rpc") block $block"
    cast balance "$DEPLOYER" --block "$block" --rpc-url "$rpc"
  done
}
snapshot > "$RUN/before.txt"
export RUN_ID=$(cast keccak "run-001-spike-$(date +%s)")
export PING_NONCE=1
LFROM=$(cast block-number --rpc-url "$LASNA_RPC_URL")
send_script 05_TriggerSpikePing base_sepolia
ORIGIN=$(jq -er '.receipts[0].transactionHash' "broadcast/05_TriggerSpikePing.s.sol/$B/run-latest.json")
cast receipt "$ORIGIN" --rpc-url "$BASE_SEPOLIA_RPC_URL" --json > "$RUN/origin.json"
BFROM=$(cast to-dec "$(jq -r .blockNumber "$RUN/origin.json")")
```

## 提取三段证据

在同一 shell 中执行。投递是异步的，空结果可稍后重跑。公共 RPC 限制区块跨度时，将查询分成较小区间。两个事件均按 runId 和 nonce 匹配，Lasna 事件还按 origin tx hash 匹配。核对两条后续事件的数据与原始 Ping 的 logIndex。

```bash
TOPIC_NONCE=$(cast to-uint256 "$PING_NONCE")
cast logs --json --rpc-url "$LASNA_RPC_URL" --address "$RC" --from-block "$LFROM" --to-block latest \
  "$(cast keccak 'PingForwarded(bytes32,uint256,uint256,uint256)')" "$RUN_ID" "$TOPIC_NONCE" "$ORIGIN" > "$RUN/forwarded.json"
cast logs --json --rpc-url "$BASE_SEPOLIA_RPC_URL" --address "$BASE" --from-block "$BFROM" --to-block latest \
  "$(cast keccak 'PongRecorded(bytes32,uint256,bytes32,uint256,uint256)')" "$RUN_ID" "$TOPIC_NONCE" > "$RUN/recorded.json"
FWD=$(jq -er '.[0].transactionHash' "$RUN/forwarded.json")
PONG=$(jq -er '.[0].transactionHash' "$RUN/recorded.json")
cast receipt "$FWD" --rpc-url "$LASNA_RPC_URL" --json > "$RUN/lasna.json"
cast receipt "$PONG" --rpc-url "$BASE_SEPOLIA_RPC_URL" --json > "$RUN/callback.json"
AFTER=$(cast to-dec "$(jq -er .blockNumber "$RUN/callback.json")")
BEFORE=$((BFROM-1))
count_at() {
  cast call "$BASE" 'pongCount()(uint256)' --block "$1" --rpc-url "$BASE_SEPOLIA_RPC_URL" | awk '{print $1}'
}
jq -n --argjson beforeBlock "$BEFORE" --argjson afterBlock "$AFTER" \
  --arg before "$(count_at "$BEFORE")" --arg after "$(count_at "$AFTER")" \
  '{beforeBlock:$beforeBlock,afterBlock:$afterBlock,before:$before,after:$after}' > "$RUN/count.json"
test "$(cast call "$BASE" 'pongReceived(bytes32,uint256)(bool)' "$RUN_ID" "$PING_NONCE" --block "$AFTER" --rpc-url "$BASE_SEPOLIA_RPC_URL")" = true
snapshot > "$RUN/after.txt"
for leg in origin lasna callback; do
  rpc=$BASE_SEPOLIA_RPC_URL
  [ "$leg" != lasna ] || rpc=$LASNA_RPC_URL
  cast block "$(cast to-dec "$(jq -r .blockNumber "$RUN/$leg.json")")" --rpc-url "$rpc" --json > "$RUN/$leg-block.json"
done
python3 - "$RUN" "$BASE" "$RC" "$B" "$RUN_ID" "$PING_NONCE" <<'PY'
import json, pathlib, sys
folder = pathlib.Path(sys.argv[1])
def load(name):
    return json.loads((folder / (name + ".json")).read_text())
def number(value):
    return int(str(value), 0)
import subprocess
def cast(*args):
    return subprocess.check_output(["cast", *args], text=True).strip().lower()
base, guardian, chain, run_id, nonce = sys.argv[2:]
def event(leg, emitter, signature):
    receipt = load(leg)
    assert number(receipt["status"]) == 1, leg
    prefix = [cast("keccak", signature), run_id.lower(), cast("to-uint256", nonce)]
    matches = [log for log in receipt["logs"] if log["address"].lower() == emitter.lower()
               and [t.lower() for t in log["topics"][:3]] == prefix]
    assert len(matches) == 1, (leg, len(matches))
    return matches[0]
ping = event("origin", base, "PingTriggered(bytes32,uint256,address,uint256)")
forward = event("lasna", guardian, "PingForwarded(bytes32,uint256,uint256,uint256)")
pong = event("callback", base, "PongRecorded(bytes32,uint256,bytes32,uint256,uint256)")
tx = load("origin")["transactionHash"].lower()
index = number(ping["logIndex"])
assert forward["topics"][3].lower() == tx and number(forward["data"]) == index
assert pong["data"].lower() == tx + f"{index:064x}"
encoded = cast("abi-encode", "f(address,uint256,uint256,uint256,uint8)", guardian, chain, tx, str(index), "1")
assert pong["topics"][3].lower() == cast("keccak", encoded)
count = load("count")
assert count["beforeBlock"] == number(ping["blockNumber"]) - 1
assert count["afterBlock"] == number(pong["blockNumber"])
assert int(count["after"]) - int(count["before"]) == 1, count
for leg in ("origin", "lasna", "callback"):
    r = load(leg)
    print(leg, r["transactionHash"], number(r["blockNumber"]), "execution fee (wei)",
          number(r["gasUsed"]) * number(r["effectiveGasPrice"]), "L1 fee (wei)", number(r.get("l1Fee") or 0))
print("latency (seconds)", number(load("callback-block")["timestamp"]) - number(load("origin-block")["timestamp"]))
PY
```

每个 snapshot 的 provider、payer、block、debt 对应同一个合约侧的观察。将最终结果填入表中。保存真实回执后可单独验证退订，并用相同过滤条件恢复订阅。

```bash
cast send "$RC" 'unsubscribePing()' --rpc-url "$LASNA_RPC_URL" --account "$ACCOUNT"
cast call "$RC" 'subscribed()(bool)' --rpc-url "$LASNA_RPC_URL"
cast send "$RC" 'subscribePing()' --rpc-url "$LASNA_RPC_URL" --account "$ACCOUNT"
```
