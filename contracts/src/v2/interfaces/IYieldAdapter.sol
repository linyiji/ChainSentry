// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IERC4626} from "oz/interfaces/IERC4626.sol";

/// The allowlisted ERC-4626 is the share token and emits this additional Base-side signal.
/// The utilization value is non-indexed and expressed in basis points.
interface IYieldAdapter is IERC4626 {
    event UtilizationUpdated(uint16 utilizationBps);
}
