// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "../v2/V2Fixture.sol";

contract ProvisioningTest is V2Fixture {
    function setUp() public override {
        super.setUp();
        guardian.initCron();
        guardian.provisionPool(address(pair));
        guardian.provisionYield(address(yield), true);
        enable();
    }

    function testPrimaryOperatorCanOnlySyncActiveCurrentMembers() public {
        uint256 id = create(ORDER * 8);
        address delegate = makeAddr("primary operator");
        guardian.setAttachOperator(delegate);
        vm.startPrank(delegate);
        guardian.syncAttachedPool(id, 1);
        vm.expectRevert();
        guardian.syncAttachedPool(id, 2);
        vm.expectRevert();
        guardian.deprovisionCron();
        vm.expectRevert();
        guardian.setAttachOperator(delegate);
        vm.stopPrank();
        guardian.setAttachOperator(address(0));
        vm.expectRevert();
        vm.prank(delegate);
        guardian.syncAttachedPool(id, 1);
    }

    function testColdStartWithYieldWithin675000Gas() public {
        vm.recordLogs();
        uint256 id = vault.createStrategy(p, ORDER * 8);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != StrategyVaultV2.StrategyControl.selector) continue;
            IReactive.LogRecord memory l = record(address(vault), uint256(logs[i].topics[0]), logs[i].data);
            l.topic1 = id;
            l.topic2 = uint256(uint160(address(pair)));
            vm.chainId(lasna);
            vm.prank(address(sys));
            guardian.react{gas: 675000}(l);
            assertEq(guardian.activeCountByPool(address(pair)), 1);
            return;
        }
        revert("missing START");
    }

    function testIdlePoolCanUnloadAndProvisionAgain() public {
        guardian.deprovisionPool(address(pair));
        (,, bool enabled) = guardian.getSubscriptionFilter(address(pair), 1);
        assertFalse(enabled);
        guardian.provisionPool(address(pair));
        guardian.provisionPool(address(pair));
        uint256 id = create(ORDER * 8);
        vm.expectRevert();
        guardian.deprovisionPool(address(pair));
        vm.recordLogs();
        vault.pauseStrategy(id);
        deliverControl();
        for (uint8 i; i < 3; i++) {
            (,, enabled) = guardian.getSubscriptionFilter(address(pair), i);
            assertFalse(enabled);
        }
    }
}
