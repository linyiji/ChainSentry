// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Test} from "forge-std/Test.sol";
import {RiskMath as R} from "../../src/libraries/RiskMath.sol";

contract RiskMathTest is Test {
    function testAmountsAndRounding() public pure {
        (uint256 fee, uint256 net) = R.calcProtocolFee(10e6 + 1, 10);
        assertEq(fee, 10000);
        assertEq(net, 9990001);
        assertEq(R.getAmountOutFromReserves(10e6, 100000e6, 50 ether), 4984503045046408);
        assertEq(R.calcAmountOutMin(101, 100), 99);
    }

    function quote(uint256 a, uint256 b) external pure returns (uint256) {
        return R.getAmountOutFromReserves(1, a, b);
    }

    function minimum(uint256 bps) external pure returns (uint256) {
        return R.calcAmountOutMin(100, bps);
    }

    function testBounds() public {
        vm.expectRevert();
        this.quote(0, 1);
        vm.expectRevert();
        this.quote(1, 0);
        vm.expectRevert();
        this.minimum(1001);
        assertEq(R.calcReserveDropBps(0, 1), 0);
        assertEq(R.calcReserveDropBps(100, 110), 0);
        assertEq(R.calcDualSideLiquidityDropBps(10000, 20000, 7500, 15000), 2500);
        assertEq(R.calcDualSideLiquidityDropBps(10000, 20000, 7501, 15000), 2499);
        assertEq(R.calcDualSideLiquidityDropBps(10000, 20000, 7000, 24000), 0);
    }
}
