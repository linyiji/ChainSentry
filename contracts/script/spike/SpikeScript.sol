// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Script, console2} from "forge-std/Script.sol";
import {SpikeEndpointBase} from "../../src/spike/SpikeEndpointBase.sol";
import {SpikeReactiveLasna} from "../../src/spike/SpikeReactiveLasna.sol";
import {IPayable} from "omni/interfaces/IPayable.sol";

interface ICredit is IPayable {
    function depositTo(address target) external payable;
    function reserves(address target) external view returns (uint256);
}

abstract contract SpikeScript is Script {
    string internal config;
    string internal deployments;

    function setUp() public {
        config = vm.readFile("../config/networks.json");
        deployments = vm.readFile("../evidence/deployments.json");
    }

    function baseChain() internal view returns (uint256) {
        return vm.parseJsonUint(config, ".baseSepolia.chainId");
    }

    function lasnaChain() internal view returns (uint256) {
        return vm.parseJsonUint(config, ".reactiveLasna.chainId");
    }

    function proxy() internal view returns (address) {
        return vm.parseJsonAddress(config, ".baseSepolia.callbackProxy");
    }

    function system() internal view returns (address) {
        return vm.parseJsonAddress(config, ".reactiveLasna.systemContract");
    }

    function endpoint() internal view returns (SpikeEndpointBase) {
        return SpikeEndpointBase(payable(vm.parseJsonAddress(deployments, ".baseSepolia.endpoint")));
    }

    function reactive() internal view returns (SpikeReactiveLasna) {
        return SpikeReactiveLasna(payable(vm.parseJsonAddress(deployments, ".reactiveLasna.reactive")));
    }

    function gasLimit() internal view returns (uint64) {
        return abi.decode(vm.parseJson(config, ".baseSepolia.defaultCallbackGasLimit"), (uint64));
    }
}
