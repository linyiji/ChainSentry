// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

interface ISignalAdapter {
    function readSignal(address pair) external view returns (bytes32 kind, uint256 value, uint256 observedBlock);
}

interface ISafeStrategyModule {
    function encodeAction(uint256 strategyId, bytes4 action) external view returns (address target, bytes memory data);
}

interface IBatchExecutor {
    function quoteBatch(address pair, uint256[] calldata amounts) external view returns (uint256[] memory outputs);
}
