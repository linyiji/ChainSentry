// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

struct WatchedSource {
    uint256 originChainId;
    address sourceContract;
    uint8 sourceKind;
    uint8 guardAction;
    uint256 threshold;
    uint112 reference0;
    uint112 reference1;
    bool vesting;
    uint64 startAfterBlock;
}

struct SignalSource {
    uint256 originChainId;
    address sourceContract;
    uint8 sourceKind;
    uint8 guardAction;
}

struct Signal {
    uint256 strategyId;
    uint32 version;
    bytes32 bundle;
    SignalSource source;
    uint256 originBlock;
    uint256 originTx;
    uint256 originIndex;
    uint256 observedValue;
}

library SentinelPolicy {
    function route(WatchedSource memory s) internal pure returns (SignalSource memory) {
        return SignalSource(s.originChainId, s.sourceContract, s.sourceKind, s.guardAction);
    }

    function beforeSource(WatchedSource memory a, WatchedSource memory b) internal pure returns (bool) {
        if (a.originChainId != b.originChainId) return a.originChainId < b.originChainId;
        if (a.sourceContract != b.sourceContract) return a.sourceContract < b.sourceContract;
        return a.sourceKind < b.sourceKind;
    }

    function bundle(bytes32 core, WatchedSource[] memory sources, uint256 base) internal pure returns (bytes32) {
        uint256 count;
        for (uint256 i; i < sources.length; ++i) {
            if (sources[i].originChainId != base) ++count;
        }
        if (count == 0) return core;
        bytes32[] memory hashes = new bytes32[](count);
        uint256 next;
        for (uint256 i; i < sources.length; ++i) {
            WatchedSource memory s = sources[i];
            if (s.originChainId == base) continue;
            hashes[next++] =
                keccak256(abi.encode(s.originChainId, s.sourceContract, s.sourceKind, s.threshold, s.guardAction));
        }
        return keccak256(abi.encode(core, keccak256(abi.encode(hashes))));
    }

    function commitment(bytes32 core, WatchedSource[] memory sources) internal pure returns (bytes32) {
        if (sources.length == 0) return core;
        require(sources.length <= 4);

        for (uint256 i; i < sources.length; ++i) {
            WatchedSource memory s = sources[i];
            require(s.originChainId != 0 && s.sourceContract != address(0) && s.sourceKind <= 4);
            require(s.guardAction >= 1 && s.guardAction <= 3 && s.threshold > 0);
            require(!s.vesting || s.sourceKind == 3);
            if (s.sourceKind == 0 || s.sourceKind == 2) require(s.reference0 > 0 && s.reference1 > 0);
            else require(s.reference0 == 0 && s.reference1 == 0);
            if (s.sourceKind == 0 || s.sourceKind == 4) require(s.threshold <= 10000);
            if (i != 0) require(beforeSource(sources[i - 1], s), "source order");
        }
        return keccak256(abi.encode(core, keccak256(abi.encode(sources))));
    }
}
