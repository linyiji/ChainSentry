// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, StrategyVault, StrategyGuardianReactive, ICredit} from "./DcaScript.sol";

contract WireAndFund is DcaScript {
    function run() external {
        StrategyVault v = vault();
        StrategyGuardianReactive g = guardian();
        if (block.chainid == baseChain()) {
            require(address(v._SERVICE_PROVIDER()) == proxy() && v._CALLBACK_SENDER() == address(g));
            ICredit credit = ICredit(payable(proxy()));
            uint256 target = vm.envUint("BASE_CALLBACK_FUND_WEI") + credit.debt(address(v));
            uint256 reserves = credit.reserves(address(v));
            if (target > reserves) {
                vm.broadcast();
                credit.depositTo{value: target - reserves}(address(v));
            }
        } else {
            require(block.chainid == lasnaChain() && address(g._SERVICE_PROVIDER()) == system());
            uint256 target = vm.envUint("LASNA_FUND_AMOUNT_WEI");
            (, address bound,,,,) = g.controlSubSpec();
            require(bound == address(0) || bound == address(v));
            vm.startBroadcast();
            if (address(g).balance < target) {
                (bool ok,) = address(g).call{value: target - address(g).balance}("");
                require(ok);
            }
            if (bound == address(0)) g.bindVaultAndActivateControl(address(v));
            vm.stopBroadcast();
        }
    }
}
