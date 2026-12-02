// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "../v2/V2Fixture.sol";
import "../../src/v22/CrossChainSentinelReactive.sol";
import "../../src/v22/SentinelSignalRouter.sol";
import "../../script/v22/TriggerL1ShockRehearsal.s.sol";

contract SentinelTest is V2Fixture {
    CrossChainSentinelReactive sentinel;
    SentinelSignalRouter router;
    RehearsalPool originPool;
    RehearsalVesting vesting;
    uint256 originChain;

    function setUp() public override {
        super.setUp();
        originChain = vm.parseJsonUint(vm.readFile("../config/networks.json"), ".ethereumSepolia.chainId");
        originPool = new RehearsalPool();
        vesting = new RehearsalVesting();
        vm.chainId(lasna);
        guardian = new PoolGuardianReactiveV2(base, emitter, topic, 1000000);
        sentinel = new CrossChainSentinelReactive(base, 500000);
        vm.chainId(base);
        router = new SentinelSignalRouter(IPayable(payable(address(proxy))), address(guardian), address(sentinel), base);
        registry = router;
        vault = new SentinelVault(registry);
        router.bindVault(vault);
        vault.configureDex(dex);
        vault.configureYield(address(yield), true);
        cash.approve(address(vault), type(uint256).max);
        guardian.bind(address(vault), address(router));
        sentinel.bindRouter(address(router), address(vault));
    }

    function spec(uint8 kind, uint8 action, uint256 threshold) internal view returns (WatchedSource memory s) {
        s = WatchedSource(originChain, address(originPool), kind, action, threshold, 0, 0, false, 0);
        if (kind == 0 || kind == 2) {
            s.reference0 = 1000000;
            s.reference1 = 1 ether;
        }
    }

    function attach(uint256 id, WatchedSource memory s) internal {
        WatchedSource[] memory list = new WatchedSource[](1);
        list[0] = s;
        router.bindSources(id, list);
        sentinel.attach(id, health(id).account.version, vault.computePolicyHash(vault.getStrategyParams(id)), list);
    }

    function logFor(WatchedSource memory s, bytes memory data) internal returns (IReactive.LogRecord memory l) {
        l = record(s.sourceContract, sentinel.topic(s), data);
        l.chainId = originChain;
    }

    function deliver(IReactive.LogRecord memory l) internal {
        vm.chainId(lasna);
        vm.prank(address(sys));
        sentinel.react{gas: 900000}(l);
        vm.chainId(base);
    }

    function fromEvent(Vm.Log memory e) internal returns (IReactive.LogRecord memory l) {
        l = record(e.emitter, uint256(e.topics[0]), e.data);
        if (e.topics.length > 1) l.topic1 = uint256(e.topics[1]);
        if (e.topics.length > 2) l.topic2 = uint256(e.topics[2]);
        l.chainId = block.chainid;
    }

    function forward() internal {
        proxy.deliver{gas: 500000}(address(router), address(sentinel), sys.payload());
    }

    function testReferenceCountingAndRealControlledSync() public {
        uint256 a = create(ORDER * 4);
        uint256 b = create(ORDER * 4);
        WatchedSource memory s = spec(0, 2, 2200);
        attach(a, s);
        bytes32 tuple = sys.added();
        attach(b, s);
        assertEq(sentinel.refCount(originChain, address(originPool), sentinel.topic(s)), 2);
        sentinel.detach(b);
        assertTrue(sys.subscribed(tuple));
        vm.chainId(originChain);
        vm.recordLogs();
        originPool.drain();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        deliver(fromEvent(logs[0]));
        assertTrue(sys.subscribed(tuple));
        vm.recordLogs();
        forward();
        forward();
        relaySentinelControls();
        assertEq(sys.removed(), tuple);
        assertFalse(sys.subscribed(tuple));
        assertEq(uint256(health(a).account.status), uint256(Status.PAUSED_RISK));
        assertEq(health(a).account.spent, 0);
        assertEq(uint256(health(b).account.status), uint256(Status.ACTIVE));
    }

    function testAttachOperatorCanOnlyAttach() public {
        uint256 id = create(ORDER * 4);
        WatchedSource[] memory sources = new WatchedSource[](1);
        sources[0] = spec(0, 2, 1500);
        bytes32 core = vault.computePolicyHash(vault.getStrategyParams(id));
        address operator = makeAddr("attach operator");
        vm.expectRevert(bytes("attach authority"));
        vm.prank(operator);
        sentinel.attach(id, 1, core, sources);
        sentinel.setAttachOperator(operator);
        vm.startPrank(operator);
        sentinel.attach(id, 1, core, sources);
        vm.expectRevert();
        sentinel.detach(id);
        vm.expectRevert();
        sentinel.setAttachOperator(operator);
        vm.stopPrank();
        sentinel.setAttachOperator(address(0));
        vm.expectRevert(bytes("attach authority"));
        vm.prank(operator);
        sentinel.attach(id, 2, core, sources);
    }

    function testRun005SamePoolDifferentialDrain() public {
        originChain = vm.parseJsonUint(vm.readFile("../config/networks.json"), ".unichainSepolia.chainId");
        uint256 strict = create(ORDER * 4);
        uint256 relaxed = create(ORDER * 4);
        attach(strict, spec(0, 2, 1500));
        attach(relaxed, spec(0, 2, 3500));
        uint256 before = sys.requests();
        vm.chainId(originChain);
        vm.recordLogs();
        originPool.drain();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        deliver(fromEvent(logs[0]));
        assertEq(sys.requests(), before + 1);
        forward();
        assertEq(uint256(health(strict).account.status), uint256(Status.PAUSED_RISK));
        tick(strict, uint64(strict % 32));
        tick(relaxed, uint64(relaxed % 32));
        assertEq(health(strict).account.spent, 0);
        assertEq(health(relaxed).account.spent, ORDER);
    }

    function testMintGuardAndProxyAuthorization() public {
        uint256 id = create(ORDER * 4);
        WatchedSource memory s = spec(3, 2, 1000);
        attach(id, s);
        IReactive.LogRecord memory l = logFor(s, abi.encode(1000));
        l.topic1 = 1;
        uint256 before = sys.requests();
        deliver(l);
        assertEq(sys.requests(), before);
        ++l.logIndex;
        l.topic1 = 0;
        deliver(l);
        bytes memory payload = sys.payload();
        vm.expectRevert();
        proxy.deliver(address(router), address(guardian), payload);
        (bool ok,) = address(router).call(sys.payload());
        assertFalse(ok);
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
    }

    function testPegRecallReturnsOnlyThisPositionsAssets() public {
        enable();
        uint256 id = create(ORDER * 8);
        uint256 other = create(ORDER * 8);
        uint256 initialHot = health(id).hotBufferInRaw;
        WatchedSource memory s = spec(2, 3, 200);
        attach(id, s);
        IReactive.LogRecord memory l = logFor(s, abi.encode(1000000, 0.98 ether));
        uint256 n = sys.requests();
        deliver(l);
        assertEq(sys.requests(), n);
        ++l.logIndex;
        l.data = abi.encode(1000000, 0.979999 ether);
        deliver(l);
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
        assertEq(health(id).idleShares, 0);
        assertGt(health(id).hotBufferInRaw, initialHot);
        assertGt(health(other).idleShares, 0);
    }

    function testWindowExpiresAndSoftSkipConsumedOnce() public {
        uint256 id = create(ORDER * 8);
        WatchedSource memory s = spec(1, 1, 100);
        attach(id, s);
        IReactive.LogRecord memory l = logFor(s, abi.encode(0, 60, 0, 0));
        uint256 n = sys.requests();
        l.blockNumber = 200;
        deliver(l);
        l.blockNumber += 40;
        deliver(l);
        assertEq(sys.requests(), n);
        ++l.blockNumber;
        ++l.txHash;
        deliver(l);
        forward();
        tick(id, 1);
        assertEq(health(id).account.spent, 0);
        tick(id, 1);
        assertEq(health(id).account.spent, 0);
        tick(id, 33);
        assertGt(health(id).account.spent, 0);
    }

    function testLateUnlockCannotPauseResumedVersion() public {
        uint256 id = create(ORDER * 4);
        WatchedSource memory s = spec(3, 2, 1000);
        s.sourceContract = address(vesting);
        s.vesting = true;
        attach(id, s);
        vm.chainId(originChain);
        vm.recordLogs();
        vesting.release(1000);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        deliver(fromEvent(logs[0]));
        vault.pauseStrategy(id);
        vault.resumeStrategy(id);
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.ACTIVE));
    }

    function testControlClosesSubscriptionAndKeepsControlFilter() public {
        bytes32 control = sys.added();
        uint256 id = create(ORDER * 4);
        WatchedSource memory source = spec(4, 3, 9200);
        attach(id, source);
        bytes32 physical = sys.added();
        vm.recordLogs();
        vault.cancelStrategy(id);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == StrategyVaultV2.StrategyControl.selector) deliver(fromEvent(logs[i]));
        }
        assertFalse(sys.subscribed(physical));
        assertTrue(sys.subscribed(control));
        assertEq(sentinel.closedVersion(id), 1);
    }

    function testUtilizationFenceAndIdempotentRetry() public {
        uint256 id = create(ORDER * 4);
        WatchedSource memory source = spec(4, 2, 9200);
        source.startAfterBlock = 20;
        attach(id, source);
        IReactive.LogRecord memory l = logFor(source, abi.encode(9200));
        uint256 before = sys.requests();
        l.blockNumber = 20;
        deliver(l);
        assertEq(sys.requests(), before);
        ++l.blockNumber;
        deliver(l);
        Signal memory signal = Signal(
            id, 1, router.commitments(id, 1), SentinelPolicy.route(source), l.blockNumber, l.txHash, l.logIndex, 9200
        );
        vm.expectRevert();
        vm.prank(address(1));
        sentinel.retry(signal);
        sentinel.retry(signal);
        assertEq(sys.requests(), before + 2);
        forward();
        uint64 seq = health(id).account.seq;
        forward();
        assertEq(health(id).account.seq, seq);
    }

    function testFourStrategiesShareOnePressureFilter() public {
        WatchedSource memory source = spec(1, 2, 100);
        for (uint256 i; i < 4; ++i) {
            attach(create(ORDER * 4), source);
        }
        uint256 before = sys.requests();
        deliver(logFor(source, abi.encode(0, 101, 0, 0)));
        assertEq(sys.requests(), before + 4);
        assertEq(sentinel.refCount(originChain, source.sourceContract, sentinel.topic(source)), 4);
    }

    function testFourWatchersAccumulateAgainstSameWindow() public {
        WatchedSource memory source = spec(1, 1, 100);
        for (uint256 i; i < 4; ++i) {
            attach(create(ORDER * 4), source);
        }
        IReactive.LogRecord memory l = logFor(source, abi.encode(0, 51, 0, 0));
        uint256 before = sys.requests();
        deliver(l);
        ++l.blockNumber;
        ++l.txHash;
        deliver(l);
        assertEq(sys.requests(), before + 4);
    }

    function testLocalRulesPreservePublicHashButStillRequireExactPrivateCommitment() public {
        uint256 id = create(ORDER * 4);
        bytes32 core = vault.computePolicyHash(vault.getStrategyParams(id));
        WatchedSource[] memory sources = new WatchedSource[](1);
        sources[0] = spec(4, 2, 9200);
        sources[0].originChainId = base;
        router.bindSources(id, sources);
        assertEq(router.bundles(id, 1), core);
        sources[0].threshold = 8000;
        sentinel.attach(id, 1, core, sources);
        IReactive.LogRecord memory l = logFor(sources[0], abi.encode(8500));
        l.chainId = base;
        deliver(l);
        bytes memory payload = sys.payload();
        vm.expectRevert();
        proxy.deliver(address(router), address(sentinel), payload);
        assertEq(uint256(health(id).account.status), uint256(Status.ACTIVE));
    }

    function testPublicHashSortsAcrossChains() public view {
        WatchedSource[] memory sources = new WatchedSource[](2);
        sources[0] = spec(0, 2, 1234);
        sources[1] = spec(3, 2, 100);
        sources[1].originChainId = vm.parseJsonUint(vm.readFile("../config/networks.json"), ".unichainSepolia.chainId");
        bytes32 core = keccak256("policy");
        bytes32 first = router.computeCrossChainBundleHash(core, sources);
        WatchedSource memory tmp = sources[0];
        sources[0] = sources[1];
        sources[1] = tmp;
        assertEq(router.computeCrossChainBundleHash(core, sources), first);
    }

    function testFifthStrategyRoutesThroughSecondAuthorizedShard() public {
        CrossChainSentinelReactive second = new CrossChainSentinelReactive(base, 500000);
        second.bindRouter(address(router), address(vault));
        WatchedSource memory source = spec(3, 2, 1000);
        for (uint256 i; i < 4; ++i) {
            attach(create(ORDER * 4), source);
        }
        uint256 id = create(ORDER * 4);
        WatchedSource[] memory sources = new WatchedSource[](1);
        sources[0] = source;
        router.bindSources(id, sources);
        bytes32 core = vault.computePolicyHash(vault.getStrategyParams(id));
        vm.expectRevert("filter capacity");
        sentinel.attach(id, 1, core, sources);
        second.attach(id, 1, core, sources);
        second.attach(id, 1, core, sources);
        assertEq(second.refCount(originChain, source.sourceContract, second.topic(source)), 1);
        sys.deliver(second, logFor(source, abi.encode(1000)));
        bytes memory payload = sys.payload();
        vm.expectRevert();
        proxy.deliver(address(router), address(second), payload);
        router.setSentinel(address(second), true);
        proxy.deliver(address(router), address(second), payload);
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
        assertEq(sentinel.refCount(originChain, source.sourceContract, sentinel.topic(source)), 4);
        router.setSentinel(address(second), false);
        vm.expectRevert();
        proxy.deliver(address(router), address(second), payload);
    }

    function testSoftSkipCannotBeResetByReplayFromAnotherShard() public {
        uint256 id = create(ORDER * 4);
        WatchedSource memory source = spec(1, 1, 100);
        attach(id, source);
        deliver(logFor(source, abi.encode(0, 101, 0, 0)));
        bytes memory payload = sys.payload();
        forward();
        tick(id, 1);
        assertEq(router.skipVersion(id), 0);
        address second = address(0xbeef);
        router.setSentinel(second, true);
        proxy.deliver(address(router), second, payload);
        assertEq(router.skipVersion(id), 0);
    }

    function relaySentinelControls() internal {
        Vm.Log[] memory entries = vm.getRecordedLogs();
        for (uint256 i; i < entries.length; ++i) {
            if (entries[i].emitter == address(vault) && entries[i].topics[0] == StrategyVaultV2.StrategyControl.selector)
                deliver(fromEvent(entries[i]));
        }
    }

    function bindSoftAndHard(uint256 id) internal returns (WatchedSource memory soft, WatchedSource memory hard) {
        soft = spec(1, 1, 100);
        hard = spec(3, 2, 1000);
        WatchedSource[] memory list = new WatchedSource[](2);
        list[0] = soft;
        list[1] = hard;
        router.bindSources(id, list);
        sentinel.attach(id, 1, vault.computePolicyHash(vault.getStrategyParams(id)), list);
    }

    function testSameBlockCoalescesSoftButHardPreemptsAndNextBlockRearms() public {
        uint256 id = create(ORDER * 8);
        (WatchedSource memory soft, WatchedSource memory hard) = bindSoftAndHard(id);
        IReactive.LogRecord memory l = logFor(soft, abi.encode(0, 101, 0, 0));
        uint256 initial = sys.requests();
        deliver(l);
        forward();
        assertEq(router.skipVersion(id), 1);
        ++l.logIndex;
        deliver(l);
        assertEq(sys.requests(), initial + 1);
        ++l.blockNumber;
        ++l.txHash;
        deliver(l);
        assertEq(sys.requests(), initial + 2);
        IReactive.LogRecord memory h = logFor(hard, abi.encode(1000));
        h.blockNumber = l.blockNumber;
        deliver(h);
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
    }

    function testRecoveredBasePoolRetainsRulesUntilConfirmedHardPause() public {
        uint256 id = create(ORDER * 4);
        WatchedSource memory s = spec(0, 2, 2200);
        s.originChainId = base;
        attach(id, s);
        IReactive.LogRecord memory l = logFor(s, abi.encode(780000, 0.78 ether));
        l.chainId = base;
        deliver(l);
        bytes32 pending = sentinel.pendingHardDispatch(id);
        assertTrue(pending != 0);
        forward(); // Current Base reserves still equal the anchor.
        assertEq(uint256(health(id).account.status), uint256(Status.ACTIVE));
        assertEq(sentinel.refCount(base, address(originPool), sentinel.topic(s)), 1);
        originPool.drain();
        forward(); // Retry of the dismissed coordinate stays consumed.
        assertEq(uint256(health(id).account.status), uint256(Status.ACTIVE));
        ++l.blockNumber;
        ++l.txHash;
        deliver(l);
        vm.recordLogs();
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
        assertEq(sentinel.refCount(base, address(originPool), sentinel.topic(s)), 1);
        relaySentinelControls();
        assertEq(sentinel.refCount(base, address(originPool), sentinel.topic(s)), 0);
        assertEq(sentinel.pendingHardDispatch(id), bytes32(0));
    }

    function testRollingConsumedSkipBudgetAndUnthrottledHardPause() public {
        router.setMaxSoftSkipsPerHour(1);
        uint256 id = create(ORDER * 12);
        (WatchedSource memory soft, WatchedSource memory hard) = bindSoftAndHard(id);
        bytes memory sell = abi.encode(0, 101, 0, 0);
        deliver(logFor(soft, sell));
        forward();
        tick(id, 1);
        uint256 first = block.timestamp;
        assertEq(router.skippedThrough(id, 1), 1);
        vm.warp(first + 3597);
        deliver(logFor(soft, sell));
        forward();
        tick(id, 33);
        assertEq(router.skippedThrough(id, 1), 1);
        assertGt(health(id).account.spent, 0);
        vm.warp(first + 3600 + p.rules.minInterval);
        deliver(logFor(soft, sell));
        forward();
        tick(id, 65);
        assertEq(router.skippedThrough(id, 1), 65);
        deliver(logFor(hard, abi.encode(1000)));
        forward();
        assertEq(uint256(health(id).account.status), uint256(Status.PAUSED_RISK));
    }

    function testBundleVectors() public view {
        string memory data = vm.readFile("test/fixtures/sentinel-vectors.json");
        for (uint256 i; i < 3; ++i) {
            string memory k = string.concat("$[", vm.toString(i), "]");
            bytes32 core = vm.parseJsonBytes32(data, string.concat(k, ".core"));
            WatchedSource[] memory sources = new WatchedSource[](i == 1 ? 1 : 2);
            for (uint256 j; j < sources.length; ++j) {
                string memory a = string.concat(k, ".sources[", vm.toString(j), "].");
                sources[j] = WatchedSource(
                    vm.parseJsonUint(data, string.concat(a, "originChainId")),
                    vm.parseJsonAddress(data, string.concat(a, "sourceContract")),
                    uint8(vm.parseJsonUint(data, string.concat(a, "sourceKind"))),
                    uint8(vm.parseJsonUint(data, string.concat(a, "guardAction"))),
                    vm.parseJsonUint(data, string.concat(a, "threshold")),
                    uint112(vm.parseJsonUint(data, string.concat(a, "reference0"))),
                    uint112(vm.parseJsonUint(data, string.concat(a, "reference1"))),
                    vm.parseJsonBool(data, string.concat(a, "vesting")),
                    uint64(vm.parseJsonUint(data, string.concat(a, "startAfterBlock")))
                );
            }
            assertEq(
                router.computeCrossChainBundleHash(core, sources), vm.parseJsonBytes32(data, string.concat(k, ".hash"))
            );
        }
    }
}
