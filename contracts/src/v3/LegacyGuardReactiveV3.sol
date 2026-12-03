// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AbstractReactive} from "omni/base/AbstractReactive.sol";
import {ISystemContract} from "omni/interfaces/ISystemContract.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {LegacyGuardModuleV3} from "./LegacyGuardModuleV3.sol";

/// Dedicated subscriptions for a single module. Authenticated callbacks re-read the price on Base.
contract LegacyGuardReactiveV3 is AbstractReactive, Ownable {
    uint256 public immutable destination;
    uint256 public immutable clockChain;
    address public immutable pair;
    address public immutable cron;
    uint256 public immutable cronTopic;
    uint64 public immutable gasLimit;
    LegacyGuardModuleV3 public module;
    bytes32 public commitment;
    bool public armed;
    uint256 public version;
    uint256 private constant SYNC = uint256(keccak256("Sync(uint112,uint112)"));
    uint256 private constant CLOSED = uint256(keccak256("Closed()"));

    constructor(uint256 base, uint256 lasna, address market, address emitter, uint256 topic, uint64 gas_)
        Ownable(msg.sender)
    {
        require(base != 0 && lasna != 0 && market != address(0) && emitter != address(0) && gas_ != 0);
        destination = base;
        clockChain = lasna;
        pair = market;
        cron = emitter;
        cronTopic = topic;
        gasLimit = gas_;
    }

    function _filter(bool add, uint256 chain, address source, uint256 sig) private {
        if (add) SYSTEM.subscribe(chain, source, sig, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        else SYSTEM.unsubscribe(chain, source, sig, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function arm(LegacyGuardModuleV3 target, bytes32 hash) external onlyOwner {
        require(address(module) == address(0) && address(target) != address(0) && hash != 0);
        module = target;
        commitment = hash;
        armed = true;
        version = 1;
        _filter(true, destination, pair, SYNC);
        _filter(true, clockChain, cron, cronTopic);
        _filter(true, destination, address(target), CLOSED);
        _confirm();
    }

    function updateBinding(uint256 nextVersion, bytes32 newCommitment) external onlyOwner {
        require(armed && nextVersion == version + 1 && newCommitment != 0);
        version = nextVersion;
        commitment = newCommitment;
        _confirm();
    }

    function retryConfirmation() external onlyOwner {
        require(armed);
        _confirm();
    }

    function _confirm() private {
        _send(abi.encodeCall(module.confirm, (address(0), commitment, pair, version)));
    }

    function _send(bytes memory payload) private {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0(destination, address(module), gasLimit, payload)
        );
    }

    function react(LogRecord calldata log) external onlySystem {
        if (!armed) return;
        if (log.chainId == destination && log.contractAddress == address(module) && log.topic0 == CLOSED) {
            armed = false;
            _filter(false, destination, pair, SYNC);
            _filter(false, clockChain, cron, cronTopic);
            _filter(false, destination, address(module), CLOSED);
            return;
        }
        if (
            !(log.chainId == destination && log.contractAddress == pair && log.topic0 == SYNC)
                && !(log.chainId == clockChain && log.contractAddress == cron && log.topic0 == cronTopic)
        ) return;
        bytes32 coordinate = keccak256(abi.encode(log.chainId, log.txHash, log.logIndex, log.topic0));
        _send(abi.encodeCall(module.onTick, (address(0), 1, version, coordinate, block.timestamp + 5 minutes)));
    }
}
