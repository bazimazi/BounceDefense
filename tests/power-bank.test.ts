import { describe, expect, it } from 'vitest';
import { traceAim } from '../src/sim/physics';
import { BANK_SURGE } from '../src/sim/world';
import { emptyWorld, steps } from './helpers';

function shot(hold: number, count = 1, shield = true) {
  const w = emptyWorld();
  const e = w.spawnEnemy(shield ? 'shielder' : 'brute', 170, 414, { hpMult: 50 })!;
  e.speed = 0;
  e.spawnT = 1;
  w.grid.insert(e);
  w.hand = count;
  w.beginAim();
  w.setAim(-1, -1);
  w.aim.holdTime = hold;
  return { w, e };
}

describe('power banks', () => {
  it.each([.54, .7, .96])('matches the guide after a real rail bounce at %ss', hold => {
    const { w, e } = shot(hold);
    const preview = traceAim(w, 780, 1, []);
    expect(preview.banked).toBe(true);
    expect(preview.contact).toBe(hold === .7 ? 'bankBreak' : 'shield');
    expect(w.powerBanks).toBe(0);
    w.release(); steps(w, .85);
    expect(e.phase).toBe(hold === .7 ? 3 : 1);
    expect(e.hp < e.maxHp).toBe(hold === .7);
    expect(w.summary().powerBanks).toBe(hold === .7 ? 1 : 0);
  });

  it('pays once across a volley, even with multiple balls and double-bounce active', () => {
    const { w, e } = shot(.7, 3, false);
    w.startEvent('double_bounce');
    expect(traceAim(w, 780, 1, []).contact).toBe('powerBank');
    w.release(); steps(w, 1);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(w.powerShots).toBe(3);
    expect(w.powerBanks).toBe(1);
    expect(w.surge.charge).toBe((3 + BANK_SURGE) * w.build.stats.surgeGain);
  });

  it('applies Capacitor only once per successful powered volley', () => {
    const { w } = shot(.7, 3, false);
    w.cfg.technique = 'battery';
    w.recallCooldown = 8;
    w.release(); steps(w, 1);
    expect(w.powerBanks).toBe(1);
    expect(w.surge.charge).toBe((3 + BANK_SURGE + 10) * w.build.stats.surgeGain);
    expect(w.recallCooldown).toBeCloseTo(4);
  });

  it('does not carry a blocked direct shot into a later bank or give the bonus to shards', () => {
    const { w, e } = shot(.7);
    w.grid.clear(); e.x = 270; w.grid.insert(e);
    w.setAim(0, -1);
    w.release(); steps(w, .6);
    const ball = w.balls[0];
    expect(e.phase).toBe(1);
    expect(ball.bankBonus).toBeUndefined();
    const shard = w.spawnBall('shard', e.x, e.y + e.r + 8, 0, -1, ball)!;
    shard.wallBounces = 2;
    expect(shard.powered).toBe(true);
    steps(w, .1);
    expect(w.powerBanks).toBe(0);
    expect(e.phase).toBe(2);
  });
});
