import { parseAbi, stringToHex, type Hex } from "viem";

/** GoodBuildArcade (D275): every play of a GoodBuild game, and the G$ store in it. Source: contracts/GoodBuildArcade.sol. */
export const ARCADE_ABI = parseAbi([
  "struct Permit { uint256 value; uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "function play(address builder, bytes32 game, uint256 playsBefore, uint256 runs, uint96 score, uint96 boostedScore, uint16[] used)",
  "function buy(address builder, bytes32 game, uint16 item, uint256 quantity, uint256 maxPrice, Permit p)",
  "function items(uint16 item) view returns (uint128 price, uint16 amount, uint8 kind, bool onSale)",
  "function recordOf(address player, address builder, bytes32 game) view returns (uint256 plays, uint256 best, uint256 boostedBest)",
  "function left(address player, address builder, bytes32 game, uint16 item) view returns (uint256)",
  "function passEnds(address player, address builder, bytes32 game) view returns (uint256)",
  "function paused() view returns (bool)",
  "function setPaused(bool p)",
  "function addItem(uint16 item, uint8 kind, uint16 amount, uint128 price)",
  "function setItem(uint16 item, uint128 price, bool onSale)",
  "event Played(address indexed player, address indexed builder, bytes32 indexed game, uint256 runs, uint256 score, uint256 boostedScore, uint256 plays)",
  "event Used(address indexed player, address indexed builder, bytes32 indexed game, uint16 item)",
  "event Bought(address indexed player, address indexed builder, bytes32 indexed game, uint16 item, uint256 quantity, uint256 paid)",
  "error BadInput()",
  "error AlreadyCounted(uint256 plays)",
  "error NothingLeft(uint16 item)",
  "error NotOnSale()",
  "error PriceChanged(uint256 price)",
  "error AlreadyYours()",
  "error OwnShop()",
  "error IsPaused()",
]);

export const ITEM = { secondChance: 1, powerPack: 2, newLook: 3, weekPass: 4 } as const;

/** A game's GAME_ID as the contract keeps it. */
export const gameKey = (gameId: string): Hex => stringToHex(gameId, { size: 32 });
