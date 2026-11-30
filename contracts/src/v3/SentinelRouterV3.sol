// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {TestAMMPair} from "../amm/TestAMMPair.sol";
import "./StrategyVaultV3.sol";
import {AbstractCallback, IPayable} from "omni/base/AbstractCallback.sol";
import {Signal, SignalSource, SentinelPolicy} from "../v22/SentinelTypes.sol";
import {SlotTicket, Observation} from "../v2/types/StrategyTypesV2.sol";

contract SentinelRouterV3 is AbstractCallback, Ownable, ReentrancyGuard, IBindingV3 {
    StrategyVaultV3 public vault;
    mapping(address => bool) public authorizedSentinels;
    mapping(uint256 => mapping(uint32 => bool)) public attached;
    mapping(uint256 => mapping(uint32 => bytes32)) public commitments;
    mapping(bytes32 => mapping(bytes32 => WatchedSource)) private routes;
    mapping(bytes32 => bool) public consumed;
    mapping(uint256 => uint32) private skipVersion;
    mapping(uint256 => uint64[16]) private skipped;
    mapping(uint256 => uint8) private cursor;
    mapping(uint256 => mapping(uint32 => uint64)) private latestTicket;
    mapping(address => uint64) public latestEpoch;
    mapping(address => uint256[]) private adapterPositions;
    mapping(address => uint256) private remaining;
    mapping(address => uint64) private recallPage;
    event YieldRecallPage(address indexed adapter, uint64 indexed page, uint256 pagesLeft, uint256 positionsRemaining);
    event RecallDeferred(address indexed adapter, uint256 indexed id);
    uint8 public maxSoftSkipsPerHour = 3;
    event BindingRequested(
        uint256 indexed id, uint32 version, bytes32 core, bytes32 commitment, WatchedSource[] sources
    );
    event BindingConfirmed(uint256 indexed id, uint32 version, bytes32 commitment);
    event LocalRiskCleared(bytes32 indexed key, uint256 id);
    event ExternalTickSkipped(uint256 indexed id, uint64 cycle);
    event SoftSkipBudgetReached(uint256 indexed id, uint64 cycle);

    constructor(IPayable proxy, address primary, address sentinel)
        AbstractCallback(proxy, primary)
        Ownable(msg.sender)
    {
        require(address(proxy) != address(0) && primary != address(0) && sentinel != address(0) && primary != sentinel);
        authorizedSentinels[sentinel] = true;
    }

    function bindVault(StrategyVaultV3 v) external onlyOwner {
        require(address(vault) == address(0) && address(v.executor()) == address(this));
        vault = v;
    }

    function setSentinel(address shard, bool allowed) external onlyOwner {
        require(shard != address(0) && shard != _CALLBACK_SENDER);
        authorizedSentinels[shard] = allowed;
    }

    function setMaxSoftSkipsPerHour(uint8 n) external onlyOwner {
        require(n <= 16);
        maxSoftSkipsPerHour = n;
    }

    function bindSourcesFor(uint256 id, address expectedFunder, WatchedSource[] calldata sources) external {
        require(msg.sender == address(vault) && expectedFunder == vault.policy(id).funder && sources.length > 0);
        PositionV3 memory p = vault.position(id);
        bytes32 commitment = SentinelPolicy.commitment(p.policyHash, sources);
        address adapter = vault.policy(id).yieldAdapter;
        if (p.version == 1 && adapter != address(0)) adapterPositions[adapter].push(id);
        for (uint256 i; i < sources.length; i++) {
            routes[commitment][keccak256(abi.encode(SentinelPolicy.route(sources[i])))] = sources[i];
        }
        commitments[id][p.version] = commitment;
        emit BindingRequested(id, p.version, p.policyHash, commitment, sources);
    }

    function confirmBinding(address reactive_, uint256 id, uint32 version, bytes32 commitment)
        external
        onlyServiceProvider
    {
        require(authorizedSentinels[reactive_] && commitment != 0 && commitment == commitments[id][version]);
        PositionV3 memory p = vault.position(id);
        if (p.status != Status.ACTIVE || p.version != version || attached[id][version]) return;
        attached[id][version] = true;
        emit BindingConfirmed(id, version, commitment);
    }

    function _localClear(WatchedSource storage s) private view returns (bool) {
        if (s.originChainId != block.chainid || (s.sourceKind != 0 && s.sourceKind != 2)) return false;
        (bool ok, bytes memory data) =
            s.sourceContract.staticcall(abi.encodeWithSelector(TestAMMPair.getReserves.selector));
        if (!ok || data.length < 64) return false;
        (uint256 a, uint256 b) = abi.decode(data, (uint256, uint256));
        if (a > type(uint112).max || b > type(uint112).max) return false;
        if (s.sourceKind == 0) {
            return uint256(a) * 10000 > uint256(s.reference0) * (10000 - s.threshold)
                || uint256(b) * 10000 > uint256(s.reference1) * (10000 - s.threshold);
        }
        uint256 expected = uint256(a) * s.reference1;
        uint256 actual = uint256(b) * s.reference0;
        if (expected == 0) return false;
        uint256 scaled = (actual > expected ? actual - expected : expected - actual) * 10000;
        return scaled / expected < s.threshold || (scaled / expected == s.threshold && scaled % expected == 0);
    }

    function applySignal(address reactive_, Signal calldata signal) external onlyServiceProvider nonReentrant {
        require(
            authorizedSentinels[reactive_] && signal.bundle != 0
                && commitments[signal.strategyId][signal.version] == signal.bundle
        );
        WatchedSource storage src = routes[signal.bundle][keccak256(abi.encode(signal.source))];
        require(src.sourceContract != address(0) && signal.originBlock > src.startAfterBlock);
        PositionV3 memory p = vault.position(signal.strategyId);
        bytes32 key = keccak256(
            abi.encode(signal.strategyId, signal.version, signal.source, signal.originTx, signal.originIndex)
        );
        if (p.status != Status.ACTIVE || p.version != signal.version || consumed[key]) return;
        consumed[key] = true;
        if (_localClear(src)) {
            emit LocalRiskCleared(key, signal.strategyId);
            return;
        }
        if (src.guardAction == 1) {
            skipVersion[signal.strategyId] = signal.version;
            return;
        }
        if (src.guardAction == 3) {
            address adapter = vault.policy(signal.strategyId).yieldAdapter;
            if (src.sourceKind == 4 && adapter == src.sourceContract && src.originChainId == block.chainid) {
                bytes32 alarm = keccak256(abi.encode("adapter", adapter, signal.originTx, signal.originIndex));
                if (!consumed[alarm]) {
                    consumed[alarm] = true;
                    _freezeAndPage(adapter);
                }
                return;
            }
            if (adapter != address(0)) {
                vault.markPositionDeRisked(signal.strategyId);
                try vault.recallIdleYield(signal.strategyId) {}
                catch {
                    emit RecallDeferred(adapter, signal.strategyId);
                }
            }
        }
        vault.budgetStop(signal.strategyId, signal.version);
    }

    function _skip(Tick calldata t) private returns (bool) {
        if (skipVersion[t.id] != t.version) return false;
        skipVersion[t.id] = 0;
        uint64[16] storage times = skipped[t.id];
        uint256 used;
        for (uint256 i; i < 16; i++) {
            if (times[i] != 0 && uint256(times[i]) + 1 hours > block.timestamp) ++used;
        }
        if (used >= maxSoftSkipsPerHour) {
            emit SoftSkipBudgetReached(t.id, t.cycle);
            return false;
        }
        times[cursor[t.id]] = uint64(block.timestamp);
        cursor[t.id] = (cursor[t.id] + 1) % 16;
        emit ExternalTickSkipped(t.id, t.cycle);
        return true;
    }

    function onSlotTick(address reactive_, SlotTicket[] calldata tickets)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        require(tickets.length > 0 && tickets.length <= 4);
        for (uint256 i; i < tickets.length; i++) {
            Tick calldata t = tickets[i].tick;
            PositionV3 memory p = vault.position(t.id);
            if (
                p.version != t.version || p.status != Status.ACTIVE || !attached[t.id][t.version]
                    || t.cycle <= latestTicket[t.id][t.version] || t.cycle <= p.lastCycle
                    || t.deadline < block.timestamp || block.timestamp < p.nextAt
            ) continue;
            if (
                address(IDexAdapter(vault.policy(t.id).dex).pair()) != tickets[i].pair
                    || latestEpoch[tickets[i].pair] < tickets[i].epoch
            ) continue;
            bytes32 key = keccak256(abi.encode("tick", t.id, t.version, t.cycle));
            if (consumed[key]) continue;
            consumed[key] = true;
            latestTicket[t.id][t.version] = t.cycle;
            if (tickets[i].stop != Reason.NONE) {
                vault.budgetStop(t.id, t.version);
            } else if (!_skip(t)) {
                StrategyParamsV3 memory policy = vault.policy(t.id);
                if (policy.yieldAdapter != address(0) && p.recallEpoch < vault.recallEpoch(policy.yieldAdapter)) {
                    vault.recallIdleYield(t.id);
                }
                vault.executeTick(t);
                if (policy.yieldAdapter != address(0) && p.yieldStatus == YieldStatus.DE_RISKED) {
                    try vault.tryRecoverFromDeRisk(t.id) returns (bool) {} catch {}
                }
            }
        }
    }

    function onYieldRecall(address reactive_, address adapter, bytes32 origin)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        bytes32 key = keccak256(abi.encode("recall", adapter, origin));
        if (consumed[key]) return;
        consumed[key] = true;
        _freezeAndPage(adapter);
    }

    function _freezeAndPage(address adapter) private {
        vault.freezeAdapter(adapter);
        remaining[adapter] = adapterPositions[adapter].length;
        _recallPage(adapter);
    }

    function onPoolRisk(address reactive_, address pair, Observation calldata o, bytes32 origin)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
    {
        bytes32 key = keccak256(abi.encode("pool", pair, origin));
        if (consumed[key]) return;
        require(o.epoch == latestEpoch[pair] + 1);
        consumed[key] = true;
        latestEpoch[pair] = o.epoch;
    }

    function onBudgetStop(address reactive_, uint256 id, uint32 version, uint64 cycle, Reason reason, bytes32 origin)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
    {
        require(reason != Reason.NONE);
        bytes32 key = keccak256(abi.encode("stop", id, version, cycle, origin));
        if (consumed[key]) return;
        consumed[key] = true;
        vault.budgetStop(id, version);
    }

    function onYieldRecallPage(address reactive_, address adapter, uint64 expected, bytes32)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        if (recallPage[adapter] == expected && remaining[adapter] > 0) _recallPage(adapter);
    }

    function _recallPage(address adapter) private {
        uint256[] storage ids = adapterPositions[adapter];
        uint256 end = remaining[adapter];
        uint256 start = end > 2 ? end - 2 : 0;
        while (end > start) {
            uint256 index = --end;
            uint256 id = ids[index];
            PositionV3 memory p = vault.position(id);
            if (p.shares == 0 && (p.status == Status.CANCELLED || p.status == Status.COMPLETED_CLAIMABLE)) {
                ids[index] = ids[ids.length - 1];
                ids.pop();
                continue;
            }
            try vault.recallIdleYield(id) {}
            catch {
                emit RecallDeferred(adapter, id);
            }
        }
        remaining[adapter] = start;
        emit YieldRecallPage(adapter, ++recallPage[adapter], (start + 1) / 2, start);
    }
}
