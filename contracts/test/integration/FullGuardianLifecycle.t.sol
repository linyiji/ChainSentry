// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {GuardianFixture, Vm, IReactive, Status, StrategyVault} from "../GuardianFixture.sol";
import {TestAMMPair} from "../../src/amm/TestAMMPair.sol";
import {RiskType} from "../../src/libraries/StrategyTypes.sol";

/// Local simulated transport; trades and LP burns execute the actual controlled AMM.
contract FullGuardianLifecycleTest is GuardianFixture {
    function setUp() public override {
        super.setUp();
        c.maxTotalSpend = 20e6;
        c.minReserve0Floor = 50000e6;
        c.minReserve1Floor = 25 ether;
        c.maxReserveDropBps = 2000;
    }

    function firstBuy() private returns (bytes32 id) {
        id = start();
        cron(0);
        uint256 before = usd.balanceOf(address(pair));
        vm.recordLogs();
        deliver();
        Vm.Log[] memory entries = vm.getRecordedLogs();
        for (uint256 i; i < entries.length; i++) {
            if (entries[i].emitter == address(pair)) {
                sys.deliver(guardian, pairLog(entries[i].topics[0], entries[i].data, guardian.activationBlock() + 1, i));
            }
        }
        assertEq(guardian.monitoredEventsCount(), 2);
        assertFilters(true);
        assertEq(usd.balanceOf(address(pair)) - before, 9990000);
        assertFunds(id);
    }

    function assertFunds(bytes32 id) private view {
        StrategyVault.Strategy memory s = vault.getStrategy(id);
        assertEq(s.totalSpent, 10e6);
        assertEq(s.remainingTokenIn, 10e6);
        assertEq(s.successfulExecutions, 1);
        assertEq(vault.accruedProtocolFees(address(usd)), 10000);
    }

    function drainLog() private returns (IReactive.LogRecord memory r) {
        vm.recordLogs();
        pair.removeLiquidity(pair.totalSupply() / 4);
        Vm.Log[] memory entries = vm.getRecordedLogs();
        for (uint256 i; i < entries.length; i++) {
            if (entries[i].emitter == address(pair) && entries[i].topics[0] == TestAMMPair.Sync.selector) {
                return pairLog(entries[i].topics[0], entries[i].data, guardian.activationBlock() + 2, i);
            }
        }
        revert("missing Sync");
    }

    function testActiveVaultStopsDueCronBeforeRiskDelivery() public {
        bytes32 id = firstBuy();
        cron(1);
        bytes memory inFlight = sys.payload();
        sys.deliver(guardian, drainLog());
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.ACTIVE));
        assertTrue(guardian.pendingRiskPause());
        uint256 claim = vault.getStrategy(id).claimableTokenOut;
        vm.expectEmit(true, false, false, true, address(vault));
        emit StrategyVault.StrategyPaused(id, Status.PAUSED_RISK, RiskType.LIQUIDITY_DROP_A1);
        proxy.deliver(address(vault), address(guardian), inFlight);
        assertFunds(id);
        assertEq(vault.getStrategy(id).executionAttempts, 1);
        assertEq(vault.getStrategy(id).claimableTokenOut, claim);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_RISK));
    }

    function testIdenticalCronPassesWithoutDrain() public {
        bytes32 id = firstBuy();
        cron(1);
        deliver();
        assertEq(vault.getStrategy(id).successfulExecutions, 2);
    }

    function testRiskPauseStaleCronResumeCompleteWithdraw() public {
        bytes32 id = firstBuy();
        cron(1);
        bytes memory inFlight = sys.payload();
        sys.deliver(guardian, drainLog());
        vm.recordLogs();
        deliver();
        sys.deliver(guardian, lastControl());
        assertFilters(false);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_RISK));
        assertEq(vault.getStrategy(id).configVersion, 2);
        uint256 seq = vault.controlSeq();
        uint256 requests = sys.requests();
        uint256 claim = vault.getStrategy(id).claimableTokenOut;
        cron(2);
        assertEq(sys.requests(), requests);
        bytes32 ignored = keccak256(
            abi.encode(
                address(guardian),
                lasna,
                uint256(vm.parseJsonBytes32(vm.readFile("test/fixtures/lasna-cron100.json"), ".transactionHash")) + 1,
                uint256(2),
                uint8(1)
            )
        );
        vm.expectEmit(true, false, false, true, address(vault));
        emit StrategyVault.CallbackIgnored(id, ignored);
        proxy.deliver(address(vault), address(guardian), inFlight);
        assertFunds(id);
        assertEq(vault.controlSeq(), seq);
        assertEq(vault.getStrategy(id).claimableTokenOut, claim);
        vm.roll(vm.getBlockNumber() + 5);
        vm.recordLogs();
        vault.resumeStrategy(id);
        sys.deliver(guardian, lastControl());
        assertFilters(true);
        assertFunds(id);
        (uint112 a, uint112 b) = pair.getReserves();
        assertEq(guardian.baselineReserve0(), a);
        assertEq(guardian.baselineReserve1(), b);
        sys.deliver(guardian, pairLog(TestAMMPair.Sync.selector, abi.encode(a, b), guardian.activationBlock() + 1, 42));
        assertFilters(true);
        cron(3);
        vm.recordLogs();
        deliver();
        sys.deliver(guardian, lastControl());
        assertFilters(false);
        StrategyVault.Strategy memory s = vault.getStrategy(id);
        assertEq(uint8(s.status), uint8(Status.COMPLETED));
        assertEq(s.successfulExecutions, 2);
        assertEq(s.remainingTokenIn, 0);
        uint256 before = weth.balanceOf(address(this));
        vault.withdrawFunds(id);
        assertEq(weth.balanceOf(address(this)) - before, s.claimableTokenOut);
        uint256 usdBefore = usd.balanceOf(address(this));
        vault.withdrawProtocolFees(address(usd), address(this));
        assertEq(usd.balanceOf(address(this)) - usdBefore, 20000);
    }
}
