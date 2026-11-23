// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractCallback} from "omni/base/AbstractCallback.sol";
import {IPayable} from "omni/interfaces/IPayable.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {IERC20, SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {
    StrategyStatus as Status,
    ControlAction as Action,
    RiskType,
    StrategyConfig
} from "../libraries/StrategyTypes.sol";
import {RiskMath} from "../libraries/RiskMath.sol";
import {TestAMMPair} from "../amm/TestAMMPair.sol";

contract StrategyVault is AbstractCallback, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;
    uint256 public constant MAX_PROTOCOL_FEE_BPS = 50;
    uint256 public constant protocolFeeBps = 10;

    struct Strategy {
        address owner;
        Status status;
        StrategyConfig config;
        uint256 configVersion;
        uint112 baselineReserve0;
        uint112 baselineReserve1;
        uint256 baselineTimestamp;
        uint256 remainingTokenIn;
        uint256 claimableTokenOut;
        uint256 totalSpent;
        uint256 successfulExecutions;
        uint256 executionAttempts;
        uint256 consecutiveFailures;
        uint256 nextExecutionAt;
    }
    TestAMMPair public immutable pair;
    IERC20 public immutable tokenIn;
    IERC20 public immutable tokenOut;
    uint256 public immutable reactiveChain;
    uint256 public immutable maxCronTriggers;
    address public feeAdmin;
    uint256 public controlSeq;
    bytes32 public currentId;
    mapping(bytes32 => Strategy) private strategies;
    mapping(bytes32 => mapping(uint256 => bool)) public cycleExecuted;
    mapping(bytes32 => bool) public processedCallbacks;
    mapping(address => uint256) public accruedProtocolFees;
    mapping(bytes32 => bytes32) private riskConfirmation;
    event FeeAdminChanged(address indexed admin);
    event StrategyControl(
        bytes32 indexed strategyId,
        uint8 action,
        uint256 configVersion,
        uint256 controlSeq,
        address indexed pair,
        uint112 baselineReserve0,
        uint112 baselineReserve1,
        uint256 timestamp,
        StrategyConfig config,
        bytes32 riskRequestId
    );
    event StrategyExecuted(bytes32 indexed id, uint256 cycle, uint256 net, uint256 fee, uint256 output);
    event StrategyExecutionFailed(bytes32 indexed id, uint256 cycle, bytes reason);
    event CallbackIgnored(bytes32 indexed id, bytes32 callbackId);
    event StrategyPaused(bytes32 indexed id, Status status, RiskType reason);
    event RiskAlert(bytes32 indexed id, RiskType reason, uint256 observed, uint256 threshold);
    event FundsWithdrawn(bytes32 indexed id, uint256 input, uint256 output);
    error NothingToWithdraw();

    constructor(address proxy, address guardian, TestAMMPair pool, uint256 chain, uint256 triggerLimit)
        AbstractCallback(IPayable(payable(proxy)), guardian)
        Ownable(msg.sender)
    {
        require(proxy.code.length > 0 && guardian != address(0) && chain != 0 && triggerLimit > 0, "infra");
        pair = pool;
        tokenIn = pool.token0();
        tokenOut = pool.token1();
        feeAdmin = msg.sender;
        reactiveChain = chain;
        maxCronTriggers = triggerLimit;
    }

    function getStrategy(bytes32 id) external view returns (Strategy memory) {
        return strategies[id];
    }

    function setFeeAdmin(address admin) external onlyOwner {
        require(admin != address(0), "zero admin");
        feeAdmin = admin;
        emit FeeAdminChanged(admin);
    }

    function withdrawProtocolFees(address token, address to) external nonReentrant {
        require(msg.sender == feeAdmin && to != address(0), "fee admin");
        uint256 amount = accruedProtocolFees[token];
        accruedProtocolFees[token] = 0;
        IERC20(token).safeTransfer(to, amount);
    }

    function terminal(Status status) private pure returns (bool) {
        return status == Status.COMPLETED || status == Status.CANCELLED;
    }

    function control(bytes32 id, Strategy storage s, Action action) private {
        // The guarded operation emits its outcome only after token settlement.
        // forge-lint: disable-start(reentrancy-events)
        emit StrategyControl(
            id,
            uint8(action),
            s.configVersion,
            ++controlSeq,
            address(pair),
            s.baselineReserve0,
            s.baselineReserve1,
            block.timestamp,
            s.config,
            riskConfirmation[id]
        );
        // forge-lint: disable-end(reentrancy-events)
    }

    function anchor(Strategy storage s) private {
        (uint112 a, uint112 b) = pair.getReserves();
        require(a != 0 && b != 0 && a >= s.config.minReserve0Floor && b >= s.config.minReserve1Floor, "unsafe reserves");
        s.baselineReserve0 = a;
        s.baselineReserve1 = b;
        s.baselineTimestamp = block.timestamp;
    }

    function createAndActivateStrategy(StrategyConfig calldata c) external nonReentrant returns (bytes32 id) {
        require(currentId == 0 || terminal(strategies[currentId].status), "strategy in progress");
        require(
            c.amountPerExecution > 0 && c.maxTotalSpend >= c.amountPerExecution && c.maxExecutions > 0
                && c.maxExecutions <= maxCronTriggers && c.slippageBps <= 1000 && c.maxReserveDropBps > 0
                && c.maxReserveDropBps <= 10000 && c.maxConsecutiveFailures > 0 && c.maxWhaleSellAmount > 0
                && c.maxWhaleBuyAmount > 0 && c.maxMonitoredEvents > 0,
            "config"
        );
        id = keccak256(abi.encode(address(this), controlSeq, msg.sender));
        currentId = id;
        Strategy storage s = strategies[id];
        s.owner = msg.sender;
        s.config = c;
        s.configVersion = 1;
        s.status = Status.ACTIVE;
        s.remainingTokenIn = c.maxTotalSpend;
        anchor(s);
        tokenIn.safeTransferFrom(msg.sender, address(this), c.maxTotalSpend);
        control(id, s, Action.START);
    }

    function pause(bytes32 id, Strategy storage s, Status status, Action action, RiskType reason) private {
        s.status = status;
        ++s.configVersion;
        // The guarded operation emits its outcome only after token settlement.
        // forge-lint: disable-next-line(reentrancy-events)
        emit StrategyPaused(id, status, reason);
        control(id, s, action);
    }

    function pauseStrategy(bytes32 id) external nonReentrant {
        Strategy storage s = strategies[id];
        require(msg.sender == s.owner && s.status == Status.ACTIVE, "owner or state");
        pause(id, s, Status.PAUSED_USER, Action.PAUSE_USER, RiskType.NONE);
    }

    function resumeStrategy(bytes32 id) external nonReentrant {
        Strategy storage s = strategies[id];
        require(msg.sender == s.owner && s.status != Status.ACTIVE && !terminal(s.status), "owner or state");
        require(
            s.successfulExecutions < s.config.maxExecutions && s.remainingTokenIn >= s.config.amountPerExecution,
            "exhausted"
        );
        anchor(s);
        ++s.configVersion;
        s.consecutiveFailures = 0;
        s.status = Status.ACTIVE;
        control(id, s, Action.RESUME);
    }

    function cancelStrategy(bytes32 id) external nonReentrant {
        Strategy storage s = strategies[id];
        require(msg.sender == s.owner && !terminal(s.status), "owner or state");
        ++s.configVersion;
        s.status = Status.CANCELLED;
        control(id, s, Action.CANCEL);
    }

    function withdrawFunds(bytes32 id) external nonReentrant {
        Strategy storage s = strategies[id];
        require(msg.sender == s.owner && terminal(s.status), "owner or state");
        uint256 a = s.remainingTokenIn;
        uint256 b = s.claimableTokenOut;
        if (a == 0 && b == 0) revert NothingToWithdraw();
        s.remainingTokenIn = 0;
        s.claimableTokenOut = 0;
        if (a > 0) tokenIn.safeTransfer(msg.sender, a);
        if (b > 0) tokenOut.safeTransfer(msg.sender, b);
        emit FundsWithdrawn(id, a, b);
    }

    function accept(bytes32 id, uint256 version, bytes32 key) private returns (bool) {
        Strategy storage s = strategies[id];
        bool valid = !processedCallbacks[key] && s.status == Status.ACTIVE && s.configVersion == version;
        processedCallbacks[key] = true;
        if (!valid) emit CallbackIgnored(id, key);
        return valid;
    }

    function onRiskAlert(
        address reactive_,
        bytes32 id,
        uint256 version,
        address pool,
        RiskType reason,
        uint256 observed,
        uint256 threshold,
        uint256 chain,
        uint256 txHash,
        uint256 index
    ) external nonReentrant onlyServiceProvider onlyCallbackSender(reactive_) {
        require(
            pool == address(pair) && chain == (reason == RiskType.CRON_BUDGET_C2 ? reactiveChain : block.chainid)
                && reason != RiskType.NONE,
            "source"
        );
        bytes32 key = keccak256(abi.encode(reactive_, chain, txHash, index, uint8(2)));
        if (!accept(id, version, key)) return;
        riskConfirmation[id] = key;
        emit RiskAlert(id, reason, observed, threshold);
        if (reason == RiskType.CRON_BUDGET_C2 || reason == RiskType.EVENT_BUDGET_C2) {
            pause(id, strategies[id], Status.PAUSED_ERROR, Action.PAUSE_ERROR, reason);
        } else {
            pause(id, strategies[id], Status.PAUSED_RISK, Action.PAUSE_RISK, reason);
        }
        delete riskConfirmation[id];
    }

    function onCronTick(
        address reactive_,
        bytes32 id,
        uint256 version,
        uint256 cycle,
        uint256 deadline,
        uint256 chain,
        uint256 txHash,
        uint256 index
    ) external nonReentrant onlyServiceProvider onlyCallbackSender(reactive_) {
        require(chain == reactiveChain, "source");
        bytes32 key = keccak256(abi.encode(reactive_, chain, txHash, index, uint8(1)));
        if (!accept(id, version, key)) return;
        Strategy storage s = strategies[id];
        if (
            // Strategy deadlines and reference age are defined in chain time.
            // forge-lint: disable-next-line(block-timestamp)
            cycleExecuted[id][cycle] || block.timestamp > deadline || block.timestamp < s.nextExecutionAt
                || s.remainingTokenIn < s.config.amountPerExecution || s.successfulExecutions >= s.config.maxExecutions
        ) {
            emit CallbackIgnored(id, key);
            return;
        }
        if (checkReserves(id, s)) execute(id, s, cycle, deadline);
    }

    function checkReserves(bytes32 id, Strategy storage s) private returns (bool) {
        (uint112 a, uint112 b) = pair.getReserves();
        if (a == 0 || b == 0 || a < s.config.minReserve0Floor || b < s.config.minReserve1Floor) {
            pause(id, s, Status.PAUSED_RISK, Action.PAUSE_RISK, RiskType.RESERVE_FLOOR_A1);
            return false;
        }
        if (
            RiskMath.calcDualSideLiquidityDropBps(s.baselineReserve0, s.baselineReserve1, a, b)
                >= s.config.maxReserveDropBps
        ) {
            pause(id, s, Status.PAUSED_RISK, Action.PAUSE_RISK, RiskType.LIQUIDITY_DROP_A1);
            return false;
        }
        // Strategy deadlines and reference age are defined in chain time.
        // forge-lint: disable-next-line(block-timestamp)
        if (s.config.maxReferenceAge > 0 && block.timestamp > s.baselineTimestamp + s.config.maxReferenceAge) {
            pause(id, s, Status.PAUSED_ERROR, Action.PAUSE_ERROR, RiskType.REFERENCE_EXPIRED);
            return false;
        }
        return true;
    }

    function execute(bytes32 id, Strategy storage s, uint256 cycle, uint256 deadline) private {
        cycleExecuted[id][cycle] = true;
        ++s.executionAttempts;
        uint256 gross = s.config.amountPerExecution;
        (uint256 fee, uint256 net) = RiskMath.calcProtocolFee(gross, protocolFeeBps);
        uint256 quote = RiskMath.getAmountOutFromReserves(net, s.baselineReserve0, s.baselineReserve1);
        // The callback holds the reentrancy guard through this self-only swap.
        // forge-lint: disable-next-line(reentrancy-no-eth)
        try this._executeSwapInternal(net, RiskMath.calcAmountOutMin(quote, s.config.slippageBps), deadline) returns (
            uint256 output
        ) {
            s.consecutiveFailures = 0;
            s.remainingTokenIn -= gross;
            s.totalSpent += gross;
            s.claimableTokenOut += output;
            accruedProtocolFees[address(tokenIn)] += fee;
            ++s.successfulExecutions;
            s.nextExecutionAt = block.timestamp + s.config.minInterval;
            // The guarded operation emits its outcome only after token settlement.
            // forge-lint: disable-next-line(reentrancy-events)
            emit StrategyExecuted(id, cycle, net, fee, output);
            if (s.successfulExecutions >= s.config.maxExecutions || s.remainingTokenIn < gross) {
                s.status = Status.COMPLETED;
                control(id, s, Action.COMPLETE);
            }
        } catch (bytes memory reason) {
            tokenIn.forceApprove(address(pair), 0);
            ++s.consecutiveFailures;
            // The guarded operation emits its outcome only after token settlement.
            // forge-lint: disable-next-line(reentrancy-events)
            emit StrategyExecutionFailed(id, cycle, reason);
            if (s.consecutiveFailures >= s.config.maxConsecutiveFailures) {
                pause(id, s, Status.PAUSED_ERROR, Action.PAUSE_ERROR, RiskType.NONE);
            }
        }
    }

    function _executeSwapInternal(uint256 net, uint256 minimum, uint256 deadline) external returns (uint256) {
        require(msg.sender == address(this), "self");
        tokenIn.forceApprove(address(pair), net);
        return pair.swapExactTokensForTokens(tokenIn, net, minimum, address(this), deadline);
    }
}
