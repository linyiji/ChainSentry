// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, IPayable} from "../spike/SpikeScript.sol";
import {CrossChainSentinelReactive} from "../../src/v22/CrossChainSentinelReactive.sol";
import {SentinelVault, SentinelSignalRouter} from "../../src/v22/SentinelSignalRouter.sol";
import {PoolGuardianReactiveV2} from "../../src/v2/guardian/PoolGuardianReactiveV2.sol";

contract DeployCrossChainSentinel is SpikeScript {
    function primaryGasLimit() internal view returns (uint64) {
        return abi.decode(vm.parseJson(config, ".baseSepolia.primaryGuardianCallbackGasLimit"), (uint64));
    }

    function lasna() public returns (CrossChainSentinelReactive s, PoolGuardianReactiveV2 g) {
        return _lasna(primaryGasLimit());
    }

    /// Reproduce the original public Run 004 deployment with its original per-ticket ceiling.
    function lasnaLegacy004() external returns (CrossChainSentinelReactive, PoolGuardianReactiveV2) {
        return _lasna(gasLimit());
    }

    function _lasna(uint64 primaryLimit) internal returns (CrossChainSentinelReactive s, PoolGuardianReactiveV2 g) {
        require(block.chainid == lasnaChain() && system().code.length > 0);
        vm.startBroadcast();
        s = new CrossChainSentinelReactive(baseChain(), gasLimit());
        g = new PoolGuardianReactiveV2(
            baseChain(),
            vm.parseJsonAddress(config, ".reactiveLasna.cronEmitter"),
            uint256(vm.parseJsonBytes32(config, ".reactiveLasna.cron100Topic0")),
            primaryLimit
        );
        vm.stopBroadcast();
    }

    function configureOperators(CrossChainSentinelReactive s, PoolGuardianReactiveV2 g, address operator) public {
        require(block.chainid == lasnaChain() && operator != address(0) && operator != s.owner() && operator != g.owner());
        require(g.callbackGas() == primaryGasLimit() && s.callbackGas() == gasLimit());
        vm.startBroadcast();
        s.setAttachOperator(operator);
        g.setAttachOperator(operator);
        vm.stopBroadcast();
        require(s.attachOperator() == operator && g.attachOperator() == operator);
    }

    function base(address sentinel, address guardian) public returns (SentinelSignalRouter r, SentinelVault v) {
        require(block.chainid == baseChain() && proxy().code.length > 0 && sentinel != guardian);
        vm.startBroadcast();
        r = new SentinelSignalRouter(IPayable(payable(proxy())), guardian, sentinel, baseChain());
        v = new SentinelVault(r);
        r.bindVault(v);
        vm.stopBroadcast();
    }

    function wire(CrossChainSentinelReactive s, PoolGuardianReactiveV2 g, address router, address vault) public {
        require(block.chainid == lasnaChain());
        vm.startBroadcast();
        s.bindRouter(router, vault);
        g.bind(vault, router);
        g.initCron();
        vm.stopBroadcast();
    }

    function provision(PoolGuardianReactiveV2 g, address pair, address adapter) public {
        require(block.chainid == lasnaChain());
        vm.startBroadcast();
        g.initCron();
        g.provisionPool(pair);
        if (adapter != address(0)) g.provisionYield(adapter, true);
        vm.stopBroadcast();
    }

    function verifyBase(SentinelSignalRouter router, SentinelVault vault, address guardian, address sentinel)
        public
        view
    {
        require(block.chainid == baseChain() && address(router).code.length != 0 && address(vault).code.length != 0);
        require(address(vault.registry()) == address(router) && address(router.vault()) == address(vault));
        require(
            address(router._SERVICE_PROVIDER()) == proxy() && router._CALLBACK_SENDER() == guardian
                && router.sentinel() == sentinel
        );
    }

    function verifyLasna(
        CrossChainSentinelReactive sentinel,
        PoolGuardianReactiveV2 guardian,
        address vault,
        address router
    ) public view {
        _verifyLasna(sentinel, guardian, vault, router, primaryGasLimit());
    }

    function verifyLasnaLegacy004(
        CrossChainSentinelReactive sentinel,
        PoolGuardianReactiveV2 guardian,
        address vault,
        address router
    ) public view {
        _verifyLasna(sentinel, guardian, vault, router, gasLimit());
    }

    function _verifyLasna(
        CrossChainSentinelReactive sentinel,
        PoolGuardianReactiveV2 guardian,
        address vault,
        address router,
        uint64 primaryLimit
    ) internal view {
        require(
            block.chainid == lasnaChain() && address(sentinel).code.length != 0 && address(guardian).code.length != 0
        );
        require(sentinel.destination() == baseChain() && sentinel.router() == router && sentinel.vault() == vault);
        require(guardian.callbackGas() == primaryLimit && sentinel.callbackGas() == gasLimit());
        require(guardian.baseChain() == baseChain() && guardian.vault() == vault && guardian.registry() == router);
    }
}
