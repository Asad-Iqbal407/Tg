/**
 * Share of a stage's usual time that is given once a game's boards have stopped growing: all of it up to stage `from`,
 * then 5% less every stage, down to `floor`. It keeps late stages getting harder instead of repeating.
 */
export function squeeze(stage: number, from: number, floor = 0.6): number {
  return Math.max(floor, 1 - 0.05 * Math.max(0, stage - from));
}
