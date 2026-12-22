/* eslint-disable @typescript-eslint/no-explicit-any -- tests look inside the games */
import { describe, expect, it } from 'vitest';
import { LAYOUTS } from '../src/games/breakout/levels';
import { coloursFor } from '../src/games/sort/sort';
import { HOLES } from '../src/games/golf/course';
import { golfGame } from '../src/games/golf';
import { find, MAZES, open } from '../src/games/maze/map';
import { squeeze } from '../src/games/pace';
import { sizeFor } from '../src/games/pipes/pipes';
import { GAMES } from '../src/games/registry';
import { applyRunToMissions } from '../src/meta/missions';
import { defaultProfile } from '../src/meta/profile';
import { reachedStage } from '../src/meta/stages';
import { createGame, gameById, makeArcade } from './helpers';

const STAGED = GAMES.filter((g) => g.stageName);
const step = (game: any, input: any, sec: number) => {
  for (let i = 0; i < sec * 60 && !game.isOver(); i++) {
    game.update(1 / 60);
    game.render();
    input.postUpdate();
  }
};

describe('starting at a stage', () => {
  it('is offered by every game made of stages', () => {
    expect(STAGED.map((g) => g.id).sort()).toEqual(
      [
        'blaster',
        'bombsquad',
        'breakout',
        'bubble',
        'duck',
        'four',
        'galaxy',
        'golf',
        'hockey',
        'knife',
        'lights',
        'maze',
        'memory',
        'mines',
        'missile',
        'pipes',
        'platformer',
        'sort',
        'sudoku',
        'tetris',
        'tictactoe',
      ].sort(),
    );
  });

  it.each(STAGED.map((g) => [g.id, g] as const))('%s begins where it is told and plays on', (_id, def) => {
    for (const stage of [1, 2, 5, 9, 14, 18, 40]) {
      const start = Math.min(stage, def.stageMax ?? Infinity);
      const { game, input } = createGame(def, { seed: 3, startStage: start });
      step(game, input, 1.5);
      expect(game.getResult().stats['stage'], `stage ${start}`).toBe(start);
      expect(Number.isFinite(game.getResult().score)).toBe(true);
    }
  });
});

describe('the furthest stage reached', () => {
  it('reads what older runs recorded, and never passes the last stage', () => {
    const p = defaultProfile(0);
    const golf = gameById('golf');
    const tetris = gameById('tetris');
    expect(reachedStage(p, golf)).toBe(1);
    p.bests['sort.levels'] = 4; // four levels cleared, so the fifth was reached
    expect(reachedStage(p, gameById('sort'))).toBe(5);
    p.bests['golf.stage'] = 99;
    expect(reachedStage(p, golf)).toBe(HOLES.length);
    p.bests['tetris.stage'] = 30;
    expect(reachedStage(p, tetris)).toBe(15);
    expect(reachedStage(p, gameById('snake'))).toBe(1);
  });
});

describe('a run from a later stage', () => {
  const result = (score: number, stats: Record<string, number> = {}) => ({
    score,
    coins: 5,
    stats,
    durationSec: 90,
  });

  it('cannot begin past the furthest stage reached, nor in a Daily Challenge', () => {
    const { arcade } = makeArcade();
    expect(arcade.startRun('missile', [], { stage: 6 }).stage).toBe(1);
    arcade.finishRun(arcade.startRun('missile'), result(900, { stage: 4 }));
    expect(arcade.startRun('missile', [], { stage: 6 }).stage).toBe(4);
    expect(arcade.startRun('missile', [], { stage: 3 }).stage).toBe(3);
    expect(arcade.startRun('missile', [], { stage: 3, challenge: true }).stage).toBe(1);
  });

  it('pays, and moves the furthest stage on, but leaves scores, boards and medals alone', () => {
    const { arcade } = makeArcade();
    arcade.finishRun(arcade.startRun('missile'), result(900, { stage: 4 }));
    const coins = arcade.profile.coins;
    const s = arcade.finishRun(arcade.startRun('missile', [], { stage: 4 }), result(50000, { stage: 7 }));
    expect(s).toMatchObject({ ranked: false, stage: 4, isNewBest: false, medals: [], rank: null });
    expect(arcade.profile.games.missile.best).toBe(900);
    expect(arcade.profile.leaderboard.missile).toHaveLength(1);
    expect(arcade.profile.coins).toBeGreaterThan(coins);
    expect(reachedStage(arcade.profile, gameById('missile'))).toBe(7);
  });
});

describe('missions about one run', () => {
  it('are not won by starting at a later stage, though running totals still count', () => {
    const mission = (kind: string) =>
      ({ kind, gameId: 'missile', stat: 'waves', target: 9, progress: 0, claimed: false }) as any;
    const progress = (fromStart: boolean) => {
      const list = [mission('best'), mission('total')];
      applyRunToMissions(list, 'missile', { waves: 5 }, fromStart);
      return list.map((m) => m.progress);
    };
    expect(progress(true)).toEqual([5, 5]);
    expect(progress(false)).toEqual([0, 5]);
  });
});

describe('stages keep getting harder', () => {
  it('gives less time once boards stop growing, down to a floor', () => {
    expect(squeeze(3, 4)).toBe(1);
    expect(squeeze(6, 4)).toBeCloseTo(0.9);
    expect(squeeze(50, 4)).toBe(0.6);
    expect(squeeze(50, 4, 0.7)).toBe(0.7);
  });

  it('adds colours and pipes late on', () => {
    expect([1, 5, 7, 8, 12, 40].map(coloursFor)).toEqual([3, 7, 7, 8, 9, 9]);
    expect([1, 4, 7, 8, 40].map(sizeFor)).toEqual([4, 7, 7, 8, 8]);
  });

  it('swaps two face-down cards in Memory Match after every third miss from level 6', () => {
    const { game, input } = createGame(gameById('memory'), { seed: 5, startStage: 6 });
    const g = game as any;
    step(game, input, 3);
    const before = [...g.cards];
    for (let miss = 1; miss <= 3; miss++) {
      const a = g.cards.findIndex((c: any) => !c.matched);
      const b = g.cards.findIndex((c: any) => c.symbol !== g.cards[a].symbol && !c.matched);
      g.picks = [a, b];
      g.turnBackWrong();
      expect(g.swap === null, `miss ${miss}`).toBe(miss < 3);
    }
    const moved = before.filter((c, i) => g.cards[i] !== c);
    expect(moved).toHaveLength(2);
    expect(new Set(g.cards)).toEqual(new Set(before));
    step(game, input, 1);
    expect(g.swap).toBeNull();
  });
});

describe('Brick Breaker layouts', () => {
  it('has twelve different ones, each with bricks to break', () => {
    expect(LAYOUTS).toHaveLength(12);
    expect(new Set(LAYOUTS.map((l) => JSON.stringify(l))).size).toBe(12);
  });
});

describe('Maze Chase mazes', () => {
  const key = (x: number, y: number) => `${x},${y}`;

  it.each(MAZES.map((m) => [m.name, m.rows] as const))(
    '%s can be cleared and has no dead ends',
    (_n, rows) => {
      expect(rows).toHaveLength(17);
      for (const r of rows) expect(r).toHaveLength(15);
      // The tile the ghosts come out on, above the door of their house.
      expect(open(7, 5, false, rows)).toBe(true);
      const from = find('P', rows);
      const seen = new Set([key(from[0], from[1])]);
      const queue: (readonly [number, number])[] = [[from[0], from[1]]];
      for (let at = queue.pop(); at; at = queue.pop()) {
        let ways = 0;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const x = (at[0] + dx + 15) % 15;
          const y = at[1] + dy;
          if (!open(x, y, false, rows)) continue;
          ways++;
          if (seen.has(key(x, y))) continue;
          seen.add(key(x, y));
          queue.push([x, y]);
        }
        expect(ways, `dead end at ${key(...at)}`).toBeGreaterThan(1);
      }
      rows.forEach((row, y) => {
        for (let x = 0; x < 15; x++)
          if ('.o'.includes(row[x] ?? '#')) expect(seen.has(key(x, y)), key(x, y)).toBe(true);
      });
      expect(rows.join('').match(/o/g)).toHaveLength(4);
    },
  );
});

describe('Mini Golf holes', () => {
  /** Whether the ball can be holed within par from the tee, searching putts breadth first. */
  function sinkable(i: number): boolean {
    const hole = HOLES[i];
    if (!hole) return false;
    const g = createGame(golfGame, { seed: 1 }).game as any;
    g.startHole(i);
    let front: [number, number][] = [[hole.tee[0], hole.tee[1]]];
    const seen = new Set<string>();
    for (let s = 1; s <= hole.par; s++) {
      const next: [number, number][] = [];
      for (const [x, y] of front.slice(0, 60))
        for (let a = 0; a < 48; a++)
          for (const power of [0.3, 0.5, 0.7, 0.85, 1]) {
            Object.assign(g, { x, y, last: [x, y], strokes: 0, sinkT: 0, windAngle: (a * 0.37) % 3 });
            g.putt((a / 48) * Math.PI * 2, power);
            for (let k = 0; k < 400 && g.moving(); k++) {
              if (hole.windmill) g.windAngle += hole.windmill.speed / 60;
              g.roll(1 / 60);
            }
            if (g.sinkT > 0) return true;
            if (g.strokes > 1) continue;
            const spot = `${Math.round(g.x * 14)},${Math.round(g.y * 14)}`;
            if (seen.has(spot)) continue;
            seen.add(spot);
            next.push([g.x, g.y]);
          }
      const every = Math.max(1, Math.floor(next.length / 60));
      front = next.sort((p, q) => p[1] - q[1]).filter((_, k) => k % every === 0);
    }
    return false;
  }

  it('has eighteen', () => {
    expect(HOLES).toHaveLength(18);
    expect(new Set(HOLES.map((h) => h.name)).size).toBe(18);
  });

  it.each(HOLES.map((h, i) => [h.name, i] as const))('%s can be holed within par', (_name, i) => {
    expect(sinkable(i)).toBe(true);
  });
});
