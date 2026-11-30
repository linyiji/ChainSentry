// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {CrossChainSentinelReactive, ISystemContract} from "../v22/CrossChainSentinelReactive.sol";
import {WatchedSource, SentinelPolicy} from "../v22/SentinelTypes.sol";

interface IAcknowledgeV3 {
    function confirmBinding(address sender, uint256 id, uint32 version, bytes32 commitment) external;
}

contract BindingSentinelV3 is CrossChainSentinelReactive {
    constructor(uint256 base, uint64 gasLimit) CrossChainSentinelReactive(base, gasLimit) {}

    // May be repeated after a delivery failure; only a genuinely attached live version can be acknowledged.
    function acknowledgeAttached(uint256 id, bytes32 core, WatchedSource[] calldata sources) external onlyOwner {
        uint32 version = latestVersion[id];
        require(version > closedVersion[id] && attachedCommitment[id] != 0);
        require(sources.length != 0 && SentinelPolicy.commitment(core, sources) == attachedCommitment[id]);
        for (uint256 i; i < sources.length; ++i) {
            WatchedSource calldata s = sources[i];
            require(this.ownedRefs(id, s.originChainId, s.sourceContract, topic(s)) != 0);
        }
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0(
                destination,
                router,
                callbackGas,
                abi.encodeCall(IAcknowledgeV3.confirmBinding, (address(0), id, version, attachedCommitment[id]))
            )
        );
    }
}
