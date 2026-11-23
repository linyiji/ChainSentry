// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, TestAMMPair, StrategyVault, console2} from "./DcaScript.sol";
import {RiskMath} from "../src/libraries/RiskMath.sol";
import {Math} from "oz/utils/math/Math.sol";
import {StrategyStatus} from "../src/libraries/StrategyTypes.sol";

/// Operates only on this deployment's controlled Uniswap V2-compatible test pool.
contract SimulateShock is DcaScript {
    struct Snapshot {
        uint112 r0;
        uint112 r1;
        uint256 supply;
        uint256 shares;
    }

    function snapshot(TestAMMPair pair, address actor) private view returns (Snapshot memory s) {
        (s.r0, s.r1) = pair.getReserves();
        s.supply = pair.totalSupply();
        s.shares = pair.balanceOf(actor);
        // token0 raw units per one whole token1.
        console2.log("reserves", s.r0, s.r1);
        console2.log("mUSDC raw units per mWETH", Math.mulDiv(s.r0, 1 ether, s.r1));
        console2.log("LP total / actor", s.supply, s.shares);
    }

    function run() external {
        require(block.chainid == baseChain(), "chain");
        TestAMMPair pair = pool();
        StrategyVault v = vault();
        require(
            v.pair() == pair && address(pair.token0()) == vm.parseJsonAddress(deployments, ".baseSepolia.mockUSDC")
                && address(pair.token1()) == vm.parseJsonAddress(deployments, ".baseSepolia.mockWETH"),
            "controlled pool"
        );
        address actor = vm.envAddress("SHOCK_ACTOR");
        require(actor != vm.envAddress("DEPLOYER"), "separate demo wallets");
        StrategyVault.Strategy memory s = v.getStrategy(v.currentId());
        require(s.status == StrategyStatus.ACTIVE, "inactive");
        bytes32 mode = keccak256(bytes(vm.envString("SHOCK_MODE")));
        Snapshot memory before_ = snapshot(pair, actor);
        if (mode == keccak256("drain")) {
            uint256 q = before_.supply / 4;
            require(q > 0 && before_.shares >= q, "insufficient LP");
            vm.broadcast(actor);
            pair.removeLiquidity(q);
            Snapshot memory after_ = snapshot(pair, actor);
            require(
                before_.r0 - after_.r0 == Math.mulDiv(before_.r0, q, before_.supply)
                    && before_.r1 - after_.r1 == Math.mulDiv(before_.r1, q, before_.supply),
                "proportional amounts"
            );
            require(before_.shares - after_.shares == q && before_.supply - after_.supply == q, "LP accounting");
        } else {
            require(mode == keccak256("sell"), "mode");
            uint256 amount = s.config.maxWhaleSellAmount;
            uint256 quote = RiskMath.getAmountOutFromReserves(amount, before_.r1, before_.r0);
            vm.startBroadcast(actor);
            require(pair.token1().approve(address(pair), amount));
            pair.swapExactTokensForTokens(pair.token1(), amount, quote, actor, block.timestamp + 300);
            vm.stopBroadcast();
            Snapshot memory after_ = snapshot(pair, actor);
            require(
                RiskMath.calcDualSideLiquidityDropBps(s.baselineReserve0, s.baselineReserve1, after_.r0, after_.r1)
                        < s.config.maxReserveDropBps && after_.r0 >= s.config.minReserve0Floor
                    && after_.r1 >= s.config.minReserve1Floor,
                "not isolated sell"
            );
        }
    }
}
