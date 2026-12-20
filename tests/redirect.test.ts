import { describe, expect, it } from 'vitest';
import { emptyWorld, steps } from './helpers';
import { trialConfig } from '../src/sim/trial';

describe('mid-flight redirect', () => {
  it('steers just the closest main ball, preserving payload, speed, hit history and momentum', () => {
    const w = emptyWorld();
    w.time = 2; w.hand = 0;
    const far = w.spawnBall('main', 65, 130, 0, 1)!;
    const close = w.spawnBall('main', 175, 300, 1, 0)!;
    const shard = w.spawnBall('shard', 225, 251, 0, 1)!;
    close.momentum = 20; close.payload = 'frost'; close.recentId.push(87);
    expect(w.redirect(225, 250)).toBe(true);
    expect(close.dx).toBeCloseTo(Math.SQRT1_2);
    expect(close.dy).toBeCloseTo(-Math.SQRT1_2);
    expect(close.recentId).toContain(87);
    expect(close.momentum).toBe(20);
    expect(close.payload).toBe('frost');
    expect(shard.dy).toBe(1);
    expect(far.dy).toBe(1);
    expect(w.redirects).toBe(1);
    expect(w.summary().redirects).toBe(1);
    expect(w.redirect(250, 300)).toBe(false);
    w.time = 11;
    expect(w.canRedirect()).toBe(true);
  });

  it('protects launch, streams and the buffer during the return arc', () => {
    const w = emptyWorld();
    w.beginAim(); w.release();
    steps(w, .2);
    expect(w.canRedirect()).toBe(false);
    steps(w, .2);
    expect(w.canRedirect()).toBe(true);
    w.sendHome(w.balls[0]);
    expect(w.canRedirect()).toBe(false);
    w.beginAim(); w.release();
    steps(w, .32);
    expect(w.balls.some(b => b.state === 'flight')).toBe(true);
    expect(w.redirects).toBe(0);
  });

  it('respects field bounds, does not waste a charge and can hit a real enemy', () => {
    const w = emptyWorld();
    w.hand = 0; w.time = 5;
    const b = w.spawnBall('main', 270, 450, -1, 0)!;
    for (const [x, y] of [[270, 450], [30, 70], [-1, 300], [365, 800], [NaN, 430]]) expect(w.redirect(x, y)).toBe(false);
    const e = w.spawnEnemy('grunt', 270, 300)!;
    e.spawnT = 1; e.speed = 0;
    expect(w.redirectThreat()).toBe(true);
    expect(b.dy).toBe(-1);
    steps(w, .24);
    expect(w.run.damageDealt).toBeGreaterThan(0);
  });

  it('preserves committed shots in arcade modes and fixed trials', () => {
    for (const cfg of [trialConfig({ day: '2026-12-19', id: 'blast' }), { mode: 'siege' as const }]) {
      const w = emptyWorld(cfg);
      w.hand = 0; w.time = 4;
      w.spawnBall('main', 270, 350, 1, 0);
      expect(w.redirect(130, 200)).toBe(false);
    }
  });
});
