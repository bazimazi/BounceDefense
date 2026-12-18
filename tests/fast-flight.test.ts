import { describe, expect, it } from 'vitest';
import { defaultProfile, migrate } from '../src/meta/profile';
import { emptyWorld, steps } from './helpers';

describe('Fast flight', () => {
  it('is opt-in and remains off for tutorials, daily challenges and Arcade', () => {
    expect(defaultProfile().settings.fastFlight).toBe(false);
    expect(migrate({ settings: { fastFlight: true } }).settings.fastFlight).toBe(true);
    for (const config of [{ daily: true }, { tutorial: true }, { mode: 'siege' as const }]) {
      const w = emptyWorld(config);
      w.hand = 0; w.time = 1; w.spawnBall('main', 270, 500, 0, -1);
      expect(w.canFastForward()).toBe(false);
    }
  });
  it('waits for the last launch and stops on aim, recall or return', () => {
    const w = emptyWorld();
    w.beginAim(); w.release(); steps(w, .25);
    expect(w.canFastForward()).toBe(false);
    steps(w, .25);
    expect(w.canFastForward()).toBe(true);
    w.beginAim(); expect(w.canFastForward()).toBe(false);
    w.cancelAim(); expect(w.canFastForward()).toBe(true);
    w.activateRecall(); expect(w.canFastForward()).toBe(false);
    steps(w, .5); expect(w.canFastForward()).toBe(false);
  });
  it('protects the full parry window and goes back to real time around the defense line and bosses', () => {
    const w = emptyWorld();
    w.beginAim(); w.release(); steps(w, .5);
    w.spawnProjectile(100, 110, 0, 110, 1);
    expect(w.canFastForward()).toBe(true);
    w.projectiles[0].y = 640;
    expect(w.canFastForward()).toBe(false);
    w.projectiles.length = 0;
    const e = w.spawnEnemy('brute', 200, 670)!;
    expect(w.canFastForward()).toBe(false);
    e.y = 200; expect(w.canFastForward()).toBe(true);
    w.director.bossActive = true; expect(w.canFastForward()).toBe(false);
  });
});
