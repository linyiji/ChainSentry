// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test} from "forge-std/Test.sol";
import {TestAMMPair} from "../../src/amm/TestAMMPair.sol";
import {LocalPriceIndex} from "../mocks/LocalPriceIndex.sol";

contract LocalPriceIndexTest is Test {
    function testInclusiveLossThresholdAndUpside() public {
        address pair = makeAddr("controlledPair");
        bytes memory reserves = abi.encodeCall(TestAMMPair.getReserves, ());
        vm.mockCall(pair, reserves, abi.encode(uint112(100000), uint112(50000)));
        LocalPriceIndex source = new LocalPriceIndex(TestAMMPair(pair));
        uint112[5] memory cash = [uint112(90001), 90000, 89999, 105000, 112000];
        uint112[5] memory expected = [uint112(9001), 9000, 9000, 10000, 10000];
        for (uint256 i; i < cash.length; ++i) {
            vm.mockCall(pair, reserves, abi.encode(cash[i], uint112(50000)));
            (uint112 a, uint112 b) = source.getReserves();
            assertEq(a, expected[i]);
            assertEq(b, a);
        }
    }
}
