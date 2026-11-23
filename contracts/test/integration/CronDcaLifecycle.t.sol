// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaFixture, Vm, Status, StrategyVault, IReactive} from "../DcaFixture.sol";

/// Simulated transport; the first Cron record uses a captured Lasna log.
import {GuardianFixture} from "../GuardianFixture.sol";

contract CronDcaLifecycleTest is GuardianFixture {
    function testTwoFillsAndUnsubscribe() public {
        bytes32 controlFilter = sys.added();
        bytes32 id = start();
        bytes32 cronFilter = sys.added();
        assertNotEq(controlFilter, cronFilter);
        cron(0);
        deliver();
        cron(1);
        vm.recordLogs();
        deliver();
        sys.deliver(guardian, lastControl());
        assertEq(vault.getStrategy(id).successfulExecutions, 2);
        assertEq(sys.removed(), cronFilter);
        assertFalse(guardian.isCronSubscribed());
        bytes memory previous = sys.payload();
        cron(2);
        assertEq(sys.payload(), previous);
        assertEq(guardian.cycleId(), 2);
    }

    function testOutOfOrderControl() public {
        bytes32 a = start();
        vm.recordLogs();
        vault.pauseStrategy(a);
        IReactive.LogRecord memory paused = lastControl();
        vm.recordLogs();
        vault.resumeStrategy(a);
        sys.deliver(guardian, lastControl());
        sys.deliver(guardian, paused);
        assertTrue(guardian.isStrategyActive());
        assertEq(guardian.activeConfigVersion(), 3);
        cron(0);
        deliver();
        cron(1);
        vm.recordLogs();
        deliver();
        IReactive.LogRecord memory complete = lastControl();
        bytes32 b = start();
        sys.deliver(guardian, complete);
        assertEq(guardian.activeStrategyId(), b);
        assertTrue(guardian.isCronSubscribed());
    }

    function testCancelDeliveredBeforeStart() public {
        vm.recordLogs();
        bytes32 id = vault.createAndActivateStrategy(c);
        IReactive.LogRecord memory started = lastControl();
        vm.recordLogs();
        vault.cancelStrategy(id);
        sys.deliver(guardian, lastControl());
        sys.deliver(guardian, started);
        assertFalse(guardian.isCronSubscribed());
        assertFalse(guardian.isStrategyActive());
        assertEq(guardian.lastAppliedControlSeq(), 0);
    }

    function testBudgetPauseAndRecovery() public {
        c.minInterval = 3600;
        bytes32 id = start();
        for (uint256 i; i < 5; i++) {
            cron(i);
            deliver();
        }
        assertEq(vault.getStrategy(id).successfulExecutions, 1);
        cron(5);
        assertFalse(guardian.isCronSubscribed());
        assertTrue(guardian.pendingRiskPause());
        vm.recordLogs();
        deliver();
        sys.deliver(guardian, lastControl());
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_ERROR));
        vm.recordLogs();
        vault.resumeStrategy(id);
        sys.deliver(guardian, lastControl());
        assertFalse(guardian.pendingRiskPause());
        assertEq(guardian.cronCycleCounter(), 0);
        vm.warp(block.timestamp + 3600);
        cron(6);
        deliver();
        assertEq(guardian.cycleId(), 6);
        assertEq(vault.getStrategy(id).successfulExecutions, 2);
        vault.withdrawFunds(id);
    }
}
