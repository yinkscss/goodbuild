import { CONNECT } from "./connect";
import type { DailyBuild } from "../types";
import { GROW } from "./grow";
import { MOVE } from "./move";
import { OWN } from "./own";
import { PLAY } from "./play";
import { LAUNCH, SHOW } from "./show";
import { SHIP } from "./ship";

/** The 50 quest apps (D265), catalog numbers 29 to 78. */
export const STUDIO_BUILDS: DailyBuild[] = [...SHIP, ...OWN, ...PLAY, ...MOVE, ...CONNECT, ...GROW, ...SHOW, ...LAUNCH];
