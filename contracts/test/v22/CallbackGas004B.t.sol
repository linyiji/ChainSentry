// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "../v2/V2Fixture.sol";

contract CallbackGas004BTest is V2Fixture {
    function _batch(uint256 count) internal {
        string memory cfg = vm.readFile("../config/networks.json");
        uint64 limit = uint64(vm.parseJsonUint(cfg, ".baseSepolia.primaryGuardianCallbackGasLimit"));
        vm.chainId(lasna);
        guardian = new PoolGuardianReactiveV2(base, emitter, topic, limit);
        vm.chainId(base);
        registry = new PoolRiskRegistry(IPayable(payable(address(proxy))), address(guardian));
        vault = new StrategyVaultV2(registry);
        registry.bindVault(vault);
        vault.configureDex(dex);
        cash.approve(address(vault), type(uint256).max);
        guardian.bind(address(vault), address(registry));
        for (uint256 id = 1; id <= 1 + 32 * (count - 1); id++) {
            create(2 * ORDER);
        }
        nextBlock();
        IReactive.LogRecord memory log = record(emitter, topic, hex"");
        log.chainId = lasna;
        sendLog(log);
        assertEq(sys.gasLimit(), count * 750000);
        uint256 beforeGas = gasleft();
        proxy.deliver{gas: sys.gasLimit()}(sys.target(), address(guardian), sys.payload());
        emit log_named_uint("delivery gas including proxy", beforeGas - gasleft());
        for (uint256 i; i < count; i++) {
            assertEq(health(1 + i * 32).account.executions, 1);
        }
        emit log_named_uint("tickets", count);
        emit log_named_uint("requested gas", sys.gasLimit());
    }

    function testOneTicket() public {
        _batch(1);
    }

    function testTwoTickets() public {
        _batch(2);
    }

    function testThreeTickets() public {
        _batch(3);
    }

    function testFourTickets() public {
        _batch(4);
    }
}
