// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaScript, MockERC20, TestAMMPair} from "./DcaScript.sol";

/// Deploy the controlled Uniswap V2-compatible testnet AMM and seed its demo pool.
contract DeployTestAMM is DcaScript {
    function run() external {
        require(block.chainid == baseChain());
        address deployer = vm.envAddress("DEPLOYER");
        vm.startBroadcast(deployer);
        MockERC20 usd = new MockERC20("Mock USDC", "mUSDC", 6);
        MockERC20 weth = new MockERC20("Mock WETH", "mWETH", 18);
        TestAMMPair pair = new TestAMMPair(usd, weth);
        usd.mint(deployer, 100025e6);
        weth.mint(deployer, 50 ether);
        usd.approve(address(pair), 100000e6);
        weth.approve(address(pair), 50 ether);
        pair.addLiquidity(100000e6, 50 ether);
        vm.stopBroadcast();
    }
}
