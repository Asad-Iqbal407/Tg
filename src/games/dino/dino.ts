import { TAU } from '../../core/math';
import { BaseGame } from '../base';
import { PressBuffer } from '../drag';
import { hash1, text } from '../draw';
import { drawStatBar, mixHex, statBarHeight } from '../statbar';
import type { GameServices } from '../types';

export type ObstacleKind = 'cactus' | 'cacti' | 'bigCactus' | 'birdLow' | 'birdMid' | 'birdHigh';

export interface Obstacle {
  kind: ObstacleKind;
  /** Left edge, logical px. */
  x: number;
}

/** How early before landing a jump press still counts. */
const JUMP_BUFFER_SEC = 0.12;
const DESIGN_W = 600;
/** The dinosaur, the obstacles and the jump are drawn this much bigger than the design px, so they read on a phone. */
const BIG = 1.35;
const DINO_X = 90;
const DINO_W = 56;
const DINO_H = 62;
const DUCK_H = 36;
const JUMP_V = 1080;
const GRAVITY = 3300;
/** Swiping down in the air drops the dino faster. */
const DIVE_GRAVITY = 9000;
const START_SPEED = 430;
const SPEED_GAIN = 7;
const MAX_SPEED = 1050;
const DUCK_SEC = 0.55;
const BIRDS_FROM = 300;
const NIGHT_EVERY = 700;
const NIGHT_LEN = 200;
/** Dusk and dawn, in metres. */
const TWILIGHT = 40;
const HEAD_START_M = 300;
const INVULN_SEC = 1.5;
const COIN_EVERY = 100;

/** Width and height (design px) of each obstacle, and how high its bottom sits above the ground. */
export const SIZES: Readonly<Record<ObstacleKind, { w: number; h: number; lift: number }>> = {
  cactus: { w: 30, h: 62, lift: 0 },
  cacti: { w: 76, h: 56, lift: 0 },
  bigCactus: { w: 40, h: 88, lift: 0 },
  birdLow: { w: 60, h: 40, lift: 10 },
  birdMid: { w: 60, h: 40, lift: 46 },
  birdHigh: { w: 60, h: 40, lift: 96 },
};

/** How far night has fallen at a distance in metres: 0 by day, 1 at night, with a fade at dusk and dawn. */
export function nightAt(m: number): number {
  const into = (m % NIGHT_EVERY) - (NIGHT_EVERY - NIGHT_LEN);
  if (into <= 0) return 0;
  return Math.min(1, into / TWILIGHT, (NIGHT_LEN - into) / TWILIGHT);
}

/** True when two boxes overlap, each shrunk by `inset` on every side (a forgiving hit test). */
export function overlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  inset: number,
): boolean {
  return (
    ax + inset < bx + bw - inset &&
    bx + inset < ax + aw - inset &&
    ay + inset < by + bh - inset &&
    by + inset < ay + ah - inset
  );
}

/** Dino Run: jump the cacti and duck the birds. The desert gets faster, and night falls every 700 m. */
export class DinoGame extends BaseGame {
  private readonly u: number;
  /** Logical px per design px for sizes and the jump (u times BIG); speeds stay in u. */
  private readonly s: number;
  /** Height of the dino's feet above the ground, logical px. */
  private y = 0;
  private vy = 0;
  private duckT = 0;
  private diving = false;
  private speed: number;
  private distance = 0;
  private obstacles: Obstacle[] = [];
  private gap = 0;
  private started = false;
  /** A jump pressed just before landing (see `tick`). */
  private readonly jumpBuf = new PressBuffer(JUMP_BUFFER_SEC);
  private shield = false;
  private invulnT = 0;
  private run = 0;
  private dead = false;

  constructor(services: GameServices) {
    super(services);
    this.u = this.W / DESIGN_W;
    this.s = this.u * BIG;
    this.speed = START_SPEED * this.u;
    this.shield = this.hasBoost('shield');
    for (const key of ['distance', 'jumps']) this.addStat(key, 0);
    if (this.hasBoost('head-start')) {
      this.distance = HEAD_START_M * 10 * this.u;
      this.speed = Math.min(MAX_SPEED, START_SPEED + SPEED_GAIN * 18) * this.u;
    }
    this.gap = 500 * this.u;
    if (services.preview) this.started = true;
  }

  protected tick(dt: number): void {
    this.invulnT = Math.max(0, this.invulnT - dt);
    if (this.isEnding) return;
    const jump =
      this.input.wasPressed('primary') || this.input.wasPressed('up') || this.input.pointer.pressed;
    const swipe = this.input.consumeSwipe();
    const wantsJump = jump || swipe === 'up';
    if (!this.started) {
      if (wantsJump) {
        this.started = true;
        this.tryJump();
      }
      return;
    }
    // A jump asked for a moment before landing is not lost: it fires the step the dino touches down.
    if (wantsJump) this.jumpBuf.press();
    this.jumpBuf.tick(dt);
    if (this.y <= 0 && this.jumpBuf.take()) this.tryJump();
    const down = this.input.isDown('down') || swipe === 'down';
    if (swipe === 'down') this.duckT = DUCK_SEC;
    this.diving = down && this.y > 0;
    if (this.input.isDown('down')) this.duckT = Math.max(this.duckT, 0.05);
    this.duckT = Math.max(0, this.duckT - dt);
    if (this.services.preview) this.autopilot();
    this.physics(dt);
    this.scroll(dt);
    this.hitTest();
  }

  render(): void {
    const ctx = this.ctx;
    const night = nightAt(this.distance / (10 * this.u));
    const ground = this.groundY();
    ctx.save();
    ctx.translate(this.shake.x, this.shake.y);
    this.drawSky(ground, night);
    this.drawGround(ground, night);
    for (const o of this.obstacles) this.drawObstacle(o, ground, night);
    this.drawShadow(ground);
    if (!(this.invulnT > 0 && Math.floor(this.invulnT * 10) % 2 === 0)) this.drawDino(ground);
    this.particles.render(ctx);
    this.texts.render(ctx);
    ctx.restore();
    if (this.services.preview) return;
    drawStatBar(ctx, this.W, this.insets.top, this.u, [
      ['DISTANCE', `${this.metres()} m`],
      ['COINS', String(this.coins)],
      ['SPEED', `${Math.round(this.speed / this.u / 10)}`],
    ]);
    if (!this.started) {
      text(ctx, 'TAP TO JUMP', this.W / 2, ground - 230 * this.u, {
        size: Math.round(38 * this.u),
        align: 'center',
      });
      text(ctx, 'Swipe down to duck', this.W / 2, ground - 192 * this.u, {
        size: Math.round(20 * this.u),
        align: 'center',
        weight: 700,
      });
    }
  }

  private metres(): number {
    return Math.floor(this.distance / (10 * this.u));
  }

  private groundY(): number {
    const top = this.insets.top + statBarHeight(this.u);
    return top + (this.H - this.insets.bottom - top) * 0.62;
  }

  private tryJump(): void {
    if (this.y > 0 || this.isEnding) return;
    this.vy = JUMP_V * this.s;
    this.duckT = 0;
    this.addStat('jumps');
    this.dust(5);
    this.audio.play('jump', { volume: 0.5 });
  }

  /** Card art jumps anything on the ground ahead and ducks the middle birds. */
  private autopilot(): void {
    const next = this.obstacles.find((o) => o.x + SIZES[o.kind].w * this.s > DINO_X * this.u);
    if (!next) return;
    const ahead = next.x - (DINO_X * this.u + DINO_W * this.s);
    if (next.kind === 'birdMid' && ahead < 120 * this.u) this.duckT = 0.1;
    else if (next.kind !== 'birdHigh' && ahead < 90 * this.u && ahead > 0) this.tryJump();
  }

  private physics(dt: number): void {
    if (this.y > 0 || this.vy > 0) {
      this.vy -= (this.diving ? DIVE_GRAVITY : GRAVITY) * this.s * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
        this.dust(this.diving ? 12 : 7);
      }
    }
    this.run += (dt * this.speed) / (40 * this.u);
  }

  private scroll(dt: number): void {
    const before = this.metres();
    this.distance += this.speed * dt;
    this.speed = Math.min(MAX_SPEED * this.u, this.speed + SPEED_GAIN * this.u * dt);
    for (const o of this.obstacles) o.x -= this.speed * dt;
    this.obstacles = this.obstacles.filter((o) => o.x + SIZES[o.kind].w * this.s > -20 * this.u);
    this.gap -= this.speed * dt;
    if (this.gap <= 0) this.spawn();
    const m = this.metres();
    if (m !== before) {
      this.score = m;
      this.maxStat('distance', m);
      if (m % COIN_EVERY === 0) {
        this.coins++;
        this.audio.play('coin', { volume: 0.5 });
      }
    }
  }

  /** Lays the next obstacle off the right edge, then a gap that grows with speed so every jump stays possible. */
  private spawn(): void {
    const birds = this.metres() >= BIRDS_FROM;
    const kinds: ObstacleKind[] = birds
      ? ['cactus', 'cacti', 'bigCactus', 'birdLow', 'birdMid', 'birdHigh']
      : ['cactus', 'cacti', 'bigCactus'];
    const kind = this.rng.pick(kinds);
    this.obstacles.push({ kind, x: this.W + 20 * this.u });
    // The air time of a jump times the speed is the shortest gap that can be cleared, plus room to land.
    const air = (2 * JUMP_V) / GRAVITY;
    this.gap = this.speed * air * this.rng.range(1.05, 2.1) + SIZES[kind].w * this.s + 80 * this.u;
  }

  private ducking(): boolean {
    return this.duckT > 0 && this.y === 0;
  }

  private hitTest(): void {
    if (this.invulnT > 0) return;
    const ground = this.groundY();
    const h = (this.ducking() ? DUCK_H : DINO_H) * this.s;
    const w = (this.ducking() ? DINO_W * 1.25 : DINO_W) * this.s;
    const dx = DINO_X * this.u;
    const dy = ground - this.y - h;
    for (const o of this.obstacles) {
      const s = SIZES[o.kind];
      const oy = ground - (s.lift + s.h) * this.s;
      if (overlap(dx, dy, w, h, o.x, oy, s.w * this.s, s.h * this.s, 7 * this.s)) {
        this.crash();
        return;
      }
    }
  }

  /** Hit something. The shield blinks through it once; otherwise the run ends. */
  private crash(): void {
    this.shake.add(0.4);
    this.services.haptic(120);
    if (this.shield) {
      this.shield = false;
      this.invulnT = INVULN_SEC;
      this.texts.add(
        DINO_X * this.u + 30 * this.u,
        this.groundY() - 110 * this.u,
        'SHIELD',
        '#0ea5e9',
        22 * this.u,
        1,
      );
      this.audio.play('powerup');
      return;
    }
    this.dead = true;
    this.audio.play('hit');
    this.endGame(1.2);
  }

  /** Sand kicked up on take-off and landing. */
  private dust(count: number): void {
    this.particles.emit({
      x: DINO_X * this.u + 22 * this.s,
      y: this.groundY(),
      count,
      speed: 110 * this.u,
      life: 0.35,
      size: 3 * this.u,
      colors: [this.skinColor('sand', '#e8c896'), '#ffffff'],
    });
  }

  /** Sky, sun or moon, clouds, and two ranges of hills that slide past slower the further away they are. */
  private drawSky(ground: number, night: number): void {
    const ctx = this.ctx;
    const u = this.u;
    const dark = this.skinColor('night', '#0f172a');
    const top = mixHex(this.skinColor('skyTop', '#6bb7e8'), dark, night);
    const low = mixHex(this.skinColor('sky', '#f8fafc'), dark, night * 0.8);
    const g = ctx.createLinearGradient(0, 0, 0, ground);
    g.addColorStop(0, top);
    g.addColorStop(1, low);
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, this.W + 40, ground + 24);
    if (night > 0) {
      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 46; k++) {
        ctx.globalAlpha = night * (0.35 + 0.65 * hash1(k + 9)) * (0.75 + 0.25 * Math.sin(this.time * 2 + k));
        const r = (1 + hash1(k + 40) * 1.4) * u;
        ctx.fillRect(hash1(k) * this.W, hash1(k + 80) * ground * 0.75, r, r);
      }
      ctx.globalAlpha = 1;
    }
    // The sun sinks behind the hills at dusk while the moon climbs.
    const disc = (y: number, r: number, color: string, alpha: number) => {
      if (alpha <= 0) return;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.18 * alpha;
      ctx.beginPath();
      ctx.arc(this.W * 0.77, y, r * 1.7, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(this.W * 0.77, y, r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    const high = this.insets.top + statBarHeight(u) + 90 * u;
    disc(high + (ground - high) * night, 40 * u, this.skinColor('sun', '#fde68a'), 1 - night);
    disc(high + (ground - high) * (1 - night), 30 * u, '#f1f5f9', night);
    this.drawClouds(ground, night);
    const hill = this.skinColor('hill', '#c89b72');
    this.drawMesas(ground, mixHex(low, mixHex(hill, dark, night * 0.75), 0.45));
    this.drawDunes(ground, mixHex(low, mixHex(hill, dark, night * 0.75), 0.75));
  }

  private drawClouds(ground: number, night: number): void {
    const ctx = this.ctx;
    const u = this.u;
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.75 - night * 0.6;
    this.eachAcross(260 * u, 0.06, 200 * u, (x, k) => {
      const y = ground * (0.3 + hash1(k + 3) * 0.32);
      const s = (0.7 + hash1(k + 7) * 0.6) * u;
      ctx.beginPath();
      ctx.arc(x + 24 * s, y, 17 * s, 0, TAU);
      ctx.arc(x + 50 * s, y - 11 * s, 25 * s, 0, TAU);
      ctx.arc(x + 80 * s, y, 19 * s, 0, TAU);
      // One path, so the see-through puffs do not show where they overlap.
      ctx.rect(x + 22 * s, y - 2 * s, 60 * s, 19 * s);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  /** Flat-topped mesas on the horizon. */
  private drawMesas(ground: number, color: string): void {
    const ctx = this.ctx;
    const u = this.u;
    ctx.fillStyle = color;
    this.eachAcross(210 * u, 0.1, 260 * u, (x, k) => {
      const w = (150 + hash1(k + 21) * 110) * u;
      const h = (70 + hash1(k + 33) * 120) * u;
      ctx.beginPath();
      ctx.moveTo(x, ground);
      ctx.lineTo(x + w * 0.16, ground - h * 0.55);
      ctx.lineTo(x + w * 0.24, ground - h);
      ctx.lineTo(x + w * 0.7, ground - h);
      ctx.lineTo(x + w * 0.8, ground - h * 0.6);
      ctx.lineTo(x + w, ground);
      ctx.fill();
    });
  }

  private drawDunes(ground: number, color: string): void {
    const ctx = this.ctx;
    const u = this.u;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-20, ground + 2);
    const step = 20 * u;
    for (let x = -20; x <= this.W + 20 + step; x += step) {
      const t = (x + this.distance * 0.28) / u;
      ctx.lineTo(x, ground - (34 + 20 * Math.sin(t * 0.009) + 10 * Math.sin(t * 0.023 + 2)) * u);
    }
    ctx.lineTo(this.W + 20 + step, ground + 2);
    ctx.fill();
  }

  /** Runs `draw` for each item of an endless row spaced `gap` apart that scrolls at `rate` of the ground's speed. */
  private eachAcross(gap: number, rate: number, width: number, draw: (x: number, k: number) => void): void {
    const scroll = this.distance * rate;
    const first = Math.floor((scroll - width) / gap);
    for (let k = first; k * gap - scroll < this.W + 20; k++) draw(k * gap - scroll, k);
  }

  /** Sand with a lit edge, pebbles that race past, and scrub in the foreground that passes even faster. */
  private drawGround(ground: number, night: number): void {
    const ctx = this.ctx;
    const u = this.u;
    const dark = this.skinColor('night', '#0f172a');
    const sand = mixHex(this.skinColor('sand', '#e8c896'), dark, night * 0.7);
    const g = ctx.createLinearGradient(0, ground, 0, this.H);
    g.addColorStop(0, sand);
    g.addColorStop(1, mixHex(sand, mixHex(this.skinColor('hill', '#c89b72'), dark, 0.45), 0.7));
    ctx.fillStyle = g;
    ctx.fillRect(-20, ground, this.W + 40, this.H - ground + 20);
    ctx.fillStyle = mixHex(sand, '#ffffff', 0.45 - night * 0.3);
    ctx.fillRect(-20, ground, this.W + 40, 4 * u);
    ctx.fillStyle = mixHex(sand, dark, 0.32);
    this.eachAcross(34 * u, 1, 20 * u, (x, k) => {
      const r = (1.5 + hash1(k + 5) * 2.5) * u;
      ctx.fillRect(x, ground + (12 + hash1(k) * 60) * u, r * 2.4, r);
    });
    // Wind ripples, wider apart toward the bottom of the screen.
    ctx.strokeStyle = mixHex(sand, dark, 0.18);
    ctx.lineWidth = 3 * u;
    ctx.lineCap = 'round';
    for (let row = 0; row < 3; row++) {
      const y = ground + (95 + row * 62) * u;
      this.eachAcross((230 + row * 40) * u, 1.1 + row * 0.18, 160 * u, (x, k) => {
        const at = x + hash1(k + row * 17) * 90 * u;
        ctx.beginPath();
        ctx.moveTo(at, y);
        ctx.quadraticCurveTo(at + 35 * u, y - 9 * u, at + (70 + 40 * hash1(k + row)) * u, y);
        ctx.stroke();
      });
    }
    // Dry grass near the bottom edge.
    ctx.strokeStyle = mixHex(this.skinColor('cactus', '#15803d'), dark, 0.25 + night * 0.45);
    ctx.lineWidth = 4 * u;
    this.eachAcross(310 * u, 1.55, 60 * u, (x, k) => {
      const y = this.H - this.insets.bottom - (18 + hash1(k + 60) * 70) * u;
      ctx.beginPath();
      for (let b = -2; b <= 2; b++) {
        ctx.moveTo(x + 20 * u + b * 4 * u, y);
        ctx.quadraticCurveTo(
          x + 20 * u + b * 6 * u,
          y - 16 * u,
          x + 20 * u + b * 13 * u,
          y - (30 - Math.abs(b) * 6) * u,
        );
      }
      ctx.stroke();
    });
    ctx.lineCap = 'butt';
  }

  /** The shadow stays on the sand and shrinks as the dino rises, so the landing spot is easy to judge. */
  private drawShadow(ground: number): void {
    const ctx = this.ctx;
    const k = Math.max(0.35, 1 - this.y / (260 * this.s));
    ctx.fillStyle = `rgba(15,23,42,${0.28 * k})`;
    ctx.beginPath();
    ctx.ellipse(DINO_X * this.u + 24 * this.s, ground + 6 * this.u, 32 * this.s * k, 6 * this.u, 0, 0, TAU);
    ctx.fill();
  }

  /** The dinosaur: running legs, a tail, a spiky back and a big head; it stretches out flat to duck. */
  private drawDino(ground: number): void {
    const ctx = this.ctx;
    const body = this.skinColor('dino', '#475569');
    const far = mixHex(body, '#000000', 0.28);
    const pale = mixHex(body, '#ffffff', 0.42);
    const duck = this.ducking();
    const air = this.y > 0;
    const stride = this.run * Math.PI;
    ctx.save();
    ctx.translate(DINO_X * this.u, ground - this.y);
    ctx.scale(this.s, this.s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const leg = (hip: number, swing: number, color: string) => {
      const knee = hip + swing * 5 + 2;
      const foot = hip + swing * 11 - 1;
      const lift = air ? 5 : Math.max(0, swing) * 5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(hip, -15);
      ctx.lineTo(knee, -9);
      ctx.lineTo(foot, -3.5 - lift);
      ctx.lineTo(foot + 5, -3.5 - lift);
      ctx.stroke();
    };
    const swing = this.dead ? 0.4 : air ? 0.55 : Math.sin(stride);
    leg(27, -swing, far);
    // The body bobs with each stride.
    if (!air && !this.dead) ctx.translate(0, -Math.abs(Math.cos(stride)) * 1.6);
    const spike = (x: number, y: number, tilt: number) => {
      ctx.beginPath();
      ctx.moveTo(x - 5, y + 4);
      ctx.lineTo(x - 3 + tilt, y - 7);
      ctx.lineTo(x + 5, y + 2);
      ctx.fill();
    };
    ctx.fillStyle = far;
    if (duck) [4, 16, 28].forEach((x) => spike(x, -29, -4));
    else {
      spike(4, -31, -5);
      spike(13, -39, -5);
      spike(22, -50, -5);
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    if (duck) {
      ctx.moveTo(-16, -27);
      ctx.quadraticCurveTo(-4, -26, 6, -29);
      ctx.quadraticCurveTo(24, -33, 44, -29);
      ctx.quadraticCurveTo(48, -37, 57, -37);
      ctx.lineTo(70, -36);
      ctx.quadraticCurveTo(78, -34, 77, -27);
      ctx.quadraticCurveTo(76, -23, 66, -23);
      ctx.lineTo(60, -22);
      ctx.lineTo(70, -19);
      ctx.quadraticCurveTo(62, -13, 48, -14);
      ctx.quadraticCurveTo(34, -9, 18, -10);
      ctx.quadraticCurveTo(0, -12, -16, -27);
    } else {
      ctx.moveTo(-14, -39);
      ctx.quadraticCurveTo(-3, -28, 9, -33);
      ctx.quadraticCurveTo(20, -38, 24, -52);
      ctx.quadraticCurveTo(26, -64, 37, -64);
      ctx.lineTo(48, -63);
      ctx.quadraticCurveTo(58, -61, 58, -53);
      ctx.quadraticCurveTo(57, -48, 47, -48);
      ctx.lineTo(42, -47);
      ctx.lineTo(52, -43);
      ctx.quadraticCurveTo(47, -38, 40, -38);
      ctx.quadraticCurveTo(43, -22, 34, -14);
      ctx.quadraticCurveTo(22, -7, 10, -14);
      ctx.quadraticCurveTo(-4, -20, -14, -39);
    }
    ctx.fill();
    // A pale belly and jaw.
    ctx.fillStyle = pale;
    ctx.beginPath();
    if (duck) ctx.ellipse(34, -14, 13, 3.6, 0, 0, TAU);
    else ctx.ellipse(34, -23, 4.6, 9, 0.12, 0, TAU);
    ctx.fill();
    leg(15, swing, body);
    ctx.strokeStyle = far;
    ctx.lineWidth = 3.6;
    if (!duck) {
      ctx.beginPath();
      ctx.moveTo(35, -31);
      ctx.lineTo(43, -29);
      ctx.lineTo(44, -25);
      ctx.stroke();
    }
    const ex = duck ? 60 : 40;
    const ey = duck ? -31 : -57;
    if (this.dead) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex - 3, ey - 3);
      ctx.lineTo(ex + 3, ey + 3);
      ctx.moveTo(ex + 3, ey - 3);
      ctx.lineTo(ex - 3, ey + 3);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, ey, 3.8, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(ex + 1.2, ey, 1.9, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawObstacle(o: Obstacle, ground: number, night: number): void {
    const ctx = this.ctx;
    const s = SIZES[o.kind];
    ctx.save();
    ctx.translate(o.x, ground);
    ctx.scale(this.s, this.s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (o.kind.startsWith('bird')) {
      ctx.translate(0, -(s.lift + s.h));
      this.drawBird(mixHex(this.skinColor('bird', '#b45309'), '#ffffff', night * 0.35));
    } else {
      ctx.fillStyle = 'rgba(15,23,42,0.2)';
      ctx.beginPath();
      ctx.ellipse(s.w / 2, 4, s.w * 0.6, 4, 0, 0, TAU);
      ctx.fill();
      const green = mixHex(
        this.skinColor('cactus', '#15803d'),
        this.skinColor('night', '#0f172a'),
        night * 0.35,
      );
      if (o.kind === 'cacti') {
        this.drawCactus(16, 50, 12, green, 0.6);
        this.drawCactus(38, 36, 11, green, 0);
        this.drawCactus(59, 56, 13, green, 0.62);
      } else this.drawCactus(s.w / 2, s.h, o.kind === 'bigCactus' ? 18 : 14, green, 0.62);
    }
    ctx.restore();
  }

  /** A saguaro `h` tall with a stem `w` wide standing at `x`; `arms` is how high they branch off (0 for none). */
  private drawCactus(x: number, h: number, w: number, color: string, arms: number): void {
    const ctx = this.ctx;
    const shape = (dx: number, width: number, style: string) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x + dx, -w * 0.2);
      ctx.lineTo(x + dx, -h + w / 2);
      ctx.stroke();
      if (!arms) return;
      ctx.lineWidth = width * 0.62;
      ctx.beginPath();
      ctx.moveTo(x + dx, -h * (arms - 0.14));
      ctx.lineTo(x + dx - w * 0.95, -h * (arms - 0.14));
      ctx.lineTo(x + dx - w * 0.95, -h * (arms + 0.14));
      ctx.moveTo(x + dx, -h * (arms - 0.24));
      ctx.lineTo(x + dx + w * 0.95, -h * (arms - 0.24));
      ctx.lineTo(x + dx + w * 0.95, -h * (arms + 0.04));
      ctx.stroke();
    };
    shape(0, w, mixHex(color, '#000000', 0.3));
    shape(-w * 0.08, w * 0.7, color);
    shape(-w * 0.2, w * 0.14, mixHex(color, '#ffffff', 0.4));
  }

  /** A pterosaur gliding left, its wings beating. Drawn in a 60 by 40 box. */
  private drawBird(color: string): void {
    const ctx = this.ctx;
    // Up further than down, so the wings read as wings at every point of the beat.
    const flap = 0.35 + 0.85 * Math.sin(this.time * 13);
    const wing = (x: number, tone: string) => {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x - 11, 18);
      ctx.quadraticCurveTo(x - 4, 18 - flap * 20, x + 16, 18 - flap * 26);
      ctx.quadraticCurveTo(x + 10, 18 - flap * 9, x + 13, 21);
      ctx.fill();
    };
    wing(36, mixHex(color, '#000000', 0.35));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-2, 19);
    ctx.lineTo(16, 13);
    ctx.lineTo(27, 7);
    ctx.lineTo(24, 15);
    ctx.quadraticCurveTo(42, 12, 60, 20);
    ctx.quadraticCurveTo(42, 29, 26, 25);
    ctx.quadraticCurveTo(18, 24, 14, 21);
    ctx.fill();
    wing(30, mixHex(color, '#ffffff', 0.2));
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(17, 16.5, 1.8, 0, TAU);
    ctx.fill();
  }
}
