// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

contract DeploySpikeLasna is SpikeScript {
    function run() external {
        require(block.chainid == lasnaChain() && system().code.length > 0);
        vm.broadcast();
        SpikeReactiveLasna guardian = new SpikeReactiveLasna(baseChain(), gasLimit());
        require(address(guardian._SERVICE_PROVIDER()) == system());
    }
}
