// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Script} from "forge-std/Script.sol";

/// Read-only verification for the V3 constructor inputs on the intended Base chain.
contract VerifyPermit2V3 is Script {
    function run() external view returns (address permit2, bytes32 expectedRuntime) {
        string memory config = vm.readFile("../config/networks.json");
        require(block.chainid == vm.parseJsonUint(config, ".baseSepolia.chainId"), "chain");
        permit2 = vm.parseJsonAddress(config, ".baseSepolia.permit2.address");
        expectedRuntime = vm.parseJsonBytes32(config, ".baseSepolia.permit2.codeHash");
        require(permit2.code.length > 0 && permit2.codehash == expectedRuntime, "Permit2 runtime");
    }
}
