// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {RiskMath} from "../../libraries/RiskMath.sol";
import {PRESSURE_WINDOW_BLOCKS, StrategyParams, Reason, StrategyConfig, Observation} from "./StrategyTypesV2.sol";

library ExecutionControlLib {
    function validate(StrategyParams calldata p, uint256 amount, uint256 minOrder, uint32 maxAge, uint32 maxTriggers)
        public
        pure
    {
        require(
            p.rollingWindowBlocks == PRESSURE_WINDOW_BLOCKS && p.maxPoolImpactBps > 0 && p.maxPoolImpactBps <= 100 && p.effectiveFeeBps == 10
                && p.limitsVersion == 1
        );
        StrategyConfig calldata c = p.rules;
        require(
            amount >= minOrder && c.amountPerExecution >= minOrder && c.maxTotalSpend >= c.amountPerExecution
                && c.maxExecutions > 0
        );
        require(
            c.maxReserveDropBps > 0 && c.maxReserveDropBps <= 10000 && c.slippageBps <= 1000
                && c.maxConsecutiveFailures > 0 && c.maxReferenceAge > 0 && c.maxReferenceAge <= maxAge
        );
        require(
            c.maxMonitoredEvents > 0 && p.maxCronTriggers > 0 && p.maxCronTriggers <= maxTriggers
                && p.yieldPerformanceFeeBps <= 1500
        );
    }

    function quote(
        uint256 amount,
        uint112 x,
        uint112 y,
        uint112 anchor0,
        uint112 anchor1,
        uint16 impact,
        uint16 slippage,
        uint16 feeBps
    ) public pure returns (Reason, uint256) {
        if (amount > uint256(x) * impact / 10000) return (Reason.IMPACT_LIMIT, 0);
        (, uint256 net) = RiskMath.calcProtocolFee(amount, feeBps);
        uint256 minimum = RiskMath.calcAmountOutMin(RiskMath.getAmountOutFromReserves(net, anchor0, anchor1), slippage);
        if (minimum == 0 || RiskMath.getAmountOutFromReserves(net, x, y) < minimum) {
            return (Reason.SLIPPAGE_SOFT_SKIP, 0);
        }
        return (Reason.NONE, minimum);
    }

    function depth(StrategyConfig memory c, uint112 a, uint112 b, uint112 x, uint112 y) public pure returns (bool) {
        return x < c.minReserve0Floor || y < c.minReserve1Floor
            || RiskMath.calcDualSideLiquidityDropBps(a, b, x, y) >= c.maxReserveDropBps;
    }

    function risk(
        StrategyConfig memory c,
        uint112 a,
        uint112 b,
        uint112 netLimit,
        Observation memory o,
        uint256 start,
        uint256 startIndex
    ) public pure returns (Reason) {
        if (o.gap) return Reason.COVERAGE_GAP;
        if (o.reserve0 != 0 || o.reserve1 != 0 || (o.sell == 0 && o.buy == 0)) {
            if (depth(c, a, b, o.reserve0, o.reserve1)) return Reason.LOCAL_DEPTH_GUARD;
        }
        if (o.sell != 0 && o.sell >= c.maxWhaleSellAmount) return Reason.WHALE_SELL;
        if (c.pauseOnWhaleBuy && o.buy != 0 && o.buy >= c.maxWhaleBuyAmount) return Reason.WHALE_BUY;
        if (netLimit != 0 && o.sell != 0) {
            if (o.windowStart < start || (o.windowStart == start && o.windowStartIndex <= startIndex)) {
                return Reason.COVERAGE_GAP;
            }
            if (o.netSell >= netLimit) return Reason.NET_PRESSURE;
        }
        return Reason.NONE;
    }
}
