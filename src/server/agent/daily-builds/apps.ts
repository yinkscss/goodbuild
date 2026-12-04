import { bountyBoard } from "./bounty-board";
import { classPoll } from "./class-poll";
import { clubTreasury } from "./club-treasury";
import { communityVote } from "./community-vote";
import { crowdfund } from "./crowdfund";
import { escrowDeal } from "./escrow-deal";
import { eventTickets } from "./event-tickets";
import { marketplace } from "./marketplace";
import { memberBadges } from "./member-badges";
import { membershipPass } from "./membership-pass";
import { raffle } from "./raffle";
import { savingsCircle } from "./savings-circle";
import { staking } from "./staking";
import { tipJar } from "./tip-jar";
import type { DailyBuild } from "./types";

export const APP_BUILDS: DailyBuild[] = [
  tipJar, classPoll, eventTickets, savingsCircle, crowdfund, memberBadges, bountyBoard,
  raffle, marketplace, escrowDeal, clubTreasury, membershipPass, staking, communityVote,
];
