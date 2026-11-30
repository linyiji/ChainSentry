// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IERC4626} from "oz/interfaces/IERC4626.sol";
import {IERC20, SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {Math} from "oz/utils/math/Math.sol";

/// Custodies pooled shares; the calling Vault holds the per-strategy share and cost ledger.
contract IdleYieldManager is ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public immutable vault;

    constructor() {
        vault = msg.sender;
    }
    modifier onlyVault() {
        require(msg.sender == vault, "vault");
        _;
    }

    function invest(IERC4626 adapter, IERC20 token, uint256 amount)
        external
        nonReentrant
        onlyVault
        returns (uint256 shares)
    {
        token.safeTransferFrom(vault, address(this), amount);
        token.forceApprove(address(adapter), amount);
        uint256 heldBefore = adapter.balanceOf(address(this));
        shares = adapter.deposit(amount, address(this));
        require(shares != 0 && adapter.balanceOf(address(this)) - heldBefore == shares, "share delta");
        token.forceApprove(address(adapter), 0);
    }

    function redeem(IERC4626 adapter, uint256 held, uint256 basis, uint256 target, uint16 feeBps)
        external
        nonReentrant
        onlyVault
        returns (uint256 burned, uint256 cost, uint256 assets, uint256 fee)
    {
        burned = Math.min(held, adapter.maxRedeem(address(this)));
        if (target != type(uint256).max) {
            uint256 allAssets = adapter.previewRedeem(held);
            uint256 projectedFee = allAssets > basis ? Math.mulDiv(allAssets - basis, feeBps, 10000) : 0;
            uint256 netAvailable = allAssets - projectedFee;
            if (target < netAvailable) {
                burned = Math.min(burned, Math.mulDiv(target, held, netAvailable, Math.Rounding.Ceil));
            }
        }
        if (burned == 0 || adapter.previewRedeem(burned) == 0) return (0, 0, 0, 0);
        cost = burned == held ? basis : Math.mulDiv(basis, burned, held, Math.Rounding.Ceil);
        assets = _redeemChecked(adapter, burned);
        if (assets > cost) fee = Math.mulDiv(assets - cost, feeBps, 10000);
    }

    function _redeemChecked(IERC4626 adapter, uint256 shares) private returns (uint256 assets) {
        IERC20 token = IERC20(adapter.asset());
        uint256 beforeAssets = token.balanceOf(vault);
        uint256 beforeShares = adapter.balanceOf(address(this));
        assets = adapter.redeem(shares, vault, address(this));
        require(
            token.balanceOf(vault) - beforeAssets == assets
                && beforeShares - adapter.balanceOf(address(this)) == shares,
            "redemption delta"
        );
    }

    function deliver(IERC4626 adapter, address owner, uint256 shares) external nonReentrant onlyVault {
        IERC20(address(adapter)).safeTransfer(owner, shares);
    }
}
