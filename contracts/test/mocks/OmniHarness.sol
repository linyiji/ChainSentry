// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {IReactive} from "omni/interfaces/IReactive.sol";

// Simulated transport. reactive-test-lib at 2ff9b2a uses legacy Callback events and SERVICE_ADDR.
contract MockOmniSystem {
    mapping(bytes32 => bool) public subscribed;
    uint256 public requests;
    bytes32 public added;
    bytes32 public removed;
    bytes public payload;
    address public target;
    address public sender;
    uint256 public destination;
    uint64 public gasLimit;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external virtual {
        added = keccak256(msg.data[4:]);
        subscribed[added] = true;
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external virtual {
        removed = keccak256(msg.data[4:]);
        require(subscribed[removed], "unknown subscription");
        subscribed[removed] = false;
    }

    function deliver(IReactive receiver, IReactive.LogRecord calldata record) external {
        receiver.react(record);
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata request) external {
        ++requests;
        payload = request.payload;
        target = request.recipient;
        sender = msg.sender;
        destination = request.chainId;
        gasLimit = request.gasLimit;
    }
}

contract MockCallbackProxy {
    function deliver(address target, address sender, bytes memory payload) external {
        assembly { mstore(add(payload, 36), sender) }
        (bool ok, bytes memory reason) = target.call(payload);
        if (!ok) {
            assembly { revert(add(reason, 32), mload(reason)) }
        }
    }
}
