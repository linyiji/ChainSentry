// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

contract DeploySpikeBase is SpikeScript {
    function run() external {
        require(block.chainid == baseChain());
        address predicted = vm.envAddress("PREDICTED_REACTIVE");
        vm.broadcast();
        new SpikeEndpointBase(proxy(), predicted);
    }
}
