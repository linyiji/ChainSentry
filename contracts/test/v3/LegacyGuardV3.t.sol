// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "../v2/V2Fixture.sol";
import {console2} from "forge-std/console2.sol";
import {LegacyGuardReactiveV3, LegacyGuardModuleV3} from "../../src/v3/LegacyGuardReactiveV3.sol";
import {ILegacyPriceFeed} from "../../src/v3/LegacyGuardModuleV3.sol";

contract LegacyTestFeed is ILegacyPriceFeed {
    uint8 public constant decimals = 8;
    int256 private answer;
    uint256 private at;

    function set(int256 price) external {
        answer = price;
        at = block.timestamp;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, at, at, 1);
    }
}

contract LegacyGuardV3Test is V2Fixture {
    LegacyGuardModuleV3 m;
    LegacyGuardReactiveV3 rc;
    LegacyGuardModuleV3.Policy policy;
    LegacyTestFeed feed;
    address alice = makeAddr("funder");
    address bob = makeAddr("beneficiary");
    address fees = makeAddr("feePool");
    address author = makeAddr("author");
    uint256 anchor = 1000e8;

    function setUp() public override {
        super.setUp();
        vm.warp(1000);
        feed = new LegacyTestFeed();
        feed.set(int256(anchor));
        vm.chainId(lasna);
        rc = new LegacyGuardReactiveV3(base, lasna, address(pair), emitter, topic, 750000);
        vm.chainId(base);
        m = new LegacyGuardModuleV3(IPayable(payable(address(proxy))), address(rc), alice, fees, pair, yield, feed);
        policy = LegacyGuardModuleV3.Policy(
            author,
            bob,
            120e6 + 1,
            100e6,
            10e6,
            uint128(anchor),
            500,
            300,
            500,
            5000,
            100,
            2000,
            1 gwei,
            5 gwei,
            1 hours,
            30 days,
            180 days,
            14 days,
            6,
            30 days
        );
        cash.mint(alice, policy.deposit);
        vm.prank(alice);
        cash.approve(address(m), policy.deposit);
    }

    function createOnly() private {
        bytes32 hash = m.computePolicyHash(policy);
        vm.prank(alice);
        m.createStrategy(policy, hash);
    }

    function publish() private {
        createOnly();
        vm.chainId(lasna);
        rc.arm(m, m.policyHash());
        vm.chainId(base);
        proxy.deliver(address(m), address(rc), sys.payload());
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.ACTIVE));
    }

    function dispatch(bool cron) private {
        IReactive.LogRecord memory log =
            record(cron ? emitter : address(pair), cron ? topic : uint256(TestAMMPair.Sync.selector), hex"");
        log.chainId = cron ? lasna : base;
        vm.chainId(lasna);
        vm.prank(address(sys));
        rc.react(log);
        vm.chainId(base);
        proxy.deliver(address(m), address(rc), sys.payload());
    }

    function priceTick(uint256 percent, uint256 gasPrice) private {
        vm.warp(block.timestamp + 1);
        feed.set(int256(anchor * percent / 100));
        vm.txGasPrice(gasPrice);
        dispatch(false);
    }

    function buy() private {
        priceTick(105, 1 gwei);
        assertGt(asset.balanceOf(address(m)), 0);
    }

    function grace() private {
        vm.warp(m.lastActiveAt() + 180 days);
        dispatch(true);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.LEGACY_PENDING));
    }

    function testT1UpGasDeferThenBuy() public {
        publish();
        uint256 at = m.lastActiveAt();
        vm.recordLogs();
        priceTick(105, 2 gwei);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool deferred;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(m) && logs[i].topics[0] == LegacyGuardModuleV3.DcaSkipped.selector) {
                deferred =
                    abi.decode(logs[i].data, (LegacyGuardModuleV3.Skip)) == LegacyGuardModuleV3.Skip.GAS_SPIKE_DEFERRED;
            }
        }
        assertTrue(deferred);
        assertEq(m.lastActiveAt(), at);
        assertEq(cash.balanceOf(address(m)), 20e6 + 1);
        buy();
        assertEq(m.lastActiveAt(), block.timestamp);
        assertEq(cash.balanceOf(address(m)), 10e6 + 1);
        uint256 position = asset.balanceOf(address(m));
        dispatch(false);
        assertEq(asset.balanceOf(address(m)), position);
    }

    function testT2DownThreeSellsHalf() public {
        publish();
        buy();
        uint256 held = asset.balanceOf(address(m));
        uint256 hot = cash.balanceOf(address(m));
        priceTick(97, 2 gwei);
        assertEq(asset.balanceOf(address(m)), held);
        priceTick(97, 1 gwei);
        assertEq(asset.balanceOf(address(m)), held - held / 2);
        assertGt(cash.balanceOf(address(m)), hot);
        assertEq(m.lastActiveAt(), block.timestamp);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.ACTIVE));
    }

    function testT3EmergencyGasRecallAndExit() public {
        publish();
        buy();
        priceTick(95, 6 gwei);
        assertGt(asset.balanceOf(address(m)), 0);
        assertGt(yield.balanceOf(address(m)), 0);
        priceTick(95, 5 gwei);
        assertEq(asset.balanceOf(address(m)), 0);
        assertEq(yield.balanceOf(address(m)), 0);
        assertGt(cash.balanceOf(address(m)), 110e6);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.PAUSED_RISK));
    }

    function testT4FunderVetoDuringGrace() public {
        publish();
        grace();
        vm.warp(m.unlockAt() - 1);
        vm.prank(alice);
        m.cancelLegacyTransfer(1);
        assertEq(m.lastActiveAt(), block.timestamp);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.ACTIVE));
        assertEq(cash.balanceOf(bob), 0);
        assertGt(yield.balanceOf(address(m)), 0);
    }

    function testT5CronAndBeneficiarySettleEveryRawUnit() public {
        publish();
        buy();
        cash.mint(address(yield), 3e6 + 1);
        grace();
        uint256 date = m.unlockAt();
        uint256 x = cash.balanceOf(address(m)) + yield.previewRedeem(yield.balanceOf(address(m)));
        uint256 y = asset.balanceOf(address(m));
        for (uint256 i; i < 6; i++) {
            vm.warp(date + i * 30 days);
            if (i % 2 == 0) {
                dispatch(true);
            } else {
                vm.prank(bob);
                m.releaseLegacyInstallment(1);
            }
            assertEq(m.released(), i + 1);
            assertEq(cash.balanceOf(bob), x * (i + 1) / 6);
            assertEq(asset.balanceOf(bob), y * (i + 1) / 6);
            vm.expectRevert();
            m.releaseLegacyInstallment(1);
        }
        assertEq(yield.balanceOf(address(m)), 0);
        assertEq(cash.balanceOf(address(m)), 0);
        assertEq(asset.balanceOf(address(m)), 0);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.COMPLETED_LEGACY));
    }

    function testT6TamperingEarlyCallsAndAuthor() public {
        bytes32 hash = m.computePolicyHash(policy);
        policy.legacyRecipient = author;
        vm.prank(alice);
        vm.expectRevert();
        m.createStrategy(policy, hash);
        policy.legacyRecipient = bob;
        publish();
        vm.prank(bob);
        vm.expectRevert();
        m.releaseLegacyInstallment(1);
        vm.prank(author);
        vm.expectRevert();
        m.cancelStrategy(1);
        vm.prank(author);
        vm.expectRevert();
        m.heartbeat(1);
        vm.expectRevert();
        m.onTick(address(rc), 1, 1, hash, block.timestamp);
        grace();
        vm.prank(bob);
        vm.expectRevert();
        m.cancelLegacyTransfer(1);
        vm.warp(m.unlockAt());
        vm.prank(alice);
        vm.expectRevert();
        m.cancelLegacyTransfer(1);
    }

    function testHeartbeatMonthlyFallbackAndPendingGate() public {
        createOnly();
        feed.set(int256(anchor * 105 / 100));
        vm.prank(address(proxy));
        m.onTick(address(rc), 1, 1, bytes32(uint256(1)), block.timestamp);
        assertEq(asset.balanceOf(address(m)), 0);
        vm.chainId(lasna);
        rc.arm(m, m.policyHash());
        vm.chainId(base);
        proxy.deliver(address(m), address(rc), sys.payload());
        vm.warp(block.timestamp + 25 days);
        vm.prank(alice);
        m.heartbeat(1);
        vm.warp(block.timestamp + 29 days);
        feed.set(int256(anchor));
        dispatch(true);
        assertEq(asset.balanceOf(address(m)), 0);
        vm.warp(block.timestamp + 1 days);
        feed.set(int256(anchor));
        dispatch(true);
        assertGt(asset.balanceOf(address(m)), 0);
    }

    function testLocalDepthRecheckAndVersionedOwnerResume() public {
        publish();
        pair.removeLiquidity(pair.totalSupply() / 4);
        priceTick(105, 1 gwei);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.PAUSED_RISK));
        assertEq(asset.balanceOf(address(m)), 0);
        assertEq(cash.balanceOf(fees), 0);
        uint128 price = uint128(anchor * 105 / 100);
        vm.prank(alice);
        vm.expectRevert();
        m.resumeStrategy(1, price);
        vm.warp(block.timestamp + m.COOLDOWN());
        vm.prank(alice);
        m.resumeStrategy(1, price);
        bytes32 hash = m.policyHash();
        vm.prank(address(proxy));
        vm.expectRevert();
        m.confirm(address(rc), hash, address(pair), 1);
        vm.prank(address(proxy));
        vm.expectRevert();
        m.confirm(address(rc), hash, address(feed), 2);
        vm.chainId(lasna);
        rc.updateBinding(2, hash);
        vm.chainId(base);
        proxy.deliver(address(m), address(rc), sys.payload());
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.ACTIVE));
        feed.set(int256(uint256(price) * 105 / 100));
        vm.prank(address(proxy));
        m.onTick(address(rc), 1, 1, bytes32(uint256(55)), block.timestamp);
        assertEq(asset.balanceOf(address(m)), 0);
        dispatch(false);
        assertGt(asset.balanceOf(address(m)), 0);
        assertEq(cash.balanceOf(fees), 10000);
    }

    function testRepeatedFailedSalesPauseWithNoFeeAndNoOpenAllowance() public {
        publish();
        buy();
        // The controlled feed and the AMM disagree: the slippage floor must reject the sale.
        asset.mint(address(this), 250 ether);
        asset.approve(address(pair), 250 ether);
        pair.swapExactTokensForTokens(asset, 250 ether, 0, address(this), block.timestamp);
        uint256 held = asset.balanceOf(address(m));
        for (uint256 i; i < 3; ++i) {
            priceTick(97, 1 gwei);
        }
        assertEq(asset.balanceOf(fees), 0);
        assertEq(asset.balanceOf(address(m)), held);
        assertEq(asset.allowance(address(m), address(pair)), 0);
        assertEq(uint256(m.state()), uint256(LegacyGuardModuleV3.State.PAUSED_ERROR));
    }

    // Pipe these Forge snapshots into the offline UI fixture. All balances are raw token units.
    function snapshotRow(string memory key) private view {
        string memory row = string.concat(
            key,
            " ",
            vm.toString(block.timestamp),
            " ",
            vm.toString(uint256(m.state())),
            " ",
            vm.toString(m.lastActiveAt()),
            " ",
            vm.toString(m.unlockAt())
        );
        row = string.concat(
            row,
            " ",
            vm.toString(cash.balanceOf(alice)),
            " ",
            vm.toString(cash.balanceOf(address(m))),
            " ",
            vm.toString(asset.balanceOf(address(m))),
            " ",
            vm.toString(yield.balanceOf(address(m)))
        );
        console2.log(
            string.concat(
                "LEGACY ",
                row,
                " ",
                vm.toString(cash.balanceOf(bob)),
                " ",
                vm.toString(asset.balanceOf(bob)),
                " ",
                vm.toString(m.released())
            )
        );
    }

    function legacyBranch(string memory prefix) private {
        uint256 original = vm.snapshotState();
        grace();
        snapshotRow(string.concat(prefix, "-grace"));
        uint256 pending = vm.snapshotState();
        vm.warp(m.unlockAt() - 1);
        vm.prank(alice);
        m.cancelLegacyTransfer(1);
        snapshotRow(string.concat(prefix, "-veto"));
        vm.revertToStateAndDelete(pending);
        for (uint256 i; i < 6; i++) {
            vm.warp(m.unlockAt() + i * 30 days);
            vm.prank(bob);
            m.releaseLegacyInstallment(1);
            snapshotRow(string.concat(prefix, "-", vm.toString(i + 1)));
        }
        vm.revertToStateAndDelete(original);
    }

    function testSandboxSnapshots() public {
        snapshotRow("wallet");
        createOnly();
        snapshotRow("pending");
        vm.chainId(lasna);
        rc.arm(m, m.policyHash());
        vm.chainId(base);
        proxy.deliver(address(m), address(rc), sys.payload());
        snapshotRow("active");
        legacyBranch("active");
        priceTick(105, 2 gwei);
        snapshotRow("deferred");
        buy();
        snapshotRow("buy");
        legacyBranch("buy");
        priceTick(97, 1 gwei);
        snapshotRow("sell");
        legacyBranch("sell");
        priceTick(95, 4 gwei);
        snapshotRow("stop");
        legacyBranch("stop");
    }
}
