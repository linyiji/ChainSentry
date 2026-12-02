// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {EnumerableSet} from "oz/utils/structs/EnumerableSet.sol";
import {Signal, WatchedSource, SentinelPolicy} from "./SentinelTypes.sol";

import {StrategyVaultV2} from "../v2/vault/StrategyVaultV2.sol";
import {Status, Control, AuditMeta} from "../v2/types/StrategyTypesV2.sol";

interface ISentinelReceiver {
    function applySignal(address sender, Signal calldata signal) external;
}

contract CrossChainSentinelReactive is AbstractReactive, Ownable {
    using EnumerableSet for EnumerableSet.Bytes32Set;
    uint256 public immutable destination;
    uint64 public immutable callbackGas;
    address public router;
    address public vault;
    mapping(uint256 => uint32) public closedVersion;
    mapping(uint256 => uint32) public latestVersion;
    mapping(uint256 => bytes32) public attachedCommitment;

    function ownedRefs(uint256 id, uint256 chain, address target, uint256 topic0) external view returns (uint256 n) {
        for (uint256 i; i < strategy[id].length(); ++i) {
            WatchedSource memory s = watches[strategy[id].at(i)].source;
            if (s.originChainId == chain && s.sourceContract == target && topic(s) == topic0) ++n;
        }
    }

    // Latest dispatch awaiting an authoritative Base Control for the active version.
    mapping(uint256 => bytes32) public pendingHardDispatch;

    struct Watch {
        WatchedSource source;
        uint256 id;
        uint32 version;
        bytes32 bundle;
        uint256 lastBlock;
        uint256 lastIndex;
        uint256 lastDispatchBlock;
    }

    struct Flow {
        uint256 last;
        uint64 occupied;
        int256 total;
        mapping(uint256 => int256) bucket;
    }
    mapping(bytes32 => Flow) private flows;
    mapping(bytes32 => Watch) private watches;
    mapping(bytes32 => EnumerableSet.Bytes32Set) private subscribers;
    mapping(uint256 => EnumerableSet.Bytes32Set) private strategy;
    mapping(bytes32 => bool) public dispatched;
    event RetryRequested(bytes32 indexed payloadHash);
    event Dispatch(bytes32 indexed payloadHash, Signal signal);

    constructor(uint256 base, uint64 gasLimit) Ownable(msg.sender) {
        require(base > 0 && gasLimit > 0);
        destination = base;
        callbackGas = gasLimit;
    }

    function bindRouter(address target, address controlVault) external onlyOwner {
        require(router == address(0) && target != address(0) && controlVault != address(0));
        router = target;
        vault = controlVault;
        SYSTEM.subscribe(
            destination,
            vault,
            uint256(StrategyVaultV2.StrategyControl.selector),
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
    }

    function topic(WatchedSource memory s) public pure returns (uint256) {
        if (s.sourceKind == 0 || s.sourceKind == 2) return uint256(keccak256("Sync(uint112,uint112)"));
        if (s.sourceKind == 1) return uint256(keccak256("Swap(address,uint256,uint256,uint256,uint256,address)"));
        if (s.sourceKind == 4) return uint256(keccak256("UtilizationUpdated(uint16)"));
        return uint256(
            s.vesting ? keccak256("VestingReleased(address,uint256)") : keccak256("Transfer(address,address,uint256)")
        );
    }

    function refCount(uint256 chain, address target, uint256 t) external view returns (uint256) {
        return subscribers[keccak256(abi.encode(chain, target, t))].length();
    }

    function _filter(WatchedSource memory s, bool add) private {
        uint256 t = topic(s);
        if (add) {
            SYSTEM.subscribe(s.originChainId, s.sourceContract, t, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        } else {
            SYSTEM.unsubscribe(s.originChainId, s.sourceContract, t, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
    }

    address public attachOperator;
    event Attached(uint256 indexed id, uint32 indexed version, bytes32 commitment);
    event AttachOperatorChanged(address indexed operator);

    function setAttachOperator(address operator) external onlyOwner {
        attachOperator = operator;
        emit AttachOperatorChanged(operator);
    }

    function attach(uint256 id, uint32 version, bytes32 core, WatchedSource[] calldata sources) external {
        require(msg.sender == owner() || msg.sender == attachOperator, "attach authority");
        bytes32 bundle = SentinelPolicy.commitment(core, sources);
        if (version != 0 && version == latestVersion[id]) {
            require(bundle == attachedCommitment[id], "different commitment");
            return;
        }
        require(
            router != address(0) && version > latestVersion[id] && version > closedVersion[id] && sources.length > 0
        );
        _detach(id);
        latestVersion[id] = version;
        attachedCommitment[id] = bundle;
        for (uint256 i; i < sources.length; ++i) {
            WatchedSource memory s = sources[i];
            bytes32 group = keccak256(abi.encode(s.originChainId, s.sourceContract, topic(s)));
            bytes32 key = keccak256(abi.encode(id, version, i));
            require(subscribers[group].length() < 4, "filter capacity");
            if (subscribers[group].length() == 0) _filter(s, true);
            subscribers[group].add(key);
            strategy[id].add(key);
            watches[key] = Watch(s, id, version, bundle, s.startAfterBlock, type(uint256).max, type(uint256).max);
        }
        emit Attached(id, version, bundle);
    }

    function detach(uint256 id) external onlyOwner {
        _detach(id);
    }

    function _detach(uint256 id) private {
        delete pendingHardDispatch[id];
        while (strategy[id].length() > 0) {
            bytes32 key = strategy[id].at(strategy[id].length() - 1);
            WatchedSource memory s = watches[key].source;
            bytes32 group = keccak256(abi.encode(s.originChainId, s.sourceContract, topic(s)));
            subscribers[group].remove(key);
            strategy[id].remove(key);
            if (subscribers[group].length() == 0) _filter(s, false);
            delete watches[key];
        }
    }

    function react(LogRecord calldata l) external onlySystem {
        if (
            l.chainId == destination && l.contractAddress == vault
                && l.topic0 == uint256(StrategyVaultV2.StrategyControl.selector)
        ) {
            (Control memory c,) = abi.decode(l.data, (Control, AuditMeta));
            uint32 closed = c.status == Status.ACTIVE ? c.version - 1 : c.version;
            if (closed > closedVersion[l.topic1]) {
                closedVersion[l.topic1] = closed;
                if (latestVersion[l.topic1] <= closed) _detach(l.topic1);
            }
            return;
        }
        bytes32[] memory keys = subscribers[keccak256(abi.encode(l.chainId, l.contractAddress, l.topic0))].values();
        // Evaluate stronger actions first if Sync feeds both depth and peg rules.
        for (uint256 i = 1; i < keys.length; ++i) {
            bytes32 k = keys[i];
            uint256 j = i;
            while (j > 0 && watches[keys[j - 1]].source.guardAction < watches[k].source.guardAction) {
                keys[j] = keys[j - 1];
                --j;
            }
            keys[j] = k;
        }
        uint256[4] memory hardIds;
        uint256 hardCount;
        for (uint256 i; i < keys.length; ++i) {
            bytes32 key = keys[i];
            Watch storage w = watches[key];
            if (
                w.version == 0 || l.blockNumber < w.lastBlock
                    || (l.blockNumber == w.lastBlock && l.logIndex <= w.lastIndex)
            ) continue;
            (bool hit, uint256 value) = _measure(key, w.source, l);
            w.lastBlock = l.blockNumber;
            w.lastIndex = l.logIndex;
            // Each watch has its own version, source and action. Stronger watches stay independent.
            if (!hit) continue;
            bool preempted;
            for (uint256 j; j < hardCount; ++j) {
                if (hardIds[j] == w.id) preempted = true;
            }
            if (preempted && w.source.guardAction == 1) continue;
            if (w.source.guardAction == 1) {
                if (w.lastDispatchBlock == l.blockNumber) continue;
                w.lastDispatchBlock = l.blockNumber;
            }
            Signal memory signal = Signal(
                w.id, w.version, w.bundle, SentinelPolicy.route(w.source), l.blockNumber, l.txHash, l.logIndex, value
            );
            bytes32 hash = keccak256(abi.encode(signal));
            dispatched[hash] = true;
            _send(signal);
            emit Dispatch(hash, signal);
            if (signal.source.guardAction >= 2) {
                pendingHardDispatch[signal.strategyId] = hash;
                hardIds[hardCount++] = signal.strategyId;
            }
        }
    }

    function retry(Signal calldata signal) external onlyOwner {
        bytes32 hash = keccak256(abi.encode(signal));
        require(dispatched[hash]);
        _send(signal);
        emit RetryRequested(hash);
    }

    function _send(Signal memory signal) private {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0(
                destination, router, callbackGas, abi.encodeCall(ISentinelReceiver.applySignal, (address(0), signal))
            )
        );
    }

    function _measure(bytes32 key, WatchedSource storage s, LogRecord calldata l) private returns (bool, uint256) {
        uint256 value;
        if (s.sourceKind == 0 || s.sourceKind == 2) {
            if (l.data.length != 64) return (false, 0);
            (uint256 a, uint256 b) = abi.decode(l.data, (uint256, uint256));
            if (a > type(uint112).max || b > type(uint112).max) return (false, 0);
            if (s.sourceKind == 0) {
                uint256 x = a < s.reference0 ? (s.reference0 - a) * 10000 / s.reference0 : 0;
                uint256 y = b < s.reference1 ? (s.reference1 - b) * 10000 / s.reference1 : 0;
                value = x < y ? x : y;
            } else {
                uint256 expected = a * s.reference1;
                uint256 actual = b * s.reference0;
                if (expected == 0) return (true, type(uint256).max);
                uint256 delta = actual > expected ? actual - expected : expected - actual;
                // Compare the unrounded deviation to an integer threshold.
                value = delta * 10000 / expected;
                return (value > s.threshold || (value == s.threshold && mulmod(delta, 10000, expected) != 0), value);
            }
        } else if (s.sourceKind == 1) {
            if (l.data.length != 128) return (false, 0);
            (, uint256 sold,, uint256 bought) = abi.decode(l.data, (uint256, uint256, uint256, uint256));
            if (sold > type(uint112).max || bought > type(uint112).max) return (false, 0);
            if (sold >= s.threshold && s.guardAction >= 2) return (true, sold);
            int256 net = _netFlow(flows[key], l.blockNumber, int256(sold) - int256(bought));
            value = net > int256(sold) ? uint256(net) : sold;
        } else {
            if (l.data.length != 32 || (s.sourceKind == 3 && !s.vesting && l.topic1 != 0)) return (false, 0);
            value = abi.decode(l.data, (uint256));
            if (s.sourceKind == 4 && value > 10000) return (false, 0);
        }
        return (value >= s.threshold, value);
    }

    // Evict only occupied buckets crossed since the previous ordered log.
    function _netFlow(Flow storage flow, uint256 height, int256 delta) private returns (int256) {
        uint64 mask = flow.occupied;
        int256 total = flow.total;
        uint256 elapsed = height - flow.last;
        if (elapsed >= 40) {
            total = 0;
            mask = 0;
        } else {
            for (uint256 step = 1; step <= elapsed && mask != 0; ++step) {
                uint256 expired = (flow.last + step) % 40;
                uint64 bit = uint64(1 << expired);
                if ((mask & bit) != 0) {
                    total -= flow.bucket[expired];
                    mask &= ~bit;
                }
            }
        }
        uint256 slot = height % 40;
        uint64 current = uint64(1 << slot);
        flow.bucket[slot] = (mask & current) == 0 ? delta : flow.bucket[slot] + delta;
        flow.occupied = mask | current;
        flow.last = height;
        flow.total = total + delta;
        return total + delta;
    }
}
