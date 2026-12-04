import { brickBreaker } from "./brick-breaker";
import { catchAndDodge } from "./catch-and-dodge";
import { caveFlyer } from "./cave-flyer";
import { chess } from "./chess";
import { fourInARow } from "./four-in-a-row";
import { higherOrLower } from "./higher-or-lower";
import { laneRacer } from "./lane-racer";
import { mazeEscape } from "./maze-escape";
import { memoryPairs } from "./memory-pairs";
import { platformHop } from "./platform-hop";
import { quickQuiz } from "./quick-quiz";
import { snake } from "./snake";
import { stackTower } from "./stack-tower";
import type { DailyBuild } from "./types";
import { wordScramble } from "./word-scramble";

export const GAME_BUILDS: DailyBuild[] = [
  catchAndDodge, brickBreaker, caveFlyer, fourInARow, memoryPairs, laneRacer, snake, platformHop,
  stackTower, higherOrLower, mazeEscape, wordScramble, quickQuiz, chess,
];
