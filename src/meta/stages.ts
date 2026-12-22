import type { GameDefinition } from '../games/types';
import type { Profile } from './profile';

/** Stats that say how many stages one run got through, so the run stood on the one after. */
const CLEARED = ['waves', 'levels', 'boards', 'puzzles', 'stages', 'holes', 'wins'];
/** Stats that name the stage a run stood on. */
const REACHED = ['stage', 'wave', 'level', 'bestRound'];

/**
 * The furthest stage of a game the player has stood on, and so the last one a run can begin at. Runs from before stages
 * were recorded count through what they did record. 1 for a game that is not made of stages.
 */
export function reachedStage(p: Profile, def: GameDefinition): number {
  if (!def.stageName) return 1;
  const best = (k: string) => Math.floor(p.bests[`${def.id}.${k}`] ?? 0);
  const n = Math.max(1, ...REACHED.map(best), ...CLEARED.map((k) => best(k) + 1));
  return Math.min(n, def.stageMax ?? Infinity);
}
