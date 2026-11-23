// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Math} from "oz/utils/math/Math.sol";

library RiskMath {
    function calcProtocolFee(uint256 gross, uint256 bps) internal pure returns (uint256 fee, uint256 net) {
        fee = Math.mulDiv(gross, bps, 10000);
        net = gross - fee;
    }

    function getAmountOutFromReserves(uint256 amount, uint256 reserveIn, uint256 reserveOut)
        internal
        pure
        returns (uint256)
    {
        require(reserveIn > 0 && reserveOut > 0, "empty pool");
        uint256 weighted = amount * 997;
        return Math.mulDiv(weighted, reserveOut, reserveIn * 1000 + weighted);
    }

    function calcAmountOutMin(uint256 referenceOut, uint256 bps) internal pure returns (uint256) {
        require(bps <= 1000, "slippage");
        return Math.mulDiv(referenceOut, 10000 - bps, 10000);
    }

    function calcReserveDropBps(uint256 baseline, uint256 current) internal pure returns (uint256) {
        return current >= baseline ? 0 : Math.mulDiv(baseline - current, 10000, baseline);
    }

    function calcDualSideLiquidityDropBps(uint256 b0, uint256 b1, uint256 r0, uint256 r1)
        internal
        pure
        returns (uint256)
    {
        return Math.min(calcReserveDropBps(b0, r0), calcReserveDropBps(b1, r1));
    }
}
