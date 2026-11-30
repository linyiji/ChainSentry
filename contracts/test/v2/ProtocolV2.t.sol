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

import {V2Fixture} from "./V2Fixture.sol";

contract ProtocolV2Test is V2Fixture {
    function testYieldSplitAndPausedTopup() public {
        enable();
        create(150e6);
        vault.pauseStrategy(1);
        vault.topUpStrategy(1, 1850e6);
        assertEq(health(1).hotBufferInRaw, 2 * ORDER);
        assertEq(health(1).idlePrincipalCostRaw, 18 * ORDER);
        assertEq(yield.balanceOf(address(vault.yieldManager())), health(1).idleShares);
    }

    function testYieldRefillsAfterSecondFill() public {
        enable();
        create(20 * ORDER);
        tick(1, 1);
        assertEq(health(1).hotBufferInRaw, ORDER);
        tick(1, 33);
        assertEq(health(1).hotBufferInRaw, 2 * ORDER);
        assertEq(health(1).idlePrincipalCostRaw, 16 * ORDER);
    }

    function testFuzzYieldFeeOnlyOnRealizedGain(uint96 donation) public {
        enable();
        create(20 * ORDER);
        donation = uint96(bound(donation, 0, 100000e6));
        cash.mint(address(yield), donation);
        uint256 returned = yield.previewRedeem(health(1).idleShares);
        cancel(1);
        uint256 before = cash.balanceOf(address(this));
        vault.withdrawFunds(1);
        uint256 fee = (returned - 18 * ORDER) / 10;
        assertEq(vault.accruedProtocolFees(address(cash)), fee);
        assertEq(cash.balanceOf(address(this)) - before, 2 * ORDER + returned - fee);
        assertEq(cash.balanceOf(address(vault)), fee);
    }

    function testYieldThresholdAndRecallPreservesDca() public {
        enable();
        create(20 * ORDER);
        shock(8999, type(uint256).max, false);
        assertEq(sys.requests(), 0);
        shock(9000, type(uint256).max, false);
        relay();
        assertTrue(health(1).yieldRecalled);
        assertEq(health(1).idleShares, 0);
        assertEq(health(1).hotBufferInRaw, 20 * ORDER);
        tick(1, 1);
        assertEq(health(1).account.executions, 1);
        vault.topUpStrategy(1, ORDER);
        assertEq(health(1).idleShares, 0);
    }

    function testYieldPartialCashAndRawShares() public {
        enable();
        create(20 * ORDER);
        tick(1, 1);
        uint256 out = health(1).account.bought;
        cancel(1);
        yield.configureLiquidity(ORDER, 9999, false);
        uint256 before = cash.balanceOf(address(this));
        uint256 beforeOut = asset.balanceOf(address(this));
        vault.withdrawFunds(1);
        assertEq(cash.balanceOf(address(this)) - before, 2 * ORDER);
        assertEq(asset.balanceOf(address(this)) - beforeOut, out);
        assertEq(health(1).idlePrincipalCostRaw, 17 * ORDER);
        vault.claimRawYieldShares(1);
        assertEq(yield.balanceOf(address(this)), 17 * ORDER);
        assertEq(health(1).idleShares, 0);
    }

    function testPureEscrowNoManagerCalls() public {
        p.hotBufferSlices = 2;
        vm.mockCallRevert(address(vault.yieldManager()), bytes(""), bytes("disabled"));
        create(20 * ORDER);
        tick(1, 1);
        cancel(1);
        vault.withdrawFunds(1);
        assertEq(health(1).idleShares, 0);
        assertGt(asset.balanceOf(address(this)), 0);
    }

    function testOfflinePreviewAndRedemptionCannotLockCash() public {
        enable();
        create(20 * ORDER);
        yield.configureLiquidity(0, 10000, true);
        cancel(1);
        uint256 before = cash.balanceOf(address(this));
        vault.withdrawFunds(1);
        assertEq(cash.balanceOf(address(this)) - before, 2 * ORDER);
        vault.claimRawYieldShares(1);
        assertEq(yield.balanceOf(address(this)), 18 * ORDER);
    }

    function testZeroSlicesPureEscrow() public {
        enable();
        p.hotBufferSlices = 0;
        create(20 * ORDER);
        assertEq(health(1).hotBufferInRaw, 20 * ORDER);
        assertEq(guardian.yieldRefs(address(yield)), 0);
    }

    function testWhitelistRequired() public {
        enable();
        vault.configureYield(address(yield), false);
        vm.expectRevert();
        vault.createStrategy(p, ORDER);
    }

    function testManagerOnlyVault() public {
        IdleYieldManager manager = vault.yieldManager();
        vm.expectRevert();
        manager.deliver(yield, address(this), 1);
    }

    function testRecalledTopupStaysLiquid() public {
        enable();
        create(3 * ORDER);
        shock(9500, 0, false);
        relay();
        vault.topUpStrategy(1, ORDER);
        assertEq(health(1).hotBufferInRaw, 3 * ORDER);
        yield.configureLiquidity(ORDER, 0, false);
        vault.continueRecall(address(yield));
        assertEq(health(1).idleShares, 0);
    }

    function testPausedYieldRemainsMonitored() public {
        enable();
        create(3 * ORDER);
        vm.recordLogs();
        vault.pauseStrategy(1);
        deliverControl();
        assertEq(guardian.activePools(), 0);
        assertEq(guardian.yieldRefs(address(yield)), 1);
    }

    function testLastClaimRemovesYieldSubscription() public {
        enable();
        create(3 * ORDER);
        cancel(1);
        vm.recordLogs();
        vault.withdrawFunds(1);
        deliverControl();
        assertEq(guardian.yieldRefs(address(yield)), 0);
    }

    function testPolicyHashBindsYieldFields() public {
        bytes32 h = vault.computePolicyHash(p);
        enable();
        assertNotEq(h, vault.computePolicyHash(p));
        h = vault.computePolicyHash(p);
        p.yieldPerformanceFeeBps++;
        assertNotEq(h, vault.computePolicyHash(p));
        h = vault.computePolicyHash(p);
        p.hotBufferSlices++;
        assertNotEq(h, vault.computePolicyHash(p));
    }

    function testMaxPerformanceFee() public {
        enable();
        p.yieldPerformanceFeeBps = 1501;
        vm.expectRevert();
        vault.createStrategy(p, ORDER);
    }

    function testSamePoolRefcount() public {
        create(ORDER);
        create(ORDER);
        assertEq(guardian.activeCountByPool(p.pair), 2);
        cancel(1);
        assertEq(guardian.activePools(), 1);
        cancel(2);
        assertEq(guardian.activePools(), 0);
    }

    function testExactFilterHashes() public {
        create(ORDER);
        PoolGuardianReactiveV2.Snapshot memory s = guardian.getPoolMonitorSnapshot(p.pair, 1);
        for (uint256 i; i < 3; i++) {
            assertTrue(sys.subscribed(s.hashes[i]));
        }
        cancel(1);
        for (uint256 i; i < 3; i++) {
            assertFalse(sys.subscribed(s.hashes[i]));
        }
    }

    function testPersistentControl() public {
        bytes32 control = sys.added();
        create(ORDER);
        cancel(1);
        assertTrue(sys.subscribed(control));
    }

    function testTwoPoolsShareCron() public {
        create(ORDER);
        TestAMMPair second = new TestAMMPair(cash, asset);
        cash.approve(address(second), ORDER);
        asset.approve(address(second), 1 ether);
        second.addLiquidity(uint112(ORDER), 1 ether);
        UniswapV2Adapter other = new UniswapV2Adapter(second);
        vault.configureDex(other);
        p.pair = address(second);
        p.adapter = address(other);
        create(ORDER);
        assertEq(guardian.activePools(), 2);
        cancel(1);
        assertTrue(guardian.getPoolMonitorSnapshot(p.pair, 2).physical[0]);
        cancel(2);
        assertEq(guardian.activePools(), 0);
    }

    function testEoaCannotReact() public {
        IReactive.LogRecord memory l;
        vm.expectRevert();
        guardian.react(l);
    }

    function testProxyAloneInsufficient() public {
        vm.prank(address(proxy));
        vm.expectRevert();
        registry.onYieldRecall(address(this), address(yield), bytes32("x"));
    }

    function testSenderAloneInsufficient() public {
        vm.expectRevert();
        registry.onYieldRecall(address(guardian), address(yield), bytes32("x"));
    }

    function testDuplicateRecall() public {
        enable();
        create(3 * ORDER);
        shock(9000, type(uint256).max, false);
        relay();
        relay();
        assertEq(health(1).hotBufferInRaw, 3 * ORDER);
    }

    function testEndToEndCron() public {
        create(3 * ORDER);
        nextBlock();
        IReactive.LogRecord memory l = record(emitter, topic, "");
        l.chainId = lasna;
        sendLog(l);
        relay();
        assertEq(health(1).account.executions, 1);
        relay();
        assertEq(health(1).account.executions, 1);
    }

    function testWrongSlot() public {
        create(ORDER);
        tick(1, 2);
        assertEq(health(1).account.executions, 0);
    }

    function testGasDeferred() public {
        create(ORDER);
        vm.txGasPrice(2 gwei);
        tick(1, 1);
        assertEq(health(1).hotBufferInRaw, ORDER);
        assertEq(uint256(health(1).account.status), uint256(Status.ACTIVE));
    }

    function testLocalDepthWhileActive() public {
        create(3 * ORDER);
        pair.removeLiquidity(pair.balanceOf(address(this)) / 4);
        tick(1, 1);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_RISK));
        assertEq(health(1).hotBufferInRaw, 3 * ORDER);
        assertEq(vault.accruedProtocolFees(address(cash)), 0);
    }

    function testAlreadyPausedTick() public {
        create(ORDER);
        vault.pauseStrategy(1);
        tick(1, 1);
        assertEq(health(1).account.spent, 0);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_USER));
    }

    function testRiskCooldownAndReanchor() public {
        create(ORDER);
        pair.removeLiquidity(pair.balanceOf(address(this)) / 4);
        tick(1, 1);
        vm.expectRevert();
        vault.resumeStrategy(1);
        uint256 pausedAt = health(1).account.pausedAt;
        uint256 cooldown = vault.getProtocolLimits().cooldownSeconds;
        assertEq(pausedAt, block.timestamp);
        vm.roll(block.number + 1000);
        vm.expectRevert();
        vault.resumeStrategy(1);
        vm.warp(pausedAt + cooldown - 1);
        vm.expectRevert();
        vault.resumeStrategy(1);
        vm.warp(pausedAt + cooldown);
        vault.resumeStrategy(1);
        (uint112 x,) = pair.getReserves();
        assertEq(health(1).account.r0, x);
    }

    function testMarketWatermarkThreeThresholds() public {
        p.rules.maxReserveDropBps = 1500;
        create(ORDER);
        p.rules.maxReserveDropBps = 2000;
        create(ORDER);
        p.rules.maxReserveDropBps = 3000;
        create(ORDER);
        market(uint256(TestAMMPair.Sync.selector), abi.encode(uint112(78000e6), uint112(78 ether)));
        assertEq(sys.requests(), 1);
        tick(1, 1);
        tick(2, 2);
        tick(3, 3);
        assertEq(health(1).account.spent, 0);
        assertEq(health(2).account.spent, 0);
        assertEq(health(3).account.spent, ORDER);
    }

    function swapObservation(uint256 sell, uint256 buy) internal {
        market(uint256(TestAMMPair.Swap.selector), abi.encode(uint256(0), sell, uint256(0), buy));
    }

    function testSplitPressure() public {
        p.maxNetSellRaw = 1 ether;
        create(ORDER);
        swapObservation(0.6 ether, 0);
        vm.roll(block.number + 38); // market() adds one more block: delta 39 is inside.
        swapObservation(0.6 ether, 0);
        assertEq(registry.lastAppliedAt(p.pair), block.timestamp);
        tick(1, 1);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_RISK));
    }

    function testBuyOffsetsPressure() public {
        p.maxNetSellRaw = 1 ether;
        create(ORDER);
        swapObservation(0.6 ether, 0);
        swapObservation(0, 0.5 ether);
        swapObservation(0.6 ether, 0);
        tick(1, 1);
        assertEq(health(1).account.spent, ORDER);
    }

    function testExpiredWindow() public {
        p.maxNetSellRaw = 1 ether;
        create(ORDER);
        swapObservation(0.6 ether, 0);
        vm.roll(block.number + 39); // delta 40 is outside.
        swapObservation(0.6 ether, 0);
        assertEq(registry.getPoolRisk(p.pair).netSell, 0.6 ether);
    }

    function testWhaleSell() public {
        create(ORDER);
        swapObservation(2 ether, 0);
        tick(1, 1);
        assertEq(health(1).account.spent, 0);
    }

    function testWhaleBuyOptIn() public {
        p.rules.pauseOnWhaleBuy = true;
        create(ORDER);
        swapObservation(0, 2 ether);
        tick(1, 1);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_RISK));
    }

    function testHistoricalGapFailsClosed() public {
        create(ORDER);
        for (uint256 i; i < 17; i++) {
            swapObservation(1, 0);
        }
        tick(1, 1);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_RISK));
    }

    function testSlippageSoftSkip() public {
        create(ORDER);
        pair.swapExactTokensForTokens(cash, 5000e6, 1, address(this), block.timestamp);
        tick(1, 1);
        assertEq(health(1).hotBufferInRaw, ORDER);
        assertEq(uint256(health(1).account.status), uint256(Status.ACTIVE));
        assertEq(guardian.activeCountByPool(p.pair), 1);
    }

    function testImpactCap() public {
        p.rules.amountPerExecution = 2000e6;
        create(2000e6);
        tick(1, 1);
        assertEq(health(1).account.executions, 0);
    }

    function testThreeFailuresStop() public {
        create(ORDER);
        vm.mockCallRevert(address(dex), abi.encodeWithSelector(dex.swapExactIn.selector), bytes("offline"));
        tick(1, 1);
        tick(1, 33);
        tick(1, 65);
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_EXECUTION_ERROR));
        assertEq(health(1).hotBufferInRaw, ORDER);
    }

    function testDustStaysClaimable() public {
        create(ORDER + 1);
        tick(1, 1);
        (uint256 x, uint256 y) = vault.getClaimableBalances(1);
        assertEq(x, 1);
        assertGt(y, 0);
    }

    function testHistoricalClaimIndependent() public {
        create(ORDER);
        cancel(1);
        create(2 * ORDER);
        tick(2, 2);
        vault.withdrawFunds(1);
        assertEq(health(2).hotBufferInRaw, ORDER);
        assertEq(health(2).account.executions, 1);
    }

    function testOwnerOnlyWithdraw() public {
        create(ORDER);
        cancel(1);
        vm.prank(address(proxy));
        vm.expectRevert();
        vault.withdrawFunds(1);
    }

    function testPagination() public {
        create(ORDER);
        create(ORDER);
        (uint256[] memory ids, uint256 next) = vault.getOwnerStrategiesPage(address(this), 1, 10);
        assertEq(next, 2);
        assertEq(ids[0], 2);
    }

    function testTerminalTopupBlocked() public {
        create(ORDER);
        cancel(1);
        vm.expectRevert();
        vault.topUpStrategy(1, ORDER);
    }

    function testDuplicateWithdrawal() public {
        create(ORDER);
        cancel(1);
        vault.withdrawFunds(1);
        uint256 balance = cash.balanceOf(address(this));
        vault.withdrawFunds(1);
        assertEq(balance, cash.balanceOf(address(this)));
    }

    function testFuzzPartnerSplit(uint16 share) public {
        share = uint16(bound(share, 0, 10000));
        p.partnerId = bytes32("p");
        p.partnerShareBps = share;
        vault.configurePartner(p.partnerId, address(this), share);
        create(ORDER);
        tick(1, 1);
        uint256 partner = ORDER / 1000 * share / 10000;
        assertEq(vault.totalPartnerFees(address(cash)), partner);
        assertEq(vault.accruedProtocolFees(address(cash)), ORDER / 1000 - partner);
        vault.claimFees(address(cash), p.partnerId);
        vault.claimFees(address(cash), 0);
        assertEq(cash.balanceOf(address(vault)), 0);
    }

    function testMinOrder() public {
        p.rules.amountPerExecution = 1;
        vm.expectRevert();
        vault.createStrategy(p, ORDER);
    }

    function testMaxCronLimit() public {
        p.maxCronTriggers = 10001;
        vm.expectRevert();
        vault.createStrategy(p, ORDER);
    }

    function testStaleReference() public {
        create(ORDER);
        vm.warp(block.timestamp + 10001);
        tick(1, 1);
        assertEq(health(1).account.spent, 0);
    }

    function testBudgetStopVersionBound() public {
        create(ORDER);
        vm.prank(address(proxy));
        registry.onBudgetStop(address(guardian), 1, 9, 1, Reason.EVENT_BUDGET, bytes32("stale"));
        assertEq(uint256(health(1).account.status), uint256(Status.ACTIVE));
    }

    function testUnknownProviderDebt() public {
        create(ORDER);
        assertFalse(health(1).callbackTank.known);
        assertEq(health(1).callbackTank.payer, address(registry));
    }

    function testActivationFeeSeparate() public {
        vault.configureActivationFee(ORDER + 1, 10 wei);
        vm.deal(address(this), 10 wei);
        vault.createStrategy{value: 10 wei}(p, ORDER);
        assertEq(address(registry).balance, 10 wei);
        assertEq(health(1).hotBufferInRaw, ORDER);
    }

    function testRegistryBindingOneShot() public {
        vm.expectRevert();
        registry.bindVault(vault);
    }

    function testUnauthorizedRecall() public {
        vm.expectRevert();
        vault.recallIdleYield(address(yield));
    }

    function testFrozenViemVectorsMatchSolidity() public {
        vm.chainId(31337);
        address target = address(1234);
        vm.etch(target, address(vault).code);
        StrategyVaultV2 vectorVault = StrategyVaultV2(target);
        p.tokenIn = address(1);
        p.tokenOut = address(2);
        p.pair = address(3);
        p.adapter = address(4);
        assertEq(vectorVault.computePolicyHash(p), 0xfa23c9f934d14829b86dc0849dbb28e6fd0074e8b3243952479f80b33a4b43f9);
        p.yieldAdapter = address(5);
        p.hotBufferSlices = 2;
        p.yieldPerformanceFeeBps = 1000;
        assertEq(vectorVault.computePolicyHash(p), 0xb1e6b0064685de32f7d8f0c49b77021e9c540cf734cba9ef18f26e38ed38c83c);
        p.yieldAdapter = address(0);
        p.hotBufferSlices = 0;
        p.yieldPerformanceFeeBps = 0;
        p.maxGasPriceWei = type(uint96).max;
        p.partnerId = bytes32(uint256(type(uint256).max / 255 * 171));
        p.partnerShareBps = 2500;
        assertEq(vectorVault.computePolicyHash(p), 0x367c0ca8cac29c82249c4285ccae0c9ffdfc74ff055442fdbfe72845605b624b);
        p.maxGasPriceWei = 1 gwei;
        p.partnerId = 0;
        p.partnerShareBps = 0;
        p.hotBufferSlices = 1;
        assertEq(vectorVault.computePolicyHash(p), 0x270dc69cc1e888c159630d3dc95d907719b44ab22bc7a305e8292b38b2e7b1e1);
    }

    function testMockLossChargesZeroPerformanceFee() public {
        enable();
        create(20 * ORDER);
        deal(address(cash), address(yield), 10 * ORDER);
        uint256 expected = yield.previewRedeem(health(1).idleShares);
        cancel(1);
        uint256 before = cash.balanceOf(address(this));
        vault.withdrawFunds(1);
        assertEq(cash.balanceOf(address(this)) - before, 2 * ORDER + expected);
        assertEq(vault.accruedProtocolFees(address(cash)), 0);
    }

    function testReplenishAfterGainCoversTwoNetOrders() public {
        enable();
        create(20 * ORDER);
        cash.mint(address(yield), 18 * ORDER);
        tick(1, 1);
        tick(1, 33);
        assertGe(health(1).hotBufferInRaw, 2 * ORDER);
        assertGt(vault.accruedProtocolFees(address(cash)), 2 * ORDER / 1000);
    }

    function testPartialThenLaterCashClaim() public {
        enable();
        create(20 * ORDER);
        yield.configureLiquidity(ORDER, 10000, false);
        cancel(1);
        vault.withdrawFunds(1);
        assertEq(health(1).idleShares, 17 * ORDER);
        yield.configureLiquidity(17 * ORDER, 5000, false);
        uint256 before = cash.balanceOf(address(this));
        vault.withdrawFunds(1);
        assertEq(cash.balanceOf(address(this)) - before, 17 * ORDER);
        assertEq(health(1).idleShares, 0);
    }

    function testRecallAcrossMultiplePages() public {
        enable();
        for (uint256 i; i < 5; i++) {
            create(3 * ORDER);
        }
        shock(9000, type(uint256).max, false);
        relay();
        vault.continueRecall(address(yield));
        vault.continueRecall(address(yield));
        for (uint256 i = 1; i <= 5; i++) {
            assertEq(health(i).idleShares, 0);
            assertEq(uint256(health(i).account.status), uint256(Status.ACTIVE));
        }
    }

    function testDifferentOwnersSameAdapterSharesIsolated() public {
        enable();
        create(4 * ORDER);
        address bob = makeAddr("bob");
        cash.mint(bob, 5 * ORDER);
        vm.startPrank(bob);
        cash.approve(address(vault), 5 * ORDER);
        vault.createStrategy(p, 5 * ORDER);
        vm.stopPrank();
        cancel(1);
        vault.claimRawYieldShares(1);
        assertEq(yield.balanceOf(address(this)), 2 * ORDER);
        assertEq(health(2).idleShares, 3 * ORDER);
        vm.expectRevert();
        vault.claimRawYieldShares(2);
    }

    function testQuotaStopsPairFeedAndBudgetCallback() public {
        p.rules.maxMonitoredEvents = 1;
        create(ORDER);
        swapObservation(1, 0);
        nextBlock();
        sendLog(
            record(
                p.pair, uint256(TestAMMPair.Swap.selector), abi.encode(uint256(0), uint256(1), uint256(0), uint256(0))
            )
        );
        assertFalse(guardian.getPoolMonitorSnapshot(p.pair, 1).physical[1]);
        IReactive.LogRecord memory l = record(emitter, topic, "");
        l.chainId = lasna;
        sendLog(l);
        relay();
        assertEq(uint256(health(1).account.status), uint256(Status.PAUSED_EXECUTION_ERROR));
        assertEq(health(1).account.spent, 0);
    }

    function testOldSwapNotChargedToNewGeneration() public {
        create(ORDER);
        IReactive.LogRecord memory old =
            record(p.pair, uint256(TestAMMPair.Swap.selector), abi.encode(uint256(0), 2 ether, uint256(0), uint256(0)));
        vm.recordLogs();
        vault.pauseStrategy(1);
        deliverControl();
        nextBlock();
        vm.recordLogs();
        vault.resumeStrategy(1);
        deliverControl();
        sendLog(old);
        assertEq(sys.requests(), 0);
        assertEq(guardian.getPoolMonitorSnapshot(p.pair, 1).risk.eventCount, 0);
    }

    function testFullSlotOneCallbackAndGasBudget() public {
        for (uint256 i; i < 97; i++) {
            create(3 * ORDER);
        }
        nextBlock();
        IReactive.LogRecord memory l = record(emitter, topic, "");
        l.chainId = lasna;
        sendLog(l);
        assertEq(sys.requests(), 1);
        assertEq(sys.gasLimit(), 4 * guardian.callbackGas());
        bytes memory payload = sys.payload();
        uint256 beforeGas = gasleft();
        proxy.deliver{gas: sys.gasLimit()}(address(registry), address(guardian), payload);
        uint256 gasUsed = beforeGas - gasleft();
        emit log_named_uint("four fills, local callback gas", gasUsed);
        for (uint256 id = 1; id <= 97; id += 32) {
            assertEq(health(id).account.executions, 1);
        }
        assertLt(gasUsed, sys.gasLimit());
    }

    function testSizes() public view {
        assertLe(address(vault).code.length, 24576);
        assertLe(address(registry).code.length, 24576);
        assertLe(address(guardian).code.length, 24576);
        assertLe(address(vault.yieldManager()).code.length, 24576);
    }

    function runRecallPages(uint256 liquid) private {
        enable();
        for (uint256 i; i < 5; i++) {
            create(3 * ORDER);
        }
        shock(9000, liquid, false);
        for (uint256 page = 1; page <= 3; page++) {
            vm.recordLogs();
            relay();
            Vm.Log[] memory logs = vm.getRecordedLogs();
            bool found;
            for (uint256 i; i < logs.length; i++) {
                Vm.Log memory e = logs[i];
                if (e.emitter != address(registry) || e.topics[0] != PoolRiskRegistry.YieldRecallPage.selector) {
                    continue;
                }
                IReactive.LogRecord memory l = record(e.emitter, uint256(e.topics[0]), e.data);
                l.topic1 = uint256(e.topics[1]);
                l.topic2 = uint256(e.topics[2]);
                sendLog(l);
                found = true;
            }
            assertTrue(found);
        }
        assertEq(sys.requests(), 3);
        assertEq(guardian.recallPasses(), 0);
        assertEq(registry.recallPagesLeft(address(yield)), 0);
    }

    function testRecallAutoPagesAllFive() public {
        runRecallPages(type(uint256).max);
        for (uint256 i = 1; i <= 5; i++) {
            assertEq(health(i).idleShares, 0);
        }
    }

    function testIlliquidRecallEndsWithoutPaidRetryLoop() public {
        runRecallPages(0);
        for (uint256 i = 1; i <= 5; i++) {
            assertEq(health(i).idleShares, ORDER);
        }
    }
}
