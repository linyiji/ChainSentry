// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IHealthyYieldV3, StrategyParamsV3, PositionV3} from "./StrategyTypesV3.sol";
import {SafeERC20, IERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {Math} from "oz/utils/math/Math.sol";

library YieldRecoveryLibV3 {
    using SafeERC20 for IERC20;

    function rate(IHealthyYieldV3 y) internal view returns (uint256) {
        return y.convertToAssets(10 ** uint256(y.decimals()));
    }

    function invest(StrategyParamsV3 storage p, PositionV3 storage a) external returns (bool) {
        IHealthyYieldV3 y = IHealthyYieldV3(p.yieldAdapter);
        (uint16 utilization, uint64 at) = y.health();
        uint256 price = rate(y);
        if (
            at == 0 || at < a.deRiskedAt || at > block.timestamp || block.timestamp - at > p.maxHealthAge
                || utilization > p.safeUtilizationBps || price == 0 || price < a.sharePrice
        ) return false;
        uint256 reserve = uint256(p.slice) * p.hotSlices;
        if (a.hot <= reserve) return false;
        uint256 amount = a.hot - reserve;
        if (y.maxDeposit(address(this)) < amount || y.previewDeposit(amount) == 0) return false;
        IERC20 input = IERC20(p.input);
        uint256 start = input.balanceOf(address(this));
        uint256 shares = y.balanceOf(address(this));
        input.forceApprove(address(y), amount);
        uint256 minted = y.deposit(amount, address(this));
        input.forceApprove(address(y), 0);
        require(
            minted > 0 && y.balanceOf(address(this)) - shares == minted
                && start - input.balanceOf(address(this)) == amount
        );
        require(y.maxRedeem(address(this)) >= a.shares + minted);
        a.hot -= amount;
        a.invested += amount;
        a.shares += minted;
        a.sharePrice = price;
        return true;
    }

    function redeem(StrategyParamsV3 storage p, PositionV3 storage a) external returns (uint256 performanceFee) {
        if (a.shares == 0) return 0;
        IHealthyYieldV3 y = IHealthyYieldV3(p.yieldAdapter);
        uint256 shares = Math.min(a.shares, y.maxRedeem(address(this)));
        if (shares == 0) return 0;
        uint256 beforeIn = IERC20(p.input).balanceOf(address(this));
        uint256 beforeShares = y.balanceOf(address(this));
        uint256 assets = y.redeem(shares, address(this), address(this));
        require(
            IERC20(p.input).balanceOf(address(this)) - beforeIn == assets
                && beforeShares - y.balanceOf(address(this)) == shares
        );
        // Return cost basis before distributing realized gains, including partial exits.
        uint256 principal = Math.min(a.invested, assets);
        a.hot += principal;
        a.invested -= principal;
        a.shares -= shares;
        if (a.shares == 0) a.invested = 0;
        performanceFee = (assets - principal) / 10;
        a.profit += assets - principal - performanceFee;
    }
}
