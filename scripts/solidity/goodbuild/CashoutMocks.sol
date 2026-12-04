// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// Test stand-ins for GoodBuildCashout (D201). Never deployed outside tests.

contract MockPermitToken is ERC20Permit {
    uint8 private immutable dec;

    constructor(string memory name_, uint8 dec_) ERC20(name_, name_) ERC20Permit(name_) {
        dec = dec_;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// Mento-style broker: `priceIn` units of tokenIn per 1e18 units of tokenOut (both 18 decimals in tests).
contract MockBroker {
    uint256 public priceIn; // tokenIn wei per 1e18 tokenOut wei, for G$ -> USDm
    bool public failSwapIn;

    constructor(uint256 priceIn_) {
        priceIn = priceIn_;
    }

    function setFailSwapIn(bool f) external {
        failSwapIn = f;
    }

    function setPrice(uint256 p) external {
        priceIn = p;
    }

    function swapOut(address, bytes32, address tokenIn, address tokenOut, uint256 amountOut, uint256 amountInMax) external returns (uint256 amountIn) {
        amountIn = (amountOut * priceIn) / 1e18;
        require(amountIn <= amountInMax, "amountInMax exceeded");
        IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn);
        MockPermitToken(tokenOut).mint(msg.sender, amountOut);
    }

    function swapIn(address, bytes32, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMin) external returns (uint256 amountOut) {
        require(!failSwapIn, "limit");
        amountOut = (amountIn * priceIn) / 1e18; // USDm back to G$ at the same price
        require(amountOut >= amountOutMin, "min");
        IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn);
        MockPermitToken(tokenOut).mint(msg.sender, amountOut);
    }
}

interface ICashout {
    struct Permit {
        uint256 value;
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    function cashOut(uint256, uint256, uint256, address, bytes32, Permit calldata) external returns (uint256);
}

/// Uniswap-style SwapRouter02.exactOutputSingle: USDm (18) in for USDC (6) out at `usdmPerUsdc` (USDm wei per 1 USDC unit).
contract MockRouter {
    struct ExactOutputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountOut;
        uint256 amountInMaximum;
        uint160 sqrtPriceLimitX96;
    }

    uint256 public usdmPerUsdc;
    address public reenter; // if set, try to call cashOut again during the swap

    constructor(uint256 usdmPerUsdc_) {
        usdmPerUsdc = usdmPerUsdc_;
    }

    function setRate(uint256 r) external {
        usdmPerUsdc = r;
    }

    function setReenter(address target) external {
        reenter = target;
    }

    function exactOutputSingle(ExactOutputSingleParams calldata p) external payable returns (uint256 amountIn) {
        amountIn = p.amountOut * usdmPerUsdc;
        require(amountIn <= p.amountInMaximum, "Too much requested");
        IERC20(p.tokenIn).transferFrom(msg.sender, address(this), amountIn);
        if (reenter != address(0)) {
            ICashout(reenter).cashOut(1, 1, 1, address(this), bytes32(0), ICashout.Permit(0, 0, 0, 0, 0));
        }
        MockPermitToken(p.tokenOut).mint(p.recipient, p.amountOut);
    }
}
