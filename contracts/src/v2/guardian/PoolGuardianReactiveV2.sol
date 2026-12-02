// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IYieldAdapter} from "../interfaces/IYieldAdapter.sol";
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {EnumerableSet} from "oz/utils/structs/EnumerableSet.sol";
import {Math} from "oz/utils/math/Math.sol";
import {StrategyVaultV2} from "../vault/StrategyVaultV2.sol";
import {PoolRiskRegistry} from "../registry/PoolRiskRegistry.sol";
import {TestAMMPair} from "../../amm/TestAMMPair.sol";
import {SubscriptionSpec} from "../../libraries/StrategyTypes.sol";
import {RiskMath} from "../../libraries/RiskMath.sol";
import "../types/StrategyTypesV2.sol";

contract PoolGuardianReactiveV2 is AbstractReactive, Ownable {
    using EnumerableSet for EnumerableSet.UintSet;
    uint256 private immutable UTIL = uint256(IYieldAdapter.UtilizationUpdated.selector);
    uint256 public immutable baseChain;
    uint64 public immutable callbackGas;
    address public vault;
    address public registry;
    SubscriptionSpec private cron;
    mapping(bytes32 => SubscriptionSpec) private filters;
    mapping(bytes32 => bool) public installed;
    mapping(address => uint256) public activeCountByPool;
    mapping(address => uint256) public yieldRefs;
    mapping(address => bool) public recallRequested;
    mapping(address => bool) public recallPassOpen;
    mapping(address => uint64) public lastRecallPage;
    uint256 public recallPasses;
    mapping(address => EnumerableSet.UintSet) private poolMembers;
    uint256 public activePools;
    uint64 public cycle;
    uint256 private lastCronBlock;

    struct Member {
        uint32 version;
        uint64 seq;
        address pair;
        address yieldAdapter;
        bool active;
        uint256 startCount;
        uint32 eventQuota;
        uint32 ticksLeft;
        uint256 activationIndex;
    }

    struct Water {
        uint64 epoch;
        uint112 baseline0;
        uint112 baseline1;
        uint112 current0;
        uint112 current1;
        uint256 maxDrawdownBps;
        uint256 maxSingleSellRaw;
        uint256 rollingNetSellRaw;
        uint256 eventCount;
        uint256 sourceBlock;
        uint256 sourceIndex;
        uint64 generation;
        uint256 activationBlock;
        uint256 activationIndex;
        uint256 budgetThrough;
        bool feedSuspended;
    }

    struct Flow {
        uint256 height;
        uint256 firstIndex;
        uint256 buy;
        uint256 sell;
        uint64 generation;
    }

    struct Snapshot {
        Water risk;
        Member member;
        uint256 activeCount;
        bytes32[3] hashes;
        bool[3] physical;
        Tank systemTank;
        uint256 chain;
        uint256 atBlock;
        uint256 atTime;
    }
    mapping(uint256 => Member) public members;
    mapping(address => Water) private waters;
    mapping(address => Flow[PRESSURE_WINDOW_BLOCKS]) private windows;
    mapping(uint256 => EnumerableSet.UintSet) private slots;
    mapping(bytes32 => bool) private seen;
    mapping(bytes32 => bytes32) public pendingPayloadHash;
    event PoolSubscriptionUpdated(
        address indexed target, bytes32 indexed filterHash, bool enabled, SubscriptionSpec spec
    );
    event StrategyControlRejected(uint256 indexed id, uint64 received, uint64 applied, AuditMeta meta);
    event PoolRiskDispatched(address indexed pair, bytes32 indexed key, Observation observation);
    event SourceObserved(
        bytes32 indexed key,
        address indexed emitter,
        uint256 indexed chainId,
        uint256 sourceBlock,
        bytes32 blockHash,
        bytes32 transactionHash,
        uint256 logIndex
    );
    event YieldRecallRequested(bytes32 indexed key, address indexed adapter, uint16 utilizationBps);
    event Dispatch(bytes32 indexed key, bytes payload);
    event MonitorExpired(uint256 indexed id, Reason reason);

    constructor(uint256 base, address emitter, uint256 topic, uint64 gasLimit) Ownable(msg.sender) {
        require(base != 0 && emitter != address(0) && topic != 0 && gasLimit > 0);
        baseChain = base;
        callbackGas = gasLimit;
        cron = _spec(block.chainid, emitter, topic);
    }

    address public attachOperator;
    event AttachOperatorChanged(address indexed operator);

    function setAttachOperator(address operator) external onlyOwner {
        attachOperator = operator;
        emit AttachOperatorChanged(operator);
    }

    // Membership and version are authoritative only after the Base StrategyControl event.
    function syncAttachedPool(uint256 id, uint32 version) external {
        require(msg.sender == attachOperator && staticProvisioning);
        Member storage member = members[id];
        require(member.active && member.version == version && member.pair != address(0));
        require(!waters[member.pair].feedSuspended);
        _pair(member.pair, true);
    }

    function bind(address origin, address destination) external onlyOwner {
        require(vault == address(0) && origin != address(0) && destination != address(0));
        vault = origin;
        registry = destination;
        _set(_spec(baseChain, origin, uint256(StrategyVaultV2.StrategyControl.selector)), true);
    }

    bool public staticProvisioning;

    function initCron() external onlyOwner {
        require(vault != address(0));
        staticProvisioning = true;
        _set(cron, true);
    }

    function deprovisionCron() external onlyOwner {
        require(activePools == 0);
        _set(cron, false);
    }

    function provisionPool(address pair) external onlyOwner {
        require(staticProvisioning && pair != address(0));
        _pair(pair, true);
    }

    function deprovisionPool(address pair) external onlyOwner {
        require(activeCountByPool[pair] == 0);
        _pair(pair, false);
    }

    function provisionYield(address adapter, bool enable) external onlyOwner {
        require(staticProvisioning && adapter != address(0) && !recallRequested[adapter]);
        require(enable || yieldRefs[adapter] == 0);
        _set(_spec(baseChain, adapter, UTIL), enable);
    }

    function _startFilter(SubscriptionSpec memory spec) private {
        if (staticProvisioning) require(installed[keccak256(abi.encode(spec))], "provision filter");
        else _set(spec, true);
    }

    function _startPair(address pair) private {
        _startFilter(_spec(baseChain, pair, uint256(TestAMMPair.Sync.selector)));
        _startFilter(_spec(baseChain, pair, uint256(TestAMMPair.Swap.selector)));
    }

    function _spec(uint256 chain, address target, uint256 topic) private pure returns (SubscriptionSpec memory) {
        return SubscriptionSpec(chain, target, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _set(SubscriptionSpec memory s, bool enable) private {
        bytes32 h = keccak256(abi.encode(s));
        if (installed[h] == enable) return;
        if (enable) {
            filters[h] = s;
            SYSTEM.subscribe(s.chainId, s.target, s.topic0, s.topic1, s.topic2, s.topic3);
        } else {
            s = filters[h];
            SYSTEM.unsubscribe(s.chainId, s.target, s.topic0, s.topic1, s.topic2, s.topic3);
        }
        installed[h] = enable;
        emit PoolSubscriptionUpdated(s.target, h, enable, s);
    }

    function _pair(address pair, bool enable) private {
        _set(_spec(baseChain, pair, uint256(TestAMMPair.Sync.selector)), enable);
        _set(_spec(baseChain, pair, uint256(TestAMMPair.Swap.selector)), enable);
    }

    function _remove(uint256 id, Member storage m) private {
        slots[id % 32].remove(id);
        m.active = false;
        poolMembers[m.pair].remove(id);
        Water storage w = waters[m.pair];
        if (--activeCountByPool[m.pair] == 0) {
            if (!w.feedSuspended) _pair(m.pair, false);
            if (--activePools == 0) _set(cron, false);
        } else if (w.budgetThrough == m.startCount + m.eventQuota) {
            uint256 maxEnd;
            EnumerableSet.UintSet storage live = poolMembers[m.pair];
            for (uint256 i; i < live.length(); i++) {
                Member storage other = members[live.at(i)];
                maxEnd = Math.max(maxEnd, other.startCount + other.eventQuota);
            }
            w.budgetThrough = maxEnd;
        }
    }

    function _control(LogRecord calldata l) private {
        uint256 id = l.topic1;
        address pair = address(uint160(l.topic2));
        Member storage m = members[id];
        (Control memory c, AuditMeta memory meta) = abi.decode(l.data, (Control, AuditMeta));
        if (c.seq <= m.seq || (c.status == Status.ACTIVE && !m.active && slots[id % 32].length() >= 4)) {
            meta.reasonCode = c.seq <= m.seq ? Reason.STALE : Reason.CAPACITY;
            emit StrategyControlRejected(id, c.seq, m.seq, meta);
            return;
        }
        if (m.active && c.status != Status.ACTIVE) _remove(id, m);
        if (m.yieldAdapter != c.yieldAdapter) {
            if (m.yieldAdapter != address(0) && --yieldRefs[m.yieldAdapter] == 0 && !recallRequested[m.yieldAdapter]) {
                _set(_spec(baseChain, m.yieldAdapter, UTIL), false);
            }
            if (c.yieldAdapter != address(0) && yieldRefs[c.yieldAdapter]++ == 0 && !recallRequested[c.yieldAdapter]) {
                _startFilter(_spec(baseChain, c.yieldAdapter, UTIL));
            }
        }
        m.seq = c.seq;
        m.version = c.version;
        m.yieldAdapter = c.yieldAdapter;
        m.pair = pair;
        if (c.status != Status.ACTIVE) return;
        Water storage w = waters[pair];
        if (!m.active && activeCountByPool[pair]++ == 0) {
            _startPair(pair);
            if (activePools++ == 0) _startFilter(cron);
            ++w.generation;
            w.activationBlock = l.blockNumber;
            w.activationIndex = l.logIndex;
            w.budgetThrough = 0;
            w.feedSuspended = false;
            w.baseline0 = c.baseline0;
            w.baseline1 = c.baseline1;
            w.current0 = c.baseline0;
            w.current1 = c.baseline1;
            w.sourceBlock = l.blockNumber;
            w.sourceIndex = l.logIndex;
            w.maxDrawdownBps = 0;
            w.maxSingleSellRaw = 0;
            w.rollingNetSellRaw = 0;
        }
        if (w.feedSuspended) {
            _startPair(pair);
            w.feedSuspended = false;
        }
        w.budgetThrough = Math.max(w.budgetThrough, w.eventCount + c.eventBudget);
        poolMembers[pair].add(id);
        m.active = true;
        m.activationIndex = l.logIndex;
        m.startCount = w.eventCount;
        m.eventQuota = c.eventBudget;
        m.ticksLeft = c.cronBudget;
        slots[id % 32].add(id);
    }

    mapping(bytes32 => uint64) public requestGas;

    function _dispatch(bytes32 key, bytes memory payload) private {
        _dispatchWithGas(key, payload, callbackGas);
    }

    function _dispatchWithGas(bytes32 key, bytes memory payload, uint64 limit) private {
        pendingPayloadHash[key] = keccak256(payload);
        requestGas[key] = limit;
        SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0(baseChain, registry, limit, payload));
        emit Dispatch(key, payload);
    }

    function retry(bytes32 key, bytes calldata payload) external onlyOwner {
        require(pendingPayloadHash[key] == keccak256(payload));
        _dispatchWithGas(key, payload, requestGas[key]);
    }

    function _tick(bytes32 key) private {
        ++cycle;
        uint256[] memory ids = slots[cycle % 32].values();
        if (ids.length == 0) return;
        SlotTicket[] memory tickets = new SlotTicket[](ids.length);
        for (uint256 i; i < ids.length; i++) {
            uint256 id = ids[i];
            Member storage m = members[id];
            Water storage w = waters[m.pair];
            Reason stop = Reason.NONE;
            if (w.eventCount - m.startCount > m.eventQuota) stop = Reason.EVENT_BUDGET;
            else if (m.ticksLeft == 0) stop = Reason.CRON_BUDGET;
            tickets[i] = SlotTicket(
                Tick(id, m.version, cycle, uint64(block.timestamp + 600), key, m.activationIndex), m.pair, w.epoch, stop
            );
            if (stop != Reason.NONE) {
                _remove(id, m);
                emit MonitorExpired(id, stop);
            } else {
                --m.ticksLeft;
            }
        }
        _dispatchWithGas(
            key, abi.encodeCall(PoolRiskRegistry.onSlotTick, (address(0), tickets)), callbackGas * uint64(ids.length)
        );
    }

    function _pressure(address pair, Water storage w, Observation memory o) private {
        Flow storage f = windows[pair][o.sourceBlock % PRESSURE_WINDOW_BLOCKS];
        if (f.height != o.sourceBlock || f.generation != w.generation) {
            f.height = o.sourceBlock;
            f.firstIndex = o.sourceIndex;
            f.generation = w.generation;
            f.buy = 0;
            f.sell = 0;
        }
        f.buy += o.buy;
        f.sell += o.sell;
        uint256 buys;
        uint256 sells;
        o.windowStart = o.sourceBlock;
        o.windowStartIndex = f.firstIndex;
        for (uint256 i; i < PRESSURE_WINDOW_BLOCKS; i++) {
            Flow storage v = windows[pair][i];
            if (v.generation == w.generation && v.height <= o.sourceBlock && o.sourceBlock - v.height < PRESSURE_WINDOW_BLOCKS) {
                buys += v.buy;
                sells += v.sell;
                if (v.height < o.windowStart) {
                    o.windowStart = v.height;
                    o.windowStartIndex = v.firstIndex;
                }
            }
        }
        o.netSell = sells > buys ? sells - buys : 0;
        w.rollingNetSellRaw = o.netSell;
    }

    function _market(LogRecord calldata l, bytes32 key) private {
        address pair = l.contractAddress;
        Water storage w = waters[pair];
        if (
            w.feedSuspended || l.blockNumber < w.activationBlock
                || (l.blockNumber == w.activationBlock && l.logIndex <= w.activationIndex)
        ) return;
        if (w.eventCount >= w.budgetThrough) {
            ++w.eventCount;
            w.feedSuspended = true;
            _pair(pair, false);
            return;
        }
        Observation memory o;
        o.epoch = ++w.epoch;
        o.generation = w.generation;
        o.sourceBlock = l.blockNumber;
        o.sourceIndex = l.logIndex;
        o.sourceTx = bytes32(l.txHash);
        o.sourceBlockHash = bytes32(l.blockHash);
        o.gap = l.blockNumber < w.sourceBlock || (l.blockNumber == w.sourceBlock && l.logIndex <= w.sourceIndex);
        if (!o.gap) {
            w.sourceBlock = l.blockNumber;
            w.sourceIndex = l.logIndex;
        }
        ++w.eventCount;
        if (l.topic0 == uint256(TestAMMPair.Sync.selector)) {
            (o.reserve0, o.reserve1) = abi.decode(l.data, (uint112, uint112));
            w.current0 = o.reserve0;
            w.current1 = o.reserve1;
            w.maxDrawdownBps = Math.max(
                w.maxDrawdownBps,
                RiskMath.calcDualSideLiquidityDropBps(w.baseline0, w.baseline1, o.reserve0, o.reserve1)
            );
        } else {
            (, o.sell,, o.buy) = abi.decode(l.data, (uint256, uint256, uint256, uint256));
            w.maxSingleSellRaw = Math.max(w.maxSingleSellRaw, o.sell);
            if (!o.gap) _pressure(pair, w, o);
        }
        _dispatch(key, abi.encodeCall(PoolRiskRegistry.onPoolRisk, (address(0), pair, o, key)));
        emit PoolRiskDispatched(pair, key, o);
    }

    function react(LogRecord calldata l) external onlySystem {
        bytes32 key = keccak256(abi.encode(address(this), l.chainId, l.txHash, l.logIndex, l.topic0));
        if (
            l.chainId == baseChain && l.contractAddress == vault
                && l.topic0 == uint256(StrategyVaultV2.StrategyControl.selector)
        ) {
            _control(l);
            return;
        }
        if (l.chainId == baseChain && activeCountByPool[l.contractAddress] == 0 &&
            (l.topic0 == uint256(TestAMMPair.Sync.selector) || l.topic0 == uint256(TestAMMPair.Swap.selector))) return;
        if (activePools == 0 && l.chainId == cron.chainId && l.contractAddress == cron.target && l.topic0 == cron.topic0) return;
        if (seen[key]) return;
        emit SourceObserved(
            key, l.contractAddress, l.chainId, l.blockNumber, bytes32(l.blockHash), bytes32(l.txHash), l.logIndex
        );
        seen[key] = true;
        if (l.chainId == cron.chainId && l.contractAddress == cron.target && l.topic0 == cron.topic0) {
            if (activePools != 0 && l.blockNumber > lastCronBlock) {
                lastCronBlock = l.blockNumber;
                _tick(key);
            }
            return;
        }
        if (l.chainId != baseChain) return;
        if (l.contractAddress == registry && l.topic0 == uint256(PoolRiskRegistry.YieldRecallPage.selector)) {
            address adapter = address(uint160(l.topic1));
            uint64 page = uint64(l.topic2);
            if (!recallPassOpen[adapter] || page <= lastRecallPage[adapter]) return;
            lastRecallPage[adapter] = page;
            (uint256 left,) = abi.decode(l.data, (uint256, uint256));
            if (left == 0) {
                recallPassOpen[adapter] = false;
                if (--recallPasses == 0) _set(_spec(baseChain, registry, l.topic0), false);
            } else {
                _dispatch(key, abi.encodeCall(PoolRiskRegistry.onYieldRecallPage, (address(0), adapter, page, key)));
            }
            return;
        }

        if (
            l.topic0 == UTIL && yieldRefs[l.contractAddress] != 0 && !recallRequested[l.contractAddress]
                && abi.decode(l.data, (uint16)) >= 9000
        ) {
            emit YieldRecallRequested(key, l.contractAddress, abi.decode(l.data, (uint16)));
            recallRequested[l.contractAddress] = true;
            recallPassOpen[l.contractAddress] = true;
            if (recallPasses++ == 0) {
                _set(_spec(baseChain, registry, uint256(PoolRiskRegistry.YieldRecallPage.selector)), true);
            }
            _set(_spec(baseChain, l.contractAddress, UTIL), false);
            _dispatch(key, abi.encodeCall(PoolRiskRegistry.onYieldRecall, (address(0), l.contractAddress, key)));
            return;
        }
        if (
            activeCountByPool[l.contractAddress] != 0
                && (l.topic0 == uint256(TestAMMPair.Sync.selector) || l.topic0 == uint256(TestAMMPair.Swap.selector))
        ) _market(l, key);
    }

    function getSubscriptionFilter(address pair, uint8 kind)
        external
        view
        returns (SubscriptionSpec memory spec, bytes32 hash, bool active)
    {
        if (kind == 0) {
            spec = cron;
        } else if (kind == 1) {
            spec = _spec(baseChain, pair, uint256(TestAMMPair.Sync.selector));
        } else if (kind == 2) {
            spec = _spec(baseChain, pair, uint256(TestAMMPair.Swap.selector));
        } else if (kind == 3) {
            spec = _spec(baseChain, pair, UTIL);
        } else {
            require(kind == 4);
            spec = _spec(baseChain, vault, uint256(StrategyVaultV2.StrategyControl.selector));
        }
        hash = keccak256(abi.encode(spec));
        active = installed[hash];
    }

    function lastAppliedControlSeq(uint256 id) external view returns (uint64) {
        return members[id].seq;
    }

    function getPoolMonitorSnapshot(address pair, uint256 id) external view returns (Snapshot memory s) {
        s.risk = waters[pair];
        s.member = members[id];
        s.activeCount = activeCountByPool[pair];
        s.hashes = [
            keccak256(abi.encode(cron)),
            keccak256(abi.encode(_spec(baseChain, pair, uint256(TestAMMPair.Sync.selector)))),
            keccak256(abi.encode(_spec(baseChain, pair, uint256(TestAMMPair.Swap.selector))))
        ];
        for (uint256 i; i < 3; i++) {
            s.physical[i] = installed[s.hashes[i]];
        }
        s.systemTank = Tanks.read(address(SYSTEM), address(this));
        s.chain = block.chainid;
        s.atBlock = block.number;
        s.atTime = block.timestamp;
    }
}
