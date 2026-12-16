/** Auto trades effects for frame rate. A manual preset keeps its effects and can
 * shed supersampling under sustained load, without changing the saved setting. */
export type QualityTier = 0 | 1 | 2;
export type GraphicsMode = 'auto' | 'high' | 'balanced' | 'low';

const KEY = 'bd.gfx.v1';
const FIXED: Record<Exclude<GraphicsMode, 'auto'>, QualityTier> = { high: 2, balanced: 1, low: 0 };
const DPR_CAP = [1, 1.25, 1.75];
const PIXEL_BUDGET = [540 * 960, 675 * 1200, 945 * 1680];

export class QualityGovernor {
  private mode: GraphicsMode = 'auto';
  private autoTier: QualityTier;
  private reduced = false;
  private last: number | null = null;
  private sum = 0;
  private frames = 0;
  private slow = 0;
  private strikes = 0;

  // Avoid the cost of a speculative High frame on touch devices, including Android WebViews.
  constructor(private readonly initial: QualityTier = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 ? 1 : 2) {
    this.autoTier = initial;
    try {
      const saved = globalThis.localStorage?.getItem(KEY);
      if (saved === '0' || saved === '1') this.autoTier = Number(saved) as QualityTier;
    } catch { /* Storage is optional, including when a WebView blocks reads. */ }
  }

  get tier(): QualityTier {
    return this.mode === 'auto' ? this.autoTier : FIXED[this.mode];
  }

  pixelRatio(device: number, width: number, height: number): number {
    const cap = this.reduced ? (this.tier === 2 ? 1.25 : 1) : DPR_CAP[this.tier];
    return Math.min(device, cap, Math.sqrt(PIXEL_BUDGET[this.tier] / Math.max(1, width * height)));
  }

  setMode(mode: GraphicsMode): void {
    if (mode === this.mode) return;
    if (mode === 'auto') {
      this.autoTier = this.initial;
      try { globalThis.localStorage?.removeItem(KEY); } catch { /* session only */ }
    }
    this.mode = mode;
    this.reduced = false;
    this.restart();
  }

  /** Discard the interval spanning a resize, arena bake or resume. */
  restart(): void {
    this.last = null;
    this.sum = this.frames = this.slow = this.strikes = 0;
  }

  /** Two slow windows, or a full window of severe stalls. Count slow frames
   * as well as elapsed time so a single GC pause cannot trigger a downgrade. */
  sample(now: number): boolean {
    if (!this.tier || this.reduced) return false;
    const dt = now - (this.last ?? now);
    this.last = now;
    if (dt <= 0) return false;
    this.sum += Math.min(dt, 150);
    this.frames++;
    if (dt > 24) this.slow++;
    if (this.sum < 450 || this.frames < 3) return false;
    const slow = this.slow * 2 >= this.frames && this.sum / this.frames > 24;
    const severe = this.slow === this.frames && this.sum / this.frames >= 60;
    this.sum = this.frames = this.slow = 0;
    this.strikes = slow ? this.strikes + 1 : 0;
    if (!severe && this.strikes < 2) return false;
    if (this.mode === 'auto') {
      this.autoTier = this.autoTier === 2 ? 1 : 0;
      try { globalThis.localStorage?.setItem(KEY, String(this.autoTier)); } catch { /* session only */ }
    } else this.reduced = true;
    this.restart();
    return true;
  }
}
