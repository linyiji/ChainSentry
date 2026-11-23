// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

contract WireAndFundSpike is SpikeScript {
    function run() external {
        if (block.chainid == baseChain()) {
            SpikeEndpointBase base = endpoint();
            address sender = address(reactive());
            require(address(base._SERVICE_PROVIDER()) == proxy());
            uint256 amount = vm.envUint("BASE_CALLBACK_FUND_WEI");
            vm.startBroadcast();
            base.bindReactiveSender(sender);
            ICredit(payable(proxy())).depositTo{value: amount}(address(base));
            vm.stopBroadcast();
        } else {
            require(block.chainid == lasnaChain());
            SpikeReactiveLasna guardian = reactive();
            require(address(guardian._SERVICE_PROVIDER()) == system());
            uint256 amount = vm.envUint("LASNA_FUND_AMOUNT_WEI");
            vm.broadcast();
            (bool ok,) = address(guardian).call{value: amount}("");
            require(ok);
        }
    }
}
