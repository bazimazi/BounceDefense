import { describe, expect, it } from 'vitest';
import { arcadeRunConfig } from '../src/sim/arcade';
import { traceAim } from '../src/sim/physics';
import { LAUNCHER_X, LAUNCHER_Y, SIM_DT, W } from '../src/sim/types';
import { World } from '../src/sim/world';
import { emptyWorld, steps } from './helpers';

function board() {
  const w = emptyWorld();
  const enemy = w.spawnEnemy('shielder', 270, 430, { hpMult: 50 })!;
  enemy.speed = 0;
  enemy.spawnT = 1;
  w.grid.insert(enemy);
  w.beginAim();
  return { w, enemy };
}

describe('first contact guide', () => {
  it('matches 200 direct and mirrored shots across both rails and power timings', () => {
    const outcomes = new Set<string>();
    let shots = 0;
    for (const side of [-1, 1]) for (const offset of [30, 65, 100, 135, 170]) {
      for (const y of [200, 300, 400, 500, 600]) for (const bank of [false, true]) for (const hold of [.1, .7]) {
        const { w, enemy } = board();
        enemy.x = LAUNCHER_X + side * offset;
        enemy.y = y;
        enemy.elite = ['regen'];
        enemy.weakA = shots * .7;
        if (shots % 5 === 0) enemy.st.frozenT = 1.5;
        w.grid.clear(); w.grid.insert(enemy);
        const rail = side < 0 ? w.build.stats.radius : W - w.build.stats.radius;
        const x = bank ? 2 * rail - enemy.x : enemy.x;
        w.setAim(x - LAUNCHER_X, y - (LAUNCHER_Y - 16));
        w.aim.holdTime = hold;
        const preview = traceAim(w, 1200, 2, []);
        expect(preview.enemy).toBe(enemy);
        expect(preview.banked).toBe(bank);
        w.release();
        for (let i = 0; i < 200 && !enemy.phase && !w.balls[0]?.hitCounter; i++) w.step(SIM_DT);
        expect(enemy.phase || w.balls[0]?.hitCounter).toBeTruthy();
        const actual = enemy.phase === 3 ? 'bankBreak' : enemy.phase === 1 ? 'shield'
          : w.run.weakHits ? 'weak' : w.powerBanks ? 'powerBank' : 'hit';
        expect(preview.contact, JSON.stringify({ side, offset, y, bank, hold })).toBe(actual);
        outcomes.add(actual);
        shots++;
      }
    }
    expect(shots).toBe(200);
    expect(outcomes.size).toBe(5);
  });

  it.each([0, .05, 2])('anticipates a shield thawing in flight (freeze %ss)', freeze => {
    const { w, enemy } = board();
    enemy.st.frozenT = freeze;
    const hit = traceAim(w, 780, 1, []);
    expect(hit.contact).toBe(freeze === 2 ? 'hit' : 'shield');
    expect(enemy.phase).toBe(0);
    expect(enemy.st.frozenT).toBe(freeze);
    w.release(); steps(w, .8);
    expect(enemy.phase).toBe(hit.contact === 'shield' ? 1 : 0);
    expect(enemy.hp < enemy.maxHp).toBe(hit.contact === 'hit');
  });

  it.each([0, .2, 2])('checks the rotating weak spot at arrival (cooldown %ss)', cd => {
    const { w, enemy } = board();
    enemy.elite = ['regen'];
    enemy.phase = 3;
    enemy.weakA = Math.PI / 2 - (enemy.id % 2 ? 1 : -1) * .62;
    enemy.weakCd = cd;
    const hit = traceAim(w, 780, 1, []);
    expect(hit.contact).toBe(cd === 2 ? 'hit' : 'weak');
    expect(w.run.weakHits).toBe(0);
    expect(enemy.weakCd).toBe(cd);
    w.release(); steps(w, .8);
    expect(w.run.weakHits).toBe(hit.contact === 'weak' ? 1 : 0);
  });

  it('marks real rebounds and resets the marker list between previews', () => {
    const w = emptyWorld(), banks: number[] = [];
    w.setAim(-1, -1);
    traceAim(w, 600, 1, [], banks);
    expect(banks).toHaveLength(2);
    expect(banks[0]).toBeCloseTo(w.build.stats.radius + .01);
    w.setAim(0, -1);
    w.obstacles.push({ kind: 'portal', ax: 270, ay: 705, bx: 100, by: 420, spin: 0, r: 22 });
    traceAim(w, 300, 1, [], banks);
    expect(banks).toEqual([]);
  });

  it('warns before spending a shot on a protected bank crystal', () => {
    const w = new World(arcadeRunConfig('trickshot', 1, { stage: 't4' }));
    w.beginAim();
    const hit = traceAim(w, 1000, 2, []);
    expect(hit.contact).toBe('bankRequired');
    w.release(); steps(w, .6);
    expect(hit.target?.alive).toBe(true);
    expect(w.balls[0].dy).toBeGreaterThan(0);
  });

  it('cannot charge or stream while the player is in the cancel area', () => {
    const w = emptyWorld();
    w.hand = 0;
    w.sendHome(w.spawnBall('main', 200, 550, 0, -1)!);
    w.beginAim();
    w.aim.cancelAt = { x: 270, y: 850 };
    steps(w, 1.5);
    expect(w.aim.holdTime).toBe(0);
    expect(w.aim.streamed).toBe(false);
    w.release(); steps(w, .1);
    expect(w.hand).toBe(1);
    expect(w.balls).toHaveLength(0);
    expect(w.aim.cancelAt).toBeNull();
  });

  it('cancels a Trickshot turn without consuming a shot', () => {
    const w = new World(arcadeRunConfig('trickshot', 1, { stage: 't4' }));
    w.beginAim();
    w.aim.cancelAt = { x: 190, y: 520 };
    w.release(); steps(w, .1);
    expect(w.arcade?.canFire()).toBe(true);
    expect(w.arcade?.result().shots).toBe(0);
  });
});
