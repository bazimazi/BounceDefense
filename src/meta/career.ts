import { hasOwn } from '../core/objects';
import { ARENAS, DIFFICULTIES } from '../data/arenas';
import { CORES } from '../data/balls';
import { RANK_MAX, rankLevel } from '../data/meta';
import type { Profile, RunSummary } from './types';

export const LEGEND_XP = 10000;
export const LEGEND_PRIZES = { coins: 2400, cores: 4, research: 2 } as const;
export type Prize = keyof typeof LEGEND_PRIZES;

/** Lifetime XP remains the sole source of rank, including XP from older saves. */
export function legend(p: Profile) {
  const rank = rankLevel(p.rankXp);
  if (rank.level < RANK_MAX) return null;
  const level = Math.floor(rank.into / LEGEND_XP);
  return { level, into: rank.into % LEGEND_XP, ready: Math.max(0, level - p.legendSpent) };
}

export function redeemLegend(p: Profile, prize: Prize, count = 1): number {
  const available = legend(p)?.ready ?? 0;
  if (!hasOwn(LEGEND_PRIZES, prize) || !Number.isSafeInteger(count) || count < 1 || count > available) return 0;
  const amount = LEGEND_PRIZES[prize] * count;
  p[prize] += amount;
  p.legendSpent += count;
  return amount;
}

export interface Tour {
  laps: number;
  stamps: Record<string, string>;
}
export interface TourStamp {
  lap: number;
  count: number;
  fresh: boolean;
  xp: number;
  complete: boolean;
}

export function restoreCareer(p: Profile) {
  if (!Number.isFinite(p.rankXp) || p.rankXp < 0) p.rankXp = 0;
  p.rankXp = Math.min(Number.MAX_SAFE_INTEGER, Math.floor(p.rankXp));
  p.legendSpent = Math.min(legend(p)?.level ?? 0, Number.isSafeInteger(p.legendSpent) ? Math.max(0, p.legendSpent) : 0);
  const records = p.rally;
  p.rally = {};
  DIFFICULTIES.forEach((_, i) => {
    const row = records?.[i];
    if (row?.losses === 1 || row?.losses === 2) p.rally[i] = { losses:row.losses, enabled:row.losses === 2 && row.enabled === true };
  });
  const old = p.tour;
  p.tour = { laps: Number.isSafeInteger(old.laps) ? Math.max(0, old.laps) : 0, stamps: {} };
  for (const { id } of ARENAS) {
    const core = old.stamps?.[id];
    if (CORES.some(c => c.id === core) && p.unlockedCores.includes(core)) p.tour.stamps[id] = core;
  }
  // The final win settles a lap immediately. Never load a board with no playable slots.
  if (Object.keys(p.tour.stamps).length === ARENAS.length) p.tour.stamps = {};
}

/** Assist is opt-in per difficulty. Daily seeds, Ascension and special modes are unaffected. */
export function updateRally(p: Profile, s: RunSummary, abandoned: boolean): void {
  if (s.daily || s.mode || s.ascension || !DIFFICULTIES[s.difficulty]) return;
  if (s.victory) { delete p.rally[s.difficulty]; return; }
  if (abandoned) return;
  const row = p.rally[s.difficulty] ??= { losses:0, enabled:false };
  row.losses = Math.min(row.losses + 1, 2);
}

export const tourTier = (p: Profile) => Math.min(4, p.tour.laps);
export const tourBonus = (p: Profile, core: string) => Object.values(p.tour.stamps).includes(core) ? 25 : 50;
export const TOUR_TRAILS = [[1, 'wayfarer'], [5, 'polarstar'], [20, 'supercluster']] as const;

export function stampTour(p: Profile, s: RunSummary, baseXp: number): TourStamp | undefined {
  const tour = p.tour;
  if (s.daily || s.mode || !s.victory || s.difficulty < tourTier(p) || tour.stamps[s.arena] ||
    !ARENAS.some(a => a.id === s.arena) || !p.unlockedCores.includes(s.core)) return;
  const bonus = tourBonus(p, s.core);
  tour.stamps[s.arena] = s.core;
  const count = Object.keys(tour.stamps).length;
  const lap = tour.laps + 1;
  const complete = count === ARENAS.length;
  if (complete) {
    tour.laps = lap;
    tour.stamps = {};
  }
  return { lap, count, complete, fresh: bonus === 50, xp: Math.round(baseXp * bonus / 100) };
}
