import { describe, expect, it } from 'vitest';
import { defaultProfile, migrate } from '../src/meta/profile';
import { applyRun, runConfig } from '../src/meta/progress';
import { SIM_DT } from '../src/sim/types';
import { emptyWorld, steps } from './helpers';

describe('Specialist payloads', () => {
  it('keeps classic saves and fixed challenges unaffected', () => {
    const p = defaultProfile();
    p.tutorialDone = true;
    p.loadout.payload = 'bomber';
    const opts = { arena: 'proving', seed: 1, pacts: [], difficulty: 0 };
    expect(runConfig(migrate(p), opts).payload).toBe('bomber');
    expect(runConfig(p, { ...opts, daily: true }).payload).toBe('none');
    expect(migrate({ ...p, loadout: { ...p.loadout, payload: 'bogus' } }).loadout.payload).toBe('none');
    for (const cfg of [{ tutorial: true }, { daily: true }, { mode: 'siege' as const }]) {
      expect(emptyWorld({ ...cfg, payload: 'bomber' }).payload.ready).toBe(false);
    }
  });
  it('reserves charges for the next powered release and keeps ordinary shots unchanged', () => {
    const w = emptyWorld({ payload: 'bomber', reservePayload: true });
    w.beginAim(); w.release(); steps(w, .1);
    expect(w.balls[0].payload).toBeUndefined();
    expect(w.payload.ready).toBe(true);
    w.activateRecall(); steps(w, .5);
    w.beginAim(); w.aim.holdTime = .7; w.release(); w.step(SIM_DT);
    expect(w.balls[0]).toMatchObject({ powered: true, payload: 'bomber' });
    expect(w.payload.ready).toBe(false);
  });
  it.each([['medic','lifeline'], ['bomber','firework'], ['frost','rime']] as const)('tracks %s separately across saves and pays each milestone once', (payload, trail) => {
    let p = defaultProfile(); p.tutorialDone = true;
    const s = emptyWorld({ payload }).summary();
    const record = (n: number) => applyRun(p, { ...s, time: 400, payloadBanks: n, payloadHits: n }, []);
    applyRun(p, { ...s, time: 20, payloadBanks: 1, payloadHits: 1 }, [], undefined, undefined, { abandoned: true });
    expect(p.payloadBanks[payload]).toBe(0);
    record(9); const baseline = p.research;
    record(1); expect(p.research).toBeGreaterThanOrEqual(baseline + 2);
    p = migrate(p);
    record(40); expect(p.cosmetics).toContain(trail);
    expect(Object.values(p.payloadBanks).reduce((a,b) => a+b, 0)).toBe(50);
    const after = p.research; record(1);
    expect(p.research).toBe(after);
    record(99); expect(p.research).toBeGreaterThanOrEqual(after + 6);
  });
  it('gives a single main ball the charge, even during a multi-ball volley', () => {
    const w = emptyWorld({ payload: 'medic' });
    w.onBuildChanged(w.build.addUpgrade('extra_ball')); w.hand = 2;
    w.beginAim(); w.release(); steps(w, .2);
    expect(w.balls.map(b => b.payload)).toEqual(['medic', undefined]);
    const first = w.balls[0];
    const shard = w.spawnBall('shard', first.x, first.y, 1, -1, first)!;
    expect(shard.payload).toBeUndefined();
    w.activateRecall(); steps(w, .5);
    expect(w.payload.ready).toBe(false);
    w.time = w.payload.readyAt;
    w.beginAim(); w.release(); w.step(SIM_DT);
    expect(w.balls.filter(b => b.payload)).toHaveLength(1);
  });
  it('blasts nearby targets once and records its damage separately', () => {
    const w = emptyWorld({ payload: 'bomber' });
    const e = w.spawnEnemy('brute', 270, 565, { hpMult: 50 })!;
    const near = w.spawnEnemy('brute', 345, 565, { hpMult: 50 })!;
    const far = w.spawnEnemy('brute', 470, 565, { hpMult: 50 })!;
    w.beginAim(); w.setAim(0, -1); w.release(); steps(w, .55);
    expect(w.payload.hits).toBe(1);
    expect(near.hp).toBeLessThan(near.maxHp); expect(far.hp).toBe(far.maxHp);
    expect(e.hp).toBeLessThan(near.hp);
    expect(w.damageReport().some(([id, n]) => id === 'payload' && n > 0)).toBe(true);
  });
  it('deflection retains the charge until a successful hit', () => {
    const w = emptyWorld({ payload: 'frost' });
    w.spawnEnemy('shielder', 270, 525, { hpMult: 10 });
    w.beginAim(); w.setAim(0, -1); w.release(); steps(w, .45);
    expect(w.payload.hits).toBe(0);
    expect(w.balls[0].payload).toBe('frost');
  });
  it('widens a banked freeze, skips phased targets and cannot stack a second trigger', () => {
    const w = emptyWorld({ payload: 'frost' });
    const enemy = w.spawnEnemy('brute', 100, 480)!;
    const edge = w.spawnEnemy('brute', 240, 480)!;
    const phased = w.spawnEnemy('grunt', 130, 480)!;
    phased.phased = true; enemy.spawnT = edge.spawnT = phased.spawnT = 1;
    const b = w.spawnBall('main', 100, 480, 1, -1)!;
    b.wallBounces = 1; w.payload.load(b);
    w.payload.impact(b, enemy); w.payload.impact(b, enemy);
    expect(edge.st.frozenT).toBe(2.4); expect(phased.st.frozenT).toBe(0);
    expect(w.summary()).toMatchObject({ payload: 'frost', payloadHits: 1, payloadBanks: 1 });
  });
  it.each([false,true])('medic respects Bloodless and grants Surge instead of wasted repairs (%s)', bloodless => {
    const w = emptyWorld({ payload: 'medic', pacts: bloodless ? ['no_heal'] : [] });
    w.hp -= 10;
    const b = w.spawnBall('main', 270, 400, 1, -1)!;
    b.wallBounces = 1; w.payload.load(b); w.payload.impact(b, w.spawnEnemy('grunt', 270, 400)!);
    expect(w.hp).toBe(w.maxHp - (bloodless ? 10 : 5));
    expect(w.surge.charge).toBe(bloodless ? 18 : 0);
  });
});
