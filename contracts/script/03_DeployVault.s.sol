// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, StrategyVault} from "./DcaScript.sol";

contract DeployVault is DcaScript {
    function run() external {
        require(block.chainid == baseChain());
        vm.broadcast();
        new StrategyVault(proxy(), address(guardian()), pool(), lasnaChain(), TRIGGER_BUDGET);
    }
}
