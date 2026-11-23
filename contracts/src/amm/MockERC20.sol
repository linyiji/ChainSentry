// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {ERC20} from "oz/token/ERC20/ERC20.sol";

/// Freely minted demo tokens for the controlled testnet pool.
contract MockERC20 is ERC20 {
    uint8 private immutable precision;

    constructor(string memory name_, string memory symbol_, uint8 precision_) ERC20(name_, symbol_) {
        precision = precision_;
    }

    function decimals() public view override returns (uint8) {
        return precision;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
