// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {StrategyConfig} from "../../libraries/StrategyTypes.sol";

// Source-log span only: the pinned LogRecord has no source timestamp.
uint8 constant PRESSURE_WINDOW_BLOCKS = 40;

enum Status {
    NONE,
    ACTIVE,
    PAUSED_USER,
    PAUSED_RISK,
    PAUSED_EXECUTION_ERROR,
    COMPLETED_CLAIMABLE,
    CANCELLED
}
enum Reason {
    NONE,
    LOCAL_DEPTH_GUARD,
    WHALE_SELL,
    WHALE_BUY,
    NET_PRESSURE,
    SLIPPAGE_SOFT_SKIP,
    GAS_SPIKE_DEFERRED,
    IMPACT_LIMIT,
    COVERAGE_GAP,
    EVENT_BUDGET,
    CRON_BUDGET,
    DUST,
    ADAPTER_FAILURE,
    STALE,
    NOT_DUE,
    HOT_SHORTFALL,
    REFERENCE_EXPIRED,
    CAPACITY,
    EXTERNAL_RISK,
    EXTERNAL_RECALL
}

struct StrategyParams {
    StrategyConfig rules;
    address tokenIn;
    address tokenOut;
    uint8 rollingWindowBlocks;
    uint16 maxPoolImpactBps;
    uint16 effectiveFeeBps;
    uint16 limitsVersion;
    address pair;
    address adapter;
    address yieldAdapter;
    uint16 hotBufferSlices;
    uint16 yieldPerformanceFeeBps;
    uint112 maxNetSellRaw;
    uint96 maxGasPriceWei;
    uint32 maxCronTriggers;
    bytes32 partnerId;
    uint16 partnerShareBps;
}

struct AuditMeta {
    uint256 strategyId;
    uint32 configVersion;
    uint64 controlSeq;
    uint64 riskEpoch;
    uint64 cycleId;
    Reason reasonCode;
    uint256 grossRaw;
    uint256 netRaw;
    uint256 feeRaw;
    uint256 assetOutRaw;
}

struct Control {
    uint32 version;
    uint64 seq;
    Status status;
    uint112 baseline0;
    uint112 baseline1;
    address yieldAdapter;
    uint32 eventBudget;
    uint32 cronBudget;
}

struct Observation {
    uint64 epoch;
    uint64 generation;
    uint256 sourceBlock;
    uint256 sourceIndex;
    bytes32 sourceTx;
    bytes32 sourceBlockHash;
    uint112 reserve0;
    uint112 reserve1;
    uint256 sell;
    uint256 buy;
    uint256 netSell;
    uint256 windowStart;
    uint256 windowStartIndex;
    bool gap;
}

struct Tick {
    uint256 id;
    uint32 version;
    uint64 cycle;
    uint64 deadline;
    bytes32 origin;
    uint256 activationIndex;
}

struct SlotTicket {
    Tick tick;
    address pair;
    uint64 epoch;
    Reason stop;
}

struct Tank {
    address provider;
    address payer;
    uint256 nativeBalance;
    uint256 reserves;
    uint256 debt;
    bool known;
}

library Tanks {
    function read(address provider, address payer) internal view returns (Tank memory t) {
        t.provider = provider;
        t.payer = payer;
        t.nativeBalance = payer.balance;
        (bool a, bytes memory r) = provider.staticcall(abi.encodeWithSignature("reserves(address)", payer));
        (bool b, bytes memory d) = provider.staticcall(abi.encodeWithSignature("debt(address)", payer));
        t.known = a && b && r.length == 32 && d.length == 32;
        if (t.known) {
            t.reserves = abi.decode(r, (uint256));
            t.debt = abi.decode(d, (uint256));
        }
    }
}

/// Linked writer keeps the full immutable-per-strategy parameter encoder outside the escrow runtime.
library PolicyStore {
    function put(mapping(uint256 => StrategyParams) storage policies, uint256 id, StrategyParams calldata policy)
        public
    {
        policies[id] = policy;
    }
}
