// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {ERC4626, IERC20, ERC20, Math} from "oz/token/ERC20/extensions/ERC4626.sol";
import {IYieldAdapter} from "../interfaces/IYieldAdapter.sol";
import {Ownable} from "oz/access/Ownable.sol";

/// Controlled local fixture. Donate underlying to simulate yield.
contract MockERC4626YieldVault is ERC4626, Ownable {
    uint256 public liquidAssets = type(uint256).max;
    bool public redemptionOffline;

    constructor(IERC20 token) ERC4626(token) ERC20("Mock yield share", "mY") Ownable(msg.sender) {}

    function configureLiquidity(uint256 available, uint16 utilization, bool offline) external onlyOwner {
        require(utilization <= 10000);
        liquidAssets = available;
        redemptionOffline = offline;
        emit IYieldAdapter.UtilizationUpdated(utilization);
    }

    function maxRedeem(address owner) public view override returns (uint256) {
        require(!redemptionOffline, "offline");
        if (liquidAssets >= totalAssets()) return balanceOf(owner);
        return Math.min(balanceOf(owner), convertToShares(liquidAssets));
    }

    function maxWithdraw(address owner) public view override returns (uint256) {
        return previewRedeem(maxRedeem(owner));
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares)
        internal
        override
    {
        require(!redemptionOffline && assets <= liquidAssets);
        if (liquidAssets != type(uint256).max) liquidAssets -= assets;
        super._withdraw(caller, receiver, owner, assets, shares);
    }
}
