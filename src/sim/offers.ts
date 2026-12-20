import { EVOLUTIONS, EVOLUTION_MAP, SYNERGIES } from '../data/synergies';
import { UPGRADES, UPGRADE_MAP } from '../data/upgrades';
import type { BuildView, Rarity } from '../data/types';
import type { Rng } from '../core/rng';
import type { Build } from './build';

export type Offer =
  | { kind: 'upgrade'; id: string; level: number }
  | { kind: 'evolution'; id: string }
  | { kind: 'relic'; id: string }
  | { kind: 'heal' }
  | { kind: 'coins' };

export interface OfferContext {
  build: Build;
  rng: Rng;
  /** Upgrades unlocked for this profile (pool). */
  pool: ReadonlySet<string>;
  banished: ReadonlySet<string>;
  /** Fate Weaving: at least one rare or better card in every draft. */
  guaranteeRare?: boolean;
  /** A Codex target influences the next draw, never the cards already dealt. */
  focus?: string;
  count: number;
  /** 0-based index of this level-up in the run. */
  levelIndex: number;
  /** Bloodless: healing offers would do nothing. */
  noHeal?: boolean;
  /** Different upgrades a build may hold (MAX_DISTINCT_UPGRADES unless a Sigil raises it). */
  slots?: number;
}

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 100, rare: 48, epic: 18, legendary: 6 };
const RARITY_TIER: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
export const MAX_DISTINCT_UPGRADES = 10;

export function isOfferable(id: string, ctx: OfferContext): boolean {
  const def = UPGRADE_MAP[id];
  if (!def) return false;
  if (ctx.banished.has(id)) return false;
  if (def.core && def.core !== ctx.build.core) return false;
  const lvl = ctx.build.level(id);
  if (lvl >= ctx.build.maxLevel(id)) return false;
  if (lvl === 0) {
    if (!ctx.pool.has(id)) return false;
    if (ctx.build.upgrades.size >= (ctx.slots ?? MAX_DISTINCT_UPGRADES)) return false;
  }
  return true;
}

export function availablePlans(ctx: OfferContext): string[] {
  const b = ctx.build;
  const slots = (ctx.slots ?? MAX_DISTINCT_UPGRADES) - b.upgrades.size;
  return EVOLUTIONS.filter(evo => {
    if (b.evolutions.has(evo.id)) return false;
    let missing = 0;
    for (const r of evo.recipe) {
      const need = b.recipeLevel(r.level);
      if (b.level(r.id) >= need) continue;
      if (!isOfferable(r.id, ctx) || b.maxLevel(r.id) < need) return false;
      if (!b.level(r.id) && ++missing > slots) return false;
    }
    return true;
  }).map(e => e.id);
}

export function upgradeWeight(id: string, ctx: OfferContext): number {
  const def = UPGRADE_MAP[id];
  const b = ctx.build;
  let w = RARITY_WEIGHT[def.rarity] * (def.weight ?? 1);
  // Luck improves rarity odds, it never adds raw power.
  w *= 1 + b.stats.luck * 0.3 * RARITY_TIER[def.rarity];
  // Build-aware offers: favour what the player is already investing in.
  if (b.level(id) > 0) w *= 1.6;
  let affinity = 0;
  for (const t of def.tags) affinity += Math.min(b.tag(t), 4);
  w *= 1 + Math.min(affinity * 0.08, 1);
  // Evolution catalysts become more likely when the main ingredient is maxed.
  for (const evoId of b.eligibleEvolutionsPartial()) {
    if (EVOLUTION_MAP[evoId].recipe.some((r) => r.id === id)) w *= 2;
  }
  if (ctx.focus && EVOLUTION_MAP[ctx.focus]?.recipe.some(r => r.id === id && b.level(id) < b.recipeLevel(r.level))) w *= 3;
  // First picks: teach the fun stuff first.
  if (ctx.levelIndex < 2) {
    if (def.category === 'utility' || def.category === 'defense') w *= 0.15;
    if (def.category === 'element' || def.category === 'offense') w *= 1.6;
  }
  return w;
}

/** Synergies that taking one more level of `id` would activate (for card hints). */
export function previewSynergies(build: Build, id: string): string[] {
  const def = UPGRADE_MAP[id];
  if (!def) return [];
  const view: BuildView = {
    core: build.core,
    level: (x) => build.level(x) + (x === id ? 1 : 0),
    tag: (t) => build.tag(t) + (def.tags.includes(t) ? 1 : 0),
    hasEvolution: (x) => build.hasEvolution(x),
  };
  return SYNERGIES.filter((s) => !build.synergies.has(s.id) && s.requires(view)).map((s) => s.id);
}

/** Evolutions this upgrade is an ingredient of. */
export function feedsEvolutions(id: string): string[] {
  return EVOLUTIONS.filter((e) => e.recipe.some((r) => r.id === id)).map((e) => e.id);
}

export function makeOffers(ctx: OfferContext): Offer[] {
  const out: Offer[] = [];
  for (const evo of ctx.build.eligibleEvolutions()) {
    if (out.length < ctx.count) out.push({ kind: 'evolution', id: evo });
  }
  const candidates = UPGRADES.map((u) => u.id).filter((id) => isOfferable(id, ctx));
  while (out.length < ctx.count && candidates.length > 0) {
    const pick = ctx.rng.weighted(candidates, (id) => upgradeWeight(id, ctx));
    if (!pick) break;
    candidates.splice(candidates.indexOf(pick), 1);
    out.push({ kind: 'upgrade', id: pick, level: ctx.build.level(pick) + 1 });
  }
  // Fate Weaving swaps the last common card for a rarer one when the draw had none.
  if (ctx.guaranteeRare && !out.some((o) => o.kind === 'evolution' || (o.kind === 'upgrade' && UPGRADE_MAP[o.id].rarity !== 'common'))) {
    const rare = candidates.filter((id) => UPGRADE_MAP[id].rarity !== 'common');
    const pick = rare.length ? ctx.rng.weighted(rare, (id) => upgradeWeight(id, ctx)) : null;
    const slot = out.map((o) => o.kind).lastIndexOf('upgrade');
    if (pick && slot >= 0) out[slot] = { kind: 'upgrade', id: pick, level: ctx.build.level(pick) + 1 };
  }
  if (out.length === 0) out.push(...(ctx.noHeal ? [] : [{ kind: 'heal' } as const]), { kind: 'coins' });
  return out;
}
