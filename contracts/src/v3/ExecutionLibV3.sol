// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IDexAdapter} from "../v2/adapters/UniswapV2Adapter.sol";
import {IERC20, SafeERC20} from "oz/token/ERC20/utils/SafeERC20.sol";
import {StrategyParamsV3, PositionV3} from "./StrategyTypesV3.sol";

library ExecutionLibV3 {
    using SafeERC20 for IERC20;

    function depthSafe(StrategyParamsV3 storage p, PositionV3 storage a) external view returns (bool) {
        (uint112 r0, uint112 r1) = IDexAdapter(p.dex).pair().getReserves();
        uint256 floor = 10000 - p.maxDropBps;
        return uint256(r0) * 10000 > uint256(a.anchor0) * floor && uint256(r1) * 10000 > uint256(a.anchor1) * floor;
    }

    function swap(StrategyParamsV3 storage p, uint256 net) external returns (uint256 out) {
        IERC20 input = IERC20(p.input);
        IERC20 output = IERC20(p.output);
        uint256 beforeIn = input.balanceOf(address(this));
        uint256 beforeOut = output.balanceOf(address(this));
        require(IDexAdapter(p.dex).quoteExactIn(net) >= p.minOut);
        input.forceApprove(p.dex, net);
        IDexAdapter(p.dex).swapExactIn(net, p.minOut, address(this));
        input.forceApprove(p.dex, 0);
        out = output.balanceOf(address(this)) - beforeOut;
        require(out >= p.minOut && beforeIn - input.balanceOf(address(this)) == net);
    }
}
