// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript, SpikeEndpointBase, SpikeReactiveLasna, ICredit, console2} from "./SpikeScript.sol";

interface IForkChain {
    function getChainId() external view returns (uint256);
}

contract VerifySpikeDeployment is SpikeScript {
    function run() external {
        vm.createSelectFork("base_sepolia");
        require(IForkChain(address(vm)).getChainId() == baseChain());
        SpikeEndpointBase base = endpoint();
        SpikeReactiveLasna guardian = reactive();
        require(
            address(base).code.length > 0 && proxy().code.length > 0 && address(base._SERVICE_PROVIDER()) == proxy()
                && base._CALLBACK_SENDER() == address(guardian)
        );
        report(proxy(), address(base));
        vm.createSelectFork("lasna");
        require(
            IForkChain(address(vm)).getChainId() == lasnaChain() && address(guardian).code.length > 0
                && system().code.length > 0 && address(guardian._SERVICE_PROVIDER()) == system()
        );
        (uint256 chain, address emitter, uint256 t0, uint256 t1, uint256 t2, uint256 t3) = guardian.filter();
        require(
            chain == baseChain() && emitter == address(base) && t0 == uint256(SpikeEndpointBase.PingTriggered.selector)
                && t1 == guardian.wildcard() && t2 == t1 && t3 == t1 && guardian.subscribed()
                && guardian.gasLimit() == gasLimit()
        );
        report(system(), address(guardian));
    }

    function report(address provider, address payer) private view {
        console2.log("chain", IForkChain(address(vm)).getChainId());
        console2.log("block", vm.getBlockNumber());
        console2.log("provider", provider);
        console2.log("payer", payer);
        console2.log("native balance", payer.balance);
        console2.log("reserves", ICredit(payable(provider)).reserves(payer));
        uint256 debt = ICredit(payable(provider)).debt(payer);
        console2.log("debt", debt);
        require(debt == 0, "outstanding debt");
    }
}
