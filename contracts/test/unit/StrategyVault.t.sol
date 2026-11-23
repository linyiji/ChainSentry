// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaFixture, Status, StrategyVault, RiskType} from "../DcaFixture.sol";

contract StrategyVaultTest is DcaFixture {
    function testFillAndSeparateClaims() public {
        bytes32 a = vault.createAndActivateStrategy(c);
        for (uint256 i = 1; i <= 2; i++) {
            uint256 before = usd.balanceOf(address(pair));
            tick(a, 1, i, i);
            assertEq(usd.balanceOf(address(pair)) - before, 9990000);
            assertEq(vault.accruedProtocolFees(address(usd)), i * 10000);
        }
        StrategyVault.Strategy memory old = vault.getStrategy(a);
        assertEq(uint8(old.status), uint8(Status.COMPLETED));
        assertEq(old.remainingTokenIn, 5e6);
        address user = makeAddr("new user");
        usd.mint(user, 25e6);
        vm.startPrank(user);
        usd.approve(address(vault), 25e6);
        bytes32 b = vault.createAndActivateStrategy(c);
        vm.stopPrank();
        tick(b, 1, 1, 3);
        uint256 balance = usd.balanceOf(address(this));
        vault.withdrawFunds(a);
        assertEq(usd.balanceOf(address(this)) - balance, 5e6);
        assertEq(weth.balanceOf(address(this)), 50 ether + old.claimableTokenOut);
        vm.expectRevert(StrategyVault.NothingToWithdraw.selector);
        vault.withdrawFunds(a);
        vm.startPrank(user);
        vault.cancelStrategy(b);
        assertEq(usd.balanceOf(user), 0);
        vault.withdrawFunds(b);
        vm.stopPrank();
        assertEq(usd.balanceOf(user), 15e6);
        assertGt(weth.balanceOf(user), 0);
        vault.setFeeAdmin(user);
        vm.expectRevert();
        vault.withdrawProtocolFees(address(usd), address(this));
        vm.prank(user);
        vault.withdrawProtocolFees(address(usd), user);
        assertEq(usd.balanceOf(user), 15e6 + 30000);
        assertEq(usd.balanceOf(address(vault)), 0);
    }

    function testSlippageConsumesCycleAndPausesAfterTwo() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        pair.swapExactTokensForTokens(usd, 10000e6, 1, address(this), block.timestamp);
        tick(id, 1, 1, 1);
        tick(id, 1, 1, 2);
        assertTrue(vault.cycleExecuted(id, 1));
        assertEq(vault.getStrategy(id).executionAttempts, 1);
        tick(id, 1, 2, 3);
        StrategyVault.Strategy memory s = vault.getStrategy(id);
        assertEq(s.consecutiveFailures, 2);
        assertEq(uint8(s.status), uint8(Status.PAUSED_ERROR));
        assertEq(s.remainingTokenIn, c.maxTotalSpend);
        assertEq(s.totalSpent, 0);
        assertEq(usd.allowance(address(vault), address(pair)), 0);
        assertEq(vault.accruedProtocolFees(address(usd)), 0);
    }

    function testDepthAndResume() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        tick(id, 1, 1, 1);
        pair.removeLiquidity(pair.balanceOf(address(this)) * 26 / 100);
        tick(id, 1, 2, 2);
        StrategyVault.Strategy memory s = vault.getStrategy(id);
        assertEq(uint8(s.status), uint8(Status.PAUSED_RISK));
        assertEq(s.remainingTokenIn, 15e6);
        assertEq(vault.accruedProtocolFees(address(usd)), 10000);
        vault.resumeStrategy(id);
        s = vault.getStrategy(id);
        (uint112 a, uint112 b) = pair.getReserves();
        assertEq(s.baselineReserve0, a);
        assertEq(s.baselineReserve1, b);
        assertEq(s.successfulExecutions, 1);
        assertEq(s.totalSpent, 10e6);
    }

    function testExactQuarterDrain() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        pair.removeLiquidity((pair.totalSupply() + 3) / 4);
        tick(id, 1, 1, 1);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_RISK));
        assertEq(vault.getStrategy(id).remainingTokenIn, c.maxTotalSpend);
        assertEq(vault.accruedProtocolFees(address(usd)), 0);
    }

    function testZeroReserves() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        vault.pauseStrategy(id);
        pair.removeLiquidity(pair.totalSupply());
        vm.expectRevert(bytes("unsafe reserves"));
        vault.resumeStrategy(id);
        vault.cancelStrategy(id);
        vm.expectRevert(bytes("unsafe reserves"));
        vault.createAndActivateStrategy(c);
    }

    function testStaleAndDuplicate() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        tick(id, 1, 1, 1);
        tick(id, 1, 2, 1);
        tick(id, 1, 1, 2);
        vault.pauseStrategy(id);
        tick(id, 1, 2, 3);
        vault.resumeStrategy(id);
        tick(id, 1, 2, 4);
        vault.cancelStrategy(id);
        tick(id, 3, 2, 5);
        assertEq(vault.getStrategy(id).totalSpent, 10e6);
    }

    function testFeeAdminAndCallbackRoles() public {
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert();
        vault.setFeeAdmin(stranger);
        vm.prank(stranger);
        vm.expectRevert();
        vault.withdrawProtocolFees(address(usd), stranger);
        bytes32 id = vault.createAndActivateStrategy(c);
        vm.expectRevert();
        vault.onCronTick(address(guardian), id, 1, 1, 0, lasna, 1, 0);
        vm.prank(address(proxy));
        vm.expectRevert();
        vault.onCronTick(stranger, id, 1, 1, 0, lasna, 1, 0);
        vm.expectRevert();
        vault._executeSwapInternal(1, 0, 0);
        assertEq(vault.getStrategy(id).executionAttempts, 0);
    }

    function testFloorDominatesAndResumeRechecks() public {
        c.minReserve0Floor = 95000e6;
        bytes32 id = vault.createAndActivateStrategy(c);
        pair.removeLiquidity((pair.totalSupply() + 3) / 4);
        vm.expectEmit(true, false, false, true, address(vault));
        emit StrategyVault.StrategyPaused(id, Status.PAUSED_RISK, RiskType.RESERVE_FLOOR_A1);
        tick(id, 1, 1, 1);
        vm.expectRevert(bytes("unsafe reserves"));
        vault.resumeStrategy(id);
        assertEq(vault.getStrategy(id).remainingTokenIn, c.maxTotalSpend);
    }

    function testReferenceExpiry() public {
        c.maxReferenceAge = 1;
        bytes32 id = vault.createAndActivateStrategy(c);
        vm.warp(vm.getBlockTimestamp() + 2);
        tick(id, 1, 1, 1);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_ERROR));
        assertEq(vault.getStrategy(id).executionAttempts, 0);
    }

    function testRiskAlertReplay() public {
        bytes32 id = vault.createAndActivateStrategy(c);
        vm.prank(address(proxy));
        vault.onRiskAlert(address(guardian), id, 1, address(pair), RiskType.WHALE_SELL_B1, 2, 1, baseChain, 22, 0);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.PAUSED_RISK));
        vault.resumeStrategy(id);
        vm.prank(address(proxy));
        vault.onRiskAlert(address(guardian), id, 3, address(pair), RiskType.WHALE_SELL_B1, 2, 1, baseChain, 22, 0);
        assertEq(uint8(vault.getStrategy(id).status), uint8(Status.ACTIVE));
    }
}
