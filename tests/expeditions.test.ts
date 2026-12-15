import { describe, expect, it } from 'vitest';
import { ARENAS, DIFFICULTIES, PACT_MAP } from '../src/data/arenas';
import { CORE_MAP } from '../src/data/balls';
import { CONTRACT_MAP } from '../src/data/contracts';
import { UPGRADE_MAP } from '../src/data/upgrades';
import { CHARTS, EXPEDITION_MILESTONES, MAX_SEALS, advanceExpedition, chartRecord, expeditionTier, routesFor, sealCount } from '../src/meta/expeditions';
import { applyRun, runConfig } from '../src/meta/progress';
import { defaultProfile, migrate } from '../src/meta/profile';
import type { Profile } from '../src/meta/types';
import { World } from '../src/sim/world';
import { runHeadless } from '../src/sim/bot';

function pilot(tier = 0) {
  const p = defaultProfile();
  p.tutorialDone = true;
  p.cleared.proving = tier;
  p.bossKills.fortress = 1;
  p.unlockedCores.push('pyro', 'tesla');
  return p;
}

function options(chart = 'flare', core = 'striker', route = 0, difficulty = 0, carry?: string) {
  return { mode: 'expedition' as const, expedition: { chart, core, route, carry },
    arena: 'proving', difficulty, ascension: 20, pacts: ['fragile'], seed: 42 };
}

function win(p: Profile, opts = options(), relics: string[] = []) {
  const w = new World(runConfig(p, opts));
  for (const id of relics) w.build.addRelic(id);
  w.finish(true);
  return applyRun(p, w.summary(), w.newDiscoveries);
}

describe('Expeditions', () => {
  it('requires a Standard clear, an earned tier, a real route and an owned core', () => {
    const p = defaultProfile();
    expect(expeditionTier(p)).toBe(-1);
    expect(runConfig(p, options()).expedition).toBeUndefined();
    p.tutorialDone = true;
    expect(runConfig(p, options()).expedition).toBeUndefined();
    p.cleared.proving = 0;
    for (const o of [options('invalid'), options('flare', 'pyro'), options('flare', 'striker', 2),
      options('flare', 'striker', 0, 1), { ...options(), daily: true }]) {
      expect(runConfig(p, o).expedition).toBeUndefined();
    }
    expect(runConfig(p, options('flare', 'striker', 0, 0, 'iron_heart')).expedition?.carry).toBeUndefined();
  });

  it('saves a checkpoint before boss unlocks, keeps it on losses and isolates other charts and tiers', () => {
    let p = pilot(2);
    const w = new World(runConfig(p, options()));
    const first = w.cfg.expedition!;
    const s = { ...w.summary(), victory: true, relics: ['iron_heart', 'war_drum'], bossesDefeated: ['magnetar'] };
    p.pendingRun = { summary: s, discoveries: [], day: '2026-12-15' };
    p = migrate(JSON.parse(JSON.stringify(p)));
    const saved = p.pendingRun!;
    p.pendingRun = null;
    expect(applyRun(p, saved.summary, saved.discoveries).expedition?.finished).toBe(false);
    expect(advanceExpedition(p, s)).toBeUndefined();
    expect(chartRecord(p, 'flare', 1).crew).toEqual([]);
    expect(chartRecord(p, 'storm', 0).crew).toEqual([]);
    const resume = options('flare', 'pyro', 1, 0, 'iron_heart');
    const cfg = runConfig(p, resume);
    expect(cfg.expedition?.leg).toBe(2);
    expect(cfg.expedition?.upgrades[0]).toBe(first.upgrades[0]);
    expect(cfg.core).toBe('pyro');
    expect(p.loadout.core).toBe('striker');
    const next = new World(cfg);
    expect(next.build.relics).toEqual(['iron_heart']);
    expect(next.relicChoices()).not.toContain('iron_heart');
    expect(next.hp).toBe(next.maxHp);
    expect(next.maxHp).toBe(cfg.pacts.includes('fragile') ? 85 : 170);
    expect(CONTRACT_MAP.relics.value(next.summary())).toBe(0);
    const checkpoint = JSON.stringify(p.expeditions);
    applyRun(p, next.summary(), [], undefined, undefined, { abandoned: true });
    expect(p.stats.relicsFound).toBe(2);
    expect(JSON.stringify(p.expeditions)).toBe(checkpoint);
    p = migrate(JSON.parse(JSON.stringify(p)));
    expect(runConfig(p, resume).expedition).toEqual(cfg.expedition);
    expect(p.cleared).toEqual({ proving: 2 });
  });

  it('applies carried relics to the opening hand, barrier and reroll supply', () => {
    const p = pilot();
    p.unlockedRelics.push('chaos_die');
    win(p, options(), ['twin_engines', 'bulwark_plate', 'chaos_die']);
    const start = (carry: string) => new World(runConfig(p, options('flare', 'striker', 0, 0, carry)));
    const twins = start('twin_engines');
    expect(twins.hand).toBe(2);
    expect(twins.summary().maxBallsOwned).toBe(2);
    expect(start('bulwark_plate').barrier.charges).toBe(1);
    expect(start('chaos_die').rerolls).toBe(3);
  });

  it('awards first clear and three-core seals independently, with no repeat or stale payouts', () => {
    const p = pilot();
    const cross = (cores: string[]) => cores.map(c => win(p, options('flare', c))).at(-1)!.expedition!;
    const solo = cross(['striker', 'striker', 'striker']);
    expect(solo).toMatchObject({ finished: true, gained: 1, total: 1 });
    expect(solo.rewards).toContainEqual({ type: 'cores', amount: 3 });
    expect(p.unlockedRelics).toContain('sunstone');
    const diverse = cross(['striker', 'pyro', 'tesla']);
    expect(diverse.rewards).toEqual([{ type: 'research', amount: 2 }]);
    expect(cross(['striker', 'pyro', 'tesla']).rewards).toEqual([]);
    expect(chartRecord(p, 'flare', 0)).toEqual({ wins: 3, diverse: true, crew: [], relics: [] });
    expect(sealCount(p)).toBe(2);
  });

  it('validates all branches and plays all 90 stages through save round trips to the final reward', () => {
    let p = pilot(9);
    for (const arena of ARENAS) p.bossKills[arena.bossId] = 1;
    p.ascension = 15;
    for (const chart of CHARTS) {
      for (const leg of chart.legs) for (const [up, pact] of leg) {
        expect(UPGRADE_MAP[up]).toBeDefined();
        expect(UPGRADE_MAP[up].locked).toBeFalsy();
        expect(PACT_MAP[pact]).toBeDefined();
      }
      for (let d = 0; d < DIFFICULTIES.length; d++) {
        for (const [i, core] of p.unlockedCores.slice(0, 3).entries()) {
          const routes = routesFor(p, chart, d);
          expect(routes).toEqual(routesFor(p, chart, d));
          expect(new Set(routes.map(r => r.arena)).size).toBe(2);
          for (const [index, route] of routes.entries()) {
            const cfg = runConfig(p, options(chart.id, core, index, d));
            const w = new World(cfg);
            expect(cfg.ascension).toBe(0);
            expect(cfg.pacts).toEqual(route.pacts);
            expect(new Set(cfg.pacts).size).toBe(i === 2 ? 2 : 1);
            expect(cfg.expedition?.upgrades).toHaveLength(i + 1);
            expect(w.build.history).toEqual([...CORE_MAP[core].startUpgrades, ...cfg.expedition!.upgrades]);
            expect(w.summary().mode).toBe('expedition');
          }
          const report = win(p, options(chart.id, core, i % 2, d));
          expect(report.expedition?.gained).toBe(i === 2 ? 2 : 0);
          p = migrate(JSON.parse(JSON.stringify(p)));
        }
      }
    }
    expect(sealCount(p)).toBe(MAX_SEALS);
    expect(p.ascension).toBe(15);
    expect(p.cleared).toEqual({ proving: 9 });
    for (const { reward } of EXPEDITION_MILESTONES) {
      if (reward.type === 'relic') expect(p.unlockedRelics).toContain(reward.id);
      if (reward.type === 'cosmetic') expect(p.cosmetics).toContain(reward.id);
    }
  });

  it('filters corrupted records, ignores locked relics and restores older saves', () => {
    expect(migrate({ version: 4 }).expeditions).toEqual({});
    const r = { wins: -1, diverse: true, crew: [{ core: 'striker', upgrade: 'ignite' }],
      relics: ['iron_heart', 'iron_heart', 'keel', 'missing', null, 'constructor'] };
    const p = migrate({ ...pilot(), lastExpedition: 'bogus', expeditions: { bogus: r, 'flare-0': r, 'flare-1': r,
      'storm-0': { ...r, crew: [null] } } });
    expect(Object.keys(p.expeditions).sort()).toEqual(['flare-0', 'storm-0']);
    expect(p.lastExpedition).toBe('');
    expect(chartRecord(p, 'flare', 0)).toEqual({ wins: 0, diverse: false, crew: r.crew, relics: ['iron_heart'] });
    expect(chartRecord(p, 'storm', 0).crew).toEqual([]);
    expect(sealCount(p)).toBe(0);
  });

  it('runs an actual seeded expedition battle with normal drafting, bosses and a summary', () => {
    const p = pilot();
    const cfg = runConfig(p, options());
    const result = runHeadless(cfg);
    expect(result.world.state).toBe('over');
    expect(result.summary.time).toBeGreaterThan(90);
    expect(result.summary.expedition).toEqual(cfg.expedition);
    expect(result.summary.upgrades.length).toBeGreaterThan(1);
    const report = applyRun(p, result.summary, result.world.newDiscoveries);
    expect(report.expedition).toBeDefined();
    expect(chartRecord(p, 'flare', 0).crew.length).toBe(Number(result.summary.victory));
  });
});
