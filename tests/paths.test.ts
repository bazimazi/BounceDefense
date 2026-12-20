import { describe, expect, it } from 'vitest';
import { ARENAS } from '../src/data/arenas';
import { CORES, TRAILS } from '../src/data/balls';
import { EVOLUTIONS } from '../src/data/synergies';
import { advancePath, equipTechnique, pathCount, pathCrowns, pathGoals, PATH_TRAILS } from '../src/meta/paths';
import { defaultProfile, migrate } from '../src/meta/profile';
import { applyRun, runConfig } from '../src/meta/progress';
import { emptyWorld, steps } from './helpers';

const stage = { arena: 'proving', difficulty: 0, pacts: [], seed: 1 };
const clear = () => ({ ...emptyWorld().summary(), time: 460, difficulty: 4, victory: true, maxWallChain: 12, bossesDefeated: ['fortress'],
  evolutions: EVOLUTIONS.slice(0, 4).map(x => x.id), poisonKills: 60, fireKills: 60, lightningKills: 80, explosionKills: 80,
  bestCombo: 50, healed: 250, frozenCount: 100, redirects: 12, eliteKills: 15, maxBallsInFlight: 6 });

describe('Core Paths', () => {
  it('lets every core earn a crown, paying each unique trail once', () => {
    const p = defaultProfile(), s = clear();
    expect(new Set(TRAILS.map(t => t.id)).size).toBe(TRAILS.length);
    for (const [i,c] of CORES.entries()) {
      if (i) p.unlockedCores.push(c.id);
      p.mastery[c.id] = 9000;
      for (let n = 0; n < 12; n++) {
        const run = { ...s, core: c.id, arena: ARENAS[n % 3].id };
        if (n < 11) advancePath(p, run);
        else expect(applyRun(p, run, []).path).toEqual({ before: 5, after: 6 });
      }
      expect(pathCrowns(p)).toBe(i + 1);
      expect(equipTechnique(p, c.id, 'nova')).toBe(true);
      for (const [at,id] of PATH_TRAILS) expect(p.cosmetics.filter(x => x === id)).toHaveLength(i+1 >= at ? 1 : 0);
    }
    const restored = migrate(JSON.parse(JSON.stringify(p)));
    expect(pathCrowns(restored)).toBe(11);
    expect(restored.paths.striker.equipped).toBe('nova');
  });

  it('keeps unique clears and recipes, best chains and cumulative objectives separate', () => {
    const p = defaultProfile();
    p.unlockedCores.push('pyro');
    const run = { ...clear(), maxWallChain: 7, fireKills: 30, evolutions: ['inferno', 'inferno'] };
    for (let i=0;i<2;i++) {
      advancePath(p, run);
      advancePath(p, { ...run, core:'pyro', victory:false });
    }
    expect(p.paths.striker).toMatchObject({ signature:7, arenas:['proving'], evolutions:['inferno'] });
    expect(p.paths.pyro).toMatchObject({ signature:60, arenas:[], abyss:false });
    expect(pathGoals(p,'pyro')[1].done).toBe(true);
    expect(equipTechnique(p,'pyro','echo')).toBe(false);
  });

  it('excludes early exits and daily objectives, credits lost battles, isolates daily loadouts', () => {
    const p = defaultProfile();
    p.mastery.striker = 4000;
    const run = { ...clear(), time: 30, victory:false, bossesDefeated:[], evolutions:[] };
    applyRun(p, run, [], undefined, undefined, { abandoned:true });
    applyRun(p, { ...run, daily:true }, []);
    expect(p.paths.striker).toBeUndefined();
    expect(applyRun(p, run, []).path).toEqual({ before:1, after:2 });
    expect(equipTechnique(p,'striker','echo')).toBe(true);
    expect(runConfig(p,stage).technique).toBe('echo');
    expect(runConfig(p,{ ...stage, daily:true }).technique).toBeUndefined();
    expect(equipTechnique(p,'striker')).toBe(true);
    expect(runConfig(p,stage).technique).toBeUndefined();
  });

  it('sanitizes corrupt records without losing legacy mastery', () => {
    const p = migrate({ mastery: { striker:4000 }, paths:{ fake:{}, striker:{ arenas:['proving','fake','proving'], bosses:-1, evolutions:null, equipped:'nova' } } });
    expect(pathCount(p,'striker')).toBe(1);
    expect(p.paths).toEqual({ striker:{ signature:0, bosses:0, arenas:['proving'], evolutions:[], abyss:false } });
  });

  it('leaves a short-lived clone on the old heading without duplicating payloads', () => {
    const w = emptyWorld({ technique:'echo' });
    w.time = 2; w.hand = 0;
    const b = w.spawnBall('main',270,300,0,-1)!;
    b.payload='frost';
    expect(w.redirect(400,300)).toBe(true);
    expect(w.balls[1]).toMatchObject({ kind:'clone', life:3, dx:0, dy:-1 });
    expect(w.balls[1].payload).toBeUndefined();
    expect(b.dx).toBe(1);
    steps(w,3.1);
    expect(w.balls.every(b => b.kind !== 'clone')).toBe(true);
  });

  it('fires a single three-shot fan per manual Surge without consuming ammo', () => {
    const w = emptyWorld({ technique:'nova' });
    w.surge.charge=w.surge.max;
    const hand=w.hand;
    w.activateSurge(); w.activateSurge();
    expect(w.balls.map(b => Math.sign(b.dx))).toEqual([-1,0,1]);
    expect(w.balls.every(b => b.kind === 'frenzy' && b.life === 5)).toBe(true);
    expect(w.hand).toBe(hand);
  });
});
