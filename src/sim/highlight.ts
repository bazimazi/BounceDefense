import type { Ball } from './types';

export const MAX_FRAMES = 384;
export const enum Mark { Move, Hit, Bank, Jump }
export type Frame = [ms: number, x: number, y: number, hits: number, mark: Mark];
export interface Highlight { core: string; arena: string; hits: number; frames: Frame[] }

/** Each live main ball owns one bounded track. The leader stays available when that ball returns. */
export class Flight {
  frames: Frame[] = [];
  hits = 0;
  private nextSample = 0;
  private lastHit?: Frame;

  constructor(private start: number, b: Ball) {
    this.record(start, b, Mark.Move);
  }

  record(time: number, b: Ball, mark: Mark = Mark.Move): void {
    if (mark === Mark.Move && time < this.nextSample) return;
    this.nextSample = time + .05;
    const frames = this.frames;
    if (frames.length >= MAX_FRAMES) {
      // Thin older samples first. Propagate discontinuities so shortcuts never cross a portal.
      const compact = [frames[0]];
      let jumped = false;
      for (let i = 1; i < frames.length; i++) {
        const f = frames[i];
        if (i < MAX_FRAMES * .75 && i % 2 && f !== this.lastHit) {
          jumped ||= f[4] === Mark.Jump;
          continue;
        }
        if (jumped) f[4] = Mark.Jump;
        compact.push(f);
        jumped = false;
      }
      this.frames = compact;
    }
    if (mark === Mark.Hit) this.hits++;
    const frame: Frame = [Math.round((time - this.start) * 1000), Math.round(b.x), Math.round(b.y), this.hits, mark];
    this.frames.push(frame);
    if (mark === Mark.Hit) this.lastHit = frame;
  }

  clip(core: string, arena: string): Highlight | undefined {
    if (!this.lastHit) return;
    // Freeze the snapshot independently of an ongoing flight, including pending Endless saves.
    const frames = this.frames.slice(0, this.frames.indexOf(this.lastHit) + 1).map((f): Frame => [...f]);
    return { core, arena, hits: this.hits, frames };
  }
}

export function validHighlight(h: Highlight | null | undefined): h is Highlight {
  if (!h || !Number.isSafeInteger(h.hits) || h.hits < 1 || typeof h.core !== 'string' || typeof h.arena !== 'string' ||
      !Array.isArray(h.frames) || h.frames.length < 2 || h.frames.length > MAX_FRAMES) return false;
  let time = 0, hits = 0;
  for (const frame of h.frames) {
    if (!Array.isArray(frame) || frame.length !== 5 || !frame.every(Number.isSafeInteger)) return false;
    const [ms, x, y, count, mark] = frame;
    if (ms < time || ms > 86400000 || x < -32 || x > 572 || y < 0 || y > 960 || count < hits || mark < 0 || mark > Mark.Jump) return false;
    time = ms; hits = count;
  }
  return hits === h.hits && h.frames[0][0] === 0 && h.frames[0][3] === 0;
}
