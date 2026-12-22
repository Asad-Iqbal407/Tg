import { TAU } from '../../core/math';
import { BaseGame } from '../base';
import { banner, fillRoundRect, hash1, progressBar, shade, text } from '../draw';
import { drawStatBar, mixHex, statBarHeight } from '../statbar';
import type { GameServices } from '../types';
import { bladesOf, bounceOff, boundsOf, HOLES, type Hole, inRect, type Pt, wallsOf } from './course';

const DESIGN_W = 600;
const BALL_R = 0.024;
const CUP_R = 0.042;
/** Fastest putt, in course units per second. */
const MAX_SPEED = 2.4;
const FRICTION = 1.05;
const SAND_FRICTION = 4.2;
const WALL_BOUNCE = 0.72;
const BUMPER_BOUNCE = 1.15;
/** A ball faster than this rattles over the cup instead of dropping in. */
const SINK_SPEED = 1.1;
const STOP_SPEED = 0.025;
const MAX_STROKES = 8;
const ACE_POINTS = 500;
const HOLE_POINTS = 100;
const SINK_SEC = 1.6;
/** Rough kept in view on every side of the hole, in course units. */
const MARGIN = 0.05;
/** A drag this long (as a share of the course width) is a full-power putt. */
const FULL_DRAG = 0.42;
const KEY_TURN = 2.2;
const CHARGE_RATE = 1.1;

interface View {
  /** Screen position of the course's origin, and logical px per course unit. */
  ox: number;
  oy: number;
  s: number;
}

/** Points for a hole: 100 for every stroke under par + 3, and a bonus for a hole in one. */
export function holePoints(strokes: number, par: number): number {
  return Math.max(0, par + 3 - strokes) * HOLE_POINTS + (strokes === 1 ? ACE_POINTS : 0);
}

/** Mini Golf: eighteen holes of putting. Pull back to aim, let go to putt, and finish each hole in as few strokes as you can. */
export class GolfGame extends BaseGame {
  private readonly u: number;
  private holeIndex = 0;
  private hole: Hole = HOLES[0] as Hole;
  private walls: [Pt, Pt][] = [];
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private last: Pt = [0, 0];
  private strokes = 0;
  private total = 0;
  private windAngle = 0;
  /** Seconds left of the drop into the cup, then the next hole. */
  private sinkT = 0;
  private drag: { x: number; y: number } | null = null;
  private aim = -Math.PI / 2;
  private power = 0;
  private charging = false;
  private chargeDir = 1;
  private shield = false;
  private bannerT = 1.6;

  constructor(services: GameServices) {
    super(services);
    this.u = this.W / DESIGN_W;
    this.shield = this.hasBoost('shield');
    for (const key of ['holes', 'aces', 'under']) this.addStat(key, 0);
    this.startHole(Math.min(HOLES.length, this.firstStage) - 1);
  }

  protected tick(dt: number): void {
    this.bannerT = Math.max(0, this.bannerT - dt);
    const w = this.hole.windmill;
    if (w) this.windAngle += w.speed * dt;
    if (this.isEnding) return;
    if (this.sinkT > 0) {
      this.sinkT -= dt;
      if (this.sinkT <= 0) this.nextHole();
      return;
    }
    if (this.moving()) this.roll(dt);
    else this.readAim(dt);
  }

  render(): void {
    const ctx = this.ctx;
    const v = this.view();
    ctx.save();
    ctx.translate(this.shake.x, this.shake.y);
    this.drawRough(v);
    this.drawHole(v);
    if (!this.moving() && this.sinkT <= 0 && !this.isEnding) this.drawAim(v);
    if (this.sinkT <= 0 || this.sinkT > SINK_SEC - 0.25) this.drawBall(v);
    this.particles.render(ctx);
    this.texts.render(ctx);
    ctx.restore();
    if (this.services.preview) return;
    drawStatBar(ctx, this.W, this.insets.top, this.u, [
      ['HOLE', `${this.holeIndex + 1} / ${HOLES.length}`],
      ['PAR', String(this.hole.par)],
      ['STROKES', String(this.strokes)],
    ]);
    const bottom = this.H - this.insets.bottom;
    text(
      ctx,
      `Total ${this.total} · Score ${Math.floor(this.score).toLocaleString('en-US')}`,
      this.W / 2,
      bottom - 20 * this.u,
      {
        size: Math.round(16 * this.u),
        align: 'center',
        color: 'rgba(255,255,255,0.8)',
        weight: 600,
      },
    );
    if (this.charging || this.drag) {
      progressBar(
        ctx,
        this.W * 0.25,
        bottom - 48 * this.u,
        this.W * 0.5,
        12 * this.u,
        this.power,
        this.power > 0.85 ? '#ef4444' : '#fde047',
      );
    }
    if (this.bannerT > 0) {
      banner(
        ctx,
        this.W,
        this.H,
        `HOLE ${this.holeIndex + 1}`,
        `${this.hole.name} · Par ${this.hole.par}`,
        1 - this.bannerT / 1.6,
      );
    }
  }

  /** Course units to screen: a uniform scale that fits the hole, with a margin of rough around it, below the HUD. */
  private view(): View {
    const b = boundsOf(this.hole);
    const top = this.insets.top + statBarHeight(this.u) + 8 * this.u;
    const bottom = this.H - this.insets.bottom - 64 * this.u;
    const w = b.x1 - b.x0 + MARGIN * 2;
    const h = b.y1 - b.y0 + MARGIN * 2;
    const s = Math.min(this.W / w, (bottom - top) / h);
    return {
      ox: this.W / 2 - ((b.x0 + b.x1) / 2) * s,
      oy: (top + bottom) / 2 - ((b.y0 + b.y1) / 2) * s,
      s,
    };
  }

  private startHole(i: number): void {
    this.holeIndex = i;
    this.reach(i + 1);
    this.hole = HOLES[i] as Hole;
    this.walls = wallsOf(this.hole);
    [this.x, this.y] = this.hole.tee;
    this.last = this.hole.tee;
    this.vx = 0;
    this.vy = 0;
    this.strokes = 0;
    this.aim = Math.atan2(this.hole.cup[1] - this.y, this.hole.cup[0] - this.x);
    this.bannerT = 1.6;
    this.windAngle = 0;
  }

  private moving(): boolean {
    return Math.hypot(this.vx, this.vy) > 0;
  }

  /**
   * Aiming: pull back anywhere on the screen and let go to putt, like a slingshot (the putt goes the opposite way to
   * the pull). On a keyboard, ← → turn the aim and holding Space charges the power. Card art putts straight at the cup.
   */
  private readAim(dt: number): void {
    const p = this.input.pointer;
    const v = this.view();
    if (this.services.preview) {
      if (this.time > 0.3) this.putt(Math.atan2(this.hole.cup[1] - this.y, this.hole.cup[0] - this.x), 0.55);
      return;
    }
    if (p.pressed) this.drag = { x: p.x, y: p.y };
    if (this.drag && p.down) {
      const dx = this.drag.x - p.x;
      const dy = this.drag.y - p.y;
      const len = Math.hypot(dx, dy);
      if (len > 4 * this.u) this.aim = Math.atan2(dy, dx);
      this.power = Math.min(1, len / (FULL_DRAG * v.s));
    }
    if (this.drag && !p.down) {
      this.drag = null;
      if (this.power > 0.05) this.putt(this.aim, this.power);
      this.power = 0;
      return;
    }
    this.aim += this.input.axisX() * KEY_TURN * dt;
    if (this.input.isDown('primary')) {
      this.charging = true;
      this.power += this.chargeDir * CHARGE_RATE * dt;
      if (this.power >= 1 || this.power <= 0) {
        this.chargeDir = -this.chargeDir;
        this.power = Math.max(0, Math.min(1, this.power));
      }
    } else if (this.charging) {
      this.charging = false;
      this.chargeDir = 1;
      if (this.power > 0.05) this.putt(this.aim, this.power);
      this.power = 0;
    }
  }

  private putt(angle: number, power: number): void {
    this.last = [this.x, this.y];
    this.vx = Math.cos(angle) * power * MAX_SPEED;
    this.vy = Math.sin(angle) * power * MAX_SPEED;
    this.strokes++;
    this.audio.play('hit', { volume: 0.5 + power * 0.5 });
    this.services.haptic(15);
  }

  /** Rolls the ball in small steps: friction, walls, bumpers, the windmill, water and the cup. */
  private roll(dt: number): void {
    const speed = Math.hypot(this.vx, this.vy);
    const steps = Math.max(1, Math.ceil((speed * dt) / (BALL_R * 0.5)));
    const h = dt / steps;
    for (let i = 0; i < steps && this.moving(); i++) {
      const sand = this.hole.sand.some((r) => inRect(r, this.x, this.y));
      const sp = Math.hypot(this.vx, this.vy);
      const slow = Math.max(0, sp - (sand ? SAND_FRICTION : FRICTION) * h);
      if (slow < STOP_SPEED) {
        this.vx = 0;
        this.vy = 0;
        this.stopped();
        return;
      }
      this.vx *= slow / sp;
      this.vy *= slow / sp;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.collide();
      if (this.hole.water.some((r) => inRect(r, this.x, this.y))) {
        this.splash();
        return;
      }
      if (this.cupCheck()) return;
    }
  }

  private collide(): void {
    const segs = [...this.walls, ...(this.hole.windmill ? bladesOf(this.hole.windmill, this.windAngle) : [])];
    for (const [a, b] of segs) {
      const hit = bounceOff(this.x, this.y, this.vx, this.vy, BALL_R, a, b, WALL_BOUNCE);
      if (!hit) continue;
      const loud = Math.abs(hit.vx - this.vx) + Math.abs(hit.vy - this.vy) > 0.3;
      Object.assign(this, { x: hit.x, y: hit.y, vx: hit.vx, vy: hit.vy });
      if (loud) this.audio.play('click', { volume: 0.4 });
    }
    for (const bm of this.hole.bumpers) {
      const dx = this.x - bm.x;
      const dy = this.y - bm.y;
      const d = Math.hypot(dx, dy);
      const reach = bm.r + BALL_R;
      if (d >= reach || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      this.x = bm.x + nx * reach;
      this.y = bm.y + ny * reach;
      const vn = this.vx * nx + this.vy * ny;
      if (vn < 0) {
        this.vx -= (1 + BUMPER_BOUNCE) * vn * nx;
        this.vy -= (1 + BUMPER_BOUNCE) * vn * ny;
        const sp = Math.hypot(this.vx, this.vy);
        if (sp > MAX_SPEED) {
          this.vx *= MAX_SPEED / sp;
          this.vy *= MAX_SPEED / sp;
        }
        this.audio.play('bump', { volume: 0.6 });
      }
    }
  }

  /** In the cup: slow enough drops in; too fast rattles over the hole and carries on, a little slower. */
  private cupCheck(): boolean {
    const [cx, cy] = this.hole.cup;
    const d = Math.hypot(this.x - cx, this.y - cy);
    if (d > CUP_R) return false;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > SINK_SPEED) {
      this.vx *= 0.8;
      this.vy *= 0.8;
      return false;
    }
    this.sink();
    return true;
  }

  private sink(): void {
    [this.x, this.y] = this.hole.cup;
    this.vx = 0;
    this.vy = 0;
    const counted = this.hasBoost('head-start') ? Math.max(1, this.strokes - 1) : this.strokes;
    this.finishHole(counted);
  }

  private finishHole(strokes: number): void {
    const par = this.hole.par;
    const points = holePoints(strokes, par);
    this.score += points;
    this.total += strokes;
    this.addStat('holes');
    if (strokes === 1) {
      this.addStat('aces');
      this.coins += 3;
    }
    if (strokes < par) {
      this.addStat('under');
      this.coins++;
    }
    const label =
      strokes === 1
        ? 'HOLE IN ONE!'
        : strokes <= par - 2
          ? 'EAGLE!'
          : strokes === par - 1
            ? 'BIRDIE!'
            : strokes === par
              ? 'PAR'
              : strokes === par + 1
                ? 'BOGEY'
                : `${strokes - par} OVER PAR`;
    const v = this.view();
    this.texts.add(
      v.ox + v.s / 2,
      v.oy + v.s * 0.7,
      // A hole played out at the stroke limit pays nothing, so there is nothing to add.
      points > 0 ? `${label}  +${points}` : label,
      strokes <= par ? '#fde047' : '#ffffff',
      26 * this.u,
      1.5,
    );
    this.particles.emit({
      x: v.ox + this.hole.cup[0] * v.s,
      y: v.oy + this.hole.cup[1] * v.s,
      count: strokes <= par ? 30 : 10,
      speed: 200 * this.u,
      life: 0.7,
      size: 3,
      colors: ['#fde047', '#ffffff', '#4ade80'],
    });
    this.audio.play(strokes < par ? 'win' : 'coin');
    this.sinkT = SINK_SEC;
  }

  /** The ball has stopped. Too many strokes on a hole and it is picked up at the limit. */
  private stopped(): void {
    if (this.strokes >= MAX_STROKES) this.finishHole(MAX_STROKES);
  }

  /** Into the water: the ball goes back to where it was putted from, a stroke added (the shield waives one). */
  private splash(): void {
    const v = this.view();
    this.particles.emit({
      x: v.ox + this.x * v.s,
      y: v.oy + this.y * v.s,
      count: 18,
      speed: 140 * this.u,
      life: 0.5,
      size: 3,
      colors: ['#bfdbfe', '#ffffff'],
    });
    this.audio.play('pop');
    [this.x, this.y] = this.last;
    this.vx = 0;
    this.vy = 0;
    if (this.shield) {
      this.shield = false;
      this.texts.add(
        v.ox + this.x * v.s,
        v.oy + this.y * v.s - 30 * this.u,
        'FREE DROP',
        '#67e8f9',
        20 * this.u,
        1.1,
      );
    } else {
      this.strokes++;
      this.texts.add(
        v.ox + this.x * v.s,
        v.oy + this.y * v.s - 30 * this.u,
        'SPLASH +1',
        '#93c5fd',
        20 * this.u,
        1.1,
      );
    }
    this.stopped();
  }

  private nextHole(): void {
    if (this.holeIndex + 1 >= HOLES.length) {
      this.audio.play('win');
      this.endGame(0.6, false);
      return;
    }
    this.startHole(this.holeIndex + 1);
  }

  /** The rough around the hole: mown light and dark, with bushes, flowers and stones that differ from hole to hole. */
  private drawRough(v: View): void {
    const ctx = this.ctx;
    const u = this.u;
    const bg = this.skinColor('bg', '#14532d');
    ctx.fillStyle = bg;
    ctx.fillRect(-20, -20, this.W + 40, this.H + 40);
    ctx.fillStyle = mixHex(bg, '#ffffff', 0.05);
    for (let k = -8; k < 16; k += 2) {
      ctx.beginPath();
      ctx.moveTo(k * 70 * u, -20);
      ctx.lineTo((k + 1) * 70 * u, -20);
      ctx.lineTo((k + 1) * 70 * u + this.H * 0.45, this.H + 20);
      ctx.lineTo(k * 70 * u + this.H * 0.45, this.H + 20);
      ctx.fill();
    }
    const felt = this.skinColor('felt', '#22c55e');
    for (let k = 0; k < 90; k++) {
      const n = k + this.holeIndex * 131;
      const x = hash1(n) * this.W;
      const y = hash1(n + 500) * this.H;
      // Plants keep clear of the playing area and its border.
      if (this.nearCourse((x - v.ox) / v.s, (y - v.oy) / v.s)) continue;
      const size = (0.7 + hash1(n + 900) * 0.7) * u;
      if (k % 3 === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(x + 5 * size, y + 9 * size, 22 * size, 14 * size, 0, 0, TAU);
        ctx.fill();
        for (const [dx, dy, r, t] of [
          [-9, 3, 13, 0.1],
          [10, 4, 12, 0.18],
          [0, -6, 15, 0.3],
        ] as const) {
          ctx.fillStyle = mixHex(bg, felt, t + 0.12);
          ctx.beginPath();
          ctx.arc(x + dx * size, y + dy * size, r * size, 0, TAU);
          ctx.fill();
        }
      } else if (k % 3 === 1) {
        ctx.fillStyle = k % 2 === 0 ? this.skinColor('flag', '#ef4444') : '#fef9c3';
        for (let f = 0; f < 5; f++) {
          ctx.beginPath();
          ctx.arc(x + Math.cos(f * 1.257) * 4 * size, y + Math.sin(f * 1.257) * 4 * size, 2.6 * size, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(x, y, 2.2 * size, 0, TAU);
        ctx.fill();
      } else {
        ctx.strokeStyle = mixHex(bg, felt, 0.4);
        ctx.lineWidth = 2 * u;
        ctx.beginPath();
        for (let b = -1; b <= 1; b++) {
          ctx.moveTo(x + b * 2.5 * size, y);
          ctx.lineTo(x + b * 6 * size, y - 10 * size);
        }
        ctx.stroke();
      }
    }
  }

  /** Whether a point (course units) is inside the hole or close to its edge. */
  private nearCourse(x: number, y: number): boolean {
    let inside = false;
    const o = this.hole.outline;
    for (let i = 0; i < o.length; i++) {
      const [ax, ay] = o[i] as Pt;
      const [bx, by] = o[(i + 1) % o.length] as Pt;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2));
      if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < 0.075) return true;
    }
    return inside;
  }

  private drawHole(v: View): void {
    const ctx = this.ctx;
    const u = this.u;
    const P = (p: Pt): [number, number] => [v.ox + p[0] * v.s, v.oy + p[1] * v.s];
    const h = this.hole;
    const path = (poly: readonly Pt[], dx = 0, dy = 0) => {
      ctx.beginPath();
      poly.forEach((p) => {
        const [x, y] = P(p);
        ctx.lineTo(x + dx, y + dy);
      });
      ctx.closePath();
    };
    const wall = this.skinColor('wall', '#78350f');
    const felt = this.skinColor('felt', '#22c55e');
    ctx.lineJoin = 'round';
    // The course stands a little proud of the ground.
    path(h.outline, 5 * u, 9 * u);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 14 * u;
    ctx.fill();
    ctx.stroke();
    ctx.save();
    path(h.outline);
    ctx.clip();
    // Felt, mown in a checker.
    ctx.fillStyle = felt;
    ctx.fillRect(v.ox, v.oy, v.s, v.s * 1.4);
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    for (let row = 0; row < 14; row++)
      for (let col = row % 2; col < 10; col += 2)
        ctx.fillRect(v.ox + col * 0.1 * v.s, v.oy + row * 0.1 * v.s, 0.1 * v.s, 0.1 * v.s);
    h.sand.forEach((r, n) => {
      const [x0, y0] = P([r.x0, r.y0]);
      const [x1, y1] = P([r.x1, r.y1]);
      const sand = this.skinColor('sand', '#fde68a');
      ctx.fillStyle = mixHex(sand, '#78350f', 0.28);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = sand;
      ctx.fillRect(x0, y0 + 5 * u, x1 - x0, y1 - y0 - 5 * u);
      ctx.fillStyle = mixHex(sand, '#78350f', 0.2);
      for (let k = 0; k < 46; k++)
        ctx.fillRect(
          x0 + hash1(k + n * 60) * (x1 - x0),
          y0 + 8 * u + hash1(k + n * 60 + 30) * (y1 - y0 - 10 * u),
          2.4 * u,
          2.4 * u,
        );
    });
    for (const r of h.water) {
      const [x0, y0] = P([r.x0, r.y0]);
      const [x1, y1] = P([r.x1, r.y1]);
      const water = this.skinColor('water', '#3b82f6');
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, mixHex(water, '#000000', 0.35));
      g.addColorStop(0.25, water);
      g.addColorStop(1, mixHex(water, '#ffffff', 0.15));
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2.4 * u;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const wy = y0 + ((k + 0.7) / 4.4) * (y1 - y0);
        const wx = x0 + (0.12 + hash1(k + 3) * 0.45) * (x1 - x0) + Math.sin(this.time * 1.6 + k * 2) * 7 * u;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + 10 * u, wy - 5 * u, wx + 20 * u, wy);
        ctx.quadraticCurveTo(wx + 30 * u, wy + 5 * u, wx + 40 * u, wy);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 3 * u;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.lineCap = 'butt';
    }
    // The tee mat.
    const [tx, ty] = P(h.tee);
    fillRoundRect(ctx, tx - 34 * u, ty - 22 * u, 68 * u, 44 * u, 8 * u, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const side of [-1, 1]) ctx.fillRect(tx + side * 27 * u - 2 * u, ty - 12 * u, 4 * u, 24 * u);
    // The border's shadow on the felt.
    path(h.outline, 0, 7 * u);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 12 * u;
    ctx.stroke();
    ctx.restore();
    const timber = (draw: () => void) => {
      draw();
      ctx.strokeStyle = mixHex(wall, '#000000', 0.35);
      ctx.lineWidth = 13 * u;
      ctx.stroke();
      ctx.strokeStyle = wall;
      ctx.lineWidth = 9 * u;
      ctx.stroke();
      ctx.strokeStyle = mixHex(wall, '#ffffff', 0.35);
      ctx.lineWidth = 2 * u;
      ctx.stroke();
    };
    for (const b of h.blocks) {
      path(b, 3 * u, 8 * u);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fill();
      path(b);
      ctx.fillStyle = mixHex(wall, '#ffffff', 0.12);
      ctx.fill();
      timber(() => path(b));
    }
    timber(() => path(h.outline));
    for (const bm of h.bumpers) {
      const [x, y] = P([bm.x, bm.y]);
      const r = bm.r * v.s;
      for (const [k, dy, color] of [
        [1, 6 * u, 'rgba(0,0,0,0.28)'],
        [1, 0, '#b91c1c'],
        [0.86, -2 * u, '#ef4444'],
        [0.56, -2 * u, '#fecaca'],
        [0.32, -2 * u, '#ef4444'],
      ] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y + dy, r * k, 0, TAU);
        ctx.fill();
      }
    }
    this.drawCup(...P(h.cup), CUP_R * v.s);
    if (h.windmill) this.drawWindmill(h.windmill, P);
  }

  /** The cup and its flag, which waves a little. */
  private drawCup(cx: number, cy: number, r: number): void {
    const ctx = this.ctx;
    const u = this.u;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.12, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#021a0c';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.45, r * 0.7, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(cx - 2 * u, cy - 78 * u, 4 * u, 80 * u);
    const wave = Math.sin(this.time * 3.2) * 4 * u;
    ctx.fillStyle = this.skinColor('flag', '#ef4444');
    ctx.beginPath();
    ctx.moveTo(cx + 2 * u, cy - 78 * u);
    ctx.quadraticCurveTo(cx + 20 * u, cy - 78 * u + wave, cx + 44 * u, cy - 63 * u);
    ctx.quadraticCurveTo(cx + 20 * u, cy - 52 * u + wave, cx + 2 * u, cy - 48 * u);
    ctx.fill();
  }

  /** Four sails on a little round mill; only the sails are solid. */
  private drawWindmill(w: NonNullable<Hole['windmill']>, P: (p: Pt) => [number, number]): void {
    const ctx = this.ctx;
    const u = this.u;
    const [wx, wy] = P([w.x, w.y]);
    const blades = bladesOf(w, this.windAngle).map(([a, b]) => [P(a), P(b)] as const);
    ctx.lineCap = 'round';
    const sails = (dy: number, width: number, style: string) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width * u;
      for (const [a, b] of blades) {
        ctx.beginPath();
        ctx.moveTo(a[0], a[1] + dy);
        ctx.lineTo(b[0], b[1] + dy);
        ctx.stroke();
      }
    };
    sails(8 * u, 13, 'rgba(0,0,0,0.25)');
    sails(0, 13, '#cbd5e1');
    sails(-1 * u, 8, '#ffffff');
    ctx.lineCap = 'butt';
    for (const [r, color] of [
      [19, '#7f1d1d'],
      [16, '#dc2626'],
      [6, '#fde047'],
    ] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(wx, wy, r * u, 0, TAU);
      ctx.fill();
    }
  }

  private drawBall(v: View): void {
    const ctx = this.ctx;
    const x = v.ox + this.x * v.s;
    const y = v.oy + this.y * v.s;
    const r = BALL_R * v.s;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.3, y + r * 0.5, r, r * 0.6, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.skinColor('ball', '#ffffff');
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = shade(this.skinColor('ball', '#ffffff'), -0.3);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  /** The aim: a dotted line from the ball, longer with more power. */
  private drawAim(v: View): void {
    const ctx = this.ctx;
    const x = v.ox + this.x * v.s;
    const y = v.oy + this.y * v.s;
    const len = (0.08 + 0.32 * this.power) * v.s;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let k = 1; k <= 7; k++) {
      const t = (k / 7) * len;
      ctx.beginPath();
      ctx.arc(x + Math.cos(this.aim) * t, y + Math.sin(this.aim) * t, 3 * this.u * (1 - k / 10), 0, TAU);
      ctx.fill();
    }
  }
}
