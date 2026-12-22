import type { AudioLike } from '../core/audio';
import { FloatingTexts, Particles, Shake } from '../core/fx';
import type { Input } from '../core/input';
import type { Rng } from '../core/rng';
import type {
  BoostId,
  GameInstance,
  GameResult,
  GameServices,
  Insets,
  VersusMatch,
  VersusOutcome,
} from './types';

/** Shared plumbing for all games: effects, scoring, stats and a delayed game-over sequence. */
export abstract class BaseGame implements GameInstance {
  protected readonly ctx: CanvasRenderingContext2D;
  protected readonly W: number;
  protected readonly H: number;
  protected readonly input: Input;
  protected readonly audio: AudioLike;
  /** Gameplay randomness. Never consume it from render() or for purely cosmetic effects. */
  protected readonly rng: Rng;
  /**
   * Cosmetic randomness (particles, debris, twinkles), forked once from the gameplay RNG, so
   * effects and the reduced-motion setting can't change what the same seed plays like.
   */
  protected readonly fxRng: Rng;
  /** Logical px at each edge covered by touch controls or cutouts (live: may change on resize). */
  protected readonly insets: Readonly<Insets>;
  protected readonly particles: Particles;
  protected readonly shake: Shake;
  protected readonly texts = new FloatingTexts();
  /** The stage this run begins at: 1, or a later one the player reached before and chose to pick up from. */
  protected readonly firstStage: number;
  /** Set for a match between two people on this device; null for an ordinary run. */
  protected readonly versus: VersusMatch | null;

  protected score = 0;
  protected coins = 0;
  protected time = 0;
  protected readonly stats: Record<string, number> = {};

  private matchEnd: VersusOutcome | null = null;
  private ending = false;
  private endTimer = 0;

  constructor(protected readonly services: GameServices) {
    this.ctx = services.ctx;
    this.W = services.width;
    this.H = services.height;
    this.input = services.input;
    this.audio = services.audio;
    this.rng = services.rng;
    this.insets = services.insets;
    this.firstStage = Math.max(1, Math.floor(services.startStage ?? 1));
    this.versus = services.versus ?? null;
    this.fxRng = services.rng.fork();
    this.particles = new Particles(this.fxRng);
    this.particles.density = services.reducedMotion ? 0.35 : 1;
    this.shake = new Shake();
    this.shake.enabled = !services.reducedMotion;
  }

  update(dt: number): void {
    this.time += dt;
    if (this.ending) this.endTimer -= dt;
    this.tick(dt);
    this.particles.update(dt);
    this.shake.update(dt);
    this.texts.update(dt);
  }

  abstract render(): void;
  protected abstract tick(dt: number): void;

  isOver(): boolean {
    return this.ending && this.endTimer <= 0;
  }

  protected get isEnding(): boolean {
    return this.ending;
  }

  /** Begin the game-over sequence; `isOver()` turns true after `delay` seconds of animation. */
  protected endGame(delay = 1.4, sound = true): void {
    if (this.ending) return;
    this.ending = true;
    this.endTimer = delay;
    if (sound) this.audio.play('gameover');
    this.services.haptic(120);
  }

  /** Ends a two-player match: `winner` is 0 for a draw. */
  protected endMatch(winner: 0 | 1 | 2, detail: string, delay = 0.05): void {
    this.matchEnd ??= { winner, detail };
    this.endGame(delay, false);
  }

  outcome(): VersusOutcome | null {
    return this.matchEnd;
  }

  protected hasBoost(id: BoostId): boolean {
    return this.services.loadout.boosts.has(id);
  }

  protected skinColor(key: string, fallback: string): string {
    return this.services.loadout.skin.palette[key] ?? fallback;
  }

  protected skinParam(key: string, fallback: number): number {
    return this.services.loadout.skin.params[key] ?? fallback;
  }

  /** Power-up duration scaled by the Power Duration upgrade. */
  protected powerTime(base: number): number {
    return base * this.services.loadout.powerDuration;
  }

  protected addStat(key: string, n = 1): void {
    this.stats[key] = (this.stats[key] ?? 0) + n;
  }

  protected maxStat(key: string, v: number): void {
    this.stats[key] = Math.max(this.stats[key] ?? 0, v);
  }

  /** Notes that stage `n` has begun, so the player can start a later run from it. */
  protected reach(n: number): void {
    this.maxStat('stage', n);
  }

  getResult(): GameResult {
    const stats: Record<string, number> = {};
    for (const [k, v] of Object.entries(this.stats)) stats[k] = Math.floor(v);
    return {
      score: Math.max(0, Math.floor(this.score)),
      coins: Math.max(0, Math.floor(this.coins)),
      stats,
      durationSec: this.time,
    };
  }

  destroy(): void {}
}
