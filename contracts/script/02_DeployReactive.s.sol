// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, StrategyGuardianReactive} from "./DcaScript.sol";

contract DeployReactive is DcaScript {
    function run() external {
        require(block.chainid == lasnaChain() && system().code.length != 0);
        vm.broadcast();
        StrategyGuardianReactive g =
            new StrategyGuardianReactive(baseChain(), cronEmitter(), cronTopic(), gasLimit(), TRIGGER_BUDGET, 600);
        require(address(g._SERVICE_PROVIDER()) == system() && !g.isCronSubscribed());
    }
}
