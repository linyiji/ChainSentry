// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {SpikeEndpointBase} from "./SpikeEndpointBase.sol";

contract SpikeReactiveLasna is AbstractReactive, Ownable {
    struct Filter {
        uint256 chain;
        address emitter;
        uint256 t0;
        uint256 t1;
        uint256 t2;
        uint256 t3;
    }
    Filter public filter;
    bool public subscribed;
    uint64 public immutable gasLimit;
    event PingForwarded(
        bytes32 indexed runId, uint256 indexed nonce, uint256 indexed sourceTxHash, uint256 sourceLogIndex
    );

    constructor(uint256 chain, uint64 gas_) payable Ownable(msg.sender) {
        require(chain != 0 && gas_ != 0, "invalid config");
        gasLimit = gas_;
        filter = Filter(
            chain,
            address(0),
            uint256(SpikeEndpointBase.PingTriggered.selector),
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
    }

    function bindEndpointAndSubscribe(address endpoint) external onlyOwner {
        require(endpoint != address(0) && filter.emitter == address(0), "invalid endpoint binding");
        filter.emitter = endpoint;
        subscribePing();
    }

    function wildcard() external pure returns (uint256) {
        return REACTIVE_IGNORE;
    }

    function subscribePing() public onlyOwner {
        Filter memory f = filter;
        require(f.emitter != address(0) && !subscribed, "subscription unavailable");
        subscribed = true;
        SYSTEM.subscribe(f.chain, f.emitter, f.t0, f.t1, f.t2, f.t3);
    }

    function unsubscribePing() external onlyOwner {
        Filter memory f = filter;
        require(subscribed, "inactive");
        subscribed = false;
        SYSTEM.unsubscribe(f.chain, f.emitter, f.t0, f.t1, f.t2, f.t3);
    }

    function react(LogRecord calldata log) external onlySystem {
        Filter memory f = filter;
        if (!subscribed || log.chainId != f.chain || log.contractAddress != f.emitter || log.topic0 != f.t0) return;
        bytes memory payload = abi.encodeCall(
            SpikeEndpointBase.onPong, (address(0), bytes32(log.topic1), log.topic2, f.chain, log.txHash, log.logIndex)
        );
        emit PingForwarded(bytes32(log.topic1), log.topic2, log.txHash, log.logIndex);
        SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0(f.chain, f.emitter, gasLimit, payload));
    }
}
