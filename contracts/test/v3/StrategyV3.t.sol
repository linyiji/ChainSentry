// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "../v2/V2Fixture.sol";
import "../../src/v3/SentinelRouterV3.sol";
import "../../src/v3/SharedFeePoolV3.sol";
import "../../src/v3/BindingSentinelV3.sol";

interface IDomainV3 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

contract HealthyAdapter is MockERC4626YieldVault {
    uint64 public observedAt;
    uint16 public utilization;
    constructor(IERC20 token) MockERC4626YieldVault(token) {}

    function observe(uint16 util, uint64 at) external {
        utilization = util;
        observedAt = at;
    }

    function health() external view returns (uint16, uint64) {
        return (utilization, observedAt);
    }
}

contract LocalProvider is ILocalBankV3 {
    mapping(address => uint256) public debt;
    mapping(address => uint256) public reserves;

    function charge(address payer, uint256 amount) external {
        debt[payer] += amount;
    }

    function depositTo(address payer) external payable {
        uint256 owed = debt[payer];
        uint256 paid = msg.value < owed ? msg.value : owed;
        debt[payer] -= paid;
        reserves[payer] += msg.value - paid;
    }
}

contract StrategyV3Test is V2Fixture {
    uint256 constant FUNDER = 0x1234;
    uint256 constant AUTHOR = 0xabcd;
    address alice;
    address recipient;
    address sentinel;
    HealthyAdapter y;
    SentinelRouterV3 router3;
    StrategyVaultV3 v;
    SharedFeePoolV3 fees;
    LocalProvider bank;
    StrategyParamsV3 params;
    address permit;
    WatchedSource[] sources;

    function setUp() public override {
        super.setUp();
        vm.warp(1000);
        alice = vm.addr(FUNDER);
        recipient = makeAddr("beneficiary");
        sentinel = makeAddr("shard");
        string memory cfg = vm.readFile("../config/networks.json");
        permit = vm.parseJsonAddress(cfg, ".baseSepolia.permit2.address");
        vm.etch(permit, vm.parseJsonBytes(vm.readFile("test/fixtures/permit2-base-sepolia-runtime.json"), ".runtime"));
        router3 = new SentinelRouterV3(IPayable(payable(address(proxy))), address(guardian), sentinel);
        bank = new LocalProvider();
        fees = new SharedFeePoolV3(bank);
        v = new StrategyVaultV3(
            ISignatureTransferV3(permit),
            router3,
            address(fees),
            vm.parseJsonBytes32(cfg, ".baseSepolia.permit2.codeHash")
        );
        router3.bindVault(v);
        y = new HealthyAdapter(cash);
        y.observe(1000, uint64(block.timestamp));
        v.configure(address(dex), false, true);
        v.configure(address(y), true, true);
        params = StrategyParamsV3(
            vm.addr(AUTHOR),
            alice,
            recipient,
            address(cash),
            address(asset),
            address(dex),
            address(y),
            120e6,
            10e6,
            1,
            1 gwei,
            10,
            20,
            60,
            2000,
            2,
            8000
        );
        cash.mint(alice, 500e6);
        sources.push(WatchedSource(base, address(pair), 0, 2, 2000, 100000e6, 100 ether, false, 1));
    }

    function signature(uint256 key, bytes32 hash) private returns (bytes memory) {
        (uint8 v_, bytes32 r, bytes32 s) = vm.sign(key, hash);
        return abi.encodePacked(r, s, v_);
    }

    function signed(uint256 n, uint256 expiry)
        internal
        returns (ISignatureTransferV3.PermitTransferFrom memory perm, bytes memory sig, bytes memory authorSig)
    {
        perm = ISignatureTransferV3.PermitTransferFrom(
                ISignatureTransferV3.TokenPermissions(address(cash), params.deposit), n, expiry
            );
        bytes32 policy = v.computePolicyHashV3(params, sources);
        bytes32 witness = keccak256(abi.encode(keccak256("Strategy(bytes32 policyHash)"), policy));
        bytes32 token = keccak256(
            abi.encode(keccak256("TokenPermissions(address token,uint256 amount)"), address(cash), params.deposit)
        );
        bytes32 typeHash = keccak256(
            bytes(
                string.concat(
                    "PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,",
                    v.WITNESS_TYPE()
                )
            )
        );
        bytes32 digest = keccak256(
            abi.encodePacked(
                hex"1901",
                IDomainV3(permit).DOMAIN_SEPARATOR(),
                keccak256(abi.encode(typeHash, token, address(v), n, expiry, witness))
            )
        );
        return (perm, signature(FUNDER, digest), signature(AUTHOR, policy));
    }

    function approve() private {
        vm.prank(alice);
        cash.approve(permit, params.deposit);
    }

    function open() private returns (uint256) {
        approve();
        (ISignatureTransferV3.PermitTransferFrom memory perm, bytes memory sig, bytes memory auth) =
            signed(++nonce, block.timestamp + 100);
        return v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
    }

    function ack(uint256 id) private {
        uint32 ver = v.position(id).version;
        bytes32 hash = router3.commitments(id, ver);
        vm.prank(address(proxy));
        router3.confirmBinding(sentinel, id, ver, hash);
    }

    function order(uint256 id, uint64 cycle) private {
        SlotTicket[] memory batch = new SlotTicket[](1);
        batch[0] = SlotTicket(
            Tick(id, 1, cycle, uint64(block.timestamp + 10), bytes32(uint256(cycle)), 0), address(pair), 0, Reason.NONE
        );
        vm.prank(address(proxy));
        router3.onSlotTick(address(guardian), batch);
    }

    function recall() private {
        vm.prank(address(proxy));
        router3.onYieldRecall(address(guardian), address(y), bytes32(uint256(1)));
    }

    function exitPosition(uint256 id) private {
        vm.prank(alice);
        v.cancelStrategy(id);
        vm.prank(alice);
        v.withdrawFunds(id);
    }

    function testRolesPendingDuplicateAckAndPartialFill() public {
        uint256 id = open();
        assertFalse(router3.attached(id, 1));
        order(id, 1);
        assertEq(v.position(id).output, 0);
        ack(id);
        ack(id);
        order(id, 1);
        order(id, 1);
        uint256 output = v.position(id).output;
        assertGt(output, 0);
        assertEq(cash.balanceOf(address(fees)), 10000);
        vm.expectRevert();
        v.claimOutput(id);
        vm.prank(recipient);
        v.claimOutput(id);
        assertEq(asset.balanceOf(recipient), output);
        vm.expectRevert();
        vm.prank(recipient);
        v.cancelStrategy(id);
        exitPosition(id);
        assertEq(cash.balanceOf(alice), 490e6);
        assertEq(y.balanceOf(address(v)), 0);
    }

    function testNormalizedRecipientAndDomainSeparation() public {
        params.recipient = address(0);
        bytes32 h = v.computePolicyHashV3(params, sources);
        params.recipient = alice;
        assertEq(h, v.computePolicyHashV3(params, sources));
        vm.chainId(base + 1);
        assertNotEq(h, v.computePolicyHashV3(params, sources));
        vm.chainId(base);
        assertNotEq(h, PolicyLibV3.hash(params, address(router3), address(router3), keccak256(abi.encode(sources))));
    }

    function testPermitExactApprovalExpiryReplayAndWitness() public {
        (ISignatureTransferV3.PermitTransferFrom memory perm, bytes memory sig, bytes memory auth) =
            signed(2, block.timestamp + 10);
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        approve();
        params.recipient = alice;
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        params.recipient = recipient;
        sources[0].startAfterBlock++;
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        sources[0].startAfterBlock--;
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        approve();
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        (perm, sig, auth) = signed(3, block.timestamp);
        vm.warp(block.timestamp + 1);
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
    }

    function testBindingFailureRollsBackPermitAndTransfer() public {
        approve();
        sources[0].threshold = 0;
        (ISignatureTransferV3.PermitTransferFrom memory perm, bytes memory sig, bytes memory auth) =
            signed(2, block.timestamp + 10);
        vm.expectRevert();
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
        assertEq(v.nextId(), 0);
        assertEq(cash.balanceOf(alice), 500e6);
        assertEq(cash.allowance(alice, permit), 120e6);
        sources[0].threshold = 2000;
        (perm, sig, auth) = signed(2, block.timestamp + 10);
        v.createStrategyWithPermit2AndBind(params, sources, perm, sig, auth);
    }

    function testRecallProfitReentryIsolationAndStaleObservation() public {
        uint256 id = open();
        ack(id);
        uint256 second = open();
        ack(second);
        cash.mint(address(y), 20e6);
        recall();
        assertEq(y.balanceOf(address(v)), 0);
        assertGt(v.position(id).profit, 0);
        assertGt(v.position(second).profit, 0);
        vm.expectRevert();
        v.tryRecoverFromDeRisk(id);
        vm.warp(block.timestamp + 70);
        assertFalse(v.tryRecoverFromDeRisk(id));
        y.observe(9200, uint64(block.timestamp));
        assertFalse(v.tryRecoverFromDeRisk(id));
        y.observe(100, uint64(block.timestamp));
        assertTrue(v.tryRecoverFromDeRisk(id));
        assertEq(v.position(id).hot, 20e6);
        assertEq(v.position(second).shares, 0);
        vm.expectRevert();
        v.tryRecoverFromDeRisk(id);
        vm.prank(recipient);
        v.claimOutput(id);
        assertGt(cash.balanceOf(recipient), 0);
    }

    function testRawShareEscapeAndNoWithdrawalOfOthersFunds() public {
        uint256 id = open();
        y.configureLiquidity(0, 9900, true);
        exitPosition(id);
        assertEq(v.position(id).hot, 0);
        vm.expectRevert();
        vm.prank(recipient);
        v.claimRawYieldShares(id);
        vm.prank(alice);
        v.claimRawYieldShares(id);
        assertEq(y.balanceOf(alice), 100e6);
        assertEq(v.position(id).shares, 0);
    }

    function testLossAndSharePriceGate() public {
        uint256 id = open();
        ack(id);
        deal(address(cash), address(y), 50e6);
        recall();
        assertEq(v.position(id).profit, 0);
        assertEq(cash.balanceOf(address(fees)), 0);

        assertLt(v.position(id).hot, 120e6);
        exitPosition(id);
        assertLt(cash.balanceOf(alice), 500e6);
    }

    function testPermissionlessRecoveryRejectsLowerSharePrice() public {
        cash.approve(address(y), 10e6);
        y.deposit(10e6, address(this));
        uint256 id = open();
        ack(id);
        deal(address(cash), address(y), 55e6);
        recall();
        vm.warp(block.timestamp + 21);
        y.observe(100, uint64(block.timestamp));
        assertFalse(v.tryRecoverFromDeRisk(id));
    }

    function testImpairedLiquidityCannotReenterAndFeesTrackYieldShares() public {
        uint256 id = open();
        ack(id);
        recall();
        vm.warp(block.timestamp + 21);
        y.configureLiquidity(0, 100, false);
        vm.expectRevert();
        v.tryRecoverFromDeRisk(id);
        assertEq(v.position(id).shares, 0);
        assertEq(v.position(id).hot, 120e6);
        y.configureLiquidity(type(uint256).max, 200, false);
        assertTrue(v.tryRecoverFromDeRisk(id));
        cash.mint(address(y), 20e6);
        y.configureLiquidity(0, 9900, true);
        exitPosition(id);
        uint256 before = v.position(id).shares;
        vm.prank(alice);
        v.claimRawYieldShares(id);
        assertEq(y.balanceOf(alice) + y.balanceOf(recipient) + y.balanceOf(address(fees)), before);
        assertGt(y.balanceOf(recipient), 0);
        assertGt(y.balanceOf(address(fees)), 0);
    }

    function testBindingAckRequiresShardAndSupersededAckDoesNotActivate() public {
        uint256 id = open();
        bytes32 c = router3.commitments(id, 1);
        vm.expectRevert();
        router3.confirmBinding(sentinel, id, 1, c);
        vm.expectRevert();
        vm.prank(address(proxy));
        router3.confirmBinding(address(guardian), id, 1, c);
        vm.prank(alice);
        v.pauseStrategy(id);
        vm.prank(alice);
        v.resumeStrategy(id, sources, "");
        vm.prank(address(proxy));
        router3.confirmBinding(sentinel, id, 1, c);
        assertFalse(router3.attached(id, 2));
        ack(id);
    }

    function testRecallContinuationDoesNotDuplicateAndAccountsBalanceByUnit() public {
        uint256 first = open();
        open();
        open();
        recall();
        assertGt(v.position(first).shares, 0);
        vm.prank(address(proxy));
        router3.onYieldRecallPage(address(guardian), address(y), 1, bytes32(uint256(3)));
        vm.prank(address(proxy));
        router3.onYieldRecallPage(address(guardian), address(y), 1, bytes32(uint256(3)));
        assertEq(v.position(first).shares, 0);
        uint256 liabilities;
        for (uint256 id = 1; id <= 3; id++) {
            liabilities += v.position(id).hot + v.position(id).profit;
        }
        assertEq(cash.balanceOf(address(v)), liabilities);
        assertEq(y.balanceOf(address(v)), 0);
    }

    function testLocalDepthStopsBeforeBuyWithoutChargingFee() public {
        uint256 id = open();
        ack(id);
        pair.removeLiquidity(pair.balanceOf(address(this)) / 4);
        order(id, 1);
        assertEq(uint256(v.position(id).status), uint256(Status.PAUSED_RISK));
        assertEq(cash.balanceOf(address(fees)), 0);
        assertEq(v.position(id).output, 0);
    }

    function testOmniAttachAcknowledgmentRetryAndDetach() public {
        uint256 id = open();
        bytes32 core = v.position(id).policyHash;
        vm.chainId(lasna);
        BindingSentinelV3 shard = new BindingSentinelV3(
            base,
            uint64(vm.parseJsonUint(vm.readFile("../config/networks.json"), ".baseSepolia.defaultCallbackGasLimit"))
        );
        shard.bindRouter(address(router3), address(v));
        shard.attach(id, 1, core, sources);
        shard.acknowledgeAttached(id, core, sources);
        bytes memory payload = sys.payload();
        vm.chainId(base);
        router3.setSentinel(address(shard), true);
        proxy.deliver(address(router3), address(shard), payload);
        assertTrue(router3.attached(id, 1));
        proxy.deliver(address(router3), address(shard), payload);
        vm.chainId(lasna);
        shard.detach(id);
        vm.expectRevert();
        shard.acknowledgeAttached(id, core, sources);
    }

    function testNoUnauthorizedShardControlOrSignal() public {
        uint256 id = open();
        bytes32 bundle = router3.commitments(id, 1);
        Signal memory sig = Signal(id, 1, bundle, SentinelPolicy.route(sources[0]), 3, 4, 5, 2000);
        vm.expectRevert();
        vm.prank(recipient);
        router3.setSentinel(recipient, true);
        vm.expectRevert();
        router3.applySignal(sentinel, sig);
        vm.expectRevert();
        vm.prank(address(proxy));
        router3.applySignal(recipient, sig);
        assertEq(uint256(v.position(id).status), uint256(Status.ACTIVE));
    }

    function testRecoveryNeedsObservationAfterShock() public {
        uint256 id = open();
        ack(id);
        vm.warp(block.timestamp + 2);
        recall();
        vm.warp(block.timestamp + 21);
        assertFalse(v.tryRecoverFromDeRisk(id));
        y.observe(100, uint64(block.timestamp));
        assertTrue(v.tryRecoverFromDeRisk(id));
    }

    function testFuzzPerAssetConservationThroughExit(uint40 donated) public {
        uint256 gain = bound(uint256(donated), 0, 500e6);
        uint256 id = open();
        ack(id);
        cash.mint(address(y), gain);
        order(id, 1);
        recall();
        PositionV3 memory pos = v.position(id);
        assertEq(cash.balanceOf(address(v)), pos.hot + pos.profit);
        assertEq(asset.balanceOf(address(v)), pos.output);
        assertEq(y.balanceOf(address(v)), pos.shares);
        exitPosition(id);
        vm.prank(alice);
        v.claimOutput(id);
        assertEq(asset.balanceOf(recipient), pos.output);
        assertEq(asset.balanceOf(alice), 0);
        assertEq(
            cash.balanceOf(alice) + cash.balanceOf(recipient) + cash.balanceOf(address(fees))
                + cash.balanceOf(address(y)),
            500e6 + gain - 9990000
        );
    }

    function testExternalHardRecallOnlyTouchesBoundStrategyEvenIfRedemptionsOffline() public {
        sources[0].originChainId = lasna;
        sources[0].guardAction = 3;
        uint256 first = open();
        ack(first);
        uint256 second = open();
        ack(second);
        y.configureLiquidity(0, 1000, true);
        Signal memory signal = Signal(
            first, 1, router3.commitments(first, 1), SentinelPolicy.route(sources[0]), 5, 7, 8, 2200
        );
        vm.prank(address(proxy));
        router3.applySignal(sentinel, signal);
        assertEq(uint256(v.position(first).status), uint256(Status.PAUSED_RISK));
        assertEq(uint256(v.position(first).yieldStatus), uint256(YieldStatus.DE_RISKED));
        assertEq(uint256(v.position(second).status), uint256(Status.ACTIVE));
        assertEq(uint256(v.position(second).yieldStatus), uint256(YieldStatus.NORMAL));
        assertEq(v.recallEpoch(address(y)), 0);
    }

    function testSeparatePayerBooks() public {
        address payer = address(router3);
        fees.configure(payer, 1 ether);
        bank.charge(payer, 0.1 ether);
        vm.deal(address(fees), 2 ether);
        fees.topUpPayer(payer);
        fees.topUpPayer(payer);
        assertEq(bank.debt(payer), 0);
        assertEq(bank.reserves(payer), 1 ether);
        assertEq(address(fees).balance, 0.9 ether);
        vm.expectRevert();
        fees.topUpPayer(sentinel);
    }

    function testOnlyAuthorizedCallbackAndFunderResumesRisk() public {
        uint256 id = open();
        ack(id);
        vm.expectRevert();
        router3.onBudgetStop(address(guardian), id, 1, 1, Reason.LOCAL_DEPTH_GUARD, bytes32(uint256(1)));
        vm.prank(address(proxy));
        router3.onBudgetStop(address(guardian), id, 1, 1, Reason.LOCAL_DEPTH_GUARD, bytes32(uint256(1)));
        vm.expectRevert();
        vm.prank(alice);
        v.resumeStrategy(id, sources, "");
        vm.warp(block.timestamp + 21);
        vm.expectRevert();
        v.resumeStrategy(id, sources, "");
        vm.prank(alice);
        v.resumeStrategy(id, sources, "");
        assertFalse(router3.attached(id, 2));
        ack(id);
    }
}
