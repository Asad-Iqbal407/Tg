import type { Finger } from '../core/input';

/**
 * Relative touch steering along one axis, like a trackpad: the paddle moves by how far the finger moves (times
 * `gain`), not to where the finger is. The finger can rest anywhere, never hides the paddle, and a short drag
 * crosses the whole field. Because it adds up movement step by step, a paddle held at a wall turns back as soon
 * as the finger does.
 */
export class TouchDrag {
  private last: number | null = null;

  /**
   * The paddle position after this step's finger movement, or null when no finger is down. `pos` is the finger
   * position on the axis; `jump` is the largest move in one step still read as dragging (a bigger one is a
   * different finger taking over, so it re-anchors instead of moving the paddle).
   */
  update(
    down: boolean,
    pressed: boolean,
    pos: number,
    value: number,
    gain: number,
    jump: number,
  ): number | null {
    if (!down) {
      this.last = null;
      return null;
    }
    const last = this.last;
    this.last = pos;
    if (pressed || last === null || Math.abs(pos - last) > jump) return value;
    return value + (pos - last) * gain;
  }
}

/** Tap detection: a press that lifts within `maxSec` and moves less than `slop` counts as a tap. */
export class TapTracker {
  private start: { x: number; y: number; t: number } | null = null;
  private moved = false;

  /** True on the step a tap ends. `time` is the game's simulation clock. */
  update(
    down: boolean,
    pressed: boolean,
    released: boolean,
    x: number,
    y: number,
    time: number,
    slop: number,
    maxSec: number,
  ): boolean {
    if (pressed) {
      this.start = { x, y, t: time };
      this.moved = false;
    }
    const s = this.start;
    if (s && down && Math.hypot(x - s.x, y - s.y) > slop) this.moved = true;
    if (!released || !s) return false;
    this.start = null;
    return !this.moved && time - s.t <= maxSec;
  }
}

/**
 * Remembers a press that arrived a moment too early (a tap while the character is still mid-hop, mid-throw or
 * in the air) and hands it back once the action is allowed, so a quick player is never ignored. The press
 * expires after `window` seconds, and it holds the latest value, so two quick taps do not both fire later.
 */
export class PressBuffer<T = true> {
  private left = 0;
  private value: T | null = null;

  constructor(private readonly window: number) {}

  /** Notes a press; it stays ready for `window` seconds. */
  press(value?: T): void {
    this.left = this.window;
    this.value = value ?? (true as T);
  }

  /** Call once per step. */
  tick(dt: number): void {
    this.left -= dt;
    if (this.left <= 0) this.clear();
  }

  /** The waiting press, once (it is used up), or null when none is fresh. */
  take(): T | null {
    const v = this.value;
    this.clear();
    return v;
  }

  clear(): void {
    this.left = 0;
    this.value = null;
  }
}

/**
 * Shares the fingers on one screen between two players. A finger belongs to the player on whose side it landed until it
 * lifts, so a drag that strays over the middle never steers the other player.
 */
export class TwoHands {
  private readonly owner = new Map<number, 0 | 1>();

  /** Each player's finger, or null. `sideOf` says whose side a finger that has just landed is on. */
  update(fingers: readonly Finger[], sideOf: (f: Finger) => 0 | 1): [Finger | null, Finger | null] {
    for (const id of [...this.owner.keys()]) if (!fingers.some((f) => f.id === id)) this.owner.delete(id);
    const out: [Finger | null, Finger | null] = [null, null];
    for (const f of fingers) {
      let who = this.owner.get(f.id);
      if (who === undefined) {
        who = sideOf(f);
        this.owner.set(f.id, who);
      }
      out[who] ??= f;
    }
    return out;
  }
}
