/* eslint-disable @typescript-eslint/no-explicit-any -- tests look inside the games */
import { describe, expect, it } from 'vitest';
import type { Input } from '../src/core/input';
import { TwoHands } from '../src/games/drag';
import { GAMES } from '../src/games/registry';
import { createGame, gameById } from './helpers';

const finger = (id: number, x: number, y: number) => ({ id, x, y });
const run = (game: any, input: Input, sec: number) => {
  for (let i = 0; i < sec * 60 && !game.isOver(); i++) {
    game.update(1 / 60);
    game.render();
    input.postUpdate();
  }
};
/** Puts these fingers on the screen, and these keys down, until changed. */
function hold(input: Input, fingers: { id: number; x: number; y: number }[], keys: string[] = []): void {
  const i = input as any;
  i.fingers = () => fingers;
  i.keyAxis = (a: string, b: string) => (keys.includes(b) ? 1 : 0) - (keys.includes(a) ? 1 : 0);
}

describe('two players on one screen', () => {
  it('is offered by four games, with help for touch and keys', () => {
    const games = GAMES.filter((g) => g.versus);
    expect(games.map((g) => g.id).sort()).toEqual(['four', 'hockey', 'pong', 'tictactoe']);
    for (const g of games) expect(g.versus?.touch && g.versus.keys).toBeTruthy();
  });

  it('keeps each finger with the player on whose side it landed', () => {
    const hands = new TwoHands();
    const side = (f: { x: number }) => (f.x < 100 ? 0 : 1) as 0 | 1;
    expect(hands.update([finger(1, 20, 0), finger(2, 180, 0)], side).map((f) => f?.id)).toEqual([1, 2]);
    // The left player's finger strays over the middle; a third finger is ignored.
    const strayed = hands.update([finger(2, 180, 0), finger(1, 150, 0), finger(3, 10, 0)], side);
    expect(strayed.map((f) => f?.id)).toEqual([1, 2]);
    expect(hands.update([finger(2, 180, 0)], side)[0]).toBeNull();
    // Lifted and put down again, a finger can change sides.
    expect(hands.update([finger(1, 150, 0)], side)[1]?.id).toBe(1);
  });

  it('ordinary runs have no match result', () => {
    for (const id of ['pong', 'hockey', 'four', 'tictactoe'])
      expect(createGame(gameById(id)).game.outcome?.() ?? null).toBeNull();
  });
});

describe('Ping Pong for two', () => {
  it('lets each side move its own paddle, by finger or key', () => {
    const { game, input } = createGame(gameById('pong'), { round: 0 });
    const g = game as any;
    run(game, input, 0.2);
    const [p, r] = [g.playerY, g.rival.y];
    hold(input, [], ['KeyW', 'ArrowDown']);
    run(game, input, 0.3);
    expect(g.playerY).toBeLessThan(p - 10);
    expect(g.rival.y).toBeGreaterThan(r + 10);
    hold(input, []);
    run(game, input, 0.1);
    const [p2, r2] = [g.playerY, g.rival.y];
    hold(input, [finger(4, 50, 200), finger(5, g.W - 50, 300)]);
    run(game, input, 0.05);
    hold(input, [finger(4, 50, 240), finger(5, g.W - 50, 260)]);
    run(game, input, 0.05);
    expect(g.playerY).toBeGreaterThan(p2 + 10);
    expect(g.rival.y).toBeLessThan(r2 - 10);
  });

  it('ends with the winner and no points, and the serve alternates between matches', () => {
    const { game, input } = createGame(gameById('pong'), { round: 0 });
    const other = createGame(gameById('pong'), { round: 1 }).game as any;
    expect((game as any).server).not.toBe(other.server);
    hold(input, []);
    (game as any).finish('rival');
    run(game, input, 4);
    expect(game.isOver()).toBe(true);
    expect(game.outcome?.()?.winner).toBe(2);
    expect(game.getResult().score).toBe(0);
  });
});

describe('Air Hockey for two', () => {
  it('moves both mallets, each kept on its own half', () => {
    const { game, input } = createGame(gameById('hockey'), { round: 0 });
    const g = game as any;
    const r = g.rink();
    const mid = (r.top + r.bottom) / 2;
    hold(input, [finger(1, r.left + 90, r.bottom - 90), finger(2, r.right - 90, r.top + 90)]);
    run(game, input, 1);
    expect(g.me.x).toBeCloseTo(r.left + 90, 0);
    expect(g.cpu.x).toBeCloseTo(r.right - 90, 0);
    // Each reaches for the other end and stops at the line.
    hold(input, [finger(1, r.left + 90, r.top), finger(2, r.right - 90, r.bottom)]);
    run(game, input, 1);
    expect(g.me.y).toBeGreaterThan(mid);
    expect(g.cpu.y).toBeLessThan(mid);
  });

  it('ends after one match', () => {
    const { game, input } = createGame(gameById('hockey'), { round: 1 });
    const g = game as any;
    hold(input, []);
    g.myGoals = 3;
    g.cpuGoals = 7;
    g.result = 'loss';
    g.resultT = 0.1;
    run(game, input, 3);
    expect(game.outcome?.()).toEqual({ winner: 2, detail: '3 – 7' });
    expect(game.isOver()).toBe(true);
  });
});

describe('Connect Four and Tic-Tac-Toe for two', () => {
  it('takes turns until four in a row', () => {
    const { game, input } = createGame(gameById('four'), { round: 0 });
    const g = game as any;
    for (const col of [0, 1, 0, 1, 0, 1, 0]) {
      expect(g.phase).toBe('player');
      g.drop(col, g.turn);
      run(game, input, 1.2);
    }
    run(game, input, 4);
    expect(game.outcome?.()).toEqual({ winner: 1, detail: 'Four in a row in 4 moves' });
    expect(game.getResult().score).toBe(0);
  });

  it('lets the other player start the next match', () => {
    for (const id of ['four', 'tictactoe']) {
      expect((createGame(gameById(id), { round: 0 }).game as any).turn).toBe(1);
      expect((createGame(gameById(id), { round: 1 }).game as any).turn).toBe(2);
    }
  });

  it('plays both marks by hand, never the computer', () => {
    const { game, input } = createGame(gameById('tictactoe'), { round: 1 });
    const g = game as any;
    run(game, input, 3);
    expect(g.board.filter(Boolean)).toHaveLength(0);
    for (const i of [0, 3, 1, 4, 2]) {
      g.place(i, g.turn);
      run(game, input, 0.4);
    }
    run(game, input, 4);
    expect(game.outcome?.()).toEqual({ winner: 2, detail: 'Three in a row' });
  });
});
