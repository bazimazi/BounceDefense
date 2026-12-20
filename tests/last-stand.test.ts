import { describe, expect, it } from 'vitest';
import { DEFENSE_Y, SIM_DT } from '../src/sim/types';
import { emptyWorld, steps } from './helpers';

describe('Last stand', () => {
  it('records the real breaching enemy, fatal hit and a bounded hull history', () => {
    const w = emptyWorld();
    steps(w, 45);
    expect(w.summary().lastStand).toBeUndefined();
    w.hp = 1;
    const runner = w.spawnEnemy('runner', 270, DEFENSE_Y)!;
    runner.spawnT = 1;
    w.step(SIM_DT);
    const hit = w.summary().lastStand!;
    expect(hit.source).toBe('runner');
    expect(hit.before).toBe(1);
    expect(hit.hull).toHaveLength(31);
    expect(hit.hull[30]).toBe(0);
    expect(hit.hull[0]).toBe(100);
    expect(hit.time).toBeCloseTo(45, 1);
    steps(w, 2);
    expect(w.summary().lastStand).toEqual(hit);
    expect(w.summary().time).toBe(hit.time);
  });

  it('credits only unblocked damage and distinguishes Fury from projectiles', () => {
    const w = emptyWorld();
    w.barrier.charges = 1;
    w.hurt(999, 110, 'grunt');
    expect(w.summary().lastStand).toBeUndefined();
    w.spawnProjectile(270, DEFENSE_Y - .5, 0, 120, 999);
    w.step(SIM_DT);
    expect(w.summary().lastStand?.source).toBe('projectile');
    const boss = emptyWorld();
    boss.erode(500);
    expect(boss.summary().lastStand?.source).toBe('fury');
  });

  it('waits for the actual defeat after a revive', () => {
    const w = emptyWorld();
    w.build.addRelic('phoenix_feather');
    w.hurt(500, 140, 'runner');
    expect(w.hp).toBeGreaterThan(0);
    expect(w.summary().lastStand).toBeUndefined();
    steps(w, 5);
    w.hurt(500, 200, 'grunt');
    expect(w.summary().lastStand?.source).toBe('grunt');
  });
});
