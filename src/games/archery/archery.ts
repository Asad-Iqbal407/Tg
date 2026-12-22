import { clamp, TAU } from '../../core/math';
import { BaseGame } from '../base';
import { fillRoundRect, hash1, progressBar, text } from '../draw';
import { drawStatBar, mixHex, statBarHeight } from '../statbar';
import type { GameServices } from '../types';

const DESIGN_W = 600;
const GRAVITY = 900;
const MIN_SPEED = 650;
const MAX_SPEED = 1500;
const FULL_DRAW = 0.45;
const TARGET_H = 150;
const MISSES = 3;
const MOVING_FROM = 5;
const CALM_SHOTS = 5;
const KEY_TURN = 1.4;
const CHARGE_RATE = 0.9;
const HIT_PAUSE = 0.9;

/** Ring score (10 down to 1) for an arrow `offset` from the centre of a face `half` tall each way; 0 is a miss. */
export function ringScore(offset: number, half: number): number {
  const t = Math.abs(offset) / half;
  if (t >= 1) return 0;
  return 10 - Math.floor(t * 10);
}

interface Arrow {
  x: number;
  y: number;
  vx: number;
  vy: number;
  stuck: boolean;
  /** Where it stuck, relative to the target's centre. */
  dy: number;
}

/** Archery: pull back to draw, mind the wind, and hit the target. Three misses and the contest is over. */
export class ArcheryGame extends BaseGame {
  private readonly u: number;
  private arrow: Arrow | null = null;
  private drawFrom: { x: number; y: number } | null = null;
  private aim = -0.3;
  private power = 0;
  private charging = false;
  private targetY = 0;
  private wind = 0;
  private shots = 0;
  private misses = 0;
  private allowed: number;
  private streak = 0;
  private pauseT = 0;
  private pendingNext = false;
  /** How far the wind has carried the clouds, design px. */
  private drift = 0;

  constructor(services: GameServices) {
    super(services);
    this.u = this.W / DESIGN_W;
    this.allowed = MISSES + (this.hasBoost('shield') ? 1 : 0);
    for (const key of ['hits', 'bullseyes']) this.addStat(key, 0);
    this.newTarget();
  }

  protected tick(dt: number): void {
    this.drift += (this.wind * 0.35 + 3) * dt;
    // A stuck arrow rides along with a moving target.
    if (this.arrow?.stuck) this.arrow.y = this.targetCentre() + this.arrow.dy;
    if (this.isEnding) return;
    if (this.pauseT > 0) {
      this.pauseT -= dt;
      if (this.pauseT <= 0 && this.pendingNext) {
        this.pendingNext = false;
        this.arrow = null;
        this.newTarget();
      }
      return;
    }
    if (this.arrow && !this.arrow.stuck) this.fly(dt);
    else if (!this.arrow) this.readDraw(dt);
  }

  render(): void {
    const ctx = this.ctx;
    const ground = this.groundY();
    this.drawScene(ground);
    ctx.save();
    ctx.translate(this.shake.x, this.shake.y);
    this.drawWindsock();
    this.drawTarget();
    this.drawArcher();
    if (this.arrow)
      this.drawArrow(
        this.arrow.x,
        this.arrow.y,
        this.arrow.stuck ? 0 : Math.atan2(this.arrow.vy, this.arrow.vx),
      );
    else if (this.drawFrom || this.charging) this.drawGuide();
    this.particles.render(ctx);
    this.texts.render(ctx);
    ctx.restore();
    if (this.services.preview) return;
    drawStatBar(ctx, this.W, this.insets.top, this.u, [
      ['SCORE', Math.floor(this.score).toLocaleString('en-US')],
      ['ARROW', String(this.shots + (this.arrow ? 0 : 1))],
      ['MISSES', `${this.misses}/${this.allowed}`],
    ]);
    this.drawWind();
    if (this.drawFrom || this.charging)
      progressBar(
        ctx,
        this.W * 0.25,
        this.H - this.insets.bottom - 40 * this.u,
        this.W * 0.5,
        12 * this.u,
        this.power,
        this.power > 0.9 ? '#ef4444' : '#fde047',
      );
    if (this.shots === 0 && !this.drawFrom) {
      text(ctx, 'PULL BACK, LET GO', this.W / 2, ground * 0.42, {
        size: Math.round(36 * this.u),
        align: 'center',
      });
      text(ctx, 'The longer the pull, the harder the shot', this.W / 2, ground * 0.42 + 36 * this.u, {
        size: Math.round(20 * this.u),
        align: 'center',
        weight: 700,
      });
    }
  }

  private groundY(): number {
    return this.H - this.insets.bottom - 110 * this.u;
  }

  private bow(): [number, number] {
    return [70 * this.u, this.groundY() - 70 * this.u];
  }

  private targetX(): number {
    return this.W - 50 * this.u;
  }

  /** The target's centre now: from MOVING_FROM shots on it bobs up and down. */
  private targetCentre(): number {
    if (this.shots < MOVING_FROM) return this.targetY;
    const amp = Math.min(160, 40 + (this.shots - MOVING_FROM) * 12) * this.u;
    return this.targetY + Math.sin(this.time * 1.4) * amp;
  }

  private newTarget(): void {
    const top = this.insets.top + statBarHeight(this.u) + 60 * this.u + TARGET_H * this.u;
    const bottom = this.groundY() - TARGET_H * 0.5 * this.u;
    this.targetY = this.rng.range(top, bottom);
    const calm = this.hasBoost('head-start') && this.shots < CALM_SHOTS;
    this.wind = calm ? 0 : this.rng.range(-1, 1) * Math.min(160, 40 + this.shots * 12);
  }

  /**
   * Drawing the bow: press anywhere and pull back; the arrow flies the opposite way, harder the further you pull. On a
   * keyboard ↑ ↓ set the angle and holding Space draws. Card art shoots a fixed lob.
   */
  private readDraw(dt: number): void {
    const p = this.input.pointer;
    if (this.services.preview) {
      if (this.time > 0.3) this.loose(-0.42, 0.72);
      return;
    }
    if (p.pressed) this.drawFrom = { x: p.x, y: p.y };
    if (this.drawFrom && p.down) {
      const dx = this.drawFrom.x - p.x;
      const dy = this.drawFrom.y - p.y;
      const len = Math.hypot(dx, dy);
      if (len > 6 * this.u) this.aim = clamp(Math.atan2(dy, dx), -1.45, 0.6);
      this.power = Math.min(1, len / (FULL_DRAW * this.W));
    } else if (this.drawFrom) {
      this.drawFrom = null;
      if (this.power > 0.08) this.loose(this.aim, this.power);
      this.power = 0;
      return;
    }
    this.aim = clamp(this.aim + this.input.axisY() * KEY_TURN * dt, -1.45, 0.6);
    if (this.input.isDown('primary')) {
      this.charging = true;
      this.power = Math.min(1, this.power + CHARGE_RATE * dt);
    } else if (this.charging) {
      this.charging = false;
      this.loose(this.aim, this.power);
      this.power = 0;
    }
  }

  private loose(angle: number, power: number): void {
    const [bx, by] = this.bow();
    const speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * power) * this.u;
    this.arrow = {
      x: bx,
      y: by,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      stuck: false,
      dy: 0,
    };
    this.shots++;
    this.audio.play('whoosh', { volume: 0.6 });
  }

  private fly(dt: number): void {
    const a = this.arrow;
    if (!a) return;
    const prevX = a.x;
    a.vy += GRAVITY * this.u * dt;
    a.vx += this.wind * this.u * dt;
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    const tx = this.targetX();
    if (prevX < tx && a.x >= tx) {
      // Where it crossed the target's face.
      const f = (tx - prevX) / (a.x - prevX || 1);
      const y = a.y - a.vy * dt * (1 - f);
      const cy = this.targetCentre();
      const ring = ringScore(y - cy, (TARGET_H * this.u) / 2);
      if (ring > 0) {
        a.x = tx;
        a.y = y;
        a.stuck = true;
        a.dy = y - cy;
        this.hit(ring);
        return;
      }
    }
    if (a.y > this.groundY() || a.x > this.W + 40 * this.u || a.x < -40 * this.u || a.y > this.H) this.miss();
  }

  private hit(ring: number): void {
    this.streak = ring === 10 ? this.streak + 1 : 0;
    const bonus = ring === 10 ? 10 * this.streak : 0;
    this.score += ring * 10 + bonus;
    this.addStat('hits');
    if (ring === 10) {
      this.addStat('bullseyes');
      this.coins++;
    }
    const a = this.arrow;
    if (a) {
      this.texts.add(
        a.x - 30 * this.u,
        a.y - 30 * this.u,
        ring === 10 ? `BULLSEYE! +${100 + bonus}` : `+${ring * 10}`,
        ring === 10 ? '#facc15' : '#ffffff',
        24 * this.u,
        1,
      );
      this.particles.emit({
        x: a.x,
        y: a.y,
        count: ring === 10 ? 24 : 8,
        speed: 160 * this.u,
        life: 0.5,
        size: 3,
        colors: ['#fde047', '#ffffff', '#ef4444'],
      });
    }
    this.audio.play(ring === 10 ? 'reward' : 'hit');
    this.services.haptic(15);
    this.pauseT = HIT_PAUSE;
    this.pendingNext = true;
  }

  /** The arrow missed. Three misses (four with the shield) end the contest. */
  private miss(): void {
    this.misses++;
    this.streak = 0;
    this.audio.play('bump', { volume: 0.5 });
    const a = this.arrow;
    if (a)
      this.texts.add(
        clamp(a.x, 60 * this.u, this.W - 60 * this.u),
        clamp(a.y, 120 * this.u, this.groundY()) - 30 * this.u,
        'MISS',
        '#ef4444',
        24 * this.u,
        0.9,
      );
    if (this.misses >= this.allowed) {
      this.arrow = null;
      this.endGame(1.2);
      return;
    }
    this.pauseT = HIT_PAUSE * 0.6;
    this.pendingNext = true;
  }

  /** Sky, sun, clouds blown along by the wind, two lines of hills, a far wood and the mown range. */
  private drawScene(ground: number): void {
    const ctx = this.ctx;
    const u = this.u;
    const sky1 = this.skinColor('sky1', '#7dd3fc');
    const sky2 = this.skinColor('sky2', '#e0f2fe');
    const grass = this.skinColor('grass', '#4ade80');
    const g = ctx.createLinearGradient(0, 0, 0, ground);
    g.addColorStop(0, sky1);
    g.addColorStop(1, sky2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, ground + 2);
    const sunY = this.insets.top + statBarHeight(u) + 110 * u;
    for (const [r, a] of [
      [74, 0.22],
      [38, 0.95],
    ] as const) {
      ctx.fillStyle = `rgba(255,251,235,${a})`;
      ctx.beginPath();
      ctx.arc(this.W * 0.24, sunY, r * u, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    const span = this.W + 200 * u;
    for (let k = 0; k < 4; k++) {
      const raw = (k * 0.29 + hash1(k + 2) * 0.12) * span + this.drift * u * (0.7 + hash1(k) * 0.6);
      const x = (((raw % span) + span) % span) - 150 * u;
      const y = ground * (0.2 + hash1(k + 11) * 0.36);
      const c = (0.8 + hash1(k + 5) * 0.6) * u;
      ctx.beginPath();
      ctx.arc(x + 24 * c, y, 17 * c, 0, TAU);
      ctx.arc(x + 52 * c, y - 12 * c, 26 * c, 0, TAU);
      ctx.arc(x + 82 * c, y, 19 * c, 0, TAU);
      ctx.rect(x + 22 * c, y - 2 * c, 62 * c, 19 * c);
      ctx.fill();
    }
    const range = (height: number, wave: number, phase: number, tone: string) => {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(0, ground + 2);
      for (let x = 0; x <= this.W + 20 * u; x += 20 * u) {
        const t = x / u;
        ctx.lineTo(
          x,
          ground - (height + wave * Math.sin(t * 0.011 + phase) + wave * 0.4 * Math.sin(t * 0.027)) * u,
        );
      }
      ctx.lineTo(this.W + 20 * u, ground + 2);
      ctx.fill();
    };
    range(150, 42, 0.6, mixHex(sky2, grass, 0.28));
    range(88, 26, 3.4, mixHex(sky2, grass, 0.5));
    // The wood at the end of the range.
    ctx.fillStyle = mixHex(mixHex(grass, '#052e16', 0.42), sky2, 0.18);
    for (let k = 0; k < 22; k++) {
      const x = ((k + hash1(k + 31) * 0.7) / 21) * this.W;
      const h = (34 + hash1(k + 17) * 40) * u;
      ctx.beginPath();
      if (k % 3 === 0) {
        ctx.moveTo(x - 17 * u, ground);
        ctx.lineTo(x, ground - h * 1.35);
        ctx.lineTo(x + 17 * u, ground);
      } else ctx.ellipse(x, ground - h * 0.42, 21 * u, h * 0.62, 0, 0, TAU);
      ctx.fill();
    }
    const field = ctx.createLinearGradient(0, ground, 0, this.H);
    field.addColorStop(0, grass);
    field.addColorStop(1, mixHex(grass, '#052e16', 0.5));
    ctx.fillStyle = field;
    ctx.fillRect(0, ground, this.W, this.H - ground);
    ctx.fillStyle = mixHex(grass, '#ffffff', 0.35);
    ctx.fillRect(0, ground, this.W, 3 * u);
    ctx.strokeStyle = mixHex(grass, '#052e16', 0.35);
    ctx.lineWidth = 2.5 * u;
    ctx.beginPath();
    for (let k = 0; k < 34; k++) {
      const x = hash1(k + 71) * this.W;
      const y = ground + (20 + hash1(k + 101) * 86) * u;
      const lean = clamp(this.wind / 160, -1, 1) * 6 * u;
      for (let b = -1; b <= 1; b++) {
        ctx.moveTo(x + b * 3 * u, y);
        ctx.lineTo(x + b * 6 * u + lean, y - (11 - Math.abs(b) * 3) * u);
      }
    }
    ctx.stroke();
  }

  /** A windsock halfway down the range: it hangs limp in still air and streams out flat in a strong wind. */
  private drawWindsock(): void {
    const ctx = this.ctx;
    const u = this.u;
    const x = this.W * 0.56;
    const top = this.groundY() - 128 * u;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4 * u;
    ctx.beginPath();
    ctx.moveTo(x, this.groundY());
    ctx.lineTo(x, top);
    ctx.stroke();
    const pull = clamp(Math.abs(this.wind) / 110, 0, 1);
    const flutter = Math.sin(this.time * (5 + pull * 9)) * (0.05 + pull * 0.07);
    ctx.save();
    ctx.translate(x, top + 5 * u);
    if (this.wind < 0) ctx.scale(-1, 1);
    ctx.rotate((1 - pull) * 1.35 + flutter);
    for (let k = 0; k < 5; k++) {
      const a = 9 - k * 1.1;
      const b = 9 - (k + 1) * 1.1;
      ctx.fillStyle = k % 2 === 0 ? '#f97316' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(k * 13 * u, -a * u);
      ctx.lineTo((k + 1) * 13 * u, -b * u);
      ctx.lineTo((k + 1) * 13 * u, b * u);
      ctx.lineTo(k * 13 * u, a * u);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A round straw target on a wooden stand, turned a little toward the archer. */
  private drawTarget(): void {
    const ctx = this.ctx;
    const u = this.u;
    const x = this.targetX();
    const cy = this.targetCentre();
    const half = (TARGET_H * u) / 2;
    const ground = this.groundY();
    ctx.fillStyle = 'rgba(5,46,22,0.3)';
    ctx.beginPath();
    ctx.ellipse(x + 12 * u, ground + 5 * u, 40 * u, 7 * u, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 8 * u;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 14 * u, cy);
    ctx.lineTo(x + 14 * u, ground);
    ctx.moveTo(x + 16 * u, cy + half * 0.4);
    ctx.lineTo(x + 38 * u, ground);
    ctx.stroke();
    ctx.lineCap = 'butt';
    const face = 24 * u;
    // The straw behind the face.
    ctx.fillStyle = '#b7843f';
    ctx.beginPath();
    ctx.ellipse(x + 13 * u, cy, face + 2 * u, half + 5 * u, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#d9a860';
    ctx.beginPath();
    ctx.ellipse(x + 3 * u, cy, face + 3 * u, half + 5 * u, 0, 0, TAU);
    ctx.fill();
    const rings = ['#f8fafc', '#1f2937', '#3b82f6', '#ef4444', '#facc15'];
    rings.forEach((colour, k) => {
      const r = 1 - k * 0.2;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(x, cy, face * r, half * r, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,0.25)';
      ctx.lineWidth = 1.2 * u;
      ctx.beginPath();
      ctx.ellipse(x, cy, face * (r - 0.1), half * (r - 0.1), 0, 0, TAU);
      ctx.stroke();
    });
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(x, cy, 1.8 * u, 3 * u, 0, 0, TAU);
    ctx.fill();
  }

  /** The archer in a tunic and feathered cap; both arms follow the bow as it is aimed and drawn. */
  private drawArcher(): void {
    const ctx = this.ctx;
    const u = this.u;
    const [bx, by] = this.bow();
    const ground = this.groundY();
    const cloth = this.skinColor('archer', '#1e3a8a');
    const dark = mixHex(cloth, '#000000', 0.4);
    const light = mixHex(cloth, '#ffffff', 0.28);
    const skin = '#f2bd8c';
    const aim = this.arrow && !this.arrow.stuck ? 0 : this.aim;
    const pull = this.arrow ? 0 : this.power * 26 * u;
    const cos = Math.cos(aim);
    const sin = Math.sin(aim);
    const cx = bx - 30 * u;
    const shoulder = by + 2 * u;
    const hip = by + 34 * u;
    const limb = (color: string, width: number, ...pts: [number, number][]) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * u;
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(5,46,22,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, ground + 4 * u, 34 * u, 6 * u, 0, 0, TAU);
    ctx.fill();
    // Legs in a side stance, and boots.
    limb('#57534e', 9, [cx - 3 * u, hip], [cx - 12 * u, ground - 6 * u]);
    limb('#44403c', 9, [cx + 4 * u, hip], [cx + 13 * u, ground - 6 * u]);
    limb('#451a03', 8, [cx - 13 * u, ground - 4 * u], [cx - 6 * u, ground - 3 * u]);
    limb('#451a03', 8, [cx + 13 * u, ground - 4 * u], [cx + 20 * u, ground - 3 * u]);
    // Quiver on the back.
    ctx.save();
    ctx.translate(cx - 13 * u, shoulder + 14 * u);
    ctx.rotate(-0.35);
    for (let k = -1; k <= 1; k++) {
      ctx.fillStyle = this.skinColor('fletch', '#ef4444');
      ctx.fillRect(k * 4 * u - 1.6 * u, -30 * u - Math.abs(k) * -3 * u, 3.2 * u, 10 * u);
    }
    fillRoundRect(ctx, -6 * u, -20 * u, 12 * u, 38 * u, 4 * u, '#7c2d12');
    ctx.restore();
    // Tunic with a belt.
    ctx.fillStyle = cloth;
    ctx.beginPath();
    ctx.moveTo(cx - 11 * u, shoulder - 5 * u);
    ctx.quadraticCurveTo(cx, shoulder - 11 * u, cx + 11 * u, shoulder - 5 * u);
    ctx.lineTo(cx + 10 * u, hip - 6 * u);
    ctx.lineTo(cx + 16 * u, hip + 10 * u);
    ctx.lineTo(cx - 16 * u, hip + 10 * u);
    ctx.lineTo(cx - 10 * u, hip - 6 * u);
    ctx.fill();
    ctx.fillStyle = '#451a03';
    ctx.fillRect(cx - 11 * u, hip - 9 * u, 22 * u, 5 * u);
    // Head and cap, looking down the range.
    const hy = shoulder - 24 * u;
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(cx, hy, 13 * u, 0, TAU);
    ctx.moveTo(cx + 11 * u, hy - 3 * u);
    ctx.lineTo(cx + 17 * u, hy + 3 * u);
    ctx.lineTo(cx + 11 * u, hy + 5 * u);
    ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.arc(cx + 7 * u, hy - 1 * u, 1.9 * u, 0, TAU);
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(cx - 17 * u, hy - 3 * u);
    ctx.quadraticCurveTo(cx - 10 * u, hy - 24 * u, cx + 6 * u, hy - 19 * u);
    ctx.lineTo(cx + 23 * u, hy - 6 * u);
    ctx.quadraticCurveTo(cx + 2 * u, hy - 9 * u, cx - 17 * u, hy - 3 * u);
    ctx.fill();
    limb(this.skinColor('fletch', '#ef4444'), 3.5, [cx - 6 * u, hy - 13 * u], [cx - 20 * u, hy - 24 * u]);
    // The bow bends as it is drawn; its grip is 30 design px out from the pivot, along the aim.
    const bend = 30 * u + this.power * 18 * u;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(aim);
    for (const [color, width] of [
      [mixHex(this.skinColor('bow', '#92400e'), '#000000', 0.4), 8],
      [this.skinColor('bow', '#92400e'), 5],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * u;
      ctx.beginPath();
      ctx.arc(-bend + 30 * u, 0, bend, -1.05, 1.05);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.6 * u;
    const tipX = -bend + 30 * u + Math.cos(1.05) * bend;
    const tipY = Math.sin(1.05) * bend;
    ctx.beginPath();
    ctx.moveTo(tipX, -tipY);
    ctx.lineTo(Math.min(tipX, 12 * u - pull), 0);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.restore();
    if (!this.arrow) this.drawArrow(bx + cos * (36 * u - pull), by + sin * (36 * u - pull), aim);
    // Arms last: one holds the bow out, the other draws the string back to the cheek.
    const grip: [number, number] = [bx + cos * 29 * u, by + sin * 29 * u];
    const hand: [number, number] = [bx + cos * (10 * u - pull), by + sin * (10 * u - pull)];
    limb(light, 7.5, [cx + 6 * u, shoulder + 1 * u], grip);
    limb(
      cloth,
      8,
      [cx - 6 * u, shoulder + 1 * u],
      [cx - 16 * u + (1 - this.power) * 14 * u, shoulder + 8 * u],
      hand,
    );
    ctx.fillStyle = skin;
    for (const [px, py] of [grip, hand]) {
      ctx.beginPath();
      ctx.arc(px, py, 5 * u, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawArrow(x: number, y: number, angle: number): void {
    const ctx = this.ctx;
    const u = this.u;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.moveTo(-56 * u, 0);
    ctx.lineTo(0, 0);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(6 * u, 0);
    ctx.lineTo(-6 * u, -5 * u);
    ctx.lineTo(-6 * u, 5 * u);
    ctx.fill();
    ctx.fillStyle = this.skinColor('fletch', '#ef4444');
    ctx.fillRect(-58 * u, -5 * u, 12 * u, 3 * u);
    ctx.fillRect(-58 * u, 2 * u, 12 * u, 3 * u);
    ctx.restore();
  }

  /** The first stretch of the flight, as dots, so the aim can be judged without giving the whole arc away. */
  private drawGuide(): void {
    const ctx = this.ctx;
    const [bx, by] = this.bow();
    const speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * this.power) * this.u;
    let x = bx;
    let y = by;
    const vx = Math.cos(this.aim) * speed;
    let vy = Math.sin(this.aim) * speed;
    ctx.fillStyle = 'rgba(15,23,42,0.5)';
    for (let k = 0; k < 10; k++) {
      for (let s = 0; s < 3; s++) {
        vy += GRAVITY * this.u * 0.01;
        x += vx * 0.01;
        y += vy * 0.01;
      }
      ctx.beginPath();
      ctx.arc(x, y, 3 * this.u, 0, TAU);
      ctx.fill();
    }
  }

  private drawWind(): void {
    const ctx = this.ctx;
    const u = this.u;
    const y = this.insets.top + statBarHeight(u) + 22 * u;
    const w = Math.abs(this.wind);
    const label = w < 5 ? 'NO WIND' : `WIND ${Math.round(w / 10)} ${this.wind > 0 ? '→' : '←'}`;
    fillRoundRect(ctx, this.W / 2 - 74 * u, y - 17 * u, 148 * u, 34 * u, 17 * u, 'rgba(15,23,42,0.6)');
    text(ctx, label, this.W / 2, y, {
      size: Math.round(19 * u),
      align: 'center',
      color: w < 60 ? '#ffffff' : '#fdba74',
      stroke: null,
    });
  }
}
