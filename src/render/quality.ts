/**
 * Graphics tiers and the governor that picks one.
 *
 * - 2, high: bloom, film grain, fog, refraction and per-unit flourishes at up to 2x resolution.
 * - 1, balanced: no post-processing or flourishes, up to 1.5x resolution.
 * - 0, low: also 1x resolution, no atmosphere or grade, and plain image smoothing.
 *
 * In auto mode the governor watches the frame interval and steps down a tier when frames stay slow,
 * so a weak phone sheds effects within seconds instead of running the game in slow motion. The tier
 * it settles on is remembered, so the next launch starts there.
 */
export type QualityTier = 0 | 1 | 2;
export type GraphicsMode = 'auto' | 'high' | 'balanced' | 'low';

const KEY = 'bd.gfx.v1';
/** Frames slower than this on average (about 35 fps) count against the tier. */
const SLOW_MS = 28;
/** Length of one measuring window, in milliseconds of wall time. */
const WINDOW_MS = 1500;
/** Consecutive slow windows before stepping down; a single hitch never costs a tier. */
const STRIKES = 2;
/** Frames ignored after a change, while new art bakes and the resolution settles. */
const SETTLE_FRAMES = 45;

export const DPR_CAP: Record<QualityTier, number> = { 0: 1, 1: 1.5, 2: 2 };

const FIXED: Record<Exclude<GraphicsMode, 'auto'>, QualityTier> = { high: 2, balanced: 1, low: 0 };

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export class QualityGovernor {
  private mode: GraphicsMode = 'auto';
  /** The tier auto mode has settled on. */
  private autoTier: QualityTier = 2;
  private last = 0;
  private sum = 0;
  private frames = 0;
  private strikes = 0;
  private settle = SETTLE_FRAMES;

  constructor() {
    const saved = storage()?.getItem(KEY);
    if (saved === '0' || saved === '1') this.autoTier = Number(saved) as QualityTier;
  }

  get tier(): QualityTier {
    return this.mode === 'auto' ? this.autoTier : FIXED[this.mode];
  }

  setMode(mode: GraphicsMode): void {
    if (mode === this.mode) return;
    // Choosing Auto again gives the device a fresh chance at full quality.
    if (mode === 'auto') this.resetAuto();
    this.mode = mode;
    this.restart();
  }

  private resetAuto(): void {
    this.autoTier = 2;
    storage()?.removeItem(KEY);
  }

  /** Starts a fresh measurement, e.g. after a resize or an arena bake. */
  restart(): void {
    this.sum = this.frames = this.strikes = 0;
    this.settle = SETTLE_FRAMES;
  }

  /** Called once per drawn frame. Returns true when the tier dropped. */
  sample(now: number): boolean {
    const dt = now - this.last;
    this.last = now;
    if (this.mode !== 'auto' || this.autoTier === 0) return false;
    // Backgrounded tabs and resumes are not frame-rate evidence.
    if (dt <= 0 || dt > 1000) { this.sum = this.frames = 0; return false; }
    if (this.settle > 0) { this.settle--; return false; }
    this.sum += dt; this.frames++;
    if (this.sum < WINDOW_MS) return false;
    const avg = this.sum / this.frames;
    this.sum = this.frames = 0;
    this.strikes = avg > SLOW_MS ? this.strikes + 1 : 0;
    if (this.strikes < STRIKES) return false;
    this.autoTier = (this.autoTier - 1) as QualityTier;
    storage()?.setItem(KEY, String(this.autoTier));
    this.restart();
    return true;
  }
}
