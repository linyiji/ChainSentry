// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, StrategyVault, StrategyGuardianReactive, TestAMMPair, ICredit, console2} from "./DcaScript.sol";
import {IForkChain} from "./spike/04_VerifySpikeDeployment.s.sol";

contract VerifyDeployment is DcaScript {
    function run() external {
        StrategyVault v = vault();
        StrategyGuardianReactive g = guardian();
        TestAMMPair pair = pool();
        vm.createSelectFork("base_sepolia");
        require(
            IForkChain(address(vm)).getChainId() == baseChain() && address(v).code.length > 0
                && address(pair).code.length > 0
        );
        require(
            v._CALLBACK_SENDER() == address(g) && address(v._SERVICE_PROVIDER()) == proxy() && v.pair() == pair
                && v.reactiveChain() == lasnaChain()
        );
        require(
            address(v.tokenIn()) == vm.parseJsonAddress(deployments, ".baseSepolia.mockUSDC")
                && address(v.tokenOut()) == vm.parseJsonAddress(deployments, ".baseSepolia.mockWETH")
        );
        (uint112 a, uint112 b) = pair.getReserves();
        require(a > 0 && b > 0);
        console2.log("controlled pool reserves", a, b);
        report(proxy(), address(v));
        require(ICredit(payable(proxy())).reserves(address(v)) > 0);
        vm.createSelectFork("lasna");
        require(
            IForkChain(address(vm)).getChainId() == lasnaChain() && address(g).code.length > 0
                && address(g._SERVICE_PROVIDER()) == system()
        );
        (uint256 chain, address target, uint256 t0, uint256 t1, uint256 t2, uint256 t3) = g.controlSubSpec();
        require(
            chain == baseChain() && target == address(v) && t0 == uint256(StrategyVault.StrategyControl.selector)
                && t1 == g.wildcard() && t2 == t1 && t3 == t1
        );
        (chain, target, t0, t1, t2, t3) = g.cronSubSpec();
        require(
            chain == lasnaChain() && target == cronEmitter() && t0 == cronTopic() && t1 == g.wildcard() && t2 == t1
                && t3 == t1
        );
        require(g.callbackGas() == gasLimit() && g.maxCronTriggers() == TRIGGER_BUDGET);
        report(system(), address(g));
    }

    function report(address provider, address payer) private view {
        console2.log("chain/block", IForkChain(address(vm)).getChainId(), vm.getBlockNumber());
        console2.log("provider", provider);
        console2.log("payer", payer);
        console2.log("balance/reserves", payer.balance, ICredit(payable(provider)).reserves(payer));
        uint256 debt = ICredit(payable(provider)).debt(payer);
        console2.log("debt", debt);
        require(debt == 0);
    }
}
