// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/**
 * The GoodBuild Arcade on Celo (D274, D275): every play of a GoodBuild game, and the G$ store inside it.
 *
 * A shop is a builder's wallet and one of their games. Nobody has to set it up.
 *
 * - `play` records finished plays. The player's own wallet sends it at the end of each play. The player says how many
 *   plays the contract already has, so the same transaction sent twice is refused, never counted twice. `runs` is
 *   normally 1; it is more only when earlier plays couldn't be sent.
 * - `buy` moves G$ from the player straight to the builder's wallet. This contract never holds G$ and only ever moves
 *   the price of what the caller is buying, from the caller.
 * - The owner adds items, sets prices and takes items off sale, and can pause buying. Pausing never stops plays, and
 *   never stops people using what they bought. No upgrade and no withdraw.
 *
 * SCORES AND PLAY COUNTS ARE WHAT THE PLAYER'S BROWSER SAYS. They can be made up, so never pay anyone for them.
 * Not audited.
 */
contract GoodBuildArcade is Ownable2Step {
    using SafeERC20 for IERC20;

    enum Kind {
        None,
        Count, // each purchase adds `amount` to use up
        Forever, // bought once, kept for good in that game
        Pass // `amount` days, with one power pack for each day
    }

    struct Item {
        uint128 price; // G$, 18 decimals
        uint16 amount;
        Kind kind;
        bool onSale;
    }

    struct Permit {
        uint256 value;
        uint256 deadline; // 0 = no permit: the caller already approved
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    /// One storage slot, so a play that isn't a new best changes one number.
    struct Record {
        uint64 plays;
        uint96 best; // without anything bought
        uint96 boostedBest; // with something bought
    }

    struct Pass {
        uint64 start;
        uint32 days_;
        uint32 taken; // packs already used from it
    }

    /// The item a pass gives one of each day.
    uint16 public constant POWER_PACK = 2;
    /// The most plays one transaction can add.
    uint256 public constant MAX_RUNS = 50;
    /// The most of an item one purchase can add.
    uint256 public constant MAX_QUANTITY = 20;

    IERC20 public immutable goodDollar;
    bool public paused;

    mapping(uint16 => Item) public items;
    mapping(address => mapping(bytes32 => Record)) private records;
    mapping(address => mapping(bytes32 => mapping(uint16 => uint256))) private counts;
    mapping(address => mapping(bytes32 => Pass)) private passes;

    event Played(address indexed player, address indexed builder, bytes32 indexed game, uint256 runs, uint256 score, uint256 boostedScore, uint256 plays);
    event Used(address indexed player, address indexed builder, bytes32 indexed game, uint16 item);
    event Bought(address indexed player, address indexed builder, bytes32 indexed game, uint16 item, uint256 quantity, uint256 paid);
    event ItemAdded(uint16 indexed item, Kind kind, uint16 amount, uint128 price);
    event ItemChanged(uint16 indexed item, uint128 price, bool onSale);
    event Paused(bool paused);

    error BadInput();
    error AlreadyCounted(uint256 plays);
    error NothingLeft(uint16 item);
    error NotOnSale();
    error PriceChanged(uint256 price);
    error AlreadyYours();
    error OwnShop();
    error IsPaused();

    constructor(address admin, IERC20 goodDollar_) Ownable(admin) {
        if (address(goodDollar_) == address(0)) revert BadInput();
        goodDollar = goodDollar_;
        _add(1, Kind.Count, 1, 100e18); // Second chance
        _add(POWER_PACK, Kind.Count, 1, 150e18); // Power pack
        _add(3, Kind.Forever, 1, 300e18); // New look
        _add(4, Kind.Pass, 7, 500e18); // Week pass
    }

    // --- Playing ---

    /**
     * Records `runs` finished plays. `playsBefore` is how many this contract already has for the caller in this game.
     * `score` is the best of them without bought items and `boostedScore` the best with; 0 when there was none.
     * `used` lists the bought items used up, one entry each.
     */
    function play(address builder, bytes32 game, uint256 playsBefore, uint256 runs, uint96 score, uint96 boostedScore, uint16[] calldata used) external {
        if (builder == address(0) || runs == 0 || runs > MAX_RUNS || used.length > MAX_RUNS) revert BadInput();
        bytes32 shop = shopOf(builder, game);
        Record memory r = records[msg.sender][shop];
        if (r.plays != playsBefore) revert AlreadyCounted(r.plays);
        r.plays += uint64(runs);
        if (score > r.best) r.best = score;
        if (boostedScore > r.boostedBest) r.boostedBest = boostedScore;
        records[msg.sender][shop] = r;
        for (uint256 i = 0; i < used.length; i++) {
            _use(shop, used[i]);
            emit Used(msg.sender, builder, game, used[i]);
        }
        emit Played(msg.sender, builder, game, runs, score, boostedScore, r.plays);
    }

    function _use(bytes32 shop, uint16 item) private {
        if (items[item].kind != Kind.Count) revert BadInput();
        if (item == POWER_PACK && _passPacks(msg.sender, shop) > 0) {
            passes[msg.sender][shop].taken++;
            return;
        }
        uint256 left = counts[msg.sender][shop][item];
        if (left == 0) revert NothingLeft(item);
        counts[msg.sender][shop][item] = left - 1;
    }

    // --- Buying ---

    /**
     * Buys from a builder's game. The G$ goes from the caller to the builder. `maxPrice` is the most the caller agreed
     * to pay in all, so a price that went up is refused.
     */
    function buy(address builder, bytes32 game, uint16 item, uint256 quantity, uint256 maxPrice, Permit calldata p) external {
        if (paused) revert IsPaused();
        if (builder == address(0) || quantity == 0 || quantity > MAX_QUANTITY) revert BadInput();
        if (builder == msg.sender) revert OwnShop();
        Item memory it = items[item];
        if (!it.onSale) revert NotOnSale();
        uint256 price = uint256(it.price) * quantity;
        if (price > maxPrice) revert PriceChanged(price);

        bytes32 shop = shopOf(builder, game);
        if (it.kind == Kind.Count) {
            counts[msg.sender][shop][item] += uint256(it.amount) * quantity;
        } else if (it.kind == Kind.Forever) {
            if (quantity != 1) revert BadInput();
            if (counts[msg.sender][shop][item] != 0) revert AlreadyYours();
            counts[msg.sender][shop][item] = 1;
        } else {
            _extend(shop, uint32(uint256(it.amount) * quantity));
        }
        emit Bought(msg.sender, builder, game, item, quantity, price);

        // A permit someone else sent first still leaves the allowance in place, so a failed permit is not fatal.
        if (p.deadline != 0) {
            try IERC20Permit(address(goodDollar)).permit(msg.sender, address(this), p.value, p.deadline, p.v, p.r, p.s) {} catch {}
        }
        goodDollar.safeTransferFrom(msg.sender, builder, price);
    }

    /// Adds days to a running pass, or starts a new one and keeps the packs the old one still owed.
    function _extend(bytes32 shop, uint32 days_) private {
        Pass storage pass = passes[msg.sender][shop];
        if (block.timestamp < uint256(pass.start) + uint256(pass.days_) * 1 days) {
            pass.days_ += days_;
            return;
        }
        uint256 owed = pass.days_ - pass.taken;
        if (owed > 0) counts[msg.sender][shop][POWER_PACK] += owed;
        passes[msg.sender][shop] = Pass(uint64(block.timestamp), days_, 0);
    }

    // --- Reading ---

    function shopOf(address builder, bytes32 game) public pure returns (bytes32) {
        return keccak256(abi.encode(builder, game));
    }

    function recordOf(address player, address builder, bytes32 game) external view returns (uint256 plays, uint256 best, uint256 boostedBest) {
        Record memory r = records[player][shopOf(builder, game)];
        return (r.plays, r.best, r.boostedBest);
    }

    /// How many of an item a player can use now, with the packs their pass has given so far.
    function left(address player, address builder, bytes32 game, uint16 item) external view returns (uint256) {
        bytes32 shop = shopOf(builder, game);
        return counts[player][shop][item] + (item == POWER_PACK ? _passPacks(player, shop) : 0);
    }

    /// When a player's pass ends (unix seconds), or 0 if they never had one.
    function passEnds(address player, address builder, bytes32 game) external view returns (uint256) {
        Pass memory pass = passes[player][shopOf(builder, game)];
        return uint256(pass.start) + uint256(pass.days_) * 1 days;
    }

    /// One pack for each day begun since the pass started, less those used. They don't run out when the pass ends.
    function _passPacks(address player, bytes32 shop) private view returns (uint256) {
        Pass memory pass = passes[player][shop];
        if (pass.days_ == 0) return 0;
        uint256 begun = (block.timestamp - pass.start) / 1 days + 1;
        return (begun < pass.days_ ? begun : pass.days_) - pass.taken;
    }

    // --- Owner ---

    function addItem(uint16 item, Kind kind, uint16 amount, uint128 price) external onlyOwner {
        _add(item, kind, amount, price);
    }

    /// An item's kind and amount never change, so nobody's purchase turns into something else.
    function setItem(uint16 item, uint128 price, bool onSale) external onlyOwner {
        if (items[item].kind == Kind.None || price == 0) revert BadInput();
        items[item].price = price;
        items[item].onSale = onSale;
        emit ItemChanged(item, price, onSale);
    }

    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit Paused(p);
    }

    function _add(uint16 item, Kind kind, uint16 amount, uint128 price) private {
        if (items[item].kind != Kind.None || kind == Kind.None || amount == 0 || price == 0) revert BadInput();
        items[item] = Item(price, amount, kind, true);
        emit ItemAdded(item, kind, amount, price);
    }
}
