// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {TestAMMPair, IERC20} from "../../amm/TestAMMPair.sol";
import {SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {RiskMath} from "../../libraries/RiskMath.sol";

interface IDexAdapter {
    function pair() external view returns (TestAMMPair);
    function quoteExactIn(uint256 amount) external view returns (uint256);
    function swapExactIn(uint256 amount, uint256 minOut, address recipient) external returns (uint256);
}

/// Controlled test Pair; token0 is funding, token1 the monitored risk asset.
contract UniswapV2Adapter is IDexAdapter, ReentrancyGuard {
    using SafeERC20 for IERC20;
    TestAMMPair public immutable pair;

    constructor(TestAMMPair pool) {
        pair = pool;
    }

    function quoteExactIn(uint256 amount) external view returns (uint256) {
        (uint112 a, uint112 b) = pair.getReserves();
        return RiskMath.getAmountOutFromReserves(amount, a, b);
    }

    function swapExactIn(uint256 amount, uint256 minOut, address recipient) external nonReentrant returns (uint256) {
        IERC20 input = pair.token0();
        input.safeTransferFrom(msg.sender, address(this), amount);
        input.forceApprove(address(pair), amount);
        return pair.swapExactTokensForTokens(input, amount, minOut, recipient, block.timestamp);
    }
}
