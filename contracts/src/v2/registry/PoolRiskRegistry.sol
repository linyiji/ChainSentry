// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractCallback, IPayable} from "omni/base/AbstractCallback.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {ExecutionControlLib} from "../types/ExecutionControlLib.sol";
import {StrategyConfig, Reason, Observation, Tick, SlotTicket, Tank, Tanks} from "../types/StrategyTypesV2.sol";

interface IControlVault {
    function executeTick(Tick calldata tick) external;
    function recallIdleYield(address adapter) external;
    function budgetStop(uint256 id, uint32 version, uint64 cycle, Reason reason) external;
}

interface IRecallQueue {
    function getRecallProgress(address adapter) external view returns (bool, uint256);
    function continueRecall(address adapter) external;
}

contract PoolRiskRegistry is AbstractCallback, Ownable, ReentrancyGuard {
    uint64 public constant HISTORY = 16;
    IControlVault public vault;
    mapping(address => uint64) public latestEpoch;
    mapping(address => mapping(uint64 => Observation)) private history;
    mapping(bytes32 => bool) public applied;
    // Timestamp of the first successful Base application of the latest epoch.
    mapping(address => uint256) public lastAppliedAt;
    event PoolRiskApplied(address indexed pair, bytes32 indexed messageId, Observation observation, uint256 appliedAt);
    event CronTicketApplied(bytes32 indexed key, uint256 indexed strategyId, uint64 cycle, uint32 version);
    event YieldRecallApplied(address indexed adapter, bytes32 indexed messageId);

    mapping(address => uint64) public recallPage;
    mapping(address => uint256) public recallPagesLeft;
    event YieldRecallPage(
        address indexed adapter, uint64 indexed page, uint256 pagesLeft, uint256 strategiesWithShares
    );

    constructor(IPayable proxy, address guardian) AbstractCallback(proxy, guardian) Ownable(msg.sender) {
        require(address(proxy) != address(0) && guardian != address(0));
    }

    function bindVault(IControlVault target) external onlyOwner {
        require(address(vault) == address(0) && address(target).code.length > 0);
        vault = target;
    }

    function onPoolRisk(address reactive_, address pair, Observation calldata o, bytes32 key)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        if (applied[key]) return;
        require(o.epoch == latestEpoch[pair] + 1, "missing epoch");
        applied[key] = true;
        latestEpoch[pair] = o.epoch;
        lastAppliedAt[pair] = block.timestamp;
        history[pair][o.epoch % HISTORY] = o;
        emit PoolRiskApplied(pair, key, o, block.timestamp);
    }

    function getPoolRisk(address pair) external view returns (Observation memory) {
        return history[pair][latestEpoch[pair] % HISTORY];
    }

    function getRiskSince(address pair, uint64 afterEpoch)
        external
        view
        returns (bool covered, Observation[] memory observations)
    {
        uint64 last = latestEpoch[pair];
        if (last < afterEpoch || last - afterEpoch > HISTORY) return (false, new Observation[](0));
        observations = new Observation[](last - afterEpoch);
        for (uint256 i; i < observations.length; i++) {
            observations[i] = history[pair][uint64(afterEpoch + i + 1) % HISTORY];
        }
        return (true, observations);
    }

    function strategyRisk(
        address pair,
        uint64 afterEpoch,
        StrategyConfig calldata rules,
        uint112 a,
        uint112 b,
        uint112 netLimit,
        uint256 start,
        uint256 startIndex
    ) external view returns (Reason) {
        uint64 last = latestEpoch[pair];
        if (last - afterEpoch > HISTORY) return Reason.COVERAGE_GAP;
        for (uint64 i = afterEpoch; i < last;) {
            ++i;
            Observation storage o = history[pair][i % HISTORY];
            if (o.sourceBlock < start || (o.sourceBlock == start && o.sourceIndex <= startIndex)) continue;
            Reason reason = ExecutionControlLib.risk(rules, a, b, netLimit, o, start, startIndex);
            if (reason != Reason.NONE) return reason;
        }
        return Reason.NONE;
    }

    function onCronTick(address reactive_, Tick calldata t, uint64 requiredEpoch, address pair)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        bytes32 key = keccak256(abi.encode(t.origin, t.id, t.version));
        if (applied[key]) return;
        require(address(vault) != address(0) && latestEpoch[pair] >= requiredEpoch, "coverage gap");
        applied[key] = true;
        if (_consumeSkip(t)) return;
        vault.executeTick(t);
        emit CronTicketApplied(key, t.id, t.cycle, t.version);
    }

    event SlotTicketDeferred(bytes32 indexed key, uint256 indexed strategyId, uint64 cycle, Reason reason);

    /// Retry the same authenticated batch after a missing predecessor or failed ticket.
    /// Successful tickets stay consumed on every subsequent delivery.
    function onSlotTick(address reactive_, SlotTicket[] calldata tickets)
        external
        nonReentrant
        onlyServiceProvider
        onlyCallbackSender(reactive_)
    {
        require(address(vault) != address(0) && tickets.length > 0 && tickets.length <= 4);
        for (uint256 i; i < tickets.length; i++) {
            SlotTicket calldata item = tickets[i];
            Tick calldata t = item.tick;
            bytes32 key = keccak256(abi.encode(t.origin, t.id, t.version));
            if (applied[key]) continue;
            if (item.stop != Reason.NONE) {
                try vault.budgetStop(t.id, t.version, t.cycle, item.stop) {
                    applied[key] = true;
                } catch {
                    emit SlotTicketDeferred(key, t.id, t.cycle, item.stop);
                }
            } else if (latestEpoch[item.pair] < item.epoch) {
                emit SlotTicketDeferred(key, t.id, t.cycle, Reason.COVERAGE_GAP);
            } else {
                if (_consumeSkip(t)) {
                    applied[key] = true;
                    continue;
                }
                try vault.executeTick(t) {
                    applied[key] = true;
                    emit CronTicketApplied(key, t.id, t.cycle, t.version);
                } catch {
                    emit SlotTicketDeferred(key, t.id, t.cycle, Reason.ADAPTER_FAILURE);
                }
            }
        }
    }

    function _consumeSkip(Tick calldata) internal virtual returns (bool) { return false; }

    function onYieldRecall(address reactive_, address adapter, bytes32 key)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        if (applied[key]) return;
        require(address(vault) != address(0));
        applied[key] = true;
        IRecallQueue queue = IRecallQueue(address(vault));
        (, uint256 positions) = queue.getRecallProgress(adapter);
        vault.recallIdleYield(adapter);
        recallPagesLeft[adapter] = positions == 0 ? 0 : (positions - 1) / 2;
        _pageResult(queue, adapter);
        emit YieldRecallApplied(adapter, key);
    }

    function _pageResult(IRecallQueue queue, address adapter) private {
        (, uint256 exposed) = queue.getRecallProgress(adapter);
        if (exposed == 0) recallPagesLeft[adapter] = 0;
        emit YieldRecallPage(adapter, ++recallPage[adapter], recallPagesLeft[adapter], exposed);
    }

    function onYieldRecallPage(address reactive_, address adapter, uint64 expected, bytes32 key)
        external
        nonReentrant
        onlyServiceProvider
        onlyCallbackSender(reactive_)
    {
        if (applied[key] || recallPage[adapter] != expected || recallPagesLeft[adapter] == 0) return;
        applied[key] = true;
        --recallPagesLeft[adapter];
        IRecallQueue queue = IRecallQueue(address(vault));
        queue.continueRecall(adapter);
        _pageResult(queue, adapter);
    }

    function onBudgetStop(address reactive_, uint256 id, uint32 version, uint64 cycle, Reason reason, bytes32 key)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        if (applied[key]) return;
        applied[key] = true;
        vault.budgetStop(id, version, cycle, reason);
    }

    function tank() external view returns (Tank memory) {
        return Tanks.read(address(_SERVICE_PROVIDER), address(this));
    }
}
