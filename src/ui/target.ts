import { MEDAL_NAME, type MedalGoal } from '../meta/medals';
import { fmt } from './dom';

export interface TargetLine {
  text: string;
  /** True once the run has passed the score it was chasing. */
  beaten: boolean;
}

/**
 * The line under the title while playing: the score to beat, or the news that it has been beaten. In a Daily
 * Challenge the target is the day's best try at that run, not the all-time best. `goal` is the next medal, if any.
 */
export function targetLine(
  score: number,
  best: number,
  daily: boolean,
  goal: MedalGoal | null = null,
): TargetLine {
  if (!daily && goal) {
    const next = `${MEDAL_NAME[goal.medal]} at ${fmt(goal.score)}`;
    if (best <= 0) return { text: next, beaten: false };
    if (score > best) return { text: `New best! ${next}`, beaten: true };
    return { text: `Best ${fmt(best)} · ${next}`, beaten: false };
  }
  if (best <= 0)
    return { text: daily ? 'Daily Challenge · first try' : 'First run: set a best', beaten: false };
  if (score > best) return { text: daily ? 'New best today!' : 'New best!', beaten: true };
  return { text: daily ? `Daily Challenge · beat ${fmt(best)}` : `Best ${fmt(best)}`, beaten: false };
}

/** How a finished run compares with the best before it, or null when there is nothing to say (a first or best run). */
export function gapToBest(score: number, previousBest: number): string | null {
  if (previousBest <= 0 || score <= 0 || score > previousBest) return null;
  if (score === previousBest) return 'Matched your best';
  return `${fmt(previousBest - score)} short of your best`;
}
