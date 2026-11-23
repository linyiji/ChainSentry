// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

enum StrategyStatus {
    NONE,
    ACTIVE,
    PAUSED_USER,
    PAUSED_RISK,
    PAUSED_ERROR,
    COMPLETED,
    CANCELLED
}
enum ControlAction {
    START,
    PAUSE_USER,
    PAUSE_RISK,
    PAUSE_ERROR,
    RESUME,
    COMPLETE,
    CANCEL
}
enum RiskType {
    NONE,
    RESERVE_FLOOR_A1,
    LIQUIDITY_DROP_A1,
    WHALE_SELL_B1,
    WHALE_BUY_B2,
    CRON_BUDGET_C2,
    REFERENCE_EXPIRED,
    LOCAL_DEPTH_GUARD,
    EVENT_BUDGET_C2
}

struct SubscriptionSpec {
    uint256 chainId;
    address target;
    uint256 topic0;
    uint256 topic1;
    uint256 topic2;
    uint256 topic3;
}

struct StrategyConfig {
    uint112 amountPerExecution;
    uint128 maxTotalSpend;
    uint32 maxExecutions;
    uint32 minInterval;
    uint112 minReserve0Floor;
    uint112 minReserve1Floor;
    uint16 maxReserveDropBps;
    uint16 slippageBps;
    uint32 maxReferenceAge;
    uint16 maxConsecutiveFailures;
    uint112 maxWhaleSellAmount;
    uint112 maxWhaleBuyAmount;
    bool pauseOnWhaleBuy;
    uint32 maxMonitoredEvents;
}
