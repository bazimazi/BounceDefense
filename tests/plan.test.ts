import { describe, expect, it } from 'vitest';
import { UPGRADE_MAP } from '../src/data/upgrades';
import { Rng } from '../src/core/rng';
import { availablePlans, makeOffers, upgradeWeight, type OfferContext } from '../src/sim/offers';
import { emptyWorld } from './helpers';

describe('Evolution Codex focus', () => {
  it('only changes future drafts and handles bans and cancellation', () => {
    const w = emptyWorld({ flags: ['codex', 'banish'] });
    expect(w.focusEvolution('inferno')).toBe(false);
    w.pendingLevels = 1;
    w.openLevelUp();
    const dealt = JSON.stringify(w.offers);
    expect(w.focusEvolution('invalid')).toBe(false);
    expect(w.focusEvolution('inferno')).toBe(true);
    expect(w.focusEvolution()).toBe(true);
    expect(w.focusEvolution('inferno')).toBe(true);
    expect(JSON.stringify(w.offers)).toBe(dealt);
    expect(w.banish('ignite')).toBe(true);
    expect(w.evolutionFocus).toBeUndefined();
    expect(w.plans()).not.toContain('inferno');
    expect(emptyWorld({ flags: [] }).plans()).toEqual([]);
  });

  it('accounts for slots, locked cards, a catalyst discount and already acquired ingredients', () => {
    const w = emptyWorld({ flags: ['codex', 'evocat'] });
    const ctx: OfferContext = { build: w.build, rng: new Rng(1), pool: w.pool, banished: new Set(), slots: w.build.upgrades.size + 1, count: 3, levelIndex: 2 };
    expect(availablePlans(ctx)).not.toContain('inferno');
    ctx.slots!++;
    expect(availablePlans(ctx)).toContain('inferno');
    ctx.pool = new Set(['ignite']);
    expect(availablePlans(ctx)).not.toContain('inferno');
    w.build.addUpgrade('volatile');
    expect(availablePlans(ctx)).toContain('inferno');
    for (let i = 0; i < 4; i++) w.build.addUpgrade('ignite');
    expect(makeOffers(ctx)[0]).toEqual({ kind: 'evolution', id: 'inferno' });
    w.build.addEvolution('inferno');
    expect(availablePlans(ctx)).not.toContain('inferno');
  });

  it('triples only unfinished ingredient weights and preserves the rare guarantee', () => {
    const w = emptyWorld({ flags: ['codex'] });
    w.build.addUpgrade('volatile');
    const ctx: OfferContext = { build: w.build, rng: new Rng(1), pool: w.pool, banished: new Set(), count: 3, levelIndex: 4, guaranteeRare: true };
    const focused = { ...ctx, focus: 'inferno' };
    expect(upgradeWeight('ignite', focused)).toBeCloseTo(upgradeWeight('ignite', ctx) * 3);
    expect(upgradeWeight('volatile', focused)).toBe(upgradeWeight('volatile', ctx));
    expect(upgradeWeight('velocity', focused)).toBe(upgradeWeight('velocity', ctx));
    const draws = (chosen: OfferContext) => {
      let count = 0;
      for (let n = 1; n <= 500; n++) {
        const offers = makeOffers({ ...chosen, rng: new Rng(n) });
        expect(offers.some(o => o.kind === 'upgrade' && UPGRADE_MAP[o.id].rarity !== 'common')).toBe(true);
        if (offers.some(o => o.kind === 'upgrade' && o.id === 'ignite')) count++;
      }
      return count;
    };
    expect(draws(focused)).toBeGreaterThan(draws(ctx));
  });
});
