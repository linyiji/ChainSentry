// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {SafeERC20, IERC20} from "oz/token/ERC20/utils/SafeERC20.sol";

interface ILocalBankV3 {
    function reserves(address payer) external view returns (uint256);
    function debt(address payer) external view returns (uint256);
    function depositTo(address payer) external payable;
}

contract SharedFeePoolV3 is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    ILocalBankV3 public immutable provider;
    mapping(address => uint256) public targets;
    event Refuelled(address indexed payer, uint256 chainId, uint256 value, uint256 reserve, uint256 debt);

    constructor(ILocalBankV3 bank) Ownable(msg.sender) {
        require(address(bank).code.length > 0);
        provider = bank;
    }
    receive() external payable {}

    function configure(address payer, uint256 target) external onlyOwner {
        require(payer != address(0));
        targets[payer] = target;
    }

    function topUpPayer(address payer) public nonReentrant {
        uint256 target = targets[payer];
        require(target > 0);
        uint256 reserve = provider.reserves(payer);
        uint256 amount = provider.debt(payer) + (reserve < target ? target - reserve : 0);
        if (amount == 0) return;
        provider.depositTo{value: amount}(payer);
        uint256 afterReserve = provider.reserves(payer);
        uint256 afterDebt = provider.debt(payer);
        require(afterDebt == 0 && afterReserve >= target);
        emit Refuelled(payer, block.chainid, amount, afterReserve, afterDebt);
    }

    function refillAllPayers(address[] calldata payers) external {
        for (uint256 i; i < payers.length; ++i) {
            topUpPayer(payers[i]);
        }
    }

    // Fee tokens and network-native credit are separate. Conversion is an explicit treasury operation.
    function collectTokenFees(IERC20 token, address treasury, uint256 amount) external onlyOwner {
        require(treasury != address(0));
        token.safeTransfer(treasury, amount);
    }
}
