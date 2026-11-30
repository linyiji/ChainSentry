// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {MockOmniSystem} from "../mocks/OmniHarness.sol";

/// Local Anvil receipt transport and payer ledger for the operator rehearsal.
contract OperatorSystem is MockOmniSystem {
    // Independent RCs can own identical physical filters on the same system contract.
    mapping(address => mapping(bytes32 => bool)) public ownerFilters;
    mapping(bytes32 => uint256) public filterOwners;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external override {
        added = keccak256(msg.data[4:]);
        if (!ownerFilters[msg.sender][added]) {
            ownerFilters[msg.sender][added] = true;
            ++filterOwners[added];
        }
        subscribed[added] = true;
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external override {
        removed = keccak256(msg.data[4:]);
        require(ownerFilters[msg.sender][removed], "unknown owner filter");
        delete ownerFilters[msg.sender][removed];
        subscribed[removed] = --filterOwners[removed] != 0;
    }

    mapping(address => uint256) public debt;
    mapping(address => uint256) public reserves;

    function depositTo(address payer) external payable {
        uint256 paid = msg.value < debt[payer] ? msg.value : debt[payer];
        debt[payer] -= paid;
        reserves[payer] += msg.value - paid;
    }
}
