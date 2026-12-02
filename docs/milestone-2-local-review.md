# ChainSentry 里程碑 2 本地验收

本次仅验证本地增量，公网读取限于 RPC 查询。Run 005 和 Vercel 发布留待后续。

## 改动文件

### 共享契约与服务端

- [frontend/src/lib/api-contracts.ts](../frontend/src/lib/api-contracts.ts)
- [frontend/src/lib/api-client.ts](../frontend/src/lib/api-client.ts)
- [frontend/src/lib/server/response.ts](../frontend/src/lib/server/response.ts)
- [frontend/src/lib/server/form-policy.ts](../frontend/src/lib/server/form-policy.ts)
- [frontend/src/lib/server/coordination-store.ts](../frontend/src/lib/server/coordination-store.ts)
- [frontend/src/lib/server/sign-transaction.ts](../frontend/src/lib/server/sign-transaction.ts)
- [frontend/src/lib/server/submit-binding.ts](../frontend/src/lib/server/submit-binding.ts)
- [frontend/src/lib/server/signing-health.ts](../frontend/src/lib/server/signing-health.ts)
- [frontend/src/lib/testnet-operator.ts](../frontend/src/lib/testnet-operator.ts)
- [frontend/src/lib/strategy-api.ts](../frontend/src/lib/strategy-api.ts)

### 六个接口

- [frontend/src/app/api/health/onchain/route.ts](../frontend/src/app/api/health/onchain/route.ts)
- [frontend/src/app/api/strategy/compile/route.ts](../frontend/src/app/api/strategy/compile/route.ts)
- [frontend/src/app/api/strategy/prepare/route.ts](../frontend/src/app/api/strategy/prepare/route.ts)
- [frontend/src/app/api/sentinel/bind-lasna/route.ts](../frontend/src/app/api/sentinel/bind-lasna/route.ts)
- [frontend/src/app/api/strategy/\[id\]/status/route.ts](../frontend/src/app/api/strategy/%5Bid%5D/status/route.ts)
- [frontend/src/app/api/faucet/route.ts](../frontend/src/app/api/faucet/route.ts)

### 工作台与测试

- [frontend/src/app/prototype/LivePublication.tsx](../frontend/src/app/prototype/LivePublication.tsx)
- [frontend/src/app/prototype/WorkstationPrototype.tsx](../frontend/src/app/prototype/WorkstationPrototype.tsx)
- [frontend/src/app/prototype/TestnetStatus.tsx](../frontend/src/app/prototype/TestnetStatus.tsx)
- [frontend/src/components/workstation/LiveWorkstation.tsx](../frontend/src/components/workstation/LiveWorkstation.tsx)
- [frontend/tests/api-contracts.test.cjs](../frontend/tests/api-contracts.test.cjs)
- [frontend/tests/coordination.test.cjs](../frontend/tests/coordination.test.cjs)
- [frontend/tests/relay.test.cjs](../frontend/tests/relay.test.cjs)
- [frontend/tests/tsconfig.json](../frontend/tests/tsconfig.json)

### 合约、升级与配置

- [contracts/src/v2/guardian/PoolGuardianReactiveV2.sol](../contracts/src/v2/guardian/PoolGuardianReactiveV2.sol)
- [contracts/script/v22/DeployCrossChainSentinel.s.sol](../contracts/script/v22/DeployCrossChainSentinel.s.sol)
- [contracts/scripts/UpgradePreflight.s.sol](../contracts/scripts/UpgradePreflight.s.sol)
- [contracts/scripts/upgrade-preflight.mjs](../contracts/scripts/upgrade-preflight.mjs)
- [contracts/test/v22/Provisioning.t.sol](../contracts/test/v22/Provisioning.t.sol)
- [scripts/testnet-preflight.mjs](../scripts/testnet-preflight.mjs)
- [.env.example](../.env.example)
- [README.md](../README.md)

## 验证范围

前端 78/78（较基线净增 15），Solidity 147/147（净增 1）。ESLint 和 Next.js 生产构建均退出 0。本机生产构建在清空 Redis 和签名密钥的独立进程中启动后，水龙头返回 HTTP 503 `ERR_RATE_LIMITER_UNAVAILABLE`；健康接口返回 `productionReady: false`、`signingAllowed: false`。

| 入口 | 命令或验证 |
|---|---|
| frontend | `npm test`、`npm run lint`、`npm run build` |
| contracts | `forge test --offline` |
| 仓库根目录 | `node contracts/scripts/upgrade-preflight.mjs --dry-run --manifest <新文件>`，回读并校验清单 |
| 浏览器 | 在 /prototype 编译草案，验证服务端指纹、公开签名按钮禁用及 Primary 500k 锁定原因 |

限流、互斥与幂等测试使用单进程内存、模拟 Upstash REST 和模拟 RPC。尚未使用托管 Upstash 或 Vercel 多实例进行负载测试。模拟部署在本地 EVM 执行，模拟账本已演练偿债和保留储备。

## 签名与恢复语义

策略幂等键包括 Lasna 链、Base 金库、策略 ID 和版本。签名器锁具有持有令牌，签名交易与 nonce 日志原子写入后才调用 RPC。广播应答丢失时，后续请求可以重投相同签名字节，交易哈希保持一致。

核心策略指纹对应 StrategyCreated.policyHash。观察源的完整承诺值独立从 SourcesBound、Router 和 Sentinel 验真。Primary 通过 Base 控制事件同步成员，绑定接口只报告实际的 Sentinel 交易。

## 本地健康接口原始响应

此快照来自本地开发服务的三链只读查询。下列时间戳为 UTC，区块高度、余额及延迟随查询变化。

```json
{
  "ok": true,
  "data": {
    "releaseStatus": "PARTIAL_LIVE",
    "coordinationStore": {
      "driver": "memory",
      "available": true,
      "productionReady": false
    },
    "chains": {
      "baseSepolia": {
        "chainId": 84532,
        "ok": true,
        "latencyMs": 2598,
        "blockNumber": "66407910",
        "contracts": [
          {
            "role": "vault",
            "address": "0xcc3A84D51125617aDA7e9683a22e29aA9c69513B",
            "codeHash": "0x61a8f5f2c2ab1121c23cc259112fdac565c5d24bc61d4846fec480fd85228777",
            "links": [
              {
                "method": "registry",
                "match": true
              }
            ]
          },
          {
            "role": "router",
            "address": "0x71F83556b969cac3fD7092cA847dc389E2391B72",
            "codeHash": "0xf460142feefed03948f61b1d1da453420f40a945997c4b61dcd44e0b10cb8a05",
            "links": [
              {
                "method": "vault",
                "match": true
              },
              {
                "method": "sentinel",
                "match": true
              }
            ]
          }
        ]
      },
      "unichainSepolia": {
        "chainId": 1301,
        "ok": true,
        "latencyMs": 1914,
        "blockNumber": "69351023",
        "contracts": []
      },
      "reactiveLasna": {
        "chainId": 5318007,
        "ok": true,
        "latencyMs": 9607,
        "blockNumber": "9764291",
        "contracts": [
          {
            "role": "sentinel",
            "address": "0xAe1E00AC039a96727682f7829B1f4087017469E7",
            "codeHash": "0x709c61010065e2cf1d9d851f2990f7ae0f741140016046892f49cce27953139a",
            "callbackGas": "500000",
            "links": [
              {
                "method": "vault",
                "match": true
              },
              {
                "method": "router",
                "match": true
              }
            ]
          },
          {
            "role": "primaryGuardian",
            "address": "0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5",
            "codeHash": "0x3439d6c4be1f25e8d4d3824dd99a54512549c9479e5a82516ddb8dc20c50829a",
            "callbackGas": "500000",
            "links": [
              {
                "method": "vault",
                "match": true
              },
              {
                "method": "registry",
                "match": true
              }
            ]
          }
        ]
      }
    },
    "lasnaContracts": {
      "primaryGuardian": {
        "address": "0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5",
        "callbackGasLimit": 500000,
        "expectedCallbackGasLimit": 750000,
        "attachOperator": null,
        "operatorMatchesEnv": false,
        "debtWei": "0",
        "reserveWei": "167696900000000000",
        "healthy": false
      },
      "crossChainSentinel": {
        "address": "0xAe1E00AC039a96727682f7829B1f4087017469E7",
        "callbackGasLimit": 500000,
        "expectedCallbackGasLimit": 500000,
        "attachOperator": null,
        "operatorMatchesEnv": false,
        "debtWei": "0",
        "reserveWei": "91994700000000000",
        "healthy": false
      }
    },
    "signingAllowed": false,
    "blockingReasons": [
      "RELEASE_STATUS_NOT_FINALIZED_LIVE",
      "DEPLOYMENT_REGISTRY_MISMATCH",
      "OPERATOR_SIGNER_UNAVAILABLE",
      "PRIMARY_CALLBACK_ALLOWANCE_500000_LT_750000",
      "PRIMARY_OPERATOR_MISMATCH",
      "PRIMARY_RSC_FUNDING",
      "SENTINEL_OPERATOR_MISMATCH",
      "SENTINEL_RSC_FUNDING"
    ]
  },
  "error": null,
  "meta": {
    "requestId": "dd925f28-785f-4ed9-94c8-adfda8a1dce1",
    "timestamp": "2026-12-02T09:24:19.462Z"
  }
}
```
