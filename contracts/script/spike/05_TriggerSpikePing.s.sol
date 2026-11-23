// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

contract TriggerSpikePing is SpikeScript {
    function run() external {
        require(block.chainid == baseChain());
        SpikeEndpointBase base = endpoint();
        require(base._CALLBACK_SENDER() == address(reactive()));
        bytes32 id = vm.envBytes32("RUN_ID");
        uint256 nonce = vm.envUint("PING_NONCE");
        vm.broadcast();
        base.triggerPing(id, nonce);
    }
}
