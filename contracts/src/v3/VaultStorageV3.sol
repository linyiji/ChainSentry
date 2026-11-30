// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {StrategyParamsV3, PositionV3} from "./StrategyTypesV3.sol";

abstract contract VaultStorageV3 {
    mapping(uint256 => StrategyParamsV3) internal policies;
    mapping(uint256 => PositionV3) internal positions;
    mapping(address => bool) public allowedDex;
    mapping(address => bool) public allowedYield;
    mapping(address => uint64) public recallEpoch;
    mapping(address => uint64) public recalledAt;
    uint256 public nextId;
}
