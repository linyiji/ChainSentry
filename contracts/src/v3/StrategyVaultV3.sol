// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import "./StrategyTypesV3.sol";
import "./VaultStorageV3.sol";
import "./PolicyLibV3.sol";
import "./ExecutionLibV3.sol";
import "./YieldRecoveryLibV3.sol";
import {SignatureChecker} from "oz/utils/cryptography/SignatureChecker.sol";
import {Ownable} from "oz/access/Ownable.sol";
import {ReentrancyGuard} from "oz/utils/ReentrancyGuard.sol";
import {Control, AuditMeta, Reason, Tick, Status} from "../v2/types/StrategyTypesV2.sol";

contract StrategyVaultV3 is VaultStorageV3, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    uint256 public constant MAX_PROTOCOL_FEE_BPS = 50;
    string public constant WITNESS_TYPE =
        "Strategy witness)Strategy(bytes32 policyHash)TokenPermissions(address token,uint256 amount)";
    ISignatureTransferV3 public immutable permit2;
    IBindingV3 public immutable executor;
    address public immutable feePool;
    event StrategyControl(uint256 indexed id, address indexed pair, Control control, AuditMeta meta);
    event YieldRecoveredFromDeRisk(uint256 indexed id);
    event Executed(uint256 indexed id, uint64 cycle, uint256 input, uint256 output, uint256 fee);
    modifier funder(uint256 id) {
        require(msg.sender == policies[id].funder);
        _;
    }
    modifier router() {
        require(msg.sender == address(executor));
        _;
    }

    constructor(ISignatureTransferV3 permit, IBindingV3 boundRouter, address fees, bytes32 expectedPermit2CodeHash)
        Ownable(msg.sender)
    {
        require(
            address(permit).code.length > 0 && address(permit).codehash == expectedPermit2CodeHash
                && address(boundRouter).code.length > 0 && fees.code.length > 0
        );
        permit2 = permit;
        executor = boundRouter;
        feePool = fees;
    }

    function configure(address adapter, bool yield, bool allowed) external onlyOwner {
        require(!allowed || adapter.code.length > 0);
        if (yield) allowedYield[adapter] = allowed;
        else allowedDex[adapter] = allowed;
    }

    function position(uint256 id) external view returns (PositionV3 memory) {
        return positions[id];
    }

    function policy(uint256 id) external view returns (StrategyParamsV3 memory) {
        return policies[id];
    }

    function computePolicyHashV3(StrategyParamsV3 memory p, WatchedSource[] calldata sources)
        public
        view
        returns (bytes32)
    {
        return PolicyLibV3.hash(p, address(this), address(executor), keccak256(abi.encode(sources)));
    }

    function createStrategyWithPermit2AndBind(
        StrategyParamsV3 memory p,
        WatchedSource[] calldata sources,
        ISignatureTransferV3.PermitTransferFrom calldata permit,
        bytes calldata signature,
        bytes calldata authorSignature
    ) external nonReentrant returns (uint256 id) {
        if (p.recipient == address(0)) p.recipient = p.funder;
        bytes32 hash = computePolicyHashV3(p, sources);
        if (p.author != address(0) && p.author != p.funder) {
            require(SignatureChecker.isValidSignatureNow(p.author, hash, authorSignature));
        }
        require(
            allowedDex[p.dex] && address(IDexAdapter(p.dex).pair().token0()) == p.input
                && address(IDexAdapter(p.dex).pair().token1()) == p.output
        );
        require(
            p.yieldAdapter == address(0)
                || (allowedYield[p.yieldAdapter] && IHealthyYieldV3(p.yieldAdapter).asset() == p.input)
        );
        require(permit.permitted.token == p.input && permit.permitted.amount == p.deposit);
        uint256 beforeIn = IERC20(p.input).balanceOf(address(this));
        permit2.permitWitnessTransferFrom(
            permit,
            ISignatureTransferV3.SignatureTransferDetails(address(this), p.deposit),
            p.funder,
            keccak256(abi.encode(keccak256("Strategy(bytes32 policyHash)"), hash)),
            WITNESS_TYPE,
            signature
        );
        require(IERC20(p.input).balanceOf(address(this)) - beforeIn == p.deposit);
        id = ++nextId;
        policies[id] = p;
        PositionV3 storage a = positions[id];
        a.hot = p.deposit;
        a.version = 1;
        a.status = Status.ACTIVE;
        a.policyHash = hash;
        a.nextAt = uint64(block.timestamp);
        _anchor(id);
        if (p.yieldAdapter != address(0)) {
            if (recallEpoch[p.yieldAdapter] != 0 || !YieldRecoveryLibV3.invest(policies[id], a)) {
                a.yieldStatus = YieldStatus.DE_RISKED;
            }
        }
        executor.bindSourcesFor(id, p.funder, sources);
        _control(id);
    }

    function _anchor(uint256 id) internal {
        PositionV3 storage a = positions[id];
        (a.anchor0, a.anchor1) = IDexAdapter(policies[id].dex).pair().getReserves();
        require(a.anchor0 > 0 && a.anchor1 > 0);
    }

    function _control(uint256 id) private {
        PositionV3 storage a = positions[id];
        StrategyParamsV3 storage p = policies[id];
        Control memory c = Control(a.version, ++a.seq, a.status, a.anchor0, a.anchor1, p.yieldAdapter, 1000, 1000);
        AuditMeta memory m;
        m.strategyId = id;
        m.configVersion = a.version;
        m.controlSeq = c.seq;
        emit StrategyControl(id, address(IDexAdapter(p.dex).pair()), c, m);
    }

    function topUpStrategy(uint256 id, uint128 amount) external nonReentrant funder(id) {
        require(amount > 0 && positions[id].status == Status.ACTIVE);
        IERC20 token = IERC20(policies[id].input);
        uint256 beforeIn = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        require(token.balanceOf(address(this)) - beforeIn == amount);
        positions[id].hot += amount;
    }

    function pauseStrategy(uint256 id) external funder(id) {
        require(positions[id].status == Status.ACTIVE);
        positions[id].status = Status.PAUSED_USER;
        _control(id);
    }

    function resumeStrategy(uint256 id, WatchedSource[] calldata sources, bytes calldata authorSignature)
        external
        nonReentrant
        funder(id)
    {
        PositionV3 storage a = positions[id];
        require(
            a.status == Status.PAUSED_USER || a.status == Status.PAUSED_EXECUTION_ERROR
                || (a.status == Status.PAUSED_RISK && block.timestamp >= uint256(a.pausedAt) + policies[id].cooldown)
        );
        a.version++;
        a.status = Status.ACTIVE;
        a.failures = 0;
        _anchor(id);
        bytes32 updated = computePolicyHashV3(policies[id], sources);
        address author = policies[id].author;
        if (updated != a.policyHash && author != address(0) && author != msg.sender) {
            require(SignatureChecker.isValidSignatureNow(author, updated, authorSignature));
        }
        a.policyHash = updated;
        executor.bindSourcesFor(id, msg.sender, sources);
        _control(id);
    }

    function cancelStrategy(uint256 id) external funder(id) {
        require(positions[id].status != Status.CANCELLED);
        positions[id].status = Status.CANCELLED;
        _control(id);
    }

    function _risk(uint256 id) private {
        PositionV3 storage a = positions[id];
        a.status = Status.PAUSED_RISK;
        a.pausedAt = uint64(block.timestamp);
        _control(id);
    }

    function budgetStop(uint256 id, uint32 version) external router {
        if (positions[id].version == version && positions[id].status == Status.ACTIVE) _risk(id);
    }

    function _redeem(uint256 id) internal {
        uint256 fee = YieldRecoveryLibV3.redeem(policies[id], positions[id]);
        if (fee != 0) IERC20(policies[id].input).safeTransfer(feePool, fee);
    }

    function freezeAdapter(address adapter) external router {
        require(allowedYield[adapter]);
        ++recallEpoch[adapter];
        recalledAt[adapter] = uint64(block.timestamp);
    }

    function markPositionDeRisked(uint256 id) external router {
        PositionV3 storage a = positions[id];
        a.deRiskedAt = uint64(block.timestamp);
        a.yieldStatus = YieldStatus.DE_RISKED;
    }

    function recallIdleYield(uint256 id) public nonReentrant {
        PositionV3 storage a = positions[id];
        address adapter = policies[id].yieldAdapter;
        require(
            adapter != address(0) && (a.recallEpoch < recallEpoch[adapter] || a.yieldStatus == YieldStatus.DE_RISKED)
        );
        if (a.recallEpoch < recallEpoch[adapter]) {
            a.deRiskedAt = recalledAt[adapter];
            a.recallEpoch = recallEpoch[adapter];
        }
        a.yieldStatus = YieldStatus.DE_RISKED;
        _redeem(id);
    }

    function tryRecoverFromDeRisk(uint256 id) external nonReentrant returns (bool) {
        StrategyParamsV3 storage p = policies[id];
        PositionV3 storage a = positions[id];
        require(
            a.status == Status.ACTIVE && executor.attached(id, a.version) && allowedYield[p.yieldAdapter]
                && a.yieldStatus == YieldStatus.DE_RISKED && a.recallEpoch == recallEpoch[p.yieldAdapter]
                && block.timestamp >= uint256(a.deRiskedAt) + p.cooldown && a.shares == 0
        );
        if (!YieldRecoveryLibV3.invest(p, a)) return false;
        a.yieldStatus = YieldStatus.NORMAL;
        emit YieldRecoveredFromDeRisk(id);
        return true;
    }

    function executeTick(Tick calldata t) external router nonReentrant {
        PositionV3 storage a = positions[t.id];
        StrategyParamsV3 storage p = policies[t.id];
        if (
            a.status != Status.ACTIVE || t.version != a.version || t.cycle <= a.lastCycle
                || block.timestamp > t.deadline || block.timestamp < a.nextAt || !executor.attached(t.id, t.version)
                || !allowedDex[p.dex]
        ) return;
        a.lastCycle = t.cycle;
        if (!ExecutionLibV3.depthSafe(p, a)) {
            _risk(t.id);
            return;
        }
        if (tx.gasprice > p.maxGasPrice) return;
        if (a.hot < p.slice && a.shares != 0) _redeem(t.id);
        if (a.hot < p.slice) return;
        uint256 fee = uint256(p.slice) * 10 / 10000;
        try this.atomicSwap(t.id, p.slice - fee) returns (uint256 out) {
            a.hot -= p.slice;
            a.output += out;
            a.nextAt = uint64(block.timestamp + p.interval);
            a.failures = 0;
            IERC20(p.input).safeTransfer(feePool, fee);
            emit Executed(t.id, t.cycle, p.slice, out, fee);
            if (a.hot < p.slice && a.shares == 0) {
                a.status = Status.COMPLETED_CLAIMABLE;
                _control(t.id);
            }
        } catch {
            if (++a.failures >= 3) {
                a.status = Status.PAUSED_EXECUTION_ERROR;
                _control(t.id);
            }
        }
    }

    function atomicSwap(uint256 id, uint256 net) external returns (uint256) {
        require(msg.sender == address(this));
        return ExecutionLibV3.swap(policies[id], net);
    }

    function claimOutput(uint256 id) public nonReentrant {
        StrategyParamsV3 storage p = policies[id];
        require(msg.sender == p.funder || msg.sender == p.recipient);
        PositionV3 storage a = positions[id];
        uint256 out = a.output;
        uint256 gain = a.profit;
        a.output = 0;
        a.profit = 0;
        if (out > 0) IERC20(p.output).safeTransfer(p.recipient, out);
        if (gain > 0) IERC20(p.input).safeTransfer(p.recipient, gain);
    }

    function _terminal(uint256 id) internal view {
        require(positions[id].status == Status.CANCELLED || positions[id].status == Status.COMPLETED_CLAIMABLE);
    }

    function withdrawFunds(uint256 id) external nonReentrant funder(id) {
        _terminal(id);
        PositionV3 storage a = positions[id];
        // Cash is always available for withdrawal even if an ERC-4626 stops redeeming.
        if (a.shares != 0) {
            try this.redeemForExit(id) {} catch {}
        }
        uint256 amount = a.hot;
        a.hot = 0;
        if (amount != 0) IERC20(policies[id].input).safeTransfer(msg.sender, amount);
    }

    function redeemForExit(uint256 id) external {
        require(msg.sender == address(this));
        _redeem(id);
    }

    function claimRawYieldShares(uint256 id) external nonReentrant funder(id) {
        _terminal(id);
        PositionV3 storage a = positions[id];
        StrategyParamsV3 storage p = policies[id];
        IHealthyYieldV3 y = IHealthyYieldV3(p.yieldAdapter);
        uint256 count = a.shares;
        require(count != 0);
        // Split in share units at the adapter's current conversion, rounding principal up.
        uint256 assets = y.convertToAssets(count);
        uint256 principal = assets > a.invested ? Math.mulDiv(count, a.invested, assets, Math.Rounding.Ceil) : count;
        a.shares = 0;
        a.invested = 0;
        uint256 gain = count - principal;
        uint256 fee = gain / 10;
        if (principal != 0) IERC20(address(y)).safeTransfer(p.funder, principal);
        if (gain > fee) IERC20(address(y)).safeTransfer(p.recipient, gain - fee);
        if (fee != 0) IERC20(address(y)).safeTransfer(feePool, fee);
    }
}
