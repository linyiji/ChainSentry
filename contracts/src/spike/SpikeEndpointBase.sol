// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractCallback} from "omni/base/AbstractCallback.sol";
import {IPayable} from "omni/interfaces/IPayable.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";

contract SpikeEndpointBase is AbstractCallback, Ownable, ReentrancyGuard {
    address public reactiveSender;
    mapping(bytes32 => bool) public processed;
    mapping(bytes32 => mapping(uint256 => bool)) public pongReceived;
    uint256 public pongCount;
    event PingTriggered(bytes32 indexed runId, uint256 indexed nonce, address indexed caller, uint256 timestamp);
    event PongRecorded(
        bytes32 indexed runId,
        uint256 indexed nonce,
        bytes32 indexed callbackId,
        uint256 sourceTxHash,
        uint256 sourceLogIndex
    );

    constructor(address proxy, address predicted)
        AbstractCallback(IPayable(payable(proxy)), predicted)
        Ownable(msg.sender)
    {
        require(proxy.code.length != 0 && predicted != address(0), "invalid config");
    }

    function bindReactiveSender(address sender) external onlyOwner onlyCallbackSender(sender) {
        require(sender != address(0), "zero sender");
        reactiveSender = sender;
    }

    function triggerPing(bytes32 runId, uint256 nonce) external {
        emit PingTriggered(runId, nonce, msg.sender, block.timestamp);
    }

    function onPong(
        address reactive_,
        bytes32 runId_,
        uint256 nonce_,
        uint256 sourceChainId_,
        uint256 sourceTxHash_,
        uint256 sourceLogIndex_
    ) external nonReentrant onlyServiceProvider onlyCallbackSender(reactive_) {
        require(reactive_ == reactiveSender && sourceChainId_ == block.chainid, "unbound or wrong chain");
        bytes32 id = keccak256(abi.encode(reactive_, sourceChainId_, sourceTxHash_, sourceLogIndex_, uint8(1)));
        require(!processed[id], "duplicate");
        processed[id] = true;
        pongReceived[runId_][nonce_] = true;
        ++pongCount;
        emit PongRecorded(runId_, nonce_, id, sourceTxHash_, sourceLogIndex_);
    }
}
