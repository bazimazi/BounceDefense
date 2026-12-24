import { hasOwn } from '../core/objects';
import { hashString, Rng } from '../core/rng';
import { ARENAS, DIFFICULTIES, PACT_MAP } from '../data/arenas';
import { CORE_MAP } from '../data/balls';
import { DEFAULT_UNLOCKED_RELICS, RELIC_MAP } from '../data/relics';
import { localize } from '../i18n/content';
import type { ExpeditionChoice, ExpeditionLeg, ExpeditionRecord, Profile, RunSummary, Unlock } from './types';

/** Each pair is a free opening upgrade and the price of taking that route. */
interface Chart {
  id: string;
  name: string;
  color: string;
  legs: [string, string][][];
  finale: string[];
}

export const CHARTS: Chart[] = [
  { id: 'flare', name: 'Solar Flare', color: '#ffab6e', legs: [
    [['ignite', 'ironclad'], ['volatile', 'elite_surge'], ['precision', 'no_reroll']],
    [['precision', 'fragile'], ['armor_breaker', 'fortified'], ['volatile', 'short_fuse']],
    [['volatile', 'warlords'], ['ignite', 'tide'], ['lethal', 'narrow_fate']],
  ], finale: ['no_reroll', 'ironclad', 'short_fuse'] },
  { id: 'storm', name: 'Stormfront', color: '#73daff', legs: [
    [['chain_lightning', 'fortified'], ['velocity', 'short_fuse'], ['magnetism', 'ironclad']],
    [['static_charge', 'elite_surge'], ['piercing', 'tide'], ['chain_lightning', 'warlords']],
    [['chain_lightning', 'haste'], ['scholar', 'narrow_fate'], ['magnetism', 'fortified']],
  ], finale: ['ironclad', 'no_reroll', 'elite_surge'] },
  { id: 'orbit', name: 'Iron Orbit', color: '#c7a1ff', legs: [
    [['ricochet', 'no_reroll'], ['mass', 'ironclad'], ['heavy_impact', 'elite_surge']],
    [['flywheel', 'short_fuse'], ['heavy_impact', 'warlords'], ['ricochet', 'fortified']],
    [['safety_net', 'lone_ball'], ['lethal', 'fragile'], ['accelerant', 'tide']],
  ], finale: ['fortified', 'no_reroll', 'elite_surge'] },
];
localize('chart', CHARTS, ['name']);

export const EXPEDITION_MILESTONES: { seals: number; reward: Unlock }[] = [
  { seals: 1, reward: { type: 'relic', id: 'sunstone' } },
  { seals: 3, reward: { type: 'cosmetic', id: 'solar_wind' } },
  { seals: 6, reward: { type: 'relic', id: 'keel' } },
  { seals: 12, reward: { type: 'cosmetic', id: 'ion_wake' } },
  { seals: 20, reward: { type: 'relic', id: 'pole_star' } },
  { seals: 30, reward: { type: 'cosmetic', id: 'equinox' } },
  { seals: 45, reward: { type: 'cosmetic', id: 'supernova' } },
  { seals: 60, reward: { type: 'cosmetic', id: 'polaris' } },
];
export const MAX_SEALS = CHARTS.length * DIFFICULTIES.length * 2;

export function expeditionPrizes(difficulty: number) {
  return { cores: 3 * (difficulty + 1), research: 2 + difficulty };
}

export function expeditionTier(p: Profile): number {
  return p.tutorialDone ? Math.min(DIFFICULTIES.length - 1, Math.max(-1, ...Object.values(p.cleared))) : -1;
}

export function chartKey(chart: string, difficulty: number): string {
  return chart + '-' + difficulty;
}

export function chartRecord(p: Profile, chart: string, difficulty: number): ExpeditionRecord {
  return p.expeditions[chartKey(chart, difficulty)] ?? { wins: 0, diverse: false, crew: [], relics: [] };
}

export function sealCount(p: Profile): number {
  return Object.values(p.expeditions).reduce((n, r) => n + Number(r.wins > 0) + Number(r.diverse), 0);
}

function availableRelics(p: Profile, ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter(id => typeof id === 'string' && hasOwn(RELIC_MAP, id)
    && (DEFAULT_UNLOCKED_RELICS.includes(id) || p.unlockedRelics.includes(id))))];
}

export function restoreExpeditions(p: Profile): void {
  const saved = p.expeditions;
  p.expeditions = {};
  const top = expeditionTier(p);
  for (const chart of CHARTS) for (let d = 0; d <= top; d++) {
    const key = chartKey(chart.id, d);
    const r = saved[key];
    if (!r || typeof r !== 'object') continue;
    const wins = Number.isSafeInteger(r.wins) && r.wins > 0 ? r.wins : 0;
    const crew = Array.isArray(r.crew) && r.crew.length < chart.legs.length
      && r.crew.every((c, i) => c && typeof c.core === 'string' && hasOwn(CORE_MAP, c.core)
        && p.unlockedCores.includes(c.core) && chart.legs[i].some(([id]) => c.upgrade === id)) ? r.crew : [];
    p.expeditions[key] = { wins, diverse: wins > 0 && r.diverse === true, crew, relics: crew.length ? availableRelics(p, r.relics) : [] };
  }
  if (!hasOwn(p.expeditions, p.lastExpedition)) p.lastExpedition = '';
}

/** Independent RNG keeps browsing and retrying from advancing the combat stream. */
export function routesFor(p: Profile, chart: Chart, difficulty: number) {
  const record = chartRecord(p, chart.id, difficulty);
  const leg = record.crew.length;
  const rng = new Rng(hashString([chart.id, difficulty, record.wins, leg].join('/')));
  const arenas = rng.fork(1).shuffle(ARENAS.filter(a => !a.unlockReq || p.bossKills[a.unlockReq.boss] > 0));
  const finale = rng.pick(chart.finale);
  return rng.shuffle([...chart.legs[leg]]).slice(0, 2).map(([upgrade, pact], i) => ({
    arena: arenas[i % arenas.length].id, upgrade,
    pacts: leg === chart.legs.length - 1 ? [pact, finale] : [pact],
  }));
}

export function carryChoices(record: ExpeditionRecord, pacts: string[]): string[] {
  return record.relics.filter(id => !RELIC_MAP[id].inert?.some(rule => pacts.some(pact => PACT_MAP[pact].rule === rule)));
}

/** Only the chosen branch is input. Rebuild all gameplay effects from the saved checkpoint. */
export function resolveExpedition(p: Profile, difficulty: number, choice?: ExpeditionChoice) {
  if (!choice || !Number.isInteger(difficulty) || difficulty < 0 || difficulty > expeditionTier(p)
    || !p.unlockedCores.includes(choice.core) || !hasOwn(CORE_MAP, choice.core)) return;
  const chart = CHARTS.find(c => c.id === choice.chart);
  if (!chart || !Number.isInteger(choice.route)) return;
  const route = routesFor(p, chart, difficulty)[choice.route];
  if (!route) return;
  const record = chartRecord(p, chart.id, difficulty);
  const carry = choice.carry && carryChoices(record, route.pacts).includes(choice.carry) ? choice.carry : undefined;
  const expedition: ExpeditionLeg = {
    chart: chart.id, route: choice.route, core: choice.core, carry,
    upgrades: [...record.crew.map(c => c.upgrade), route.upgrade],
    leg: record.crew.length + 1, crossing: record.wins,
  };
  return { arena: route.arena, pacts: route.pacts, expedition };
}

export interface ExpeditionResult {
  finished: boolean;
  gained: number;
  total: number;
  rewards: Unlock[];
}

/** Called before updating boss records, so a just-unlocked arena cannot reshuffle this leg. */
export function advanceExpedition(p: Profile, s: RunSummary): ExpeditionResult | undefined {
  const e = s.expedition;
  if (!e || s.mode !== 'expedition' || s.daily) return;
  const plan = resolveExpedition(p, s.difficulty, e);
  if (!plan || plan.expedition.leg !== e.leg || plan.expedition.crossing !== e.crossing
    || s.core !== e.core || s.arena !== plan.arena || plan.expedition.carry !== e.carry
    || s.pacts.length !== plan.pacts.length || !plan.pacts.every((id, i) => s.pacts[i] === id)) return;
  const before = sealCount(p);
  const rewards: Unlock[] = [];
  const record = chartRecord(p, e.chart, s.difficulty);
  const key = chartKey(e.chart, s.difficulty);
  p.lastExpedition = key;
  p.expeditions[key] = record;
  const finished = s.victory && e.leg === 3;
  if (s.victory) {
    record.crew.push({ core: s.core, upgrade: plan.expedition.upgrades[e.leg - 1] });
    record.relics = availableRelics(p, s.relics);
    if (finished) {
      const diverse = new Set(record.crew.map(c => c.core)).size === 3;
      const prizes = expeditionPrizes(s.difficulty);
      if (!record.wins) rewards.push({ type: 'cores', amount: prizes.cores });
      if (diverse && !record.diverse) rewards.push({ type: 'research', amount: prizes.research });
      record.diverse ||= diverse;
      record.wins++;
      record.crew = [];
      record.relics = [];
    }
  }
  const total = sealCount(p);
  for (const m of EXPEDITION_MILESTONES) if (before < m.seals && m.seals <= total) rewards.push(m.reward);
  return { finished, gained: total - before, total, rewards };
}
