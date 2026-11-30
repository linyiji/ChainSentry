// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {PoolRiskRegistry, IPayable} from "../v2/registry/PoolRiskRegistry.sol";
import {StrategyVaultV2} from "../v2/vault/StrategyVaultV2.sol";
import {Status, Tick, Reason} from "../v2/types/StrategyTypesV2.sol";
import {ISignalAdapter} from "../v2/interfaces/Extensions.sol";
import {Signal, WatchedSource, SentinelPolicy} from "./SentinelTypes.sol";

contract SentinelVault is StrategyVaultV2 {
    constructor(PoolRiskRegistry registry_) StrategyVaultV2(registry_) {}

    function _applyBudgetStop(uint256 id, uint64 cycle, Reason reason) internal override {
        if (reason != Reason.EXTERNAL_RISK && reason != Reason.EXTERNAL_RECALL) {
            super._applyBudgetStop(id, cycle, reason);
            return;
        }
        _transition(id, Status.PAUSED_RISK, cycle, reason);
        if (reason == Reason.EXTERNAL_RECALL) _recallOne(id);
    }
}

interface IReserveSnapshot {
    function getReserves() external view returns (uint112, uint112);
}

contract SentinelSignalRouter is PoolRiskRegistry, ISignalAdapter {
    address public immutable sentinel;
    uint256 public immutable executionChain;
    mapping(address => bool) public authorizedSentinels;
    event SentinelAuthorization(address indexed shard, bool allowed);
    event SourcesBound(
        uint256 indexed id,
        uint32 indexed version,
        bytes32 core,
        bytes32 bundle,
        bytes32 commitment,
        WatchedSource[] sources
    );

    function setSentinel(address shard, bool enabled) external onlyOwner {
        require(shard != address(0));
        authorizedSentinels[shard] = enabled;
        emit SentinelAuthorization(shard, enabled);
    }
    mapping(uint256 => mapping(uint32 => bytes32)) public bundles;
    mapping(uint256 => mapping(uint32 => bytes32)) public commitments;
    mapping(uint256 => uint32) public skipVersion;
    mapping(uint256 => mapping(uint32 => uint64)) public skippedThrough;

    uint8 private constant SKIP_HISTORY = 16;
    uint8 public maxSoftSkipsPerHour = 3;
    struct SkipHistory {
        uint64[16] times;
        uint8 next;
        uint8 count;
    }
    mapping(uint256 => SkipHistory) private skipHistory;
    event SoftSkipLimitChanged(uint8 limit);
    event SoftSkipBudgetReached(uint256 indexed id, uint64 cycle);
    event LocalRiskCleared(bytes32 indexed key, uint256 indexed id);
    struct Anchor {
        uint112 r0;
        uint112 r1;
        uint256 threshold;
    }
    mapping(bytes32 => mapping(bytes32 => Anchor)) private localAnchors;

    function setMaxSoftSkipsPerHour(uint8 limit) external onlyOwner {
        require(limit <= SKIP_HISTORY);
        maxSoftSkipsPerHour = limit;
        emit SoftSkipLimitChanged(limit);
    }

    function _takeSkip(uint256 id) private returns (bool) {
        SkipHistory storage h = skipHistory[id];
        uint8 limit = maxSoftSkipsPerHour;
        if (limit == 0) return false;
        if (h.count >= limit && block.timestamp < uint256(h.times[(h.next + SKIP_HISTORY - limit) % SKIP_HISTORY]) + 1 hours)
            return false;
        h.times[h.next] = uint64(block.timestamp);
        h.next = (h.next + 1) % SKIP_HISTORY;
        if (h.count < SKIP_HISTORY) ++h.count;
        return true;
    }

    struct Reading {
        bytes32 kind;
        uint256 value;
        uint256 atBlock;
    }
    mapping(address => Reading) private readings;
    mapping(bytes32 => mapping(bytes32 => bool)) private allowed;
    mapping(uint256 => address) private executionPair;
    event BundleBound(uint256 indexed strategyId, uint32 version, bytes32 bundle);
    event ExternalTickSkipped(uint256 indexed strategyId, uint32 version, uint64 cycle);
    event SignalCoordinate(bytes32 indexed key, uint256 originTx, uint256 originIndex, uint32 version);
    event CrossChainGuardTriggered(
        uint256 indexed strategyId,
        uint256 indexed originChainId,
        address indexed sourceContract,
        uint256 originBlockNumber,
        uint8 sourceKind,
        uint8 guardAction,
        uint256 observedValue,
        bytes32 crossChainBundleHash
    );

    constructor(IPayable proxy, address guardian, address sentinel_, uint256 baseChain)
        PoolRiskRegistry(proxy, guardian)
    {
        require(sentinel_ != address(0) && baseChain != 0);
        executionChain = baseChain;
        sentinel = sentinel_;
        authorizedSentinels[sentinel_] = true;
        emit SentinelAuthorization(sentinel_, true);
    }

    function computeCrossChainBundleHash(bytes32 core, WatchedSource[] calldata sources)
        external
        view
        returns (bytes32)
    {
        WatchedSource[] memory ordered = sources;
        for (uint256 i = 1; i < ordered.length; ++i) {
            WatchedSource memory item = ordered[i];
            uint256 j = i;
            while (j > 0 && SentinelPolicy.beforeSource(item, ordered[j - 1])) {
                ordered[j] = ordered[j - 1];
                --j;
            }
            ordered[j] = item;
        }
        return SentinelPolicy.bundle(core, ordered, executionChain);
    }

    function bindSources(uint256 id, WatchedSource[] calldata sources) external {
        StrategyVaultV2 v = StrategyVaultV2(payable(address(vault)));
        StrategyVaultV2.Health memory h = v.getVaultHealthSnapshot(id);
        require(h.account.owner == msg.sender && h.account.status == Status.ACTIVE);
        require(bundles[id][h.account.version] == 0 && sources.length > 0);
        bytes32 core = v.computePolicyHash(v.getStrategyParams(id));
        bytes32 commitment = SentinelPolicy.commitment(core, sources);
        commitments[id][h.account.version] = commitment;
        bytes32 bundle = SentinelPolicy.bundle(core, sources, executionChain);
        bundles[id][h.account.version] = bundle;
        executionPair[id] = v.getStrategyParams(id).pair;
        for (uint256 i; i < sources.length; ++i) {
            WatchedSource calldata source = sources[i];
            bytes32 route = keccak256(abi.encode(SentinelPolicy.route(source)));
            allowed[commitment][route] = true;
            if (source.originChainId == executionChain && (source.sourceKind == 0 || source.sourceKind == 2)) {
                localAnchors[commitment][route] = Anchor(source.reference0, source.reference1, source.threshold);
            }
        }
        emit SourcesBound(id, h.account.version, core, bundle, commitment, sources);
        emit BundleBound(id, h.account.version, bundle);
    }

    function _recovered(Signal calldata s, bytes32 route) private view returns (bool) {
        Anchor storage a = localAnchors[s.bundle][route];
        if (a.threshold == 0) return false;
        // A failed local read cannot establish recovery. Keep the committed risk action.
        (bool ok, bytes memory result) = s.source.sourceContract.staticcall{gas: 35000}(
            abi.encodeCall(IReserveSnapshot.getReserves, ())
        );
        if (!ok || result.length < 64) return false;
        (uint256 x, uint256 y) = abi.decode(result, (uint256, uint256));
        if (x > type(uint112).max || y > type(uint112).max) return false;
        if (s.source.sourceKind == 0) {
            uint256 floor = 10000 - a.threshold;
            return x * 10000 > uint256(a.r0) * floor || y * 10000 > uint256(a.r1) * floor;
        }
        uint256 expected = x * a.r1;
        uint256 actual = y * a.r0;
        if (expected == 0) return false;
        uint256 scaled = (actual > expected ? actual - expected : expected - actual) * 10000;
        uint256 quotient = scaled / expected;
        return quotient < a.threshold || (quotient == a.threshold && scaled % expected == 0);
    }

    function applySignal(address reactive_, Signal calldata s) external onlyServiceProvider nonReentrant {
        require(authorizedSentinels[reactive_] && s.bundle != 0 && commitments[s.strategyId][s.version] == s.bundle);
        bytes32 key = keccak256(
            abi.encode(
                address(this), s.source.originChainId, s.originTx, s.originIndex, s.strategyId, s.version, s.source
            )
        );
        bytes32 route = keccak256(abi.encode(s.source));
        require(allowed[s.bundle][route]);
        if (applied[key]) return;
        StrategyVaultV2.Health memory h = StrategyVaultV2(payable(address(vault))).getVaultHealthSnapshot(s.strategyId);
        if (h.account.status != Status.ACTIVE || h.account.version != s.version) return;
        applied[key] = true;
        if (_recovered(s, route)) {
            emit LocalRiskCleared(key, s.strategyId);
            return;
        }
        if (s.source.guardAction == 1) {
            skipVersion[s.strategyId] = s.version;
        } else {
            vault.budgetStop(
                s.strategyId, s.version, 0, s.source.guardAction == 3 ? Reason.EXTERNAL_RECALL : Reason.EXTERNAL_RISK
            );
        }
        readings[executionPair[s.strategyId]] =
            Reading(bytes32(uint256(s.source.sourceKind)), s.observedValue, block.number);
        emit SignalCoordinate(key, s.originTx, s.originIndex, s.version);
        emit CrossChainGuardTriggered(
            s.strategyId,
            s.source.originChainId,
            s.source.sourceContract,
            s.originBlock,
            s.source.sourceKind,
            s.source.guardAction,
            s.observedValue,
            bundles[s.strategyId][s.version]
        );
    }

    function _consumeSkip(Tick calldata t) internal override returns (bool) {
        if (t.cycle != 0 && t.cycle <= skippedThrough[t.id][t.version]) return true;
        if (t.version == 0 || skipVersion[t.id] != t.version) return false;
        StrategyVaultV2 v = StrategyVaultV2(payable(address(vault)));
        StrategyVaultV2.Account memory a = v.getVaultHealthSnapshot(t.id).account;
        if (
            a.status != Status.ACTIVE || a.version != t.version || t.cycle <= a.cycle
                || t.cycle % v.NUM_SLOTS() != t.id % v.NUM_SLOTS() || block.timestamp > t.deadline
                || block.timestamp < a.nextTime
        ) return false;
        delete skipVersion[t.id];
        if (!_takeSkip(t.id)) {
            emit SoftSkipBudgetReached(t.id, t.cycle);
            return false;
        }
        skippedThrough[t.id][t.version] = t.cycle;
        emit ExternalTickSkipped(t.id, t.version, t.cycle);
        return true;
    }

    function readSignal(address pair) external view returns (bytes32, uint256, uint256) {
        Reading storage r = readings[pair];
        return (r.kind, r.value, r.atBlock);
    }
}
