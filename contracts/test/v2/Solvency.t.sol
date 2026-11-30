// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {V2Fixture} from "./V2Fixture.sol";
import {StrategyVaultV2} from "../../src/v2/vault/StrategyVaultV2.sol";
import {MockERC20} from "../../src/amm/MockERC20.sol";
import {Status, StrategyParams} from "../../src/v2/types/StrategyTypesV2.sol";

import {Vm} from "forge-std/Vm.sol";
import {Tick} from "../../src/v2/types/StrategyTypesV2.sol";

contract SolvencyHandler {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint64 private cycle;

    StrategyVaultV2 immutable vault;
    MockERC20 immutable cash;
    StrategyParams private policy;

    constructor(StrategyVaultV2 v, MockERC20 t, StrategyParams memory p) {
        vault = v;
        cash = t;
        policy = p;
        t.approve(address(v), type(uint256).max);
    }

    function step(uint256 seed, uint8 op) external {
        uint256 count = vault.nextId();
        uint256 amount = 1000 + (seed % 1000000000);
        if (count == 0 || (op % 7 == 0 && count < 8)) {
            cash.mint(address(this), amount);
            vault.createStrategy(policy, amount);
            return;
        }
        uint256 id = 1 + seed % count;
        StrategyVaultV2.Health memory h = vault.getVaultHealthSnapshot(id);
        if (h.account.status == Status.CANCELLED || h.account.status == Status.COMPLETED_CLAIMABLE) {
            if (op % 2 == 0 && h.idleShares != 0) vault.claimRawYieldShares(id);
            else vault.withdrawFunds(id);
            return;
        }
        if (op % 7 == 5 && h.account.status == Status.ACTIVE) {
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 1);
            cycle = (cycle / 32 + 1) * 32 + uint64(id % 32);
            Tick memory t = Tick(id, h.account.version, cycle, uint64(block.timestamp + 60), bytes32(uint256(cycle)), 0);
            address receiver = address(vault.registry());
            vm.prank(receiver);
            vault.executeTick(t);
        } else if (op % 7 == 6) {
            vault.claimFees(address(cash), policy.partnerId);
        } else if (op % 7 == 1) {
            vault.cancelStrategy(id);
        } else if (op % 7 == 2 && h.account.status == Status.ACTIVE) {
            vault.pauseStrategy(id);
        } else if (op % 7 == 3 && h.account.status == Status.PAUSED_USER) {
            vault.resumeStrategy(id);
        } else {
            cash.mint(address(this), amount);
            vault.topUpStrategy(id, amount);
        }
    }
}

contract SolvencyInvariantTest is V2Fixture {
    function setUp() public override {
        super.setUp();
        enable();
        p.partnerId = bytes32("invariant");
        p.partnerShareBps = 2500;
        SolvencyHandler handler = new SolvencyHandler(vault, cash, p);
        vault.configurePartner(p.partnerId, address(handler), 2500);
        targetContract(address(handler));
    }

    function invariant_EveryRawUnitHasAnOwner() public view {
        uint256 hot;
        uint256 shares;
        uint256 output;
        uint256 cost;
        for (uint256 id = 1; id <= vault.nextId(); id++) {
            StrategyVaultV2.Health memory h = health(id);
            hot += h.hotBufferInRaw;
            shares += h.idleShares;
            cost += h.idlePrincipalCostRaw;
            output += h.account.bought;
        }
        assertEq(
            cash.balanceOf(address(vault)),
            hot + vault.accruedProtocolFees(address(cash)) + vault.totalPartnerFees(address(cash))
        );
        assertEq(hot, vault.totalEscrowedTokenIn(address(cash)));
        assertEq(shares, yield.balanceOf(address(vault.yieldManager())));
        assertEq(cost, shares); // Fixture uses a constant 1:1 share price.
        assertEq(output, vault.totalClaimableOut(address(asset)));
        assertEq(output, asset.balanceOf(address(vault)));
    }
}
