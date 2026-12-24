import { hasOwn } from '../core/objects';
import { ARENAS } from '../data/arenas';
import { CORES } from '../data/balls';
import { masteryLevel } from '../data/meta';
import { EVOLUTIONS } from '../data/synergies';
import type { Profile, RunSummary } from './types';

export const TECHNIQUES = ['echo', 'battery', 'nova'] as const;
export type Technique = typeof TECHNIQUES[number];
export const PATH_TRAILS = [[1, 'sunflare'], [5, 'ionwake'], [11, 'regalia']] as const;

export interface CorePath {
  signature: number;
  bosses: number;
  arenas: string[];
  evolutions: string[];
  abyss: boolean;
  equipped?: Technique;
}

type Challenge = { target: number; score: (s: RunSummary) => number; best?: boolean };
const signatures = {
  striker: { target: 12, score: s => s.maxWallChain, best: true },
  pyro: { target: 60, score: s => s.fireKills },
  tesla: { target: 80, score: s => s.lightningKills },
  cryo: { target: 100, score: s => s.frozenCount },
  blood: { target: 250, score: s => s.healed },
  void: { target: 12, score: s => s.redirects ?? 0 },
  venom: { target: 60, score: s => s.poisonKills ?? 0 },
  titan: { target: 15, score: s => s.eliteKills },
  gemini: { target: 6, score: s => s.maxBallsInFlight, best: true },
  blast: { target: 80, score: s => s.explosionKills },
  chrono: { target: 50, score: s => s.bestCombo, best: true },
} satisfies Record<string, Challenge>;
type Core = keyof typeof signatures;
const limit = (x: number, max: number) => Number.isFinite(x) ? Math.min(max, Math.max(0, Math.floor(x))) : 0;
const unique = (ids: string[], defs: { id: string }[]) =>
  defs.filter(d => Array.isArray(ids) && ids.includes(d.id)).map(d => d.id);
const fresh = (): CorePath => ({ signature: 0, bosses: 0, arenas: [], evolutions: [], abyss: false });

export function pathGoals(p: Profile, core: string) {
  const r = p.paths[core] ?? fresh();
  const id = core as Core;
  const rows = [
    ['mastery', masteryLevel(p.mastery[core] ?? 0).level, 4],
    [id, r.signature, signatures[id].target],
    ['arenas', r.arenas.length, 3],
    ['evolutions', r.evolutions.length, 4],
    ['bosses', r.bosses, 12],
    ['abyss', +r.abyss, 1],
  ] as const;
  return rows.map(([key, value, target]) => ({ key, value: Math.min(value, target), target, done: value >= target }));
}

export const pathCount = (p: Profile, core: string) => pathGoals(p, core).filter(g => g.done).length;
export const pathCrowns = (p: Profile) => CORES.filter(c => pathCount(p, c.id) === 6).length;
export const techniqueCost = (id: Technique) => (TECHNIQUES.indexOf(id) + 1) * 2;

export function equipTechnique(p: Profile, core: string, id?: Technique): boolean {
  if (!p.unlockedCores.includes(core) || !p.paths[core] || !hasOwn(signatures, core)) return false;
  if (id && (!TECHNIQUES.includes(id) || pathCount(p, core) < techniqueCost(id))) return false;
  p.paths[core].equipped = id;
  return true;
}

export function restorePaths(p: Profile): void {
  const raw = p.paths;
  p.paths = {};
  for (const { id } of CORES) {
    const r = raw?.[id];
    if (!r || typeof r !== 'object' || !p.unlockedCores.includes(id)) continue;
    p.paths[id] = {
      signature: limit(r.signature, signatures[id as Core].target),
      bosses: limit(r.bosses, 12), arenas: unique(r.arenas, ARENAS),
      evolutions: unique(r.evolutions, EVOLUTIONS), abyss: r.abyss === true,
    };
    if (r.equipped) equipTechnique(p, id, r.equipped);
  }
  const crowns = pathCrowns(p);
  for (const [at, id] of PATH_TRAILS) if (crowns >= at && !p.cosmetics.includes(id)) p.cosmetics.push(id);
}

/** Run identity comes from the summary, including when a saved victory is recovered. */
export function advancePath(p: Profile, s: RunSummary): void {
  const core = s.core;
  if (!hasOwn(signatures, core) || !p.unlockedCores.includes(core)) return;
  const r = p.paths[core] ??= fresh();
  const goal: Challenge = signatures[core as Core];
  const score = limit(goal.score(s), goal.target);
  r.signature = goal.best ? Math.max(r.signature, score) : Math.min(goal.target, r.signature + score);
  r.bosses = Math.min(12, r.bosses + s.bossesDefeated.length);
  r.evolutions = unique([...r.evolutions, ...s.evolutions], EVOLUTIONS);
  if (s.victory) {
    r.arenas = unique([...r.arenas, s.arena], ARENAS);
    if (s.difficulty >= 4) r.abyss = true;
  }
}
