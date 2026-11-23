// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {GuardianFixture, IReactive, StrategyVault, Status} from "../GuardianFixture.sol";
import {TestAMMPair} from "../../src/amm/TestAMMPair.sol";
import {StrategyGuardianReactive} from "../../src/reactive/StrategyGuardianReactive.sol";
import {RiskType} from "../../src/libraries/StrategyTypes.sol";

contract GuardianReactiveTest is GuardianFixture {
    function market(bytes32 topic, bytes memory data, uint256 index) private {
        sys.deliver(guardian, pairLog(topic, data, guardian.activationBlock() + 1, index));
    }

    function checkRisk(bytes32 id, RiskType reason) private {
        assertFilters(false);
        assertTrue(guardian.pendingRiskPause());
        vm.expectEmit(true, false, false, true, address(vault));
        emit StrategyVault.StrategyPaused(
            id, reason == RiskType.EVENT_BUDGET_C2 ? Status.PAUSED_ERROR : Status.PAUSED_RISK, reason
        );
        deliver();
    }

    function testFloorWinsOverDrop() public {
        c.minReserve0Floor = 80000e6;
        bytes32 id = start();
        assertFilters(true);
        market(TestAMMPair.Sync.selector, abi.encode(70000e6, 35 ether), 1);
        checkRisk(id, RiskType.RESERVE_FLOOR_A1);
    }

    function testSellAndBuyDirection() public {
        bytes32 id = start();
        market(TestAMMPair.Sync.selector, abi.encode(97000e6, 51 ether), 1);
        vm.expectEmit(true, false, false, true, address(guardian));
        emit StrategyGuardianReactive.WhaleActivityObserved(id, 1000e6, 1000e6);
        market(TestAMMPair.Swap.selector, abi.encode(1000e6, 0, 0, 1), 2);
        assertFilters(true);
        market(TestAMMPair.Swap.selector, abi.encode(0, 1 ether, 1, 0), 3);
        checkRisk(id, RiskType.WHALE_SELL_B1);
    }

    function testBuyPauseAndNthMarketPriority() public {
        c.maxMonitoredEvents = 1;
        c.pauseOnWhaleBuy = true;
        bytes32 id = start();
        market(TestAMMPair.Swap.selector, abi.encode(1000e6, 0, 0, 1), 1);
        checkRisk(id, RiskType.WHALE_BUY_B2);
    }

    function eventBudget(uint256 lastBuy) private {
        c.maxMonitoredEvents = 1;
        c.pauseOnWhaleBuy = true;
        bytes32 id = start();
        market(TestAMMPair.Swap.selector, abi.encode(1, 0, 0, 1), 1);
        assertFilters(true);
        market(TestAMMPair.Swap.selector, abi.encode(lastBuy, 0, 0, 1), 2);
        checkRisk(id, RiskType.EVENT_BUDGET_C2);
        market(TestAMMPair.Swap.selector, abi.encode(lastBuy, 0, 0, 1), 3);
        assertEq(guardian.monitoredEventsCount(), 2);
        assertEq(sys.requests(), 1);
    }

    function testBudgetWinsOverMarket() public {
        eventBudget(1000e6);
    }

    function testBudgetOnSafeEvent() public {
        eventBudget(1);
    }

    function testResumeBoundaryAndDedup() public {
        bytes32 id = start();
        vault.pauseStrategy(id);
        vm.roll(vm.getBlockNumber() + 10);
        vm.recordLogs();
        vault.resumeStrategy(id);
        IReactive.LogRecord memory resume = lastControl();
        resume.logIndex = 5;
        sys.deliver(guardian, resume);
        IReactive.LogRecord memory old =
            pairLog(TestAMMPair.Swap.selector, abi.encode(0, 1 ether, 1, 0), resume.blockNumber - 1, 8);
        sys.deliver(guardian, old);
        old.blockNumber = resume.blockNumber;
        old.logIndex = 4;
        sys.deliver(guardian, old);
        assertEq(guardian.monitoredEventsCount(), 0);
        IReactive.LogRecord memory current =
            pairLog(TestAMMPair.Swap.selector, abi.encode(1, 0, 0, 1), resume.blockNumber, 6);
        sys.deliver(guardian, current);
        sys.deliver(guardian, current);
        assertEq(guardian.monitoredEventsCount(), 1);
        assertFilters(true);
    }

    function testRetryAndDuplicateDelivery() public {
        bytes32 id = start();
        market(TestAMMPair.Sync.selector, abi.encode(70000e6, 35 ether), 1);
        bytes32 key = guardian.riskRequestId();
        bytes memory original = sys.payload();
        // Simulate a failed first proxy transaction, then restore the transport.
        vm.mockCallRevert(address(vault), abi.encodePacked(vault.onRiskAlert.selector), bytes("delivery failed"));
        vm.expectRevert();
        proxy.deliver(address(vault), address(guardian), original);
        vm.clearMockedCalls();
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.ACTIVE));
        guardian.retryRisk(key);
        assertEq(sys.payload(), original);
        vm.recordLogs();
        deliver();
        IReactive.LogRecord memory confirmed = lastControl();
        uint256 seq = vault.controlSeq();
        deliver();
        assertEq(vault.controlSeq(), seq);
        assertEq(vault.getStrategy(id).configVersion, 2);
        vm.expectEmit(true, false, false, true, address(guardian));
        emit StrategyGuardianReactive.RiskResolved(key, true);
        sys.deliver(guardian, confirmed);
        sys.deliver(guardian, confirmed);
        assertFalse(guardian.pendingRiskPause());
        assertFilters(false);
    }

    function supersede(bool cancel) private {
        bytes32 id = start();
        market(TestAMMPair.Sync.selector, abi.encode(70000e6, 35 ether), 1);
        vm.recordLogs();
        if (cancel) vault.cancelStrategy(id);
        else vault.pauseStrategy(id);
        sys.deliver(guardian, lastControl());
        assertFalse(guardian.pendingRiskPause());
        deliver();
        assertEq(vault.getStrategy(id).configVersion, 2);
    }

    function testUserPauseSupersedesRequest() public {
        supersede(false);
    }

    function testUserCancelSupersedesRequest() public {
        supersede(true);
    }
}
