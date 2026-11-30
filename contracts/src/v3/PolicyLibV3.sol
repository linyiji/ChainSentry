// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {StrategyParamsV3} from "./StrategyTypesV3.sol";

library PolicyLibV3 {
    function hash(StrategyParamsV3 memory p, address vault, address executor, bytes32 sources)
        external
        view
        returns (bytes32)
    {
        require(p.funder != address(0) && p.input != p.output && p.dex != address(0));
        require(p.minOut > 0 && p.slice > 0 && p.deposit >= p.slice && p.interval > 0 && p.maxGasPrice > 0);
        require(p.maxDropBps > 0 && p.maxDropBps <= 10000 && p.cooldown > 0);
        if (p.yieldAdapter != address(0)) require(p.safeUtilizationBps < 9200 && p.maxHealthAge > 0 && p.hotSlices > 0);
        if (p.recipient == address(0)) p.recipient = p.funder;
        return keccak256(abi.encode("ChainSentry.V3.0", block.chainid, vault, executor, p, sources));
    }
}
