// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Test, Vm} from "forge-std/Test.sol";
import {MockOmniSystem, MockCallbackProxy, IReactive} from "../mocks/OmniHarness.sol";
import {SpikeEndpointBase} from "../../src/spike/SpikeEndpointBase.sol";
import {SpikeReactiveLasna} from "../../src/spike/SpikeReactiveLasna.sol";
import {AbstractPayer} from "omni/base/AbstractPayer.sol";
import {AbstractCallback} from "omni/base/AbstractCallback.sol";

contract SpikeLoopTest is Test {
    SpikeEndpointBase base;
    SpikeReactiveLasna guardian;
    MockOmniSystem sys;
    MockCallbackProxy proxy;
    uint64 gasLimit;
    bytes32 constant RUN = keccak256("local simulated run");

    function setUp() public {
        string memory cfg = vm.readFile("../config/networks.json");
        vm.chainId(vm.parseJsonUint(cfg, ".baseSepolia.chainId"));
        sys = MockOmniSystem(vm.parseJsonAddress(cfg, ".reactiveLasna.systemContract"));
        vm.etch(address(sys), type(MockOmniSystem).runtimeCode);
        proxy = new MockCallbackProxy();
        gasLimit = abi.decode(vm.parseJson(cfg, ".baseSepolia.defaultCallbackGasLimit"), (uint64));
        guardian = new SpikeReactiveLasna(block.chainid, gasLimit);
        base = new SpikeEndpointBase(address(proxy), address(guardian));
        guardian.bindEndpointAndSubscribe(address(base));
    }

    function forward() internal {
        vm.recordLogs();
        base.triggerPing(RUN, 1);
        Vm.Log memory eventLog = vm.getRecordedLogs()[0];
        IReactive.LogRecord memory record;
        record.chainId = block.chainid;
        record.contractAddress = eventLog.emitter;
        record.topic0 = uint256(eventLog.topics[0]);
        record.topic1 = uint256(eventLog.topics[1]);
        record.topic2 = uint256(eventLog.topics[2]);
        record.topic3 = uint256(eventLog.topics[3]);
        record.data = eventLog.data;
        record.txHash = 123;
        record.logIndex = 2;
        sys.deliver(guardian, record);
        assertEq(sys.destination(), block.chainid);
        assertEq(sys.gasLimit(), gasLimit);
        assertEq(sys.target(), address(base));
        assertEq(sys.sender(), address(guardian));
        assertEq(sys.payload(), abi.encodeCall(base.onPong, (address(0), RUN, 1, block.chainid, 123, 2)));
    }

    function deliver() internal {
        proxy.deliver(sys.target(), sys.sender(), sys.payload());
    }

    function testSimulatedLoop() public {
        forward();
        deliver();
        assertTrue(base.pongReceived(RUN, 1));
        assertEq(base.pongCount(), 1);
    }

    function testReplay() public {
        forward();
        deliver();
        bytes memory payload = sys.payload();
        vm.expectRevert(bytes("duplicate"));
        proxy.deliver(address(base), address(guardian), payload);
        assertEq(base.pongCount(), 1);
    }

    function testAuth() public {
        IReactive.LogRecord memory record;
        vm.expectPartialRevert(AbstractPayer.NotAuthorized.selector);
        guardian.react(record);
        vm.expectPartialRevert(AbstractPayer.NotAuthorized.selector);
        base.onPong(address(guardian), RUN, 1, block.chainid, 123, 2);
        forward();
        bytes memory payload = sys.payload();
        vm.expectPartialRevert(AbstractCallback.CallbackNotAuthorized.selector);
        proxy.deliver(address(base), address(this), payload);
        assertEq(base.pongCount(), 0);
    }

    function testOwnerActivatesGuardianOnce() public {
        SpikeReactiveLasna fresh = new SpikeReactiveLasna(block.chainid, gasLimit);
        assertFalse(fresh.subscribed());
        vm.expectRevert(bytes("subscription unavailable"));
        fresh.subscribePing();
        vm.prank(address(proxy));
        vm.expectRevert();
        fresh.bindEndpointAndSubscribe(address(base));
        fresh.bindEndpointAndSubscribe(address(base));
        fresh.unsubscribePing();
        vm.expectRevert(bytes("invalid endpoint binding"));
        fresh.bindEndpointAndSubscribe(address(proxy));
        fresh.subscribePing();
        assertTrue(fresh.subscribed());
    }

    function testUnsubscribe() public {
        guardian.unsubscribePing();
        assertNotEq(sys.added(), bytes32(0));
        assertEq(sys.added(), sys.removed());
        assertFalse(guardian.subscribed());
    }
}
