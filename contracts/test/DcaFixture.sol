// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Test, Vm} from "forge-std/Test.sol";
import {MockOmniSystem, MockCallbackProxy, IReactive} from "./mocks/OmniHarness.sol";
import {MockERC20} from "../src/amm/MockERC20.sol";
import {TestAMMPair} from "../src/amm/TestAMMPair.sol";
import {StrategyVault} from "../src/vault/StrategyVault.sol";
import {StrategyGuardianReactive} from "../src/reactive/StrategyGuardianReactive.sol";
import {
    StrategyConfig,
    StrategyStatus as Status,
    RiskType,
    ControlAction as Action
} from "../src/libraries/StrategyTypes.sol";

abstract contract DcaFixture is Test {
    MockERC20 internal usd;
    MockERC20 internal weth;
    TestAMMPair internal pair;
    StrategyVault internal vault;
    StrategyGuardianReactive internal guardian;
    MockCallbackProxy internal proxy;
    MockOmniSystem internal sys;
    uint256 internal lasna;
    uint256 internal baseChain;
    StrategyConfig internal c;

    function setUp() public virtual {
        string memory cfg = vm.readFile("../config/networks.json");
        baseChain = vm.parseJsonUint(cfg, ".baseSepolia.chainId");
        lasna = vm.parseJsonUint(cfg, ".reactiveLasna.chainId");
        vm.chainId(lasna);
        sys = MockOmniSystem(vm.parseJsonAddress(cfg, ".reactiveLasna.systemContract"));
        vm.etch(address(sys), type(MockOmniSystem).runtimeCode);
        guardian = new StrategyGuardianReactive(
            baseChain,
            vm.parseJsonAddress(cfg, ".reactiveLasna.cronEmitter"),
            uint256(vm.parseJsonBytes32(cfg, ".reactiveLasna.cron100Topic0")),
            abi.decode(vm.parseJson(cfg, ".baseSepolia.defaultCallbackGasLimit"), (uint64)),
            5,
            600
        );
        vm.chainId(baseChain);
        usd = new MockERC20("Mock USDC", "mUSDC", 6);
        weth = new MockERC20("Mock WETH", "mWETH", 18);
        pair = new TestAMMPair(usd, weth);
        usd.mint(address(this), 200000e6);
        weth.mint(address(this), 100 ether);
        usd.approve(address(pair), type(uint256).max);
        weth.approve(address(pair), type(uint256).max);
        pair.addLiquidity(100000e6, 50 ether);
        proxy = new MockCallbackProxy();
        vault = new StrategyVault(address(proxy), address(guardian), pair, lasna, guardian.maxCronTriggers());
        usd.approve(address(vault), type(uint256).max);
        guardian.bindVaultAndActivateControl(address(vault));
        c = StrategyConfig(10e6, 25e6, 2, 0, 1, 1, 2500, 100, 0, 2, 1 ether, 1000e6, false, 20);
    }

    function tick(bytes32 id, uint256 version, uint256 cycle, uint256 source) internal {
        vm.prank(address(proxy));
        vault.onCronTick(address(guardian), id, version, cycle, block.timestamp + 60, lasna, source, 0);
    }
}
