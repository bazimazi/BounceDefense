import { describe, it, expect } from 'vitest';
import { Flight, Mark, MAX_FRAMES, validHighlight } from '../src/sim/highlight';
import { applyRun } from '../src/meta/progress';
import { defaultProfile, migrate } from '../src/meta/profile';
import { emptyWorld, steps } from './helpers';

describe('Best shot', () => {
  it('captures real launches, banks and direct enemy contacts, stopping at the last hit', () => {
    const w = emptyWorld();
    const e = w.spawnEnemy('brute', 170, 414, { hpMult: 30 })!;
    e.speed = 0; e.spawnT = 1;
    w.beginAim(); w.setAim(-1, -1); w.release(); steps(w, .95);
    const clip = w.summary().highlight!;
    expect(validHighlight(clip)).toBe(true);
    expect(clip.hits).toBe(1);
    expect(clip.frames.some(f => f[4] === Mark.Bank)).toBe(true);
    expect(clip.frames.at(-1)?.[4]).toBe(Mark.Hit);
    w.activateRecall(); steps(w, .5);
    expect(w.summary().highlight).toEqual(clip);
  });
  it('keeps a bounded, immutable snapshot and preserves teleport breaks', () => {
    const w = emptyWorld();
    const b = w.spawnBall('main', 270, 834, 0, -1)!;
    const f = new Flight(0, b);
    f.record(.1, b, Mark.Hit);
    const saved = f.clip('striker', 'proving')!;
    for (let i = 2; i <= 1800; i++) {
      b.x = i % 510;
      f.record(i / 10, b, i === 1640 ? Mark.Jump : i % 12 === 0 ? Mark.Hit : Mark.Move);
    }
    expect(saved.frames).toHaveLength(2);
    const clip = f.clip('striker', 'proving')!;
    expect(clip.frames.length).toBeLessThanOrEqual(MAX_FRAMES);
    expect(clip.frames.some(p => p[4] === Mark.Jump)).toBe(true);
    expect(clip.hits).toBe(151);
    expect(validHighlight(clip)).toBe(true);
    expect(JSON.stringify(clip).length).toBeLessThan(15000);
  });
  it('retains the longest hit sequence across reloads and ignores corrupt clips', () => {
    const w = emptyWorld();
    const b = w.spawnBall('main', 270, 834, 0, -1)!;
    const f = new Flight(0, b);
    f.record(1, b, Mark.Hit);
    const smaller = f.clip('striker','proving')!;
    f.record(1.5, b, Mark.Hit);
    const larger = f.clip('striker','proving')!;
    const p = defaultProfile();
    applyRun(p, { ...w.summary(), highlight: larger }, []);
    applyRun(p, { ...w.summary(), highlight: smaller }, []);
    expect(migrate(JSON.parse(JSON.stringify(p))).bestShot).toEqual(larger);
    expect(migrate({ ...p, bestShot: { ...larger, frames: [[0,1,2,0,0], [10,9999,0,2,1]] } }).bestShot).toBeNull();
    expect(migrate({ ...p, bestShot: { ...larger, frames: [null,null] } }).bestShot).toBeNull();
  });
  it('leaves empty flights and arcade boards out of the record', () => {
    for (const w of [emptyWorld(), emptyWorld({ mode: 'relay' })]) {
      w.beginAim(); w.release(); steps(w, .4);
      expect(w.summary().highlight).toBeUndefined();
      if (w.arcade) expect(w.balls[0]?.flight).toBeUndefined();
    }
  });
});
