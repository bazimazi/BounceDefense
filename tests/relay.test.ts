import { describe, expect, it } from 'vitest';
import { dailyKey, hashString } from '../src/core/rng';
import { traceAim } from '../src/sim/physics';
import { World } from '../src/sim/world';
import { SIM_DT } from '../src/sim/types';
import { arcadeRunConfig } from '../src/sim/arcade';
import { relayBoard, RelayRun } from '../src/sim/relay';
import { applyArcade } from '../src/meta/arcade';
import { defaultProfile, migrate } from '../src/meta/profile';

function run(seed = 1) {
  const w = new World(arcadeRunConfig('relay', seed, { relayDay: '2026-12-17' }));
  return { w, a: w.arcade as RelayRun };
}
function fire(w: World, slope: number) {
  w.beginAim(); w.setAim(slope, -1); w.release();
  const a = w.arcade as RelayRun;
  expect(a.canFire()).toBe(false);
  for (let i = 0; i < 800 && a.flying; i++) {
    w.step(SIM_DT); w.fx.length = 0;
  }
  expect(a.flying).toBe(false);
}

describe('Star Relay', () => {
  it('provides a reachable five-link sun route on all 500 sampled boards in real physics', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { w, a } = run(seed);
      for (let i = 0; i < 5; i++) {
        const layout = relayBoard(seed, i, w.build.stats.radius);
        expect(a.nodes).toEqual(layout.nodes);
        expect(a.nodes.length).toBe(20 + i);
        expect(a.nodes.filter(n => n.kind === 'shield')).toHaveLength(i >= 2 ? 1 : 0);
        expect(a.nodes.filter(n => n.kind === 'sun')).toHaveLength(2);
        fire(w, layout.slope);
        expect(a.splits[i], 'seed ' + seed + ', board ' + i).toBeGreaterThanOrEqual(1200);
      }
      expect(a.canFire()).toBe(false);
      expect(a.result().cleared).toBe(true);
      expect(a.result().score).toBe(a.splits.reduce((a,b) => a+b));
      expect(w.victory).toBe(true);
    }
  });
  it('rotates through a full UTC year with a reachable top medal and exactly three medals per day', () => {
    const profile = defaultProfile();
    const layouts = new Set<string>();
    for (let day = 1; day <= 365; day++) {
      const relayDay = dailyKey(new Date(Date.UTC(2027, 0, day)));
      const seed = hashString('relay-' + relayDay);
      const w = new World(arcadeRunConfig('relay', seed, { relayDay }));
      const a = w.arcade as RelayRun;
      layouts.add(JSON.stringify(a.nodes));
      for (let i = 0; i < 5; i++) fire(w, relayBoard(seed, i, w.build.stats.radius).slope);
      expect(a.result().cleared).toBe(true);
      expect(applyArcade(profile, a.result()).coins, relayDay).toBe(300);
      expect(applyArcade(profile, a.result()).coins).toBe(0);
    }
    expect(layouts.size).toBe(365);
    expect(profile.relay.medals).toBe(1095);
  });
  it('keeps a medal route within half a degree of the intended angle', () => {
    for (const error of [-.5, .5]) {
      for (let seed = 1; seed <= 100; seed++) {
        const { w, a } = run(seed);
        for (let i = 0; i < 5; i++) {
          const { slope } = relayBoard(seed, i, w.build.stats.radius);
          fire(w, Math.tan(Math.atan(slope) + error * Math.PI / 180));
          expect(a.splits[i], 'seed ' + seed + ', board ' + i).toBeGreaterThanOrEqual(1200);
        }
      }
    }
  });
  it('a shield absorbs just one mine in flight and in the aiming guide', () => {
    for (const secondMine of [true, false]) {
      const { w, a } = run();
      a.nodes = (['shield', 'mine', 'sun', secondMine ? 'mine' : 'star'] as const)
        .map((kind, i) => ({ x: 270, y: 700 - i * 100, r: 16, kind, taken: false }));
      w.setAim(0, -1);
      const trace = traceAim(w, 1300, 3, []);
      expect(trace.mine).toBe(secondMine ? a.nodes[3] : undefined);
      expect(a.nodes.every(n => !n.taken)).toBe(true);
      a.toggleBoost();
      fire(w, 0);
      expect(a.splits[0]).toBe(secondMine ? 0 : 1300);
      expect(a.shielded).toBe(false);
    }
  });
  it('banks a chain exactly once, ends on a mine and ignores later pickups', () => {
    const { w, a } = run();
    a.nodes = (['star','sun','mine','star'] as const).map((kind, i) => ({ x: 270, y: 700 - i * 100, r: 16, kind, taken: false }));
    fire(w, 0);
    expect(a.splits).toEqual([450]);
    expect(a.score).toBe(450);
    expect(a.chain).toBe(0);
    expect(a.canFire()).toBe(true);
    const p = defaultProfile();
    applyArcade(p, a.result());
    expect(p.relay.record).toBe(0);
  });
  it('stops the preview on a mine and risks only the boosted board with no recall escape', () => {
    const { w, a } = run();
    fire(w, relayBoard(1, 0, w.build.stats.radius).slope);
    const before = a.score;
    a.nodes = (['star','sun','mine','star'] as const).map((kind, i) => ({ x: 270, y: 700 - i * 100, r: 16, kind, taken: false }));
    w.setAim(0, -1);
    const trace = traceAim(w, 1300, 3, []);
    expect(trace.mine).toBe(a.nodes[2]);
    expect(trace.ey).toBeGreaterThan(500);
    expect(a.score).toBe(before);
    a.toggleBoost();
    w.beginAim(); w.release(); w.step(SIM_DT);
    expect(w.canRecall()).toBe(false);
    for (let i = 0; i < 600 && a.flying; i++) w.step(SIM_DT);
    expect(a.score).toBe(before);
    expect(a.splits[1]).toBe(0);
    a.toggleBoost();
    expect(a.armed).toBe(false);
  });
  it('doubles one clean shot, retains the best ghost only, and rejects malformed paths', () => {
    const { w, a } = run();
    a.toggleBoost();
    for (let i = 0; i < 5; i++) {
      a.nodes = [{ kind: 'star', x: 270, y: 300, r: 16, taken: false }];
      fire(w, 0);
    }
    expect(a.splits).toEqual([200,100,100,100,100]);
    const p = defaultProfile();
    applyArcade(p, a.result());
    applyArcade(p, { ...a.result(), score: 200, routes: [] });
    expect(migrate(p).relay.ghost).toEqual(a.routes);
    p.relay.ghost[1].path[0] = Infinity;
    expect(migrate(p).relay.ghost).toEqual([]);
  });
  it('pays only new tiers and carries permanent rewards across missed days and reloads', () => {
    let p = defaultProfile();
    const daily = (day: number, score: number) => applyArcade(p, {
      mode: 'relay', cleared: true, time: 12, coins: 0, score, relayDay: '2026-12-' + day,
    });
    expect(daily(2, 1499).coins).toBe(0);
    expect(daily(2, 1500).coins).toBe(100);
    expect(daily(2, 3500).coins).toBe(100);
    expect(daily(2, 1000).coins).toBe(0);
    expect(daily(2, 6000).coins).toBe(100);
    p = migrate(p);
    expect(daily(2, 9500).coins).toBe(0);
    expect(daily(12, 6000).coins).toBe(300);
    expect(p.cosmetics).toContain('stardust');
    expect(daily(2, 6000).coins).toBe(0);
    for (let day = 13; day <= 20; day++) daily(day, 6000);
    expect(p.relay.medals).toBe(30);
    expect(p.cosmetics).toContain('eclipse');
    expect(p.relay.record).toBe(9500);
    expect(p.stats.coinsEarned).toBe(3000);
  });
  it('separates practice from daily scores, medals, coins and ghosts', () => {
    const p = defaultProfile();
    const practice = { mode: 'relay' as const, cleared: true, time: 12, coins: 0, score: 8100 };
    const report = applyArcade(p, practice);
    expect(report.coins).toBe(0);
    expect(report.newBest).toBe(true);
    expect(p.relay).toEqual({ day: '', best: 0, practice: 8100, record: 0, medals: 0, ghost: [] });
    expect(applyArcade(p, { ...practice, score: 9300, cleared: false }).newBest).toBe(false);
    expect(p.relay.practice).toBe(8100);
  });
  it('keeps the higher daily result, rotates at day change and keeps the lifetime record', () => {
    const p = defaultProfile();
    const result = { mode: 'relay' as const, cleared: true, time: 20, coins: 0, score: 3200, relayDay: '2026-12-17' };
    expect(applyArcade(p, result).newBest).toBe(true);
    expect(applyArcade(p, { ...result, score: 300 }).newBest).toBe(false);
    expect(migrate(p).relay.best).toBe(3200);
    applyArcade(p, { ...result, score: 2000, relayDay: '2026-12-18' });
    expect(p.relay.best).toBe(2000);
    expect(p.relay.record).toBe(3200);
  });
});
