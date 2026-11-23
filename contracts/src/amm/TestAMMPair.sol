// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {ERC20, IERC20} from "oz/token/ERC20/ERC20.sol";
import {SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {SafeCast} from "oz/utils/math/SafeCast.sol";
import {Math} from "oz/utils/math/Math.sol";
import {RiskMath} from "../libraries/RiskMath.sol";

/// Controlled Uniswap V2-compatible test environment. Tokens are standard demo ERC-20s.
contract TestAMMPair is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;
    IERC20 public immutable token0;
    IERC20 public immutable token1;
    uint112 private reserve0;
    uint112 private reserve1;
    event Sync(uint112 reserve0, uint112 reserve1);
    event Swap(
        address indexed sender,
        uint256 amount0In,
        uint256 amount1In,
        uint256 amount0Out,
        uint256 amount1Out,
        address indexed to
    );

    constructor(IERC20 first, IERC20 second) ERC20("Controlled Pool Share", "TLP") {
        require(address(first).code.length > 0 && address(second).code.length > 0 && first != second, "tokens");
        token0 = first;
        token1 = second;
    }

    function getReserves() public view returns (uint112, uint112) {
        return (reserve0, reserve1);
    }

    function syncBalances() private {
        reserve0 = SafeCast.toUint112(token0.balanceOf(address(this)));
        reserve1 = SafeCast.toUint112(token1.balanceOf(address(this)));
        // The guarded operation emits its outcome only after token settlement.
        // forge-lint: disable-next-line(reentrancy-events)
        emit Sync(reserve0, reserve1);
    }

    function addLiquidity(uint112 a, uint112 b) external nonReentrant returns (uint256 shares) {
        uint256 supply = totalSupply();
        if (supply == 0) {
            shares = Math.sqrt(uint256(a) * b);
        } else {
            require(uint256(a) * reserve1 == uint256(b) * reserve0, "imbalanced deposit");
            shares = Math.mulDiv(a, supply, reserve0);
        }
        require(shares > 0, "zero shares");
        token0.safeTransferFrom(msg.sender, address(this), a);
        token1.safeTransferFrom(msg.sender, address(this), b);
        _mint(msg.sender, shares);
        syncBalances();
    }

    function removeLiquidity(uint256 shares) external nonReentrant {
        uint256 supply = totalSupply();
        uint256 a = Math.mulDiv(reserve0, shares, supply);
        uint256 b = Math.mulDiv(reserve1, shares, supply);
        require(a > 0 && b > 0, "zero output");
        _burn(msg.sender, shares);
        token0.safeTransfer(msg.sender, a);
        token1.safeTransfer(msg.sender, b);
        syncBalances();
    }

    function swapExactTokensForTokens(
        IERC20 input,
        uint256 amount,
        uint256 minimum,
        address recipient,
        uint256 deadline
    ) external nonReentrant returns (uint256 output) {
        // Strategy deadlines and reference age are defined in chain time.
        // forge-lint: disable-next-line(block-timestamp)
        require(block.timestamp <= deadline && (input == token0 || input == token1), "invalid swap");
        bool forward = input == token0;
        output = RiskMath.getAmountOutFromReserves(amount, forward ? reserve0 : reserve1, forward ? reserve1 : reserve0);
        require(output > 0 && output >= minimum, "insufficient output");
        input.safeTransferFrom(msg.sender, address(this), amount);
        (forward ? token1 : token0).safeTransfer(recipient, output);
        syncBalances();
        // The guarded operation emits its outcome only after token settlement.
        // forge-lint: disable-start(reentrancy-events)
        emit Swap(
            msg.sender,
            forward ? amount : 0,
            forward ? 0 : amount,
            forward ? 0 : output,
            forward ? output : 0,
            recipient
        );
        // forge-lint: disable-end(reentrancy-events)
    }
}
