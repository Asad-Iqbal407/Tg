import { TAU, wrapAngle } from '../../core/math';
import { BaseGame } from '../base';
import { banner, hash1, text } from '../draw';
import { drawStatBar, mixHex, statBarHeight } from '../statbar';
import type { GameServices } from '../types';

const DESIGN_W = 600;
const LIVES = 3;
const SHIP_R = 27;
const TURN_RATE = 9;
const KEY_TURN = 4;
const FIRE_SEC = 0.17;
const BULLET_SPEED = 900;
const BULLET_LIFE = 0.9;
const INVULN_SEC = 2;
const CLEAR_R = 140;
const WAVE_SEC = 1.8;
/** Rock radius (design px) and points by size: 3 is the biggest. */
export const ROCK: Readonly<Record<number, { r: number; points: number }>> = {
  3: { r: 46, points: 20 },
  2: { r: 28, points: 50 },
  1: { r: 16, points: 100 },
};

/** Big rocks in wave n, their speed (design px/s) and the gap between them (s). */
export function waveRocks(n: number): { count: number; speed: number; gap: number } {
  return { count: 3 + n, speed: Math.min(170, 60 + 10 * n), gap: Math.max(0.8, 2.4 - 0.15 * n) };
}

/**
 * How far from the middle of a screen (reaching `side` each way across, `up` above and `down` below) a rock of radius
 * `r` coming in at angle `a` must start to be just out of sight. Starting any further out leaves the player waiting.
 */
export function entryDistance(a: number, side: number, up: number, down: number, r: number): number {
  const across = (side + r) / Math.max(1e-6, Math.abs(Math.cos(a)));
  const along = ((Math.sin(a) < 0 ? up : down) + r) / Math.max(1e-6, Math.abs(Math.sin(a)));
  return Math.min(across, along);
}

/** The two smaller rocks a shot rock breaks into, flying apart at right angles to the shot; none from the smallest. */
export function splitRock(
  size: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  speedUp: number,
): { size: number; x: number; y: number; vx: number; vy: number }[] {
  if (size <= 1) return [];
  const sp = Math.hypot(vx, vy) * speedUp;
  const a = Math.atan2(vy, vx);
  return [-0.7, 0.7].map((turn) => ({
    size: size - 1,
    x,
    y,
    vx: Math.cos(a + turn) * sp,
    vy: Math.sin(a + turn) * sp,
  }));
}

interface Rock {
  size: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  angle: number;
  /** Seeds the jagged outline. */
  shape: number[];
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

/** Asteroid Blaster: turn your ship, blast the rocks drifting in, and split them down to dust. */
export class BlasterGame extends BaseGame {
  private readonly u: number;
  private angle = -Math.PI / 2;
  private rocks: Rock[] = [];
  private bullets: Bullet[] = [];
  private wave = 0;
  private toSpawn = 0;
  private spawnT = 0;
  private fireT = 0;
  private lives: number;
  private invulnT = 0;
  private waveT = 0;

  constructor(services: GameServices) {
    super(services);
    this.u = this.W / DESIGN_W;
    this.lives = LIVES + (this.hasBoost('shield') ? 1 : 0);
    for (const key of ['rocks', 'waves']) this.addStat(key, 0);
    this.startWave(this.firstStage);
  }

  protected tick(dt: number): void {
    this.invulnT = Math.max(0, this.invulnT - dt);
    for (const r of this.rocks) {
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.angle += r.spin * dt;
    }
    if (this.isEnding) return;
    if (this.waveT > 0) {
      this.waveT -= dt;
      if (this.waveT <= 0) this.startWave(this.wave + 1);
    }
    this.aim(dt);
    this.shoot(dt);
    this.moveBullets(dt);
    this.spawn(dt);
    this.collide();
    // Rocks that drift far off the screen are gone.
    this.rocks = this.rocks.filter(
      (r) => Math.hypot(r.x - this.W / 2, r.y - this.centerY()) < Math.max(this.W, this.H),
    );
    if (this.waveT <= 0 && this.toSpawn === 0 && this.rocks.length === 0) this.endWave();
  }

  render(): void {
    const ctx = this.ctx;
    this.drawSpace();
    ctx.save();
    ctx.translate(this.shake.x, this.shake.y);
    for (const r of this.rocks) this.drawRock(r);
    this.drawBullets();
    if (!(this.invulnT > 0 && Math.floor(this.invulnT * 10) % 2 === 0)) this.drawShip();
    this.particles.render(ctx);
    this.texts.render(ctx);
    ctx.restore();
    if (this.services.preview) return;
    drawStatBar(ctx, this.W, this.insets.top, this.u, [
      ['SCORE', Math.floor(this.score).toLocaleString('en-US')],
      ['WAVE', String(this.wave)],
      ['LIVES', String(Math.max(0, this.lives))],
    ]);
    if (this.waveT > 0) {
      banner(ctx, this.W, this.H, `WAVE ${this.wave + 1}`, 'Incoming', 1 - this.waveT / WAVE_SEC, '#67e8f9');
    } else if (this.wave === 1 && this.time < 3) {
      text(ctx, 'TOUCH TO AIM', this.W / 2, this.centerY() + 130 * this.u, {
        size: Math.round(36 * this.u),
        align: 'center',
      });
      text(ctx, 'The cannon fires by itself', this.W / 2, this.centerY() + 166 * this.u, {
        size: Math.round(20 * this.u),
        align: 'center',
        weight: 700,
      });
    }
  }

  private centerY(): number {
    const top = this.insets.top + statBarHeight(this.u);
    return top + (this.H - this.insets.bottom - top) / 2;
  }

  private startWave(n: number): void {
    this.wave = n;
    this.reach(n);
    this.toSpawn = waveRocks(n).count;
    this.spawnT = 0.5;
  }

  private endWave(): void {
    this.addStat('waves');
    this.score += 200 * this.wave;
    this.coins++;
    this.waveT = WAVE_SEC;
    this.audio.play('levelup');
  }

  /** The ship turns toward a finger (or the mouse) at TURN_RATE; ← → turn it on a keyboard. Card art aims at the nearest rock. */
  private aim(dt: number): void {
    const p = this.input.pointer;
    let target: number | null = null;
    if (p.down || (p.active && !p.touch && p.inside))
      target = Math.atan2(p.y - this.centerY(), p.x - this.W / 2);
    else if (this.services.preview) {
      const near = this.nearestRock();
      if (near) target = Math.atan2(near.y - this.centerY(), near.x - this.W / 2);
    }
    const axis = this.input.axisX();
    if (axis !== 0) this.angle += axis * KEY_TURN * dt;
    else if (target !== null) {
      const diff = wrapAngle(target - this.angle);
      const step = TURN_RATE * dt;
      this.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    }
  }

  private nearestRock(): Rock | null {
    let best: Rock | null = null;
    let bestD = Infinity;
    for (const r of this.rocks) {
      const d = Math.hypot(r.x - this.W / 2, r.y - this.centerY());
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  /** The cannon fires on its own, twice as fast in the first wave with the head start. */
  private shoot(dt: number): void {
    this.fireT -= dt;
    if (this.fireT > 0 || this.rocks.length === 0) return;
    const fast = this.wave === 1 && this.hasBoost('head-start');
    this.fireT = FIRE_SEC * (fast ? 0.5 : 1);
    const nose = SHIP_R * this.u;
    this.bullets.push({
      x: this.W / 2 + Math.cos(this.angle) * nose,
      y: this.centerY() + Math.sin(this.angle) * nose,
      vx: Math.cos(this.angle) * BULLET_SPEED * this.u,
      vy: Math.sin(this.angle) * BULLET_SPEED * this.u,
      life: BULLET_LIFE,
    });
    this.audio.play('laser', { volume: 0.25 });
  }

  private moveBullets(dt: number): void {
    for (const b of this.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  /** Big rocks drift in from just off the screen's edge toward a point near the ship. */
  private spawn(dt: number): void {
    if (this.toSpawn <= 0 || this.waveT > 0) return;
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const spec = waveRocks(this.wave);
    this.spawnT = spec.gap * this.rng.range(0.7, 1.3);
    this.toSpawn--;
    const a = this.rng.range(0, TAU);
    const far = entryDistance(
      a,
      this.W / 2,
      this.centerY(),
      this.H - this.centerY(),
      (ROCK[3]?.r ?? 46) * this.u,
    );
    const x = this.W / 2 + Math.cos(a) * far;
    const y = this.centerY() + Math.sin(a) * far;
    const tx = this.W / 2 + this.rng.range(-120, 120) * this.u;
    const ty = this.centerY() + this.rng.range(-120, 120) * this.u;
    const d = Math.hypot(tx - x, ty - y) || 1;
    const v = spec.speed * this.u * this.rng.range(0.85, 1.15);
    this.rocks.push(this.makeRock(3, x, y, ((tx - x) / d) * v, ((ty - y) / d) * v));
  }

  private makeRock(size: number, x: number, y: number, vx: number, vy: number): Rock {
    return {
      size,
      x,
      y,
      vx,
      vy,
      spin: this.rng.range(-1.5, 1.5),
      angle: this.rng.range(0, TAU),
      shape: Array.from({ length: 10 }, () => this.rng.range(0.75, 1.1)),
    };
  }

  private collide(): void {
    const born: Rock[] = [];
    for (const b of this.bullets) {
      const hit = this.rocks.find((r) => Math.hypot(r.x - b.x, r.y - b.y) < (ROCK[r.size]?.r ?? 20) * this.u);
      if (!hit) continue;
      b.life = 0;
      this.rocks = this.rocks.filter((r) => r !== hit);
      const points = ROCK[hit.size]?.points ?? 20;
      this.score += points;
      this.addStat('rocks');
      if (this.stats['rocks'] && this.stats['rocks'] % 25 === 0) this.coins++;
      this.particles.emit({
        x: hit.x,
        y: hit.y,
        count: 6 + hit.size * 4,
        speed: 150 * this.u,
        life: 0.5,
        size: 3,
        colors: [this.skinColor('rock', '#a8a29e'), '#e7e5e4'],
      });
      this.audio.play(hit.size === 1 ? 'pop' : 'explode', { volume: 0.4 });
      for (const s of splitRock(hit.size, hit.x, hit.y, hit.vx, hit.vy, 1.35))
        born.push(this.makeRock(s.size, s.x, s.y, s.vx, s.vy));
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    this.rocks.push(...born);
    if (this.invulnT > 0) return;
    const cy = this.centerY();
    const crash = this.rocks.find(
      (r) => Math.hypot(r.x - this.W / 2, r.y - cy) < ((ROCK[r.size]?.r ?? 20) + SHIP_R * 0.8) * this.u,
    );
    if (crash) this.hurt();
  }

  /** A rock hit the ship: a life lost, and the rocks close by are blown away. */
  private hurt(): void {
    this.lives--;
    this.invulnT = INVULN_SEC;
    this.shake.add(0.6);
    this.audio.play('hit');
    this.services.haptic(140);
    const cy = this.centerY();
    this.rocks = this.rocks.filter((r) => Math.hypot(r.x - this.W / 2, r.y - cy) > CLEAR_R * this.u);
    this.particles.emit({
      x: this.W / 2,
      y: cy,
      count: 30,
      speed: 260 * this.u,
      life: 0.8,
      size: 4,
      colors: [this.skinColor('ship', '#e2e8f0'), '#f97316', '#fde047'],
    });
    if (this.lives <= 0) this.endGame(1.4);
  }

  /** Deep space: two soft nebula clouds, stars at three depths that twinkle, and a ringed planet in the corner. */
  private drawSpace(): void {
    const ctx = this.ctx;
    const u = this.u;
    const space = this.skinColor('space', '#030712');
    ctx.fillStyle = space;
    ctx.fillRect(0, 0, this.W, this.H);
    const glow = (x: number, y: number, r: number, color: string, strength: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, mixHex(space, color, strength));
      g.addColorStop(1, `${space}00`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    glow(this.W * 0.12, this.H * 0.72, 380 * u, this.skinColor('nebula1', '#4c1d95'), 0.5);
    glow(this.W * 0.92, this.H * 0.4, 330 * u, this.skinColor('nebula2', '#0e7490'), 0.42);
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 90; k++) {
      const depth = k % 3;
      ctx.globalAlpha = (0.35 + depth * 0.25) * (0.7 + 0.3 * Math.sin(this.time * (1 + hash1(k)) + k));
      const r = (0.9 + depth * 0.75) * u;
      ctx.fillRect(hash1(k + 200) * this.W, hash1(k + 400) * this.H, r, r);
    }
    ctx.globalAlpha = 1;
    const px = this.W * 0.86;
    const py = this.H - this.insets.bottom - 92 * u;
    const planet = mixHex(space, this.skinColor('nebula2', '#0e7490'), 0.75);
    const ring = (from: number, to: number) => {
      ctx.strokeStyle = mixHex(space, '#ffffff', 0.38);
      ctx.lineWidth = 5 * u;
      ctx.beginPath();
      ctx.ellipse(px, py, 78 * u, 19 * u, -0.35, from, to);
      ctx.stroke();
    };
    ring(Math.PI, TAU);
    const body = ctx.createLinearGradient(px - 40 * u, py - 40 * u, px + 40 * u, py + 40 * u);
    body.addColorStop(0, mixHex(planet, '#ffffff', 0.25));
    body.addColorStop(1, mixHex(planet, space, 0.75));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(px, py, 46 * u, 0, TAU);
    ctx.fill();
    ring(0, Math.PI);
  }

  /** Bolts of light, each with a soft trail behind it. */
  private drawBullets(): void {
    const ctx = this.ctx;
    const u = this.u;
    const color = this.skinColor('laser', '#67e8f9');
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const v = Math.hypot(b.vx, b.vy) || 1;
      const dx = (b.vx / v) * 22 * u;
      const dy = (b.vy / v) * 22 * u;
      const bolt = (width: number, len: number, style: string, alpha: number) => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = style;
        ctx.lineWidth = width * u;
        ctx.beginPath();
        ctx.moveTo(b.x - dx * len, b.y - dy * len);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      };
      bolt(10, 1, color, 0.25);
      bolt(5, 0.8, color, 1);
      bolt(2, 0.4, '#ffffff', 1);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }

  private drawRock(r: Rock): void {
    const ctx = this.ctx;
    const rad = (ROCK[r.size]?.r ?? 20) * this.u;
    const fill = this.skinColor('rockFill', '#292524');
    const edge = this.skinColor('rock', '#a8a29e');
    ctx.save();
    ctx.translate(r.x, r.y);
    // Lit from the upper left whichever way the rock has turned.
    const lit = ctx.createLinearGradient(-rad, -rad, rad, rad);
    lit.addColorStop(0, mixHex(fill, edge, 0.62));
    lit.addColorStop(0.55, mixHex(fill, edge, 0.18));
    lit.addColorStop(1, fill);
    const at = (i: number, k: number): [number, number] => {
      const a = (i / r.shape.length) * TAU + r.angle;
      const d = rad * k * (r.shape[i % r.shape.length] ?? 1);
      return [Math.cos(a) * d, Math.sin(a) * d];
    };
    ctx.beginPath();
    r.shape.forEach((_, i) => ctx.lineTo(...at(i, 1)));
    ctx.closePath();
    ctx.fillStyle = lit;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2.5 * this.u;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // Craters: a dark hollow with a lit lower rim.
    for (let c = 0; c < (r.size === 1 ? 1 : 3); c++) {
      const [x, y] = at(c * 3 + 1, 0.5);
      const cr = rad * (0.13 + 0.07 * hash1(c + (r.shape[c] ?? 1) * 50));
      ctx.fillStyle = mixHex(fill, '#000000', 0.35);
      ctx.beginPath();
      ctx.arc(x, y, cr, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = mixHex(fill, edge, 0.7);
      ctx.lineWidth = 1.4 * this.u;
      ctx.beginPath();
      ctx.arc(x, y, cr, 0.1, 1.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The ship: swept wings, a glass cockpit, twin cannon and an engine that flickers. */
  private drawShip(): void {
    const ctx = this.ctx;
    const r = SHIP_R * this.u;
    const hull = this.skinColor('ship', '#e2e8f0');
    const laser = this.skinColor('laser', '#67e8f9');
    ctx.save();
    ctx.translate(this.W / 2, this.centerY());
    ctx.rotate(this.angle);
    const shape = (style: string, ...pts: [number, number][]) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      for (const [x, y] of pts) ctx.lineTo(x * r, y * r);
      ctx.closePath();
      ctx.fill();
    };
    const flame = 1.35 + 0.22 * Math.sin(this.time * 34) + 0.1 * Math.sin(this.time * 61);
    ctx.globalAlpha = 0.85;
    shape('#f97316', [-0.6, -0.26], [-flame, 0], [-0.6, 0.26]);
    shape('#fde68a', [-0.6, -0.13], [-0.6 - (flame - 0.6) * 0.55, 0], [-0.6, 0.13]);
    ctx.globalAlpha = 1;
    // Cannon barrels under the wings glow for a moment after each shot.
    const hot = Math.max(0, Math.min(1, this.fireT / FIRE_SEC));
    for (const side of [-1, 1]) {
      shape(
        mixHex('#64748b', laser, hot),
        [-0.1, side * 0.5],
        [0.62, side * 0.5],
        [0.62, side * 0.62],
        [-0.1, side * 0.62],
      );
      shape(
        mixHex(hull, '#000000', side < 0 ? 0.18 : 0.38),
        [0.42, side * 0.12],
        [-0.55, side * 0.95],
        [-0.95, side * 0.95],
        [-0.62, side * 0.18],
      );
      shape(laser, [-0.5, side * 0.84], [-0.62, side * 0.95], [-0.95, side * 0.95], [-0.86, side * 0.84]);
    }
    shape(hull, [1.3, 0], [0.45, 0.27], [-0.7, 0.24], [-0.7, -0.24], [0.45, -0.27]);
    shape(mixHex(hull, '#000000', 0.25), [1.3, 0], [0.45, 0.27], [-0.7, 0.24], [-0.7, 0]);
    ctx.fillStyle = mixHex(laser, '#0f172a', 0.35);
    ctx.beginPath();
    ctx.ellipse(r * 0.3, 0, r * 0.32, r * 0.14, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = mixHex(laser, '#ffffff', 0.5);
    ctx.beginPath();
    ctx.ellipse(r * 0.38, -r * 0.04, r * 0.14, r * 0.05, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}
