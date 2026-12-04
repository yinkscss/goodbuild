// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// GoodDollar's Mento broker (mento-core Broker, the same interface Mento uses).
interface IMentoBroker {
    function swapIn(address exchangeProvider, bytes32 exchangeId, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMin) external returns (uint256 amountOut);
    function swapOut(address exchangeProvider, bytes32 exchangeId, address tokenIn, address tokenOut, uint256 amountOut, uint256 amountInMax) external returns (uint256 amountIn);
}

/// Uniswap v3 SwapRouter02 on Celo (IV3SwapRouter: no deadline in the struct).
interface ISwapRouter02 {
    struct ExactOutputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountOut;
        uint256 amountInMaximum;
        uint160 sqrtPriceLimitX96;
    }

    function exactOutputSingle(ExactOutputSingleParams calldata params) external payable returns (uint256 amountIn);
}

/**
 * GoodBuildCashout (D199): one transaction turns the caller's G$ into exactly `usdcOut` USDC at `payTo`, Paycrest's order
 * address, so naira reaches their bank with one tap.
 *
 *   G$ --(GoodDollar's Mento broker, exact out)--> usdmMax USDm --(Uniswap v3, exact out)--> usdcOut USDC to payTo
 *
 * Unused G$ goes back to the caller, and so does any USDm the second hop didn't need (swapped back to G$ when it can be,
 * sent as USDm when it can't). It pulls G$ only from msg.sender, holds nothing between calls and has no power over
 * anyone's funds. The admin can only pause new cash outs and hand the role on.
 */
contract GoodBuildCashout is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Permit {
        uint256 value;
        uint256 deadline; // 0 = no permit: the caller already approved
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    IERC20 public immutable gd;
    IERC20 public immutable usdm;
    IERC20 public immutable usdc;
    IMentoBroker public immutable broker;
    address public immutable exchangeProvider;
    bytes32 public immutable exchangeId;
    ISwapRouter02 public immutable router;
    uint24 public immutable poolFee;

    address public admin;
    bool public paused;

    event CashedOut(address indexed account, bytes32 indexed orderRef, uint256 gdIn, uint256 usdcOut, address payTo);
    event Paused(bool paused);
    event AdminChanged(address admin);

    error IsPaused();
    error NotAdmin();
    error BadInput();

    constructor(
        address admin_,
        IERC20 gd_,
        IERC20 usdm_,
        IERC20 usdc_,
        IMentoBroker broker_,
        address exchangeProvider_,
        bytes32 exchangeId_,
        ISwapRouter02 router_,
        uint24 poolFee_
    ) {
        if (admin_ == address(0)) revert BadInput();
        admin = admin_;
        gd = gd_;
        usdm = usdm_;
        usdc = usdc_;
        broker = broker_;
        exchangeProvider = exchangeProvider_;
        exchangeId = exchangeId_;
        router = router_;
        poolFee = poolFee_;
    }

    /**
     * Cash out. `maxGdIn` is the most G$ the caller will spend, `usdmMax` the USDm bought on the way (the server's quote
     * plus a buffer), `usdcOut` exactly what Paycrest asked for. Reverts, and spends nothing, if either hop costs more.
     */
    function cashOut(uint256 maxGdIn, uint256 usdmMax, uint256 usdcOut, address payTo, bytes32 orderRef, Permit calldata p)
        external
        nonReentrant
        returns (uint256 gdSpent)
    {
        if (paused) revert IsPaused();
        if (payTo == address(0) || usdcOut == 0 || usdmMax == 0 || maxGdIn == 0) revert BadInput();

        // A permit someone front-ran still leaves the allowance in place, so a failed permit is not fatal.
        if (p.deadline != 0) {
            try IERC20Permit(address(gd)).permit(msg.sender, address(this), p.value, p.deadline, p.v, p.r, p.s) {} catch {}
        }
        gd.safeTransferFrom(msg.sender, address(this), maxGdIn);

        // Hop 1: exactly usdmMax USDm for at most maxGdIn G$.
        gd.forceApprove(address(broker), maxGdIn);
        uint256 gdIn = broker.swapOut(exchangeProvider, exchangeId, address(gd), address(usdm), usdmMax, maxGdIn);
        gd.forceApprove(address(broker), 0);

        // Hop 2: exactly usdcOut USDC, straight to Paycrest's address.
        usdm.forceApprove(address(router), usdmMax);
        uint256 usdmIn = router.exactOutputSingle(
            ISwapRouter02.ExactOutputSingleParams({tokenIn: address(usdm), tokenOut: address(usdc), fee: poolFee, recipient: payTo, amountOut: usdcOut, amountInMaximum: usdmMax, sqrtPriceLimitX96: 0})
        );
        usdm.forceApprove(address(router), 0);

        // Give back what wasn't needed.
        uint256 gdBack = maxGdIn - gdIn;
        uint256 leftUsdm = usdmMax - usdmIn;
        if (leftUsdm > 0) {
            usdm.forceApprove(address(broker), leftUsdm);
            try broker.swapIn(exchangeProvider, exchangeId, address(usdm), address(gd), leftUsdm, 0) returns (uint256 out) {
                gdBack += out;
            } catch {
                usdm.safeTransfer(msg.sender, leftUsdm);
            }
            usdm.forceApprove(address(broker), 0);
        }
        if (gdBack > 0) gd.safeTransfer(msg.sender, gdBack);

        gdSpent = maxGdIn - gdBack;
        emit CashedOut(msg.sender, orderRef, gdSpent, usdcOut, payTo);
    }

    function setPaused(bool p) external {
        if (msg.sender != admin) revert NotAdmin();
        paused = p;
        emit Paused(p);
    }

    function setAdmin(address next) external {
        if (msg.sender != admin) revert NotAdmin();
        if (next == address(0)) revert BadInput();
        admin = next;
        emit AdminChanged(next);
    }
}
