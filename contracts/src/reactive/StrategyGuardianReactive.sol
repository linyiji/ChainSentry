// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {SafeCast} from "oz/utils/math/SafeCast.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {StrategyVault} from "../vault/StrategyVault.sol";
import {SubscriptionSpec, ControlAction as Action, RiskType} from "../libraries/StrategyTypes.sol";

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

    function stopCron() private {
        if (!isCronSubscribed) return;
        isCronSubscribed = false;
        SubscriptionSpec memory s = cronSubSpec;
        SYSTEM.unsubscribe(s.chainId, s.target, s.topic0, s.topic1, s.topic2, s.topic3);
    }

    function applyControl(LogRecord calldata log) private {
        (Action action, uint256 version, uint256 seq, uint112 r0, uint112 r1,) =
            abi.decode(log.data, (Action, uint256, uint256, uint112, uint112, uint256));
        bytes32 id = bytes32(log.topic1);
        if (seq <= lastAppliedControlSeq || seq <= inactiveThroughSeq[id]) return;
        bool activate = action == Action.START || action == Action.RESUME;
        if (!activate && id != activeStrategyId) {
            inactiveThroughSeq[id] = seq;
            return;
        }
        lastAppliedControlSeq = seq;
        if (activate) {
            activeStrategyId = id;
            activeConfigVersion = version;
            activePair = address(SafeCast.toUint160(log.topic2));
            baselineReserve0 = r0;
            baselineReserve1 = r1;
            isStrategyActive = true;
            pendingRiskPause = false;
            cronCycleCounter = 0;
            if (!isCronSubscribed) {
                isCronSubscribed = true;
                subscribe(cronSubSpec);
            }
        } else {
            activeConfigVersion = version;
            isStrategyActive = false;
            pendingRiskPause = false;
            stopCron();
        }
    }

    function react(LogRecord calldata log) external onlySystem {
        SubscriptionSpec memory ctrl = controlSubSpec;
        if (ctrl.target == address(0)) return;
        if (log.chainId == baseChain && log.contractAddress == ctrl.target && log.topic0 == ctrl.topic0) {
            applyControl(log);
            return;
        }
        SubscriptionSpec memory cron = cronSubSpec;
        if (log.chainId != cron.chainId || log.contractAddress != cron.target || log.topic0 != cron.topic0) return;
        if (!isStrategyActive || pendingRiskPause) {
            stopCron();
            return;
        }
        if (log.blockNumber <= lastCronBlock) return;
        lastCronBlock = log.blockNumber;
        bytes memory payload;
        if (cronCycleCounter >= maxCronTriggers) {
            pendingRiskPause = true;
            stopCron();
            payload = abi.encodeCall(
                StrategyVault.onRiskAlert,
                (
                    address(0),
                    activeStrategyId,
                    activeConfigVersion,
                    activePair,
                    RiskType.CRON_BUDGET_C2,
                    cronCycleCounter,
                    maxCronTriggers,
                    log.chainId,
                    log.txHash,
                    log.logIndex
                )
            );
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
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0(baseChain, ctrl.target, callbackGas, payload)
        );
    }
}
