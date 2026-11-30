// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {Bucket, BucketAccounting, YieldBuckets, IERC20, SafeERC20, Math, IERC4626} from "../yield/YieldBuckets.sol";
import {IDexAdapter, TestAMMPair} from "../adapters/UniswapV2Adapter.sol";
import {PoolRiskRegistry, IControlVault} from "../registry/PoolRiskRegistry.sol";
import {ExecutionControlLib, RiskMath} from "../types/ExecutionControlLib.sol";
import "../types/StrategyTypesV2.sol";

contract StrategyVaultV2 is YieldBuckets, Ownable, ReentrancyGuard, IControlVault {
    using SafeERC20 for IERC20;
    PoolRiskRegistry public immutable registry;
    uint16 public constant MAX_PROTOCOL_FEE_BPS = 50;
    uint16 public constant NUM_SLOTS = 32;

    struct Limits {
        uint32 maxCronTriggers;
        uint32 baselineMaxAge;
        uint112 minOrderAmount;
        uint112 minExecutionDust;
        uint16 protocolFeeBps;
        uint16 maxPoolImpactBps;
        uint16 numSlots;
        uint16 maxActiveGlobal;
        uint16 maxActivePerPool;
        uint8 maxActivePerSlot;
        uint8 windowBlocks;
        uint8 cooldownSeconds;
    }
    uint8 private constant COOLDOWN_SECONDS = 10;
    uint32 private constant MAX_CRON = 10000;
    uint32 private constant MAX_AGE = 30 days;
    uint112 private constant MIN_ORDER = 1000;
    uint112 private constant DUST = 100;
    uint16 private constant FEE_BPS = 10;

    struct Account {
        address owner;
        address input;
        address output;
        Status status;
        uint32 version;
        uint64 seq;
        uint64 epoch;
        uint64 cycle;
        uint32 executions;
        uint32 triggers;
        uint16 failures;
        uint112 r0;
        uint112 r1;
        uint256 startBlock;
        uint256 anchorTime;
        uint256 nextTime;
        uint256 pausedAt;
        uint256 bought;
        uint256 spent;
    }

    struct Health {
        Account account;
        uint256 hotBufferInRaw;
        uint256 idleShares;
        uint256 idlePrincipalCostRaw;
        uint256 estimatedIdleAssetsRaw;
        bool estimateKnown;
        bool yieldRecalled;
        uint256 claimableInRaw;
        uint256 claimableOutRaw;
        Tank callbackTank;
        uint256 chain;
        uint256 atBlock;
        uint256 atTime;
    }
    mapping(uint256 => Account) private accounts;
    mapping(uint256 => StrategyParams) private policies;
    mapping(address => uint256[]) private ownerIds;
    mapping(address => address) public dexFor;
    mapping(address => bool) public approvedYield;
    mapping(bytes32 => address) public beneficiary;
    mapping(bytes32 => uint16) public shareBps;
    mapping(bytes32 => mapping(address => uint256)) public partnerAccruedFees;
    mapping(address => uint256) public totalPartnerFees;
    mapping(address => uint256) public totalClaimableOut;
    mapping(uint256 => uint256) public slotCount;
    mapping(address => uint256) public poolCount;
    uint256 public nextId;
    uint256 public activeCount;
    uint256 public activationFeeWei;
    uint256 public smallThreshold;
    event StrategyControl(uint256 indexed id, address indexed pair, Control control, AuditMeta meta);
    event StrategyCreated(
        uint256 indexed id, address indexed owner, address indexed pair, bytes32 policyHash, AuditMeta meta
    );
    event StrategyResumed(uint256 indexed id, bytes32 policyHash, AuditMeta meta);
    event DcaSkipped(AuditMeta meta);
    event DcaExecuted(AuditMeta meta, uint256 partnerFee);
    event FundsClaimed(
        uint256 indexed id, address indexed owner, uint256 principalAndYield, uint256 output, AuditMeta meta
    );
    event ToppedUp(uint256 indexed id, uint256 amount);

    constructor(PoolRiskRegistry receiver) Ownable(msg.sender) {
        registry = receiver;
    }
    modifier byOwner(uint256 id) {
        require(accounts[id].owner == msg.sender, "strategy owner");
        _;
    }
    modifier onlyRegistry() {
        require(msg.sender == address(registry), "registry");
        _;
    }

    function configureDex(IDexAdapter dex) external onlyOwner {
        address pair = address(dex.pair());
        require(dexFor[pair] == address(0));
        dexFor[pair] = address(dex);
    }

    function configureYield(address adapter, bool enabled) external onlyOwner {
        approvedYield[adapter] = enabled;
    }

    function configurePartner(bytes32 key, address payee, uint16 bps) external onlyOwner {
        require(key != 0 && beneficiary[key] == address(0) && payee != address(0) && bps <= 10000);
        beneficiary[key] = payee;
        shareBps[key] = bps;
    }

    function configureActivationFee(uint256 threshold, uint256 fee) external onlyOwner {
        smallThreshold = threshold;
        activationFeeWei = fee;
    }

    function getProtocolLimits() external pure returns (Limits memory) {
        return Limits(MAX_CRON, MAX_AGE, MIN_ORDER, DUST, FEE_BPS, 100, NUM_SLOTS, 128, 100, 4, PRESSURE_WINDOW_BLOCKS, COOLDOWN_SECONDS);
    }

    function computePolicyHash(StrategyParams memory p) public view returns (bytes32) {
        return keccak256(abi.encode(keccak256("StrategyGuardian.V2.1"), block.chainid, address(this), p));
    }

    function getStrategyParams(uint256 id) external view returns (StrategyParams memory) {
        return policies[id];
    }

    function syncControl(uint256 id) external byOwner(id) {
        _emitControl(id, 0, Reason.NONE);
    }

    function getOwnerStrategies(address user) external view returns (uint256[] memory) {
        return ownerIds[user];
    }

    function getOwnerStrategiesPage(address user, uint256 cursor, uint256 size)
        external
        view
        returns (uint256[] memory result, uint256 next)
    {
        uint256 len = ownerIds[user].length;
        cursor = Math.min(cursor, len);
        next = cursor + Math.min(size, len - cursor);
        result = new uint256[](next - cursor);
        for (uint256 i; i < result.length; i++) {
            result[i] = ownerIds[user][cursor + i];
        }
    }

    function getClaimableBalances(uint256 id) public view returns (uint256 input, uint256 output) {
        if (!_terminal(accounts[id].status)) return (0, 0);
        return (book.buckets[id].hot, accounts[id].bought);
    }

    function getVaultHealthSnapshot(uint256 id) external view returns (Health memory h) {
        Bucket storage b = book.buckets[id];
        address adapter = policies[id].yieldAdapter;
        h.account = accounts[id];
        h.hotBufferInRaw = b.hot;
        h.idleShares = b.shares;
        h.idlePrincipalCostRaw = b.cost;
        h.estimateKnown = b.shares == 0;
        if (b.shares != 0) {
            try IERC4626(adapter).previewRedeem(b.shares) returns (uint256 est) {
                h.estimatedIdleAssetsRaw = est;
                h.estimateKnown = true;
            } catch {}
        }
        h.yieldRecalled = _enabled(policies[id]) && book.yieldRecalled[adapter];
        (h.claimableInRaw, h.claimableOutRaw) = getClaimableBalances(id);
        h.callbackTank = registry.tank();
        h.chain = block.chainid;
        h.atBlock = block.number;
        h.atTime = block.timestamp;
    }

    function _terminal(Status s) private pure returns (bool) {
        return s == Status.CANCELLED || s == Status.COMPLETED_CLAIMABLE;
    }

    function _meta(uint256 id, uint64 cycle, Reason reason) private view returns (AuditMeta memory m) {
        Account storage a = accounts[id];
        m.strategyId = id;
        m.configVersion = a.version;
        m.controlSeq = a.seq;
        m.riskEpoch = a.epoch;
        m.cycleId = cycle;
        m.reasonCode = reason;
    }

    function _transition(uint256 id, Status next, uint64 cycle, Reason reason) internal {
        Account storage a = accounts[id];
        StrategyParams storage p = policies[id];
        uint256 slot = id % NUM_SLOTS;
        if (next == Status.ACTIVE) {
            require(activeCount < 128 && poolCount[p.pair] < 100 && slotCount[slot] < 4, "capacity");
            ++activeCount;
            ++poolCount[p.pair];
            ++slotCount[slot];
            ++a.version;
            (a.r0, a.r1) = TestAMMPair(p.pair).getReserves();
            require(a.r0 > 0 && a.r1 > 0);
            a.epoch = registry.latestEpoch(p.pair);
            a.startBlock = block.number;
            a.anchorTime = block.timestamp;
            a.failures = 0;
        } else if (a.status == Status.ACTIVE) {
            --activeCount;
            --poolCount[p.pair];
            --slotCount[slot];
        }
        if (next == Status.PAUSED_RISK) a.pausedAt = block.timestamp;
        a.status = next;
        ++a.seq;
        _emitControl(id, cycle, reason);
    }

    function _emitControl(uint256 id, uint64 cycle, Reason reason) private {
        Account storage a = accounts[id];
        StrategyParams storage p = policies[id];
        bool monitorYield = _enabled(p)
            && (a.status == Status.ACTIVE || !_terminal(a.status) || book.buckets[id].shares != 0)
            && !book.yieldRecalled[p.yieldAdapter];
        Control memory c = Control(
            a.version,
            a.seq,
            a.status,
            a.r0,
            a.r1,
            monitorYield ? p.yieldAdapter : address(0),
            p.rules.maxMonitoredEvents,
            p.maxCronTriggers
        );
        emit StrategyControl(id, p.pair, c, _meta(id, cycle, reason));
    }

    function _enabled(StrategyParams storage p) private view returns (bool) {
        return p.yieldAdapter != address(0) && p.hotBufferSlices != 0;
    }

    function createStrategy(StrategyParams calldata p, uint256 amount)
        external
        payable
        nonReentrant
        returns (uint256 id)
    {
        require(
            p.adapter != address(0) && dexFor[p.pair] == p.adapter && p.partnerShareBps == shareBps[p.partnerId]
                && (p.partnerId == 0 || beneficiary[p.partnerId] != address(0))
        );
        ExecutionControlLib.validate(p, amount, MIN_ORDER, MAX_AGE, MAX_CRON);
        require(msg.value == (amount < smallThreshold ? activationFeeWei : 0));
        if (msg.value != 0) {
            (bool paid,) = address(registry).call{value: msg.value, gas: 10000}("");
            require(paid);
        }
        require(activeCount < 128);
        do {
            id = ++nextId;
        } while (slotCount[id % NUM_SLOTS] >= 4);
        Account storage a = accounts[id];
        a.owner = msg.sender;
        a.input = address(TestAMMPair(p.pair).token0());
        a.output = address(TestAMMPair(p.pair).token1());
        require(a.input == p.tokenIn && a.output == p.tokenOut);
        PolicyStore.put(policies, id, p);
        ownerIds[msg.sender].push(id);
        if (_enabled(policies[id])) {
            require(
                approvedYield[p.yieldAdapter] && !book.yieldRecalled[p.yieldAdapter]
                    && IERC4626(p.yieldAdapter).asset() == a.input
            );
        }
        _fund(id, amount);
        _transition(id, Status.ACTIVE, 0, Reason.NONE);
        emit StrategyCreated(id, msg.sender, p.pair, computePolicyHash(p), _meta(id, 0, Reason.NONE));
    }

    function _fund(uint256 id, uint256 amount) private {
        StrategyParams storage p = policies[id];
        address input = accounts[id].input;
        IERC20 token = IERC20(input);
        uint256 beforeBalance = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        require(token.balanceOf(address(this)) - beforeBalance == amount);
        book.buckets[id].hot += amount;
        book.totalEscrowedTokenIn[input] += amount;
        if (_enabled(p) && approvedYield[p.yieldAdapter]) {
            BucketAccounting.invest(
                book, yieldManager, id, p.yieldAdapter, input, uint256(p.hotBufferSlices) * p.rules.amountPerExecution
            );
        }
    }

    function topUpStrategy(uint256 id, uint256 amount) external byOwner(id) nonReentrant {
        require(!_terminal(accounts[id].status) && amount > 0);
        _fund(id, amount);
        emit ToppedUp(id, amount);
    }

    function pauseStrategy(uint256 id) external byOwner(id) nonReentrant {
        require(accounts[id].status == Status.ACTIVE);
        _transition(id, Status.PAUSED_USER, 0, Reason.NONE);
    }

    function resumeStrategy(uint256 id) external byOwner(id) nonReentrant {
        Account storage a = accounts[id];
        require(a.status != Status.ACTIVE && !_terminal(a.status));
        require(a.status != Status.PAUSED_RISK || block.timestamp >= a.pausedAt + COOLDOWN_SECONDS);
        _transition(id, Status.ACTIVE, 0, Reason.NONE);
        emit StrategyResumed(id, computePolicyHash(policies[id]), _meta(id, 0, Reason.NONE));
    }

    function cancelStrategy(uint256 id) external byOwner(id) nonReentrant {
        require(!_terminal(accounts[id].status));
        _transition(id, Status.CANCELLED, 0, Reason.NONE);
    }

    function _recallOne(uint256 id) internal override {
        StrategyParams storage p = policies[id];
        BucketAccounting._redeem(
            book, yieldManager, id, p.yieldAdapter, accounts[id].input, p.yieldPerformanceFeeBps, type(uint256).max
        );
    }

    function budgetStop(uint256 id, uint32 version, uint64 cycle, Reason reason) external onlyRegistry nonReentrant {
        if (accounts[id].status == Status.ACTIVE && accounts[id].version == version) {
            _applyBudgetStop(id, cycle, reason);
        }
    }

    function _applyBudgetStop(uint256 id, uint64 cycle, Reason reason) internal virtual {
        _transition(id, Status.PAUSED_EXECUTION_ERROR, cycle, reason);
    }

    function recallIdleYield(address adapter) external onlyRegistry nonReentrant {
        book.yieldRecalled[adapter] = true;
        _recallBatch(adapter);
    }

    function continueRecall(address adapter) external nonReentrant {
        require(book.yieldRecalled[adapter]);
        _recallBatch(adapter);
    }

    function withdrawFunds(uint256 id) external byOwner(id) nonReentrant {
        Account storage a = accounts[id];
        require(_terminal(a.status));
        if (book.buckets[id].shares != 0) {
            _recallOne(id);
            if (book.buckets[id].shares == 0) {
                ++a.seq;
                _emitControl(id, 0, Reason.NONE);
            }
        }
        (uint256 x, uint256 y) = getClaimableBalances(id);
        book.buckets[id].hot = 0;
        a.bought = 0;
        book.totalEscrowedTokenIn[a.input] -= x;
        totalClaimableOut[a.output] -= y;
        if (x != 0) IERC20(a.input).safeTransfer(msg.sender, x);
        if (y != 0) IERC20(a.output).safeTransfer(msg.sender, y);
        emit FundsClaimed(id, msg.sender, x, y, _meta(id, 0, Reason.NONE));
    }

    function claimRawYieldShares(uint256 id) external byOwner(id) nonReentrant {
        require(_terminal(accounts[id].status));
        BucketAccounting._claimShares(book, yieldManager, id, policies[id].yieldAdapter);
        ++accounts[id].seq;
        _emitControl(id, 0, Reason.NONE);
    }

    function claimFees(address token, bytes32 partner) external nonReentrant {
        uint256 fee;
        if (partner == 0) {
            require(msg.sender == owner());
            fee = book.accruedProtocolFees[token];
            book.accruedProtocolFees[token] = 0;
        } else {
            require(msg.sender == beneficiary[partner]);
            fee = partnerAccruedFees[partner][token];
            partnerAccruedFees[partner][token] = 0;
            totalPartnerFees[token] -= fee;
        }
        IERC20(token).safeTransfer(msg.sender, fee);
    }

    function _risk(uint256 id, uint256 startIndex) private returns (Reason) {
        Account storage a = accounts[id];
        StrategyParams storage p = policies[id];
        (uint112 x, uint112 y) = TestAMMPair(p.pair).getReserves();
        if (ExecutionControlLib.depth(p.rules, a.r0, a.r1, x, y)) return Reason.LOCAL_DEPTH_GUARD;
        Reason reason =
            registry.strategyRisk(p.pair, a.epoch, p.rules, a.r0, a.r1, p.maxNetSellRaw, a.startBlock, startIndex);
        a.epoch = registry.latestEpoch(p.pair);
        return reason;
    }

    function executeTick(Tick calldata t) external onlyRegistry nonReentrant {
        Account storage a = accounts[t.id];
        StrategyParams storage p = policies[t.id];
        if (
            a.status != Status.ACTIVE || a.version != t.version || a.cycle >= t.cycle || block.timestamp > t.deadline
                || t.cycle % NUM_SLOTS != t.id % NUM_SLOTS
        ) {
            emit DcaSkipped(_meta(t.id, t.cycle, Reason.STALE));
            return;
        }
        a.cycle = t.cycle;
        if (block.timestamp < a.nextTime) {
            emit DcaSkipped(_meta(t.id, t.cycle, Reason.NOT_DUE));
            return;
        }
        Reason risk = _risk(t.id, t.activationIndex);
        if (risk != Reason.NONE) {
            _transition(t.id, Status.PAUSED_RISK, t.cycle, risk);
            return;
        }
        if (++a.triggers > p.maxCronTriggers) {
            _transition(t.id, Status.PAUSED_EXECUTION_ERROR, t.cycle, Reason.CRON_BUDGET);
            return;
        }
        uint256 amount = Math.min(p.rules.amountPerExecution, p.rules.maxTotalSpend - a.spent);
        Bucket storage b = book.buckets[t.id];
        if (b.hot < amount && b.shares != 0) _replenish(t.id);
        if (b.hot < amount && b.shares != 0) {
            emit DcaSkipped(_meta(t.id, t.cycle, Reason.HOT_SHORTFALL));
            return;
        }
        amount = Math.min(amount, b.hot);
        if (amount < DUST) {
            _transition(t.id, Status.COMPLETED_CLAIMABLE, t.cycle, Reason.DUST);
            return;
        }
        (Reason skip, uint256 minimum) = _quote(t.id, amount);
        if (skip != Reason.NONE) {
            emit DcaSkipped(_meta(t.id, t.cycle, skip));
            return;
        }
        _fill(t, amount, minimum);
    }

    function _quote(uint256 id, uint256 amount) private view returns (Reason, uint256) {
        Account storage a = accounts[id];
        StrategyParams storage p = policies[id];
        if (tx.gasprice > p.maxGasPriceWei) return (Reason.GAS_SPIKE_DEFERRED, 0);
        if (block.timestamp <= a.anchorTime || block.timestamp > a.anchorTime + p.rules.maxReferenceAge) {
            return (Reason.REFERENCE_EXPIRED, 0);
        }
        (uint112 x, uint112 y) = TestAMMPair(p.pair).getReserves();
        return ExecutionControlLib.quote(amount, x, y, a.r0, a.r1, p.maxPoolImpactBps, p.rules.slippageBps, FEE_BPS);
    }

    function _replenish(uint256 id) private {
        StrategyParams storage p = policies[id];
        Bucket storage b = book.buckets[id];
        uint256 target = uint256(p.hotBufferSlices) * p.rules.amountPerExecution;
        if (b.hot < target) {
            BucketAccounting._redeem(
                book, yieldManager, id, p.yieldAdapter, accounts[id].input, p.yieldPerformanceFeeBps, target - b.hot
            );
        }
    }

    function _fill(Tick calldata t, uint256 amount, uint256 minimum) private {
        Account storage a = accounts[t.id];
        StrategyParams storage p = policies[t.id];
        AuditMeta memory m = _meta(t.id, t.cycle, Reason.NONE);
        m.grossRaw = amount;
        (m.feeRaw, m.netRaw) = RiskMath.calcProtocolFee(amount, FEE_BPS);
        try this.swapAtomic(t.id, m.netRaw, minimum) returns (uint256 output) {
            m.assetOutRaw = output;
        } catch {
            emit DcaSkipped(_meta(t.id, t.cycle, Reason.ADAPTER_FAILURE));
            if (++a.failures >= p.rules.maxConsecutiveFailures) {
                _transition(t.id, Status.PAUSED_EXECUTION_ERROR, t.cycle, Reason.ADAPTER_FAILURE);
            }
            return;
        }
        book.buckets[t.id].hot -= amount;
        book.totalEscrowedTokenIn[a.input] -= amount;
        uint256 partner = m.feeRaw * p.partnerShareBps / 10000;
        book.accruedProtocolFees[a.input] += m.feeRaw - partner;
        partnerAccruedFees[p.partnerId][a.input] += partner;
        totalPartnerFees[a.input] += partner;
        a.bought += m.assetOutRaw;
        totalClaimableOut[a.output] += m.assetOutRaw;
        a.spent += amount;
        ++a.executions;
        a.failures = 0;
        a.nextTime = block.timestamp + p.rules.minInterval;
        emit DcaExecuted(m, partner);
        if (
            a.executions >= p.rules.maxExecutions || p.rules.maxTotalSpend - a.spent < DUST
                || (book.buckets[t.id].shares == 0 && book.buckets[t.id].hot < DUST)
        ) {
            _transition(t.id, Status.COMPLETED_CLAIMABLE, t.cycle, Reason.NONE);
            return;
        }
        if (book.buckets[t.id].shares != 0 && book.buckets[t.id].hot < p.rules.amountPerExecution) _replenish(t.id);
    }

    function swapAtomic(uint256 id, uint256 net, uint256 minimum) external returns (uint256 out) {
        require(msg.sender == address(this));
        Account storage a = accounts[id];
        address adapter = policies[id].adapter;
        uint256 beforeOut = IERC20(a.output).balanceOf(address(this));
        IERC20(a.input).forceApprove(adapter, net);
        IDexAdapter(adapter).swapExactIn(net, minimum, address(this));
        IERC20(a.input).forceApprove(adapter, 0);
        out = IERC20(a.output).balanceOf(address(this)) - beforeOut;
        require(out >= minimum);
    }
}
