// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import "../script/v22/DeployCrossChainSentinel.s.sol";
import {console2} from "forge-std/console2.sol";
import {ICredit} from "../script/spike/SpikeScript.sol";

import {OperatorSystem} from "../test/v22/OperatorSystem.sol";

contract RehearsalCredit is OperatorSystem {
    function setTestDebt(address payer, uint256 amount) external { debt[payer] = amount; }
}

/// Executed in Forge's ephemeral local EVM with the dry-run wrapper.
contract UpgradePreflight is DeployCrossChainSentinel {
    function run() external {
        require(block.chainid == 31337, "local simulation only");
        vm.chainId(lasnaChain());
        vm.etch(system(), type(RehearsalCredit).runtimeCode);
        (CrossChainSentinelReactive s, PoolGuardianReactiveV2 g) = lasna();
        address operator = makeAddr("local attach operator");
        configureOperators(s, g, operator);
        uint256 floor = vm.envOr("MIN_RSC_RESERVE_WEI", uint256(1 ether));
        require(floor > 0);
        _verifyFunding(address(s), floor);
        _verifyFunding(address(g), floor);
        console2.log("POST_SETTLEMENT_RESERVE_WEI", floor);
        console2.log("LOCAL_SENTINEL",address(s));
        console2.log("LOCAL_PRIMARY",address(g));
        console2.log("LOCAL_OPERATOR",operator);
        console2.log("SENTINEL_CALLBACK_GAS",s.callbackGas());
        console2.log("PRIMARY_CALLBACK_GAS",g.callbackGas());
    }
    function _verifyFunding(address payer, uint256 floor) internal {
        RehearsalCredit ledger = RehearsalCredit(system());
        ledger.setTestDebt(payer, 1);
        address funder = makeAddr("local mock funding account");
        uint256 amount = ledger.debt(payer) + floor;
        vm.deal(funder, amount);
        vm.prank(funder);
        ledger.depositTo{value: amount}(payer);
        require(ledger.debt(payer) == 0 && ledger.reserves(payer) == floor, "unfunded payer");
    }
}
