// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {TestAMMPair} from "../../src/amm/TestAMMPair.sol";

/// Local rehearsal source. Both Sync fields carry a normalized price index, not AMM balances.
/// The driver samples after a controlled swap. Base's callback recheck reads the pair again.
contract LocalPriceIndex {
    TestAMMPair public immutable pair;
    uint112 public immutable anchorCash;
    uint112 public immutable anchorAsset;
    event Sync(uint112 index0, uint112 index1);

    constructor(TestAMMPair pair_) {
        pair = pair_;
        (anchorCash, anchorAsset) = pair_.getReserves();
        require(anchorCash != 0 && anchorAsset != 0);
    }

    function getReserves() public view returns (uint112, uint112) {
        (uint112 cash, uint112 asset) = pair.getReserves();
        require(asset != 0);
        uint256 numerator = uint256(cash) * anchorAsset;
        uint256 denominator = uint256(asset) * anchorCash;
        // Ceiling ensures a dip of 9.999% cannot fire a 10% loss rule.
        uint112 index = numerator >= denominator ? 10000 : uint112((numerator * 10000 + denominator - 1) / denominator);
        return (index, index);
    }

    function sample() external {
        (uint112 a, uint112 b) = getReserves();
        emit Sync(a, b);
    }
}
