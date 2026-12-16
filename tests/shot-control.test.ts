import { describe, expect, it } from 'vitest';
import { emptyWorld, steps } from './helpers';
import { traceAim } from '../src/sim/physics';
import { arcadeRunConfig } from '../src/sim/arcade';
import { DEFENSE_Y, SIM_DT } from '../src/sim/types';
import { PARRY_SURGE, PARRY_WINDOW, World } from '../src/sim/world';

function returning() {
  const w = emptyWorld();
  w.hand = 0;
  w.sendHome(w.spawnBall('main', 140, 400, 0, -1)!);
  w.beginAim();
  return w;
}

describe('Recall parry', () => {
  function attack() {
    const w = emptyWorld();
    w.hand = 0;
    w.spawnBall('main', 115, 260, 0, -1);
    w.spawnProjectile(390, DEFENSE_Y - 100 * PARRY_WINDOW, -15, 100, 7);
    return w;
  }

  it('prevents real hull damage only in the final window, without consuming a barrier', () => {
    const early = attack(), timed = attack();
    early.projectiles[0].y -= .01;
    expect(early.canParry()).toBe(false);
    expect(timed.canParry()).toBe(true);
    early.activateRecall(); timed.activateRecall();
    expect(timed.recalls).toBe(1);
    expect(timed.recallCooldown).toBe(early.recallCooldown);
    expect(timed.canParry()).toBe(false);
    steps(early, 1); steps(timed, 1);
    expect(early.hp).toBeLessThan(early.maxHp);
    expect(timed.hp).toBe(timed.maxHp);
    expect(timed.hand).toBe(1);
    expect(timed.summary().parried).toBe(1);
    const shield = attack();
    shield.barrier.charges = 1; shield.activateRecall(); steps(shield, 1);
    expect(shield.barrier.charges).toBe(1);
  });

  it('stops only imminent shots, pays once per spread and caps decorative effects', () => {
    const w = attack();
    for (let i = 0; i < 30; i++) w.spawnProjectile(170, 720, 0, 110, 5);
    w.spawnProjectile(300, 500, 0, 110, 5);
    w.spawnProjectile(400, 750, 0, -50, 5);
    w.projectiles[1].alive = false;
    w.activateRecall(); w.activateRecall();
    expect(w.projectiles.filter(p => p.alive)).toHaveLength(2);
    expect(w.parried).toBe(30);
    expect(w.surge.charge).toBe(PARRY_SURGE * w.build.stats.surgeGain);
    expect(w.fx.filter(f => f.t === 'burst')).toHaveLength(6);
    expect(w.fx.filter(f => f.t === 'sfx' && f.name === 'parry')).toHaveLength(1);
  });

  it.each(['draft', 'dead', 'cooldown', 'over', 'returning', 'arcade'])('does not parry during %s', state => {
    const w = state === 'arcade' ? new World(arcadeRunConfig('siege', 1)) : attack();
    if (state === 'arcade') { w.spawnBall('main', 150, 320, 0, -1); w.spawnProjectile(390, 750, 0, 100, 5); }
    if (state === 'draft') w.openLevelUp();
    if (state === 'dead') w.balls[0].dead = true;
    if (state === 'cooldown') w.recallCooldown = .1;
    if (state === 'over') w.finish(false);
    if (state === 'returning') w.sendHome(w.balls[0]);
    expect(w.canParry()).toBe(false);
    w.activateRecall();
    expect(w.projectiles[0].alive).toBe(true);
    expect(w.parried).toBe(0);
  });
});

describe('return timing', () => {
  it('streams a solo ball without firing the first shot for the player', () => {
    const w = emptyWorld();
    w.beginAim(); steps(w, 1.4);
    expect(w.hand).toBe(1);
    w.release(); steps(w, .1);
    w.beginAim(); w.sendHome(w.balls[0]); steps(w, 1.3);
    expect(w.aim.streamed).toBe(true);
    expect(w.hand).toBe(0);
    expect(w.balls[0].powered).toBe(false);
  });

  it.each([0, .08, .16, .24])('accepts one release %ss into the return', delay => {
    const w = returning();
    steps(w, delay); w.setAim(-1, -1); w.release(); steps(w, .3);
    expect(w.balls).toHaveLength(1);
    expect(w.balls[0].dx).toBeCloseTo(-Math.SQRT1_2);
    expect(w.launchQueue).toBe(0);
  });

  it('uses release timing, even if the gold window expires before docking', () => {
    const w = returning();
    w.aim.holdTime = .94; w.release(); steps(w, .3);
    expect(w.balls[0].powered).toBe(true);
  });

  it('never saves a shot across cancel, a new aim, a draft, or a finished game', () => {
    for (const action of ['cancel', 'aim', 'draft', 'finish']) {
      const w = returning();
      w.release();
      if (action === 'cancel') w.cancelAim();
      if (action === 'aim') w.beginAim();
      if (action === 'draft') { w.openLevelUp(); w.choose(w.offers[0]); }
      if (action === 'finish') w.finish(false);
      steps(w, .4);
      expect(w.hand).toBe(1);
      expect(w.balls).toHaveLength(0);
    }
  });

  it('does not queue a tap made while a ball is still in flight', () => {
    const w = emptyWorld();
    w.hand = 0;
    const b = w.spawnBall('main', 200, 300, 1, -1)!;
    w.beginAim(); w.release(); w.sendHome(b); steps(w, .4);
    expect(w.hand).toBe(1);
  });

  it('cues the power window once per hold, never in an arcade mode', () => {
    for (const w of [emptyWorld(), new World(arcadeRunConfig('trickshot', 1, { stage: 't1' })),
      new World(arcadeRunConfig('siege', 1)), new World(arcadeRunConfig('rebound', 1))]) {
      w.beginAim();
      for (let i = 0; i < 100; i++) w.step(SIM_DT);
      expect(w.isPowerWindow()).toBe(!w.arcade);
      expect(w.fx.filter(f => f.t === 'sfx' && f.name === 'charged')).toHaveLength(w.arcade ? 0 : 1);
    }
  });
});

describe('signal projection', () => {
  const node = (x: number, y: number) => ({ x, y, lit: false, litT: 0, pulse: 0 });
  it('matches the real first pass, stays read-only and stops at an enemy', () => {
    const w = emptyWorld();
    w.resonance.remaining = 10;
    w.resonance.nodes = [node(270, 650), node(270, 280), node(80, 450)];
    const enemy = w.spawnEnemy('brute', 270, 520)!;
    enemy.spawnT = 1;
    w.grid.insert(enemy);
    w.beginAim(); w.setAim(0, -1);
    const result = traceAim(w, 800, 2, []);
    expect(result.enemy).toBe(enemy);
    expect(result.signals).toBe(1);
    expect(w.resonance.lit).toBe(0);
    w.release(); steps(w, .55);
    expect(w.resonance.nodes.map(n => n.lit)).toEqual([true, false, false]);
  });
  it('ignores lit, expired and skipped signals across a portal', () => {
    const w = emptyWorld();
    w.obstacles.push({ kind: 'portal', ax: 270, ay: 700, bx: 270, by: 400, r: 22, spin: 0 });
    w.resonance.nodes = [node(270, 550), node(270, 310), { ...node(270, 220), lit: true, litT: 5 }];
    w.resonance.remaining = 10;
    expect(traceAim(w, 620, 1, []).signals).toBe(2);
    w.resonance.remaining = .05;
    expect(traceAim(w, 620, 1, []).signals).toBe(0);
  });
});
