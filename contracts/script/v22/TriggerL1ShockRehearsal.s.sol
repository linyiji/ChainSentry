// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {SpikeScript} from "../spike/SpikeScript.sol";
import {Ownable} from "oz/access/Ownable.sol";

/// Controlled event fixtures, with no public DEX liquidity or transferable underlying.
contract RehearsalPool is Ownable {
    uint112 public reserve0;
    uint112 public reserve1;
    event Sync(uint112 reserve0, uint112 reserve1);

    constructor() Ownable(msg.sender) {
        reserve0 = 1000000;
        reserve1 = 1 ether;
    }

    function getReserves() external view returns (uint112, uint112) {
        return (reserve0, reserve1);
    }

    /// Both reserve states are emitted by the controlled fixture in a single origin transaction.
    function transientDrain() external onlyOwner {
        (uint112 x, uint112 y) = (reserve0, reserve1);
        _drain();
        (reserve0, reserve1) = (x, y);
        emit Sync(x, y);
    }

    function drain() external onlyOwner { _drain(); }

    function _drain() private {
        reserve0 = reserve0 * 78 / 100;
        reserve1 = reserve1 * 78 / 100;
        emit Sync(reserve0, reserve1);
    }
}

contract RehearsalVesting is Ownable {
    event VestingReleased(address indexed beneficiary, uint256 amount);
    constructor() Ownable(msg.sender) {}

    function release(uint256 amount) external onlyOwner {
        emit VestingReleased(msg.sender, amount);
    }
}

contract TriggerL1ShockRehearsal is SpikeScript {
    modifier origin() {
        require(block.chainid == vm.parseJsonUint(config, ".ethereumSepolia.chainId") || block.chainid == vm.parseJsonUint(config, ".unichainSepolia.chainId"));
        _;
    }

    function fixtures() public origin returns (RehearsalPool pool, RehearsalVesting vesting) {
        return _fixtures();
    }

    function baseRecoveryFixtures() public returns (RehearsalPool pool, RehearsalVesting vesting) {
        require(block.chainid == baseChain());
        return _fixtures();
    }

    function _fixtures() private returns (RehearsalPool pool, RehearsalVesting vesting) {
        vm.startBroadcast();
        pool = new RehearsalPool();
        vesting = new RehearsalVesting();
        vm.stopBroadcast();
    }

    function drain(RehearsalPool pool) public origin {
        require(address(pool).codehash == keccak256(type(RehearsalPool).runtimeCode));
        vm.broadcast();
        pool.drain();
    }

    function release(RehearsalVesting vesting, uint256 amount) public origin {
        require(address(vesting).codehash == keccak256(type(RehearsalVesting).runtimeCode));
        vm.broadcast();
        vesting.release(amount);
    }
}
