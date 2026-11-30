// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Test} from "forge-std/Test.sol";
import {MockOmniSystem, MockCallbackProxy} from "../mocks/OmniHarness.sol";
import "../../script/v22/DeployCrossChainSentinel.s.sol";
import "../../script/v22/TriggerL1ShockRehearsal.s.sol";

contract RehearsalTest is Test {
    function testControlledShockOnUnichain() public {
        TriggerL1ShockRehearsal shock = new TriggerL1ShockRehearsal();
        shock.setUp();
        vm.chainId(vm.parseJsonUint(vm.readFile("../config/networks.json"), ".unichainSepolia.chainId"));
        (RehearsalPool pool, RehearsalVesting vesting) = shock.fixtures();
        shock.drain(pool);
        assertEq(pool.reserve1(), 0.78 ether);
        shock.release(vesting, 1);
    }

    function testDeploymentWiringAndControlledOriginScripts() public {
        string memory cfg = vm.readFile("../config/networks.json");
        uint256 base = vm.parseJsonUint(cfg, ".baseSepolia.chainId");
        uint256 lasna = vm.parseJsonUint(cfg, ".reactiveLasna.chainId");
        vm.etch(vm.parseJsonAddress(cfg, ".baseSepolia.callbackProxy"), type(MockCallbackProxy).runtimeCode);
        vm.etch(vm.parseJsonAddress(cfg, ".reactiveLasna.systemContract"), type(MockOmniSystem).runtimeCode);
        DeployCrossChainSentinel deploy = new DeployCrossChainSentinel();
        deploy.setUp();
        vm.chainId(lasna);
        (CrossChainSentinelReactive sentinel, PoolGuardianReactiveV2 guardian) = deploy.lasna();
        vm.chainId(base);
        (SentinelSignalRouter router, SentinelVault vault) = deploy.base(address(sentinel), address(guardian));
        deploy.verifyBase(router, vault, address(guardian), address(sentinel));
        vm.chainId(lasna);
        deploy.wire(sentinel, guardian, address(router), address(vault));
        deploy.provision(guardian, address(vault), address(0));
        deploy.verifyLasna(sentinel, guardian, address(vault), address(router));
        vm.chainId(vm.parseJsonUint(cfg, ".ethereumSepolia.chainId"));
        TriggerL1ShockRehearsal shock = new TriggerL1ShockRehearsal();
        shock.setUp();
        (RehearsalPool pool, RehearsalVesting vesting) = shock.fixtures();
        (uint112 anchor0, uint112 anchor1) = pool.getReserves();
        assertEq(anchor0, 1000000);
        assertEq(anchor1, 1 ether);
        shock.drain(pool);
        assertEq(pool.reserve0(), 780000);
        shock.release(vesting, 1000);
    }
}
