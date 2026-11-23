// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, ICredit, console2} from "./spike/SpikeScript.sol";
import {MockERC20} from "../src/amm/MockERC20.sol";
import {TestAMMPair} from "../src/amm/TestAMMPair.sol";
import {StrategyVault} from "../src/vault/StrategyVault.sol";
import {StrategyGuardianReactive} from "../src/reactive/StrategyGuardianReactive.sol";

abstract contract DcaScript is SpikeScript {
    uint256 internal constant TRIGGER_BUDGET = 5;

    function pool() internal view returns (TestAMMPair) {
        return TestAMMPair(vm.parseJsonAddress(deployments, ".baseSepolia.testPair"));
    }

    function vault() internal view returns (StrategyVault) {
        return StrategyVault(payable(vm.parseJsonAddress(deployments, ".baseSepolia.strategyVault")));
    }

    function guardian() internal view returns (StrategyGuardianReactive) {
        return StrategyGuardianReactive(payable(vm.parseJsonAddress(deployments, ".reactiveLasna.strategyGuardian")));
    }

    function cronEmitter() internal view returns (address) {
        return vm.parseJsonAddress(config, ".reactiveLasna.cronEmitter");
    }

    function cronTopic() internal view returns (uint256) {
        return uint256(vm.parseJsonBytes32(config, ".reactiveLasna.cron100Topic0"));
    }
}
