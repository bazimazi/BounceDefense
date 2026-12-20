import { describe, expect, it } from 'vitest';
import { ARENAS } from '../src/data/arenas';
import { RANK_MAX, rankXpFor } from '../src/data/meta';
import { legend, LEGEND_XP, redeemLegend, stampTour, tourTier, TOUR_TRAILS } from '../src/meta/career';
import { defaultProfile, migrate } from '../src/meta/profile';
import { applyRun, computeRewards, runConfig } from '../src/meta/progress';
import { emptyWorld } from './helpers';

const cap = Array.from({length:RANK_MAX-1}, (_,i) => rankXpFor(i+1)).reduce((sum,n) => sum+n, 0);
const win = () => ({ ...emptyWorld().summary(), time:500, victory:true, kills:250 });

describe('Legend rewards', () => {
  it('banks past XP without touching the old rank or paying twice on reload', () => {
    const p = migrate({ rankXp:cap+LEGEND_XP*13+200 });
    expect(legend(p)).toEqual({ level:13, ready:13, into:200 });
    expect(redeemLegend(p,'research',10)).toBe(20);
    const q = migrate(JSON.parse(JSON.stringify(p)));
    expect(legend(q)).toEqual({ level:13, ready:3, into:200 });
    expect(redeemLegend(q,'coins',4)).toBe(0);
    expect(redeemLegend(q,'cores',-1)).toBe(0);
    expect(redeemLegend(q,'cores',.5)).toBe(0);
    expect(redeemLegend(q,'cores',2)).toBe(8);
    expect(redeemLegend(q,'coins')).toBe(2400);
    expect(redeemLegend(q,'research')).toBe(0);
    expect(legend(q)).toEqual({ level:13, ready:0, into:200 });
    expect(q.rankXp).toBe(p.rankXp);
  });

  it('keeps the first 100 ranks intact, then crosses multiple levels in one run', () => {
    const p = defaultProfile();
    p.rankXp=cap-1;
    expect(legend(p)).toBeNull();
    expect(redeemLegend(p,'coins')).toBe(0);
    const report = applyRun(p, { ...win(), kills:40000 }, []);
    expect(p.cosmetics).toContain('ascendant');
    const xp=report.rewards.masteryXp-1;
    expect(legend(p)?.ready).toBe(Math.floor(xp/LEGEND_XP));
    expect(legend(p)!.ready).toBeGreaterThan(1);
    expect(legend(p)?.into).toBe(xp%LEGEND_XP);
  });
});

describe('World Tour', () => {
  it('only credits the first standard victory per arena, with a larger bonus for variety', () => {
    const p=defaultProfile(), run=win();
    p.unlockedCores.push('pyro');
    for (const s of [{ ...run, daily:true }, { ...run, victory:false }, { ...run, mode:'expedition' as const }])
      expect(stampTour(p,s,100)).toBeUndefined();
    const base=computeRewards(run,0).masteryXp;
    const r=applyRun(p,run,[]);
    expect(r.stamp?.xp).toBe(Math.round(base*.5));
    expect(p.mastery.striker).toBe(base+r.stamp!.xp);
    expect(p.rankXp).toBe(p.mastery.striker);
    expect(applyRun(p,run,[]).stamp).toBeUndefined();
    expect(stampTour(p,{ ...run,arena:'foundry' },100)?.xp).toBe(25);
    expect(stampTour(p,{ ...run,arena:'rift',core:'pyro' },100)?.xp).toBe(50);
    expect(migrate(p).tour).toEqual(p.tour);
  });

  it('completes 21 laps in either order and holds difficulty at Abyss', () => {
    const p=defaultProfile(), sample=win();
    for (let lap=0;lap<21;lap++) {
      const arenas=lap%2 ? [...ARENAS].reverse() : ARENAS;
      const difficulty=Math.min(4,lap);
      expect(tourTier(p)).toBe(difficulty);
      if (lap) expect(stampTour(p,{ ...sample,difficulty:difficulty-1 },100)).toBeUndefined();
      for (const [i,a] of arenas.entries()) {
        const r=applyRun(p,{ ...sample,arena:a.id,difficulty },[]);
        expect(r.stamp?.complete).toBe(i===5);
        expect(r.stamp?.count).toBe(i+1);
        if (i===5) expect(r.rewards.research).toBeGreaterThanOrEqual(2);
      }
      expect(p.tour).toEqual({ laps:lap+1,stamps:{} });
      for (const [at,id] of TOUR_TRAILS) expect(p.cosmetics.includes(id)).toBe(lap+1>=at);
    }
  });

  it('discards bad stamps and repairs invalid counters', () => {
    const p=migrate({ rankXp:cap+LEGEND_XP,legendSpent:9,tour:{laps:-4,stamps:{ proving:'striker',rift:'stale', fake:'striker' }} });
    expect(p.tour).toEqual({ laps:0,stamps:{ proving:'striker' } });
    expect(legend(p)?.ready).toBe(0);
  });
});

describe('Rally', () => {
  it('only offers help after two real defeats, with one optional opening pick until a win', () => {
    const p = defaultProfile(), lost = { ...win(), victory:false, difficulty:2 };
    const opts = { arena:'proving',difficulty:2,pacts:[],seed:44 };
    applyRun(p,lost,[],undefined,undefined,{abandoned:true});
    applyRun(p,{...lost,daily:true},[]);
    applyRun(p,{...lost,mode:'gauntlet'},[]);
    applyRun(p,{...lost,ascension:2},[]);
    expect(p.rally).toEqual({});
    applyRun(p,lost,[]);
    expect(p.rally[2]).toEqual({losses:1,enabled:false});
    applyRun(p,lost,[]);
    expect(p.rally[2]).toEqual({losses:2,enabled:false});
    expect(runConfig(p,opts).rally).toBe(false);
    p.rally[2].enabled=true;
    const q=migrate(JSON.parse(JSON.stringify(p)));
    const cfg=runConfig(q,opts);
    expect(emptyWorld(cfg).pendingLevels).toBe(emptyWorld({...cfg,rally:false}).pendingLevels+1);
    for(const changes of [{difficulty:1},{daily:true},{ascension:1},{mode:'gauntlet' as const}])
      expect(runConfig(q,{...opts,...changes}).rally).toBe(false);
    applyRun(q,{...lost,victory:true,difficulty:1},[]);
    expect(q.rally[2].enabled).toBe(true);
    applyRun(q,{...lost,victory:true},[]);
    expect(q.rally[2]).toBeUndefined();
  });
});
