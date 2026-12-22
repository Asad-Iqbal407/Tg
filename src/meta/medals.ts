import { GAME_IDS, type GameId } from '../games/types';
import type { Profile } from './profile';

/** Score medals, lowest first. Every game has all four. */
export const MEDALS = ['bronze', 'silver', 'gold', 'platinum'] as const;
export type Medal = (typeof MEDALS)[number];

export const MEDAL_NAME: Readonly<Record<Medal, string>> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
};

/** Paid once, by the run that first reaches the medal. */
export const MEDAL_REWARD: Readonly<Record<Medal, { coins: number; gems: number }>> = {
  bronze: { coins: 50, gems: 0 },
  silver: { coins: 100, gems: 0 },
  gold: { coins: 200, gems: 1 },
  platinum: { coins: 400, gems: 3 },
};

/**
 * The scores that earn bronze, silver, gold and platinum. Bronze is a decent early run, silver a good one, gold takes
 * practice and platinum is for experts.
 */
export const MEDAL_SCORES: Readonly<Record<GameId, readonly [number, number, number, number]>> = {
  runner: [1000, 4000, 12000, 30000],
  platformer: [3000, 10000, 25000, 60000],
  duck: [15000, 50000, 150000, 400000],
  hill: [5000, 12000, 25000, 50000],
  galaxy: [8000, 30000, 90000, 250000],
  snake: [200, 600, 1500, 4000],
  bombsquad: [1500, 5000, 12000, 30000],
  tetris: [3000, 12000, 40000, 100000],
  bubble: [1500, 5000, 12000, 30000],
  pong: [500, 1100, 1300, 1600],
  breakout: [2000, 8000, 20000, 50000],
  merge: [1500, 6000, 14000, 30000],
  flappy: [50, 200, 600, 1500],
  stack: [200, 800, 3000, 10000],
  memory: [1000, 4000, 10000, 25000],
  mole: [500, 1500, 3000, 5000],
  mines: [700, 2000, 5000, 12000],
  slice: [500, 1500, 3500, 8000],
  jumper: [300, 1000, 2500, 5000],
  hopper: [30, 80, 160, 300],
  sort: [500, 2000, 4500, 9000],
  four: [500, 1500, 5000, 12000],
  knife: [400, 2000, 6000, 15000],
  sudoku: [600, 1500, 5000, 12000],
  simon: [300, 1200, 3000, 6000],
  maze: [2000, 6000, 15000, 40000],
  golf: [2500, 4500, 5800, 7000],
  hoops: [150, 500, 1200, 2500],
  dino: [500, 1500, 4000, 8000],
  tiles: [75, 200, 400, 800],
  tictactoe: [300, 1500, 4000, 9000],
  lights: [500, 2000, 5000, 10000],
  pipes: [400, 1500, 4000, 8000],
  gems: [1500, 3500, 7000, 15000],
  hockey: [700, 2500, 7000, 15000],
  missile: [2000, 6000, 15000, 35000],
  blaster: [2500, 10000, 25000, 60000],
  archery: [200, 600, 1500, 4000],
};

/** How many medals a score is worth, 0 to 4. */
export function medalCount(gameId: GameId, score: number): number {
  return MEDAL_SCORES[gameId].filter((s) => score >= s).length;
}

export function medalFor(gameId: GameId, score: number): Medal | null {
  return MEDALS[medalCount(gameId, score) - 1] ?? null;
}

export interface MedalGoal {
  medal: Medal;
  score: number;
}

/** The next medal above a score, or null once platinum is won. */
export function nextMedal(gameId: GameId, score: number): MedalGoal | null {
  const n = medalCount(gameId, score);
  const medal = MEDALS[n];
  const goal = MEDAL_SCORES[gameId][n];
  return medal && goal !== undefined ? { medal, score: goal } : null;
}

/** Medals a run wins: those between the best before it and its own score. */
export function medalsWon(gameId: GameId, previousBest: number, score: number): Medal[] {
  return MEDALS.slice(
    medalCount(gameId, previousBest),
    Math.max(medalCount(gameId, previousBest), medalCount(gameId, score)),
  );
}

/** How many games hold each medal as their highest, and the total number of medals won. */
export function medalTally(p: Profile): Record<Medal | 'total', number> {
  const out = { bronze: 0, silver: 0, gold: 0, platinum: 0, total: 0 };
  for (const id of GAME_IDS) {
    const n = medalCount(id, p.games[id].best);
    out.total += n;
    const top = MEDALS[n - 1];
    if (top) out[top]++;
  }
  return out;
}
