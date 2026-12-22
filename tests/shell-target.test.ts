import { describe, expect, it } from 'vitest';
import { keepInside } from '../src/core/fx';
import { GAMES } from '../src/games/registry';
import { createGame } from './helpers';
import { gapToBest, targetLine } from '../src/ui/target';

describe('the score to beat, under the title while playing', () => {
  it('asks a first run to set a best', () => {
    expect(targetLine(0, 0, false)).toEqual({ text: 'First run: set a best', beaten: false });
    // Nothing has been beaten when there was nothing to beat.
    expect(targetLine(500, 0, false).beaten).toBe(false);
  });

  it('shows the best until the run passes it', () => {
    expect(targetLine(10, 1200, false)).toEqual({ text: 'Best 1,200', beaten: false });
    expect(targetLine(1200, 1200, false).beaten).toBe(false);
    expect(targetLine(1201, 1200, false)).toEqual({ text: 'New best!', beaten: true });
  });

  it("chases the day's best in a Daily Challenge", () => {
    expect(targetLine(0, 0, true).text).toBe('Daily Challenge · first try');
    expect(targetLine(5, 90, true).text).toBe('Daily Challenge · beat 90');
    expect(targetLine(91, 90, true)).toEqual({ text: 'New best today!', beaten: true });
  });
});

describe('how a finished run compares with the best', () => {
  it('says how far short it fell', () => {
    expect(gapToBest(1000, 2500)).toBe('1,500 short of your best');
    expect(gapToBest(2500, 2500)).toBe('Matched your best');
  });

  it('says nothing for a first run, a new best or a run without points', () => {
    expect(gapToBest(400, 0)).toBeNull();
    expect(gapToBest(2501, 2500)).toBeNull();
    expect(gapToBest(0, 2500)).toBeNull();
  });
});

describe('floating labels stay on the screen', () => {
  const view = [0, 600] as const;
  it('slides a label that would be cut off back inside', () => {
    expect(keepInside(580, view, () => 60)).toBe(540);
    expect(keepInside(10, view, () => 60)).toBe(60);
    expect(keepInside(300, view, () => 60)).toBe(300);
  });

  it('centres one wider than the screen, and leaves one whose spot is off screen', () => {
    expect(keepInside(50, view, () => 400)).toBe(300);
    expect(keepInside(-40, view, () => 60)).toBe(-40);
    expect(keepInside(50, null, () => 60)).toBe(50);
  });
});

describe('the countdown after a pause', () => {
  const unhurried = GAMES.filter((g) => g.unhurried);

  it('is skipped by the turn-based games only', () => {
    expect(unhurried.map((g) => g.id).sort()).toEqual(
      ['archery', 'bubble', 'four', 'golf', 'knife', 'merge', 'mines', 'sudoku', 'tictactoe'].sort(),
    );
  });

  it.each(unhurried.map((g) => [g.id, g] as const))('%s: waiting costs the player nothing', (_id, def) => {
    const { game } = createGame(def, { seed: 11 });
    for (let i = 0; i < 60 * 300; i++) game.update(1 / 60);
    expect(game.isOver()).toBe(false);
    expect(game.getResult().score).toBe(0);
  });
});
