import type { GameDefinition } from '../types';
import { HOLES } from './course';
import { GolfGame } from './golf';

export const golfGame: GameDefinition = {
  id: 'golf',
  title: 'Mini Golf',
  tagline: 'Eighteen holes. Pull back, aim, putt.',
  description:
    'Play an eighteen-hole mini golf course: doglegs, blocks, sand traps, canals, an island green, turning windmills, bumper alleys and a champion’s finish. Pull back anywhere on the screen and let go to putt: the further you pull, the harder you hit. Too fast over the cup and the ball rattles past. Finish each hole in as few strokes as you can.',
  genre: 'Putting sport',
  inspiredBy: 'Mini golf',
  width: 600,
  height: 880,
  viewport: { minWidth: 480, maxWidth: 720, minHeight: 800, maxHeight: 1000 },
  orientation: 'portrait',
  pointerArea: 'stage',
  unhurried: true,
  accent: '#4ade80',
  gradient: ['#22c55e', '#14532d'],
  controls: [
    ['Pull back and let go', 'Aim and putt (like a slingshot)'],
    ['← → + hold Space', 'Turn the aim, then charge and release'],
    ['Esc / P', 'Pause'],
  ],
  touchHint: 'Drag back from anywhere, like a slingshot, and let go to putt.',
  touchButtons: [],
  stageName: 'Hole',
  stageMax: HOLES.length,
  scorePerCoin: 250,
  scorePerXp: 60,
  music: { bpm: 100, root: 65, scale: 'major', progression: [0, 3, 4, 0], seed: 193, lead: 'triangle' },
  statLabels: {
    holes: 'Holes played',
    aces: 'Holes in one',
    under: 'Holes under par',
  },
  boostEffects: {
    shield: 'Your first ball in the water is a free drop, with no stroke added.',
    'head-start': 'Every hole is scored one stroke better (never below one).',
  },
  create: (s) => new GolfGame(s),
};
