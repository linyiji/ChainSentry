// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IdleYieldManager} from "../../src/v2/yield/IdleYieldManager.sol";
import {Test, Vm} from "forge-std/Test.sol";
import {MockOmniSystem, MockCallbackProxy, IReactive} from "../mocks/OmniHarness.sol";
import {PoolGuardianReactiveV2} from "../../src/v2/guardian/PoolGuardianReactiveV2.sol";
import {StrategyVaultV2} from "../../src/v2/vault/StrategyVaultV2.sol";
import {PoolRiskRegistry, IPayable} from "../../src/v2/registry/PoolRiskRegistry.sol";
import {MockERC4626YieldVault} from "../../src/v2/mocks/MockERC4626YieldVault.sol";
import {UniswapV2Adapter, TestAMMPair} from "../../src/v2/adapters/UniswapV2Adapter.sol";
import {MockERC20} from "../../src/amm/MockERC20.sol";
import "../../src/v2/types/StrategyTypesV2.sol";

abstract contract V2Fixture is Test {
    MockERC20 cash;
    MockERC20 asset;
    TestAMMPair pair;
    UniswapV2Adapter dex;
    MockERC4626YieldVault yield;
    PoolGuardianReactiveV2 guardian;
    StrategyVaultV2 vault;
    PoolRiskRegistry registry;
    MockOmniSystem sys;
    MockCallbackProxy proxy;
    StrategyParams p;
    uint256 base;
    uint256 lasna;
    uint256 topic;
    address emitter;
    uint256 nonce;
    uint256 constant ORDER = 100e6;

    function setUp() public virtual {
        string memory cfg = vm.readFile("../config/networks.json");
        base = vm.parseJsonUint(cfg, ".baseSepolia.chainId");
        lasna = vm.parseJsonUint(cfg, ".reactiveLasna.chainId");
        emitter = vm.parseJsonAddress(cfg, ".reactiveLasna.cronEmitter");
        topic = uint256(vm.parseJsonBytes32(cfg, ".reactiveLasna.cron100Topic0"));
        sys = MockOmniSystem(vm.parseJsonAddress(cfg, ".reactiveLasna.systemContract"));
        vm.etch(address(sys), type(MockOmniSystem).runtimeCode);
        vm.chainId(lasna);
        guardian = new PoolGuardianReactiveV2(base, emitter, topic, 1000000);
        vm.chainId(base);
        proxy = new MockCallbackProxy();
        registry = new PoolRiskRegistry(IPayable(payable(address(proxy))), address(guardian));
        vault = new StrategyVaultV2(registry);
        registry.bindVault(vault);
        cash = new MockERC20("Cash", "C", 6);
        asset = new MockERC20("Asset", "A", 18);
        pair = new TestAMMPair(cash, asset);
        dex = new UniswapV2Adapter(pair);
        vault.configureDex(dex);
        yield = new MockERC4626YieldVault(cash);
        vault.configureYield(address(yield), true);
        cash.mint(address(this), 1000000e6);
        asset.mint(address(this), 1000 ether);
        cash.approve(address(pair), type(uint256).max);
        asset.approve(address(pair), type(uint256).max);
        pair.addLiquidity(100000e6, 100 ether);
        cash.approve(address(vault), type(uint256).max);
        p.rules = StrategyConfig(uint112(ORDER), 2000e6, 20, 0, 1, 1, 2000, 100, 10000, 3, 1 ether, 1 ether, false, 100);
        p.tokenIn = address(cash);
        p.tokenOut = address(asset);
        p.rollingWindowBlocks = 40;
        p.maxPoolImpactBps = 100;
        p.effectiveFeeBps = 10;
        p.limitsVersion = 1;
        p.pair = address(pair);
        p.adapter = address(dex);
        p.maxGasPriceWei = 1 gwei;
        p.maxCronTriggers = 50;
        p.maxNetSellRaw = 2 ether;
        guardian.bind(address(vault), address(registry));
    }

    function enable() internal {
        p.yieldAdapter = address(yield);
        p.hotBufferSlices = 2;
        p.yieldPerformanceFeeBps = 1000;
    }

    function record(address origin, uint256 sig, bytes memory data) internal returns (IReactive.LogRecord memory l) {
        l.chainId = base;
        l.contractAddress = origin;
        l.topic0 = sig;
        l.data = data;
        l.blockNumber = block.number;
        l.txHash = ++nonce;
        l.logIndex = nonce;
    }

    function sendLog(IReactive.LogRecord memory l) internal {
        vm.chainId(lasna);
        sys.deliver(guardian, l);
        vm.chainId(base);
    }

    function deliverControl() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            Vm.Log memory e = logs[i];
            if (e.emitter != address(vault) || e.topics[0] != StrategyVaultV2.StrategyControl.selector) continue;
            IReactive.LogRecord memory l = record(e.emitter, uint256(e.topics[0]), e.data);
            l.topic1 = uint256(e.topics[1]);
            l.topic2 = uint256(e.topics[2]);
            sendLog(l);
        }
    }

    function create(uint256 amount) internal returns (uint256 id) {
        vm.recordLogs();
        id = vault.createStrategy(p, amount);
        deliverControl();
    }

    function health(uint256 id) internal view returns (StrategyVaultV2.Health memory) {
        return vault.getVaultHealthSnapshot(id);
    }

    function nextBlock() internal {
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + 2);
    }

    function tick(uint256 id, uint64 cycle) internal {
        nextBlock();
        Tick memory t = Tick(id, health(id).account.version, cycle, uint64(block.timestamp + 100), bytes32(++nonce), 0);
        uint64 epoch = registry.latestEpoch(p.pair);
        vm.prank(address(proxy));
        registry.onCronTick(address(guardian), t, epoch, p.pair);
    }

    function relay() internal {
        proxy.deliver(sys.target(), address(guardian), sys.payload());
    }

    function market(uint256 sig, bytes memory data) internal {
        nextBlock();
        sendLog(record(p.pair, sig, data));
        relay();
    }

    function shock(uint16 util, uint256 liquid, bool offline) internal {
        vm.recordLogs();
        yield.configureLiquidity(liquid, util, offline);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        sendLog(record(address(yield), uint256(logs[0].topics[0]), logs[0].data));
    }

    function cancel(uint256 id) internal {
        vm.recordLogs();
        vault.cancelStrategy(id);
        deliverControl();
    }
}
