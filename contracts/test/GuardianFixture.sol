// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {DcaFixture, Vm, Status, StrategyVault, IReactive} from "./DcaFixture.sol";

/// Simulated transport; the first Cron record uses a captured Lasna log.
abstract contract GuardianFixture is DcaFixture {
    function lastControl() internal returns (IReactive.LogRecord memory r) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = logs.length; i > 0; i--) {
            Vm.Log memory entry = logs[i - 1];
            if (entry.emitter != address(vault) || entry.topics[0] != StrategyVault.StrategyControl.selector) continue;
            r.chainId = baseChain;
            r.contractAddress = entry.emitter;
            r.topic0 = uint256(entry.topics[0]);
            r.topic1 = uint256(entry.topics[1]);
            r.topic2 = uint256(entry.topics[2]);
            r.blockNumber = vm.getBlockNumber();
            r.logIndex = i - 1;
            r.data = entry.data;
            return r;
        }
        revert("missing control");
    }

    function cron(uint256 sequence) internal {
        string memory sample = vm.readFile("test/fixtures/lasna-cron100.json");
        IReactive.LogRecord memory r;
        r.chainId = lasna;
        r.contractAddress = vm.parseJsonAddress(sample, ".address");
        r.topic0 = uint256(vm.parseJsonBytes32(sample, ".topics[0]"));
        r.topic1 = uint256(vm.parseJsonBytes32(sample, ".topics[1]")) + 100 * sequence;
        r.blockNumber = r.topic1;
        r.data = vm.parseJsonBytes(sample, ".data");
        r.txHash = uint256(vm.parseJsonBytes32(sample, ".transactionHash")) + sequence;
        r.logIndex = vm.parseUint(vm.parseJsonString(sample, ".logIndex"));
        sys.deliver(guardian, r);
    }

    function start() internal returns (bytes32 id) {
        vm.recordLogs();
        id = vault.createAndActivateStrategy(c);
        sys.deliver(guardian, lastControl());
    }

    function deliver() internal {
        assertEq(sys.destination(), baseChain);
        assertEq(sys.target(), address(vault));
        assertEq(sys.sender(), address(guardian));
        proxy.deliver(sys.target(), sys.sender(), sys.payload());
    }

    function pairLog(bytes32 topic, bytes memory data, uint256 blockNo, uint256 index)
        internal
        view
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = baseChain;
        r.contractAddress = address(pair);
        r.topic0 = uint256(topic);
        r.blockNumber = blockNo;
        r.logIndex = index;
        r.txHash = uint256(keccak256(abi.encode(blockNo, index)));
        r.data = data;
    }

    function assertFilters(bool live) internal view {
        (uint256 chain, address target, uint256 t0, uint256 t1, uint256 t2, uint256 t3) = guardian.controlSubSpec();
        assertTrue(sys.subscribed(keccak256(abi.encode(chain, target, t0, t1, t2, t3))));
        (chain, target, t0, t1, t2, t3) = guardian.cronSubSpec();
        assertEq(sys.subscribed(keccak256(abi.encode(chain, target, t0, t1, t2, t3))), live);
        (chain, target, t0, t1, t2, t3) = guardian.pairSyncSubSpec();
        assertEq(sys.subscribed(keccak256(abi.encode(chain, target, t0, t1, t2, t3))), live);
        (chain, target, t0, t1, t2, t3) = guardian.pairSwapSubSpec();
        assertEq(sys.subscribed(keccak256(abi.encode(chain, target, t0, t1, t2, t3))), live);
    }
}
