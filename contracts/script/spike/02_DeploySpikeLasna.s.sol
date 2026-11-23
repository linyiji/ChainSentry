// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

contract DeploySpikeLasna is SpikeScript {
    function run() external {
        require(block.chainid == lasnaChain() && system().code.length > 0);
        address owner = vm.envAddress("DEPLOYER");
        require(
            vm.computeCreateAddress(owner, vm.getNonce(owner)) == vm.envAddress("PREDICTED_REACTIVE"),
            "Lasna nonce changed"
        );
        vm.broadcast(owner);
        SpikeReactiveLasna guardian = new SpikeReactiveLasna(baseChain(), address(endpoint()), gasLimit());
        require(address(guardian._SERVICE_PROVIDER()) == system());
    }
}
