/**
 * The first maze, 15 x 17. '#' wall, '.' dot, 'o' power pellet, ' ' open floor, '-' the ghost-house door (ghosts only),
 * 'G' inside the ghost house, 'P' the player's start. The row with open ends is a tunnel that wraps round.
 */
export const MAP: readonly string[] = [
  '###############',
  '#......#......#',
  '#o##.#.#.#.##o#',
  '#.............#',
  '#.##.##.##.##.#',
  '#.............#',
  '####.##-##.####',
  '####.##-##.####',
  '    .#GGG#.    ',
  '####.#####.####',
  '#......#......#',
  '#.##.#.#.#.##.#',
  '#o.#.......#.o#',
  '##.#.##.##.#.##',
  '#....#.P.#....#',
  '#.............#',
  '###############',
];

export const COLS = 15;
export const ROWS = 17;

export interface Maze {
  name: string;
  /** Mixed into the skin's wall colour, so each maze has a look of its own; null keeps the skin's colour. */
  tint: string | null;
  rows: readonly string[];
}

/**
 * The mazes in the order they are played; after the last, they come round again. The ghost house and the open tile
 * above its door (7, 5) sit in the same place in all of them. No maze has a dead end, so there is always a way out.
 */
export const MAZES: readonly Maze[] = [
  { name: 'Classic', tint: null, rows: MAP },
  {
    name: 'Crossroads',
    tint: '#a855f7',
    rows: [
      '###############',
      '#...#.....#...#',
      '#.#.#.#.#.#.#.#',
      '#o#...#.#...#o#',
      '#.###.#.#.###.#',
      '...............',
      '####.##-##.####',
      '#....##-##....#',
      '#.##.#GGG#.##.#',
      '#.##.#####.##.#',
      '#.............#',
      '#.#.##.#.##.#.#',
      '#o..#.....#..o#',
      '#.#.#.#.#.#.#.#',
      '#.#.#.#P#.#.#.#',
      '#.............#',
      '###############',
    ],
  },
  {
    name: 'Islands',
    tint: '#10b981',
    rows: [
      '###############',
      '#.............#',
      '#.#.##.#.##.#.#',
      '..#.#o...o#.#..',
      '#.#.#.#.#.#.#.#',
      '#.............#',
      '#.##.##-##.##.#',
      '#..#.##-##.#..#',
      '##.#.#GGG#.#.##',
      '##.#.#####.#.##',
      '#.............#',
      '#.#.#.#.#.#.#.#',
      '..#...#.#...#..',
      '#.#.#.#.#.#.#.#',
      '#o#.#.#P#.#.#o#',
      '#.............#',
      '###############',
    ],
  },
  {
    name: 'Fortress',
    tint: '#f97316',
    rows: [
      '###############',
      '#...#o...o#...#',
      '#.#.#.#.#.#.#.#',
      '#.#...#.#...#.#',
      '#.###.#.#.###.#',
      '#.............#',
      '#.#.###-###.#.#',
      '#.#.###-###.#.#',
      '..#..#GGG#..#..',
      '#.##.#####.##.#',
      '#.............#',
      '#.#.##.#.##.#.#',
      '#.#..#...#..#.#',
      '#.##.#.#.#.##.#',
      '#o#....P....#o#',
      '#...##...##...#',
      '###############',
    ],
  },
];

/** The maze of level n (1-based). */
export function mazeFor(level: number): Maze {
  return MAZES[(level - 1) % MAZES.length] as Maze;
}

export type Dir = 'up' | 'down' | 'left' | 'right';
export const DIRS: readonly Dir[] = ['up', 'left', 'down', 'right'];
export const STEP: Readonly<Record<Dir, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};
export const OPPOSITE: Readonly<Record<Dir, Dir>> = { up: 'down', down: 'up', left: 'right', right: 'left' };

export function cellAt(c: number, r: number, map = MAP): string {
  return map[r]?.[((c % COLS) + COLS) % COLS] ?? '#';
}

/** Whether the player (or, with `ghost`, a ghost) can stand on cell (c, r). Columns wrap for the tunnel. */
export function open(c: number, r: number, ghost = false, map = MAP): boolean {
  const k = cellAt(c, r, map);
  if (k === '#') return false;
  if (k === '-' || k === 'G') return ghost;
  return true;
}

export function find(ch: string, map = MAP): [number, number] {
  for (let r = 0; r < ROWS; r++) {
    const c = (map[r] ?? '').indexOf(ch);
    if (c >= 0) return [c, r];
  }
  return [0, 0];
}
