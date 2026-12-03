// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractCallback, IPayable} from "omni/base/AbstractCallback.sol";
import {IERC20, SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {IERC20Metadata} from "oz/token/ERC20/extensions/IERC20Metadata.sol";
import {IERC4626} from "oz/interfaces/IERC4626.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {Math} from "oz/utils/math/Math.sol";
import {RiskMath} from "../libraries/RiskMath.sol";
import {TestAMMPair} from "../amm/TestAMMPair.sol";

interface ILegacyPriceFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

/// One funded policy per module. Local controlled pair, standard tokens, quote token0 per token1.
contract LegacyGuardModuleV3 is AbstractCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    enum State {
        EMPTY,
        SUBSCRIPTION_PENDING,
        ACTIVE,
        PAUSED_RISK,
        LEGACY_PENDING,
        LEGACY_VESTING,
        COMPLETED_LEGACY,
        CANCELLED,
        PAUSED_ERROR
    }
    enum Skip {
        GAS_SPIKE_DEFERRED,
        NO_ORDER
    }

    struct Policy {
        address author;
        address legacyRecipient;
        uint128 deposit;
        uint128 yieldDeposit;
        uint128 buySlice;
        uint128 anchorPrice; // feed-native decimals
        uint16 buyUpBps;
        uint16 sellDownBps;
        uint16 forceSellDownBps;
        uint16 sellPortionBps;
        uint16 slippageBps;
        uint16 maxReserveDropBps;
        uint96 maxGasPriceWei;
        uint96 emergencyMaxGasPriceWei;
        uint32 maxOracleAge;
        uint32 monthlyCadence;
        uint32 inactivityTimeout;
        uint32 gracePeriod;
        uint16 legacyInstallments;
        uint32 legacyInterval;
    }
    uint256 public constant MAX_PROTOCOL_FEE_BPS = 50;
    uint256 public constant PROTOCOL_FEE_BPS = 10;
    uint256 public constant COOLDOWN = 10 seconds;
    uint256 public version;
    uint256 public pausedAt;
    uint112 private reserveAnchor0;
    uint112 private reserveAnchor1;
    uint256 public failures;
    address public immutable feePool;
    address public immutable funder;
    TestAMMPair public immutable pair;
    IERC20 public immutable cash;
    IERC20 public immutable asset;
    IERC4626 public immutable yieldPool;
    ILegacyPriceFeed public immutable feed;
    uint256 private immutable cashUnit;
    uint256 private immutable assetUnit;
    uint256 private immutable priceUnit;
    Policy private policy;

    function getPolicy() external view returns (Policy memory) {
        return policy;
    }
    bytes32 public policyHash;
    State public state;
    State private beforeGrace;
    uint256 public lastActiveAt;
    uint256 public unlockAt;
    uint256 public nextBuy;
    uint256 public nextSell;
    uint256 public released;
    uint256 private vestCash;
    uint256 private vestAsset;
    mapping(bytes32 => bool) public consumed;
    event PolicyCreated(uint256 indexed id, bytes32 indexed commitment);
    event MonitoringConfirmed(bytes32 indexed commitment);
    event Trade(bool buy, uint256 input, uint256 output);
    event DcaSkipped(Skip reason);
    event DepthPaused(uint112 reserve0, uint112 reserve1);
    event SwapFailed(uint256 failures);
    event ProtocolFeePaid(address indexed token, uint256 amount);
    event RiskPaused(uint256 returnedCash);
    event Heartbeat(uint256 at);
    event LegacyGraceStarted(uint256 indexed id, address indexed funder, address indexed beneficiary, uint256 unlockAt);
    event GraceCancelled(State restored);
    event InstallmentsReleased(uint256 through, uint256 cashPaid, uint256 assetPaid);
    event Closed();

    constructor(
        IPayable proxy,
        address guardian,
        address owner,
        address fees,
        TestAMMPair pair_,
        IERC4626 yield_,
        ILegacyPriceFeed feed_
    ) AbstractCallback(proxy, guardian) {
        require(owner != address(0) && address(proxy) != address(0) && guardian != address(0));
        require(fees != address(0) && fees != address(this));
        feePool = fees;
        funder = owner;
        pair = pair_;
        cash = pair_.token0();
        asset = pair_.token1();
        yieldPool = yield_;
        feed = feed_;
        require(yield_.asset() == address(cash));
        cashUnit = _unit(IERC20Metadata(address(cash)).decimals());
        assetUnit = _unit(IERC20Metadata(address(asset)).decimals());
        priceUnit = _unit(feed_.decimals());
    }

    function _unit(uint8 decimals) private pure returns (uint256) {
        require(decimals <= 18);
        return 10 ** uint256(decimals);
    }
    modifier valid(uint256 id) {
        require(id == 1 && state != State.EMPTY);
        _;
    }
    modifier onlyFunder() {
        require(msg.sender == funder);
        _;
    }

    function computePolicyHash(Policy memory p) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "ChainSentry.LegacyGuard.V3",
                block.chainid,
                address(this),
                funder,
                feePool,
                address(pair),
                address(yieldPool),
                address(feed),
                _CALLBACK_SENDER,
                p
            )
        );
    }

    function _price(uint256 maxAge) private view returns (uint256) {
        (uint80 round, int256 price,, uint256 at, uint80 answered) = feed.latestRoundData();
        require(
            price > 0 && uint256(price) <= type(uint128).max && at != 0 && at <= block.timestamp
                && block.timestamp - at <= maxAge && answered >= round,
            "stale price"
        );
        return uint256(price);
    }

    function createStrategy(Policy calldata p, bytes32 expected) external onlyFunder nonReentrant returns (uint256) {
        require(
            state == State.EMPTY && expected == computePolicyHash(p) && p.legacyRecipient != address(0)
                && p.legacyRecipient != address(this)
        );
        require(
            p.deposit >= p.buySlice && p.buySlice > 0 && p.yieldDeposit <= p.deposit
                && p.anchorPrice == _price(p.maxOracleAge)
        );
        require(p.buyUpBps > 0 && p.sellDownBps > 0 && p.sellDownBps < p.forceSellDownBps && p.forceSellDownBps < 10000);
        require(p.sellPortionBps > 0 && p.sellPortionBps <= 10000 && p.slippageBps <= 1000 && p.maxOracleAge > 0);
        require(
            p.maxGasPriceWei > 0 && p.emergencyMaxGasPriceWei >= p.maxGasPriceWei && p.monthlyCadence > 0
                && p.inactivityTimeout >= p.monthlyCadence
        );
        require(p.gracePeriod > 0 && p.legacyInterval > 0 && p.legacyInstallments > 0);
        require(p.maxReserveDropBps > 0 && p.maxReserveDropBps < 10000);
        _anchorDepth();
        version = 1;
        policy = p;
        policyHash = expected;
        lastActiveAt = block.timestamp;
        state = State.SUBSCRIPTION_PENDING;
        cash.safeTransferFrom(funder, address(this), p.deposit);
        if (p.yieldDeposit != 0) {
            cash.forceApprove(address(yieldPool), p.yieldDeposit);
            require(yieldPool.deposit(p.yieldDeposit, address(this)) > 0);
        }
        emit PolicyCreated(1, expected);
        return 1;
    }

    function confirm(address reactive_, bytes32 commitment, address watchedPair, uint256 expectedVersion)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        require(
            version == expectedVersion && commitment == policyHash && commitment != 0 && watchedPair == address(pair)
        );
        if (state == State.SUBSCRIPTION_PENDING) {
            state = State.ACTIVE;
            emit MonitoringConfirmed(commitment);
        }
    }

    function _anchorDepth() private {
        (reserveAnchor0, reserveAnchor1) = pair.getReserves();
        require(reserveAnchor0 > 0 && reserveAnchor1 > 0);
    }

    /// Explicit owner re-anchor. Old callbacks cannot operate on the new version.
    function resumeStrategy(uint256 id, uint128 expectedPrice) external valid(id) onlyFunder nonReentrant {
        require((state == State.PAUSED_RISK || state == State.PAUSED_ERROR) && block.timestamp >= pausedAt + COOLDOWN);
        require(expectedPrice == _price(policy.maxOracleAge));
        _anchorDepth();
        policy.anchorPrice = expectedPrice;
        policyHash = computePolicyHash(policy);
        ++version;
        failures = 0;
        lastActiveAt = block.timestamp;
        state = State.SUBSCRIPTION_PENDING;
        emit PolicyCreated(id, policyHash);
    }

    function heartbeat(uint256 id) external valid(id) onlyFunder {
        require(_live());
        lastActiveAt = block.timestamp;
        emit Heartbeat(block.timestamp);
    }

    function _live() private view returns (bool) {
        return state == State.ACTIVE || state == State.PAUSED_RISK || state == State.PAUSED_ERROR
            || state == State.SUBSCRIPTION_PENDING;
    }

    function initiateLegacyGrace(uint256 id) public valid(id) {
        require(_live() && block.timestamp >= lastActiveAt + policy.inactivityTimeout);
        beforeGrace = state;
        state = State.LEGACY_PENDING;
        unlockAt = block.timestamp + policy.gracePeriod;
        emit LegacyGraceStarted(id, funder, policy.legacyRecipient, unlockAt);
    }

    function cancelLegacyTransfer(uint256 id) external valid(id) onlyFunder {
        require(state == State.LEGACY_PENDING && block.timestamp < unlockAt);
        state = beforeGrace;
        lastActiveAt = block.timestamp;
        unlockAt = 0;
        emit GraceCancelled(state);
    }

    function _redeem() private returns (uint256) {
        uint256 shares = yieldPool.balanceOf(address(this));
        return shares == 0 ? 0 : yieldPool.redeem(shares, address(this), address(this));
    }

    function cancelStrategy(uint256 id) external valid(id) onlyFunder nonReentrant {
        require(_live() || (state == State.LEGACY_PENDING && block.timestamp < unlockAt));
        state = State.CANCELLED;
        // Return the exact held tokens, including ERC-4626 shares if redemption is offline.
        cash.safeTransfer(funder, cash.balanceOf(address(this)));
        asset.safeTransfer(funder, asset.balanceOf(address(this)));
        IERC20(address(yieldPool)).safeTransfer(funder, yieldPool.balanceOf(address(this)));
        emit Closed();
    }

    function releaseLegacyInstallment(uint256 id) external valid(id) nonReentrant {
        _release();
    }

    function _release() private {
        require((state == State.LEGACY_PENDING || state == State.LEGACY_VESTING) && block.timestamp >= unlockAt);
        if (state == State.LEGACY_PENDING) {
            _redeem();
            vestCash = cash.balanceOf(address(this));
            vestAsset = asset.balanceOf(address(this));
            state = State.LEGACY_VESTING;
        }
        uint256 n = policy.legacyInstallments;
        uint256 due = Math.min(n, 1 + (block.timestamp - unlockAt) / policy.legacyInterval);
        require(due > released);
        uint256 x = Math.mulDiv(vestCash, due, n) - Math.mulDiv(vestCash, released, n);
        uint256 y = Math.mulDiv(vestAsset, due, n) - Math.mulDiv(vestAsset, released, n);
        released = due;
        if (due == n) {
            state = State.COMPLETED_LEGACY;
            x = cash.balanceOf(address(this));
            y = asset.balanceOf(address(this));
        }
        if (x != 0) cash.safeTransfer(policy.legacyRecipient, x);
        if (y != 0) asset.safeTransfer(policy.legacyRecipient, y);
        emit InstallmentsReleased(due, x, y);
        if (due == n) emit Closed();
    }

    function onTick(address reactive_, uint256 id, uint256 expectedVersion, bytes32 coordinate, uint256 deadline)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        valid(id)
        nonReentrant
    {
        if (expectedVersion != version || consumed[coordinate] || block.timestamp > deadline) return;
        consumed[coordinate] = true;
        if (_live() && block.timestamp >= lastActiveAt + policy.inactivityTimeout) {
            initiateLegacyGrace(id);
            return;
        }
        if (state == State.LEGACY_PENDING || state == State.LEGACY_VESTING) {
            if (block.timestamp >= unlockAt && (block.timestamp - unlockAt) / policy.legacyInterval >= released) {
                _release();
            }
            return;
        }
        if (state != State.ACTIVE) return;
        (uint112 r0, uint112 r1) = pair.getReserves();
        if (RiskMath.calcDualSideLiquidityDropBps(reserveAnchor0, reserveAnchor1, r0, r1) >= policy.maxReserveDropBps) {
            pausedAt = block.timestamp;
            state = State.PAUSED_RISK;
            emit DepthPaused(r0, r1);
            return;
        }
        uint256 price = _price(policy.maxOracleAge);
        uint256 ratio = price * 10000;
        uint256 anchor = policy.anchorPrice;
        bool emergency = ratio <= anchor * (10000 - uint256(policy.forceSellDownBps));
        if (tx.gasprice > (emergency ? policy.emergencyMaxGasPriceWei : policy.maxGasPriceWei)) {
            emit DcaSkipped(Skip.GAS_SPIKE_DEFERRED);
            return;
        }
        bool sell = ratio <= anchor * (10000 - uint256(policy.sellDownBps));
        uint256 qty;
        if (emergency || sell) {
            qty = asset.balanceOf(address(this));
            if (!emergency) {
                if (block.timestamp < nextSell) return;
                qty = Math.mulDiv(qty, policy.sellPortionBps, 10000);
            }
        } else if (
            block.timestamp >= nextBuy
                && (ratio >= anchor * (10000 + uint256(policy.buyUpBps))
                    || block.timestamp >= lastActiveAt + policy.monthlyCadence)
        ) {
            if (cash.balanceOf(address(this)) >= policy.buySlice) qty = policy.buySlice;
        }
        if (qty != 0) {
            if (!_trade(!sell, qty, price)) return;
            failures = 0;
            lastActiveAt = block.timestamp;
            if (sell) nextSell = block.timestamp + policy.monthlyCadence;
            else nextBuy = block.timestamp + policy.monthlyCadence;
        }
        if (emergency) {
            pausedAt = block.timestamp;
            state = State.PAUSED_RISK;
            emit RiskPaused(_redeem());
        } else if (qty == 0) {
            emit DcaSkipped(Skip.NO_ORDER);
        }
    }

    function _trade(bool buy, uint256 qty, uint256 price) private returns (bool) {
        (uint256 fee, uint256 net) = RiskMath.calcProtocolFee(qty, PROTOCOL_FEE_BPS);
        uint256 fair = buy
            ? Math.mulDiv(net, assetUnit * priceUnit, price * cashUnit)
            : Math.mulDiv(net, price * cashUnit, assetUnit * priceUnit);
        uint256 minOut = Math.mulDiv(fair, 10000 - policy.slippageBps, 10000);
        if (minOut == 0) return _failed();
        IERC20 input = buy ? cash : asset;
        input.forceApprove(address(pair), net);
        try pair.swapExactTokensForTokens(input, net, minOut, address(this), block.timestamp) returns (uint256 out) {
            if (fee != 0) {
                input.safeTransfer(feePool, fee);
                emit ProtocolFeePaid(address(input), fee);
            }
            emit Trade(buy, qty, out);
            return true;
        } catch {
            input.forceApprove(address(pair), 0);
            return _failed();
        }
    }

    function _failed() private returns (bool) {
        emit SwapFailed(++failures);
        if (failures >= 3) {
            state = State.PAUSED_ERROR;
            pausedAt = block.timestamp;
        }
        return false;
    }
}
