// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {SafeCast} from "oz/utils/math/SafeCast.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {StrategyVault} from "../vault/StrategyVault.sol";
import {SubscriptionSpec, ControlAction as Action, RiskType, StrategyConfig} from "../libraries/StrategyTypes.sol";

import {RiskMath} from "../libraries/RiskMath.sol";
import {TestAMMPair} from "../amm/TestAMMPair.sol";

contract StrategyGuardianReactive is AbstractReactive, Ownable {
    uint256 public immutable baseChain;
    uint64 public immutable callbackGas;
    uint256 public immutable maxCronTriggers;
    uint256 public immutable callbackTTL;
    SubscriptionSpec public controlSubSpec;
    SubscriptionSpec public cronSubSpec;
    bytes32 public activeStrategyId;
    uint256 public activeConfigVersion;
    address public activePair;
    uint112 public baselineReserve0;
    uint112 public baselineReserve1;
    uint256 public lastAppliedControlSeq;
    // A pause or terminal event may arrive before its strategy's START.
    mapping(bytes32 => uint256) private inactiveThroughSeq;
    bool public isStrategyActive;
    bool public pendingRiskPause;
    bool public isCronSubscribed;
    uint256 public cronCycleCounter;
    uint256 public cycleId;
    uint256 private lastCronBlock;
    SubscriptionSpec public pairSwapSubSpec;
    SubscriptionSpec public pairSyncSubSpec;
    StrategyConfig private config;
    uint256 public activationBlock;
    uint256 public activationIndex;
    uint256 public monitoredEventsCount;
    mapping(bytes32 => bool) private seenPairLog;
    bytes32 public riskRequestId;
    bytes private pendingPayload;
    event RiskRequested(bytes32 indexed requestId, RiskType reason, uint256 observed, uint256 threshold);
    event RiskRetried(bytes32 indexed requestId);
    event RiskResolved(bytes32 indexed requestId, bool confirmed);
    event WhaleActivityObserved(bytes32 indexed strategyId, uint256 observed, uint256 threshold);

    struct ControlRecord {
        Action action;
        uint256 version;
        uint256 seq;
        uint112 r0;
        uint112 r1;
        uint256 timestamp;
        StrategyConfig config;
        bytes32 confirmation;
    }

    constructor(uint256 chain, address emitter, uint256 topic, uint64 gasLimit, uint256 limit, uint256 ttl)
        payable
        Ownable(msg.sender)
    {
        require(chain != 0 && emitter != address(0) && topic != 0 && gasLimit > 0 && limit > 0 && ttl > 0, "config");
        baseChain = chain;
        callbackGas = gasLimit;
        maxCronTriggers = limit;
        callbackTTL = ttl;
        cronSubSpec = SubscriptionSpec(block.chainid, emitter, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function wildcard() external pure returns (uint256) {
        return REACTIVE_IGNORE;
    }

    function subscribe(SubscriptionSpec memory s) private {
        SYSTEM.subscribe(s.chainId, s.target, s.topic0, s.topic1, s.topic2, s.topic3);
    }

    function bindVaultAndActivateControl(address vault) external onlyOwner {
        require(controlSubSpec.target == address(0) && vault != address(0), "binding");
        controlSubSpec = SubscriptionSpec(
            baseChain,
            vault,
            uint256(StrategyVault.StrategyControl.selector),
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
        subscribe(controlSubSpec);
    }

    function stopDynamic() private {
        if (!isCronSubscribed) return;
        isCronSubscribed = false;
        unsubscribe(pairSwapSubSpec);
        unsubscribe(pairSyncSubSpec);
        unsubscribe(cronSubSpec);
    }

    function unsubscribe(SubscriptionSpec memory s) private {
        SYSTEM.unsubscribe(s.chainId, s.target, s.topic0, s.topic1, s.topic2, s.topic3);
    }

    function applyControl(LogRecord calldata log) private {
        ControlRecord memory control = abi.decode(log.data, (ControlRecord));
        Action action = control.action;
        uint256 seq = control.seq;
        uint256 version = control.version;
        bytes32 id = bytes32(log.topic1);
        if (seq <= lastAppliedControlSeq || seq <= inactiveThroughSeq[id]) return;
        bool activate = action == Action.START || action == Action.RESUME;
        if (!activate && id != activeStrategyId) {
            inactiveThroughSeq[id] = seq;
            return;
        }
        lastAppliedControlSeq = seq;
        if (pendingRiskPause) {
            emit RiskResolved(riskRequestId, control.confirmation == riskRequestId);
            delete pendingPayload;
            delete riskRequestId;
        }
        if (activate) {
            activeStrategyId = id;
            activeConfigVersion = version;
            activePair = address(SafeCast.toUint160(log.topic2));
            baselineReserve0 = control.r0;
            baselineReserve1 = control.r1;
            config = control.config;
            activationBlock = log.blockNumber;
            activationIndex = log.logIndex;
            monitoredEventsCount = 0;
            isStrategyActive = true;
            pendingRiskPause = false;
            cronCycleCounter = 0;
            if (!isCronSubscribed) {
                isCronSubscribed = true;
                pairSwapSubSpec = SubscriptionSpec(
                    baseChain,
                    activePair,
                    uint256(TestAMMPair.Swap.selector),
                    REACTIVE_IGNORE,
                    REACTIVE_IGNORE,
                    REACTIVE_IGNORE
                );
                pairSyncSubSpec = SubscriptionSpec(
                    baseChain,
                    activePair,
                    uint256(TestAMMPair.Sync.selector),
                    REACTIVE_IGNORE,
                    REACTIVE_IGNORE,
                    REACTIVE_IGNORE
                );
                subscribe(pairSwapSubSpec);
                subscribe(pairSyncSubSpec);
                subscribe(cronSubSpec);
            }
        } else {
            activeConfigVersion = version;
            isStrategyActive = false;
            pendingRiskPause = false;
            stopDynamic();
        }
    }

    function dispatch(bytes memory payload) private {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0(baseChain, controlSubSpec.target, callbackGas, payload)
        );
    }

    function retryRisk(bytes32 id) external onlyOwner {
        require(pendingRiskPause && riskRequestId == id, "no matching request");
        emit RiskRetried(id);
        dispatch(pendingPayload);
    }

    function requestRisk(LogRecord calldata log, RiskType reason, uint256 observed, uint256 threshold) private {
        isStrategyActive = false;
        pendingRiskPause = true;
        riskRequestId = keccak256(abi.encode(address(this), log.chainId, log.txHash, log.logIndex, uint8(2)));
        pendingPayload = abi.encodeCall(
            StrategyVault.onRiskAlert,
            (
                address(0),
                activeStrategyId,
                activeConfigVersion,
                activePair,
                reason,
                observed,
                threshold,
                log.chainId,
                log.txHash,
                log.logIndex
            )
        );
        // Capture the immutable request identity before unsubscribe and dispatch to SYSTEM.
        // forge-lint: disable-next-line(reentrancy-events)
        emit RiskRequested(riskRequestId, reason, observed, threshold);
        stopDynamic();
        dispatch(pendingPayload);
    }

    function processPair(LogRecord calldata log) private {
        if (
            !isStrategyActive || pendingRiskPause || log.blockNumber < activationBlock
                || (log.blockNumber == activationBlock && log.logIndex <= activationIndex)
        ) return;
        bytes32 key = keccak256(abi.encode(log.chainId, log.contractAddress, log.txHash, log.logIndex));
        if (seenPairLog[key]) return;
        seenPairLog[key] = true;
        if (++monitoredEventsCount > config.maxMonitoredEvents) {
            requestRisk(log, RiskType.EVENT_BUDGET_C2, monitoredEventsCount, config.maxMonitoredEvents);
            return;
        }
        if (log.topic0 == pairSyncSubSpec.topic0) {
            (uint112 a, uint112 b) = abi.decode(log.data, (uint112, uint112));
            if (a == 0 || a < config.minReserve0Floor) {
                requestRisk(log, RiskType.RESERVE_FLOOR_A1, a, config.minReserve0Floor);
            } else if (b == 0 || b < config.minReserve1Floor) {
                requestRisk(log, RiskType.RESERVE_FLOOR_A1, b, config.minReserve1Floor);
            } else {
                uint256 drop = RiskMath.calcDualSideLiquidityDropBps(baselineReserve0, baselineReserve1, a, b);
                if (drop >= config.maxReserveDropBps) {
                    requestRisk(log, RiskType.LIQUIDITY_DROP_A1, drop, config.maxReserveDropBps);
                }
            }
        } else {
            // The Vault fixes tokenIn to token0 (mUSDC), tokenOut to token1 (mWETH).
            (uint256 buy, uint256 sell,,) = abi.decode(log.data, (uint256, uint256, uint256, uint256));
            if (sell >= config.maxWhaleSellAmount) {
                requestRisk(log, RiskType.WHALE_SELL_B1, sell, config.maxWhaleSellAmount);
            } else if (buy >= config.maxWhaleBuyAmount) {
                if (config.pauseOnWhaleBuy) requestRisk(log, RiskType.WHALE_BUY_B2, buy, config.maxWhaleBuyAmount);
                else emit WhaleActivityObserved(activeStrategyId, buy, config.maxWhaleBuyAmount);
            }
        }
    }

    function react(LogRecord calldata log) external onlySystem {
        SubscriptionSpec memory ctrl = controlSubSpec;
        if (ctrl.target == address(0)) return;
        if (log.chainId == baseChain && log.contractAddress == ctrl.target && log.topic0 == ctrl.topic0) {
            applyControl(log);
            return;
        }
        if (
            log.chainId == baseChain && log.contractAddress == activePair
                && (log.topic0 == uint256(TestAMMPair.Sync.selector)
                    || log.topic0 == uint256(TestAMMPair.Swap.selector))
        ) {
            processPair(log);
            return;
        }
        SubscriptionSpec memory cron = cronSubSpec;
        if (log.chainId != cron.chainId || log.contractAddress != cron.target || log.topic0 != cron.topic0) return;
        if (!isStrategyActive || pendingRiskPause) {
            stopDynamic();
            return;
        }
        if (log.blockNumber <= lastCronBlock) return;
        lastCronBlock = log.blockNumber;
        bytes memory payload;
        if (cronCycleCounter >= maxCronTriggers) {
            requestRisk(log, RiskType.CRON_BUDGET_C2, cronCycleCounter, maxCronTriggers);
            return;
        } else {
            ++cronCycleCounter;
            ++cycleId;
            payload = abi.encodeCall(
                StrategyVault.onCronTick,
                (
                    address(0),
                    activeStrategyId,
                    activeConfigVersion,
                    cycleId,
                    block.timestamp + callbackTTL,
                    log.chainId,
                    log.txHash,
                    log.logIndex
                )
            );
        }
        dispatch(payload);
    }
}
