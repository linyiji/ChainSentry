// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IdleYieldManager, IERC4626, IERC20, SafeERC20, Math} from "./IdleYieldManager.sol";
import {EnumerableSet} from "oz/utils/structs/EnumerableSet.sol";

struct Bucket {
    uint256 hot;
    uint256 shares;
    uint256 cost;
}

struct Book {
    mapping(uint256 => Bucket) buckets;
    mapping(address => bool) yieldRecalled;
    mapping(address => EnumerableSet.UintSet) exposed;
    mapping(address => uint256) accruedProtocolFees;
    mapping(address => uint256) totalEscrowedTokenIn;
}

library BucketAccounting {
    using SafeERC20 for IERC20;
    using EnumerableSet for EnumerableSet.UintSet;
    event YieldDeposited(uint256 indexed id, address indexed adapter, uint256 principal, uint256 shares);
    event YieldRedeemed(
        uint256 indexed id, address indexed adapter, uint256 shares, uint256 cost, uint256 assets, uint256 fee
    );
    event RedemptionDeferred(uint256 indexed id, address indexed adapter);
    event RawYieldSharesClaimed(uint256 indexed id, address indexed owner, uint256 shares, uint256 cost);

    function invest(
        Book storage book,
        IdleYieldManager yieldManager,
        uint256 id,
        address adapter,
        address token,
        uint256 target
    ) public {
        Bucket storage b = book.buckets[id];
        if (b.hot <= target || book.yieldRecalled[adapter]) return;
        uint256 excess = b.hot - target;
        b.hot = target;
        book.totalEscrowedTokenIn[token] -= excess;
        IERC20(token).forceApprove(address(yieldManager), excess);
        uint256 minted = yieldManager.invest(IERC4626(adapter), IERC20(token), excess);
        b.shares += minted;
        b.cost += excess;
        book.exposed[adapter].add(id);
        emit YieldDeposited(id, adapter, excess, minted);
    }

    function _redeem(
        Book storage book,
        IdleYieldManager yieldManager,
        uint256 id,
        address adapter,
        address token,
        uint16 feeBps,
        uint256 target
    ) public {
        Bucket storage b = book.buckets[id];
        if (b.shares == 0) return;
        try yieldManager.redeem{gas: 350000}(IERC4626(adapter), b.shares, b.cost, target, feeBps) returns (
            uint256 burned, uint256 cost, uint256 assets, uint256 fee
        ) {
            if (burned == 0) {
                emit RedemptionDeferred(id, adapter);
                return;
            }
            b.shares -= burned;
            b.cost -= cost;
            b.hot += assets - fee;
            if (b.shares == 0) book.exposed[adapter].remove(id);
            book.totalEscrowedTokenIn[token] += assets - fee;
            book.accruedProtocolFees[token] += fee;
            emit YieldRedeemed(id, adapter, burned, cost, assets, fee);
        } catch {
            emit RedemptionDeferred(id, adapter);
        }
    }

    function _claimShares(Book storage book, IdleYieldManager yieldManager, uint256 id, address adapter) public {
        Bucket storage b = book.buckets[id];
        uint256 shares = b.shares;
        require(shares != 0);
        emit RawYieldSharesClaimed(id, msg.sender, shares, b.cost);
        b.shares = 0;
        b.cost = 0;
        book.exposed[adapter].remove(id);
        yieldManager.deliver(IERC4626(adapter), msg.sender, shares);
    }
}

abstract contract YieldBuckets {
    using SafeERC20 for IERC20;
    using EnumerableSet for EnumerableSet.UintSet;
    IdleYieldManager public immutable yieldManager = new IdleYieldManager();
    Book internal book;
    mapping(address => uint256) internal recallCursor;

    function accruedProtocolFees(address token) external view returns (uint256) {
        return book.accruedProtocolFees[token];
    }

    function totalEscrowedTokenIn(address token) external view returns (uint256) {
        return book.totalEscrowedTokenIn[token];
    }

    function yieldRecalled(address adapter) external view returns (bool) {
        return book.yieldRecalled[adapter];
    }
    event YieldDeposited(uint256 indexed id, address indexed adapter, uint256 principal, uint256 shares);
    event YieldRedeemed(
        uint256 indexed id, address indexed adapter, uint256 shares, uint256 cost, uint256 assets, uint256 fee
    );
    event RedemptionDeferred(uint256 indexed id, address indexed adapter);
    event RawYieldSharesClaimed(uint256 indexed id, address indexed owner, uint256 shares, uint256 cost);

    function getRecallProgress(address adapter)
        external
        view
        returns (bool recallRequested, uint256 strategiesWithShares)
    {
        return (book.yieldRecalled[adapter], book.exposed[adapter].length());
    }

    function _recallBatch(address adapter) internal {
        EnumerableSet.UintSet storage ids = book.exposed[adapter];
        uint256 length = Math.min(2, ids.length());
        uint256 cursor = recallCursor[adapter];
        for (uint256 i; i < length && ids.length() > 0; i++) {
            cursor %= ids.length();
            uint256 id = ids.at(cursor);
            _recallOne(id);
            if (book.buckets[id].shares != 0) ++cursor;
        }
        recallCursor[adapter] = cursor;
    }
    function _recallOne(uint256 id) internal virtual;
}
