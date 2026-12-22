import { describe, expect, it } from 'vitest';
import { entryDistance } from '../src/games/blaster/blaster';
import { nightAt } from '../src/games/dino/dino';
import { boundsOf, HOLES } from '../src/games/golf/course';
import { getGame } from '../src/games/registry';
import { createGame } from './helpers';

const def = (id: string) => {
  const d = getGame(id);
  if (!d) throw new Error(`no game ${id}`);
  return d;
};

describe('Dino Run: night', () => {
  it('falls for the last 200 m of every 700, fading in and out', () => {
    expect(nightAt(0)).toBe(0);
    expect(nightAt(500)).toBe(0);
    expect(nightAt(520)).toBeCloseTo(0.5);
    expect(nightAt(600)).toBe(1);
    expect(nightAt(680)).toBeCloseTo(0.5);
    expect(nightAt(700)).toBe(0);
    expect(nightAt(1300)).toBe(1);
  });

  it('never jumps from one step to the next', () => {
    for (let m = 0; m < 2200; m += 0.5) expect(Math.abs(nightAt(m + 0.5) - nightAt(m))).toBeLessThan(0.02);
  });
});

describe('Asteroid Blaster: rocks arrive without a wait', () => {
  it('starts each rock just out of sight, whichever way it comes', () => {
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const d = entryDistance(a, 300, 400, 480, 46);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      const hidden = Math.abs(x) >= 346 - 1e-6 || y <= -446 + 1e-6 || y >= 526 - 1e-6;
      expect(hidden).toBe(true);
      // And no further out than it needs to be.
      const inner = d - 1;
      const xi = Math.cos(a) * inner;
      const yi = Math.sin(a) * inner;
      expect(Math.abs(xi) < 346 && yi > -446 && yi < 526).toBe(true);
    }
  });

  it.each([1, 2, 3, 4, 5, 6])('shows the first rock within two seconds (seed %i)', (seed) => {
    const { game } = createGame(def('blaster'), { seed });
    const g = game as unknown as { rocks: { x: number; y: number }[]; W: number; H: number };
    const r = 46 * (g.W / 600);
    let seen = -1;
    for (let i = 0; i < 60 * 6 && seen < 0; i++) {
      game.update(1 / 60);
      if (g.rocks.some((k) => k.x > -r && k.x < g.W + r && k.y > -r && k.y < g.H + r)) seen = i / 60;
    }
    expect(seen).toBeGreaterThanOrEqual(0);
    expect(seen).toBeLessThan(2);
  });
});

describe('Mini Golf: every hole fills the screen', () => {
  it.each(HOLES.map((h, i) => [h.name, i] as const))(
    '%s fits below the HUD with nothing cut off',
    (_n, i) => {
      for (const [width, height] of [
        [480, 1000],
        [600, 880],
        [720, 800],
      ] as const) {
        const { game } = createGame(def('golf'), { width, height });
        const g = game as unknown as {
          startHole(i: number): void;
          view(): { ox: number; oy: number; s: number };
        };
        g.startHole(i);
        const v = g.view();
        const b = boundsOf(HOLES[i] as (typeof HOLES)[number]);
        expect(v.ox + b.x0 * v.s).toBeGreaterThanOrEqual(0);
        expect(v.ox + b.x1 * v.s).toBeLessThanOrEqual(width);
        expect(v.oy + b.y0 * v.s).toBeGreaterThan(60);
        expect(v.oy + b.y1 * v.s).toBeLessThan(height - 40);
        // It uses most of the room one way or the other.
        const use = Math.max(((b.x1 - b.x0) * v.s) / width, ((b.y1 - b.y0) * v.s) / (height - 140));
        expect(use).toBeGreaterThan(0.85);
      }
    },
  );
});
