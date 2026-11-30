// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {IERC4626} from "oz/interfaces/IERC4626.sol";
import {WatchedSource} from "../v22/SentinelTypes.sol";
import {Status} from "../v2/types/StrategyTypesV2.sol";

struct StrategyParamsV3 {
    address author;
    address funder;
    address recipient;
    address input;
    address output;
    address dex;
    address yieldAdapter;
    uint128 deposit;
    uint128 slice;
    uint128 minOut;
    uint96 maxGasPrice;
    uint32 interval;
    uint32 cooldown;
    uint32 maxHealthAge;
    uint16 maxDropBps;
    uint16 hotSlices;
    uint16 safeUtilizationBps;
}
enum YieldStatus {
    NORMAL,
    DE_RISKED
}

struct PositionV3 {
    Status status;
    YieldStatus yieldStatus;
    uint32 version;
    uint64 seq;
    uint64 nextAt;
    uint64 pausedAt;
    uint64 deRiskedAt;
    uint64 lastCycle;
    uint64 recallEpoch;
    uint8 failures;
    uint112 anchor0;
    uint112 anchor1;
    uint256 hot;
    uint256 shares;
    uint256 invested;
    uint256 sharePrice;
    uint256 output;
    uint256 profit;
    bytes32 policyHash;
}

interface IHealthyYieldV3 is IERC4626 {
    function health() external view returns (uint16 utilizationBps, uint64 observedAt);
}

interface ISignatureTransferV3 {
    struct TokenPermissions {
        address token;
        uint256 amount;
    }

    struct PermitTransferFrom {
        TokenPermissions permitted;
        uint256 nonce;
        uint256 deadline;
    }

    struct SignatureTransferDetails {
        address to;
        uint256 requestedAmount;
    }
    function permitWitnessTransferFrom(
        PermitTransferFrom calldata permit,
        SignatureTransferDetails calldata transferDetails,
        address owner,
        bytes32 witness,
        string calldata witnessTypeString,
        bytes calldata signature
    ) external;
}

interface IBindingV3 {
    function bindSourcesFor(uint256 id, address funder, WatchedSource[] calldata sources) external;
    function attached(uint256 id, uint32 version) external view returns (bool);
}
