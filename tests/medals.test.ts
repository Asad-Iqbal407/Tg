import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/games/registry';
import { GAME_IDS } from '../src/games/types';
import {
  MEDAL_REWARD,
  MEDAL_SCORES,
  medalCount,
  medalFor,
  medalsWon,
  medalTally,
  nextMedal,
} from '../src/meta/medals';
import { targetLine } from '../src/ui/target';
import { makeArcade } from './helpers';

const result = (score: number) => ({ score, coins: 0, stats: {}, durationSec: 60 });

describe('medals', () => {
  it('sets four rising scores for every game', () => {
    expect(Object.keys(MEDAL_SCORES).sort()).toEqual([...GAME_IDS].sort());
    for (const g of GAMES) {
      const goals = MEDAL_SCORES[g.id];
      expect(
        [...goals].sort((a, b) => a - b),
        g.id,
      ).toEqual([...goals]);
      expect(new Set(goals).size, g.id).toBe(4);
      expect(goals[0], g.id).toBeGreaterThan(0);
    }
  });

  it('knows the medal a score is worth and the next one up', () => {
    const [bronze, silver, , platinum] = MEDAL_SCORES.snake;
    expect(medalFor('snake', bronze - 1)).toBeNull();
    expect(medalFor('snake', bronze)).toBe('bronze');
    expect(medalFor('snake', platinum * 9)).toBe('platinum');
    expect(nextMedal('snake', bronze)).toEqual({ medal: 'silver', score: silver });
    expect(nextMedal('snake', platinum)).toBeNull();
    expect(medalCount('snake', 0)).toBe(0);
    expect(medalsWon('snake', bronze, platinum)).toEqual(['silver', 'gold', 'platinum']);
    expect(medalsWon('snake', platinum, bronze)).toEqual([]);
  });

  it('pays each medal once', () => {
    const { arcade } = makeArcade();
    const [bronze, silver, gold] = MEDAL_SCORES.mole;
    const first = arcade.finishRun(arcade.startRun('mole'), result(silver));
    expect(first.medals).toEqual(['bronze', 'silver']);
    const again = arcade.finishRun(arcade.startRun('mole'), result(silver + 1));
    expect(again.medals).toEqual([]);
    expect(arcade.finishRun(arcade.startRun('mole'), result(bronze)).medals).toEqual([]);
    const gems = arcade.profile.gems;
    const coins = arcade.profile.coins;
    const third = arcade.finishRun(arcade.startRun('mole'), result(gold));
    expect(third.medals).toEqual(['gold']);
    expect(arcade.profile.gems).toBeGreaterThanOrEqual(gems + MEDAL_REWARD.gold.gems);
    expect(arcade.profile.coins).toBeGreaterThanOrEqual(
      coins + third.rewards.coins + MEDAL_REWARD.gold.coins,
    );
    expect(arcade.profile.totals['all.medals']).toBe(3);
    expect(arcade.profile.totals['all.goldMedals']).toBe(1);
    expect(medalTally(arcade.profile)).toEqual({ bronze: 0, silver: 0, gold: 1, platinum: 0, total: 3 });
  });

  it('names the next medal under the title while playing, but not in a Daily Challenge', () => {
    const goal = { medal: 'silver', score: 5000 } as const;
    expect(targetLine(0, 0, false, goal)).toEqual({ text: 'Silver at 5,000', beaten: false });
    expect(targetLine(10, 1200, false, goal).text).toBe('Best 1,200 · Silver at 5,000');
    expect(targetLine(1300, 1200, false, goal)).toEqual({ text: 'New best! Silver at 5,000', beaten: true });
    expect(targetLine(5, 90, true, goal).text).toBe('Daily Challenge · beat 90');
  });
});
