import { hasOwn } from '../core/objects';
import { restoreCareer } from './career';
import { restorePaths } from './paths';
import { awardTrialTrails, cleanTrials, emptyTrials } from './trial';
import { validHighlight } from '../sim/highlight';
import { PAYLOADS, payloadChoice } from '../data/payloads';
import { DEFAULT_LANGUAGE, isLanguage } from '../i18n';
import type { DiscoveryCat, Profile } from './types';
import { normalizeTalents } from '../data/talents';
import { MAX_ASCENSION } from '../data/ascension';
import { AWAKEN_MAX } from '../data/awakening';
import { DIFFICULTIES } from '../data/arenas';
import { CORE_MAP } from '../data/balls';
import { talentProgress, talentWins } from './talents';
import { MASTERY_TRAIL, masteryLevel, rankLevel, rankRewards } from '../data/meta';
import { applyUnlock } from './progress';
import { STAR_MAP } from '../data/descent';
import { RIFTS } from '../data/rifts';
import { STAGE_MAP } from '../data/trickshot';
import { restoreExpeditions } from './expeditions';

export const SAVE_VERSION = 4;
export const SAVE_KEY = 'bounce-defense-save';

export const DISCOVERY_CATS: DiscoveryCat[] = ['enemies', 'bosses', 'synergies', 'evolutions', 'reactions', 'upgrades', 'arenas', 'events', 'relics'];

export function defaultProfile(): Profile {
  return {
    version: SAVE_VERSION,
    coins: 0,
    cores: 0,
    research: 0,
    workshop: {},
    unlockedCores: ['striker'],
    unlockedParts: [],
    unlockedUpgrades: [],
    researchNodes: [],
    trials: emptyTrials(),
    bestShot: null,
    loadout: { core: 'striker', shell: 'shell_std', impact: 'impact_std', momentum: 'mom_std', trail: 'classic', payload: 'none', reservePayload: false },
    payloadBanks: { bomber: 0, frost: 0, medic: 0 },
    presets: [],
    mastery: {},
    talents: {},
    discoveries: { enemies: [], bosses: [], synergies: [], evolutions: [], reactions: [], upgrades: [], arenas: [], events: [], relics: [] },
    achievements: [],
    challenges: [],
    cosmetics: ['classic'],
    stats: {
      runs: 0, wins: 0, kills: 0, damage: 0, bestCombo: 0, maxWallChain: 0, explosionKills: 0, fireKills: 0,
      lightningKills: 0, frozen: 0, bleedKills: 0, healed: 0, coinsEarned: 0, evolutions: 0, maxBallsInFlight: 0,
      maxMomentumTier: 0, elitesKilled: 0, playTime: 0, poisonKills: 0, starfalls: 0, goldenCaught: 0, relicsFound: 0,
      maxAscension: 0, contractsDone: 0, gauntletWins: 0, descentWins: 0, riftWins: 0,
    },
    cleared: {},
    bossKills: {},
    settings: { language: DEFAULT_LANGUAGE, sfx: 0.8, music: 0.5, shake: true, damageNumbers: true, damageMeter: false, aimMode: 'direct', debug: false, haptics: true, leftHanded: false, fastFlight: false, reduceFlashes: false, graphics: 'auto' },
    tutorialDone: false,
    runsSinceUnlock: 0,
    daily: { day: '', claimed: false, best: 0, runs: 0 },
    unlockedRelics: [],
    ascension: 0,
    tour: { laps: 0, stamps: {} }, legendSpent: 0, rally: {},
    paths: {},
    rankXp: 0,
    contracts: { day: '', daily: [], week: '', weekly: null },
    awakening: {},
    gauntlet: -1,
    setup: { arena: 'proving', difficulty: 0, pacts: [], ascension: 0, mode: 'standard', depth: 1, rift: 1 },
    pendingRun: null,
    aether: 0,
    descent: { best: 0, open: 1 },
    stars: {},
    rifts: 0,
    expeditions: {},
    lastExpedition: '',
    relay: { day: '', best: 0, record: 0, medals: 0, practice: 0, ghost: [] },
    arcade: { stars: {}, siegeBest: 0, reboundBest: 0, reboundScore: 0, milestones: [], perfect: [], runs: 0 },
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Deep-merges saved data over defaults so new fields never break old saves. */
function mergeDefaults<T>(def: T, saved: unknown): T {
  if (Array.isArray(def)) return (Array.isArray(saved) ? saved : def) as T;
  if (isObj(def)) {
    const out: Record<string, unknown> = { ...def };
    if (isObj(saved)) {
      for (const k of Object.keys(saved)) {
        out[k] = k in def ? mergeDefaults((def as Record<string, unknown>)[k], saved[k]) : saved[k];
      }
    }
    return out as T;
  }
  if (saved === undefined || saved === null) return def;
  return (typeof saved === typeof def ? saved : def) as T;
}

/** Upgrades older saves to the current version. */
export function migrate(raw: unknown): Profile {
  const base = defaultProfile();
  if (!isObj(raw)) return base;
  const v = typeof raw.version === 'number' ? raw.version : 0;
  const data: Record<string, unknown> = { ...raw };
  if (v < 1) {
    // v0 (prototype) stored `gold` instead of `coins`
    if (typeof data.gold === 'number' && data.coins === undefined) data.coins = data.gold;
    delete data.gold;
  }
  if (v < 2) {
    // v1 had no trail in the loadout
    if (isObj(data.loadout) && !data.loadout.trail) data.loadout = { ...data.loadout, trail: 'classic' };
  }
  let creditedRank = false;
  if (v < 4) {
    // v3 had no Pilot Rank: credit every Mastery XP already earned.
    if (typeof data.rankXp !== 'number' && isObj(data.mastery)) {
      data.rankXp = Object.values(data.mastery).reduce<number>((a, b) => a + (typeof b === 'number' ? b : 0), 0);
      creditedRank = true;
    }
  }
  const p = mergeDefaults(base, data);
  cleanTrials(p.trials);
  awardTrialTrails(p);
  if (!validHighlight(p.bestShot)) p.bestShot = null;
  p.loadout.payload = payloadChoice(p.loadout.payload);
  // ...and pay the ranks that credit reaches, as a run would have (coins, Cores, Research, relics, the Sunset trail).
  if (creditedRank) {
    for (let r = 2; r <= rankLevel(p.rankXp).level; r++) rankRewards(r).forEach((u) => applyUnlock(p, u));
  }
  // Keep only supported settings when loading an older profile.
  for (const key of Object.keys(p.settings)) {
    if (!(key in base.settings)) Reflect.deleteProperty(p.settings, key);
  }
  if (!isLanguage(p.settings.language)) p.settings.language = DEFAULT_LANGUAGE;
  if (!['auto', 'high', 'balanced', 'low'].includes(p.settings.graphics)) p.settings.graphics = 'auto';
  p.version = SAVE_VERSION;
  restoreCareer(p);
  p.talents = normalizeTalents(p.talents, talentProgress(p).total, talentWins(p));
  if (!p.unlockedCores.includes('striker')) p.unlockedCores.unshift('striker');
  if (!hasOwn(CORE_MAP, p.loadout.core) || !p.unlockedCores.includes(p.loadout.core)) p.loadout.core = 'striker';
  if (!p.cosmetics.includes('classic')) p.cosmetics.unshift('classic');
  // Mastery 4 pays the core's own trail; saves from before some cores had one of their own receive it now.
  for (const [core, trail] of Object.entries(MASTERY_TRAIL)) {
    if (!p.cosmetics.includes(trail) && masteryLevel(p.mastery[core] ?? 0).level >= 4) p.cosmetics.push(trail);
  }
  p.ascension = Math.max(0, Math.min(MAX_ASCENSION, Math.floor(p.ascension) || 0));
  // Awakening ranks: known cores only, whole ranks from 0 to the cap.
  const awakening: Record<string, number> = {};
  for (const [id, rank] of Object.entries(isObj(p.awakening) ? p.awakening : {})) {
    const r = Math.floor(Number(rank));
    if (CORE_MAP[id] && r > 0) awakening[id] = Math.min(AWAKEN_MAX, r);
  }
  p.awakening = awakening;
  p.gauntlet = Number.isFinite(p.gauntlet) ? Math.max(-1, Math.min(DIFFICULTIES.length - 1, Math.floor(p.gauntlet))) : -1;
  if (!Array.isArray(p.contracts.daily)) p.contracts.daily = [];
  // Descent: whole, non-negative numbers; the open depth is never shallower than the next one after the record.
  const whole = (v: unknown, min: number) => (Number.isFinite(v) ? Math.max(min, Math.floor(v as number)) : min);
  p.aether = whole(p.aether, 0);
  p.descent = { best: whole(p.descent.best, 0), open: 1 };
  p.descent.open = Math.max(p.descent.best + 1, whole((raw as { descent?: { open?: unknown } }).descent?.open, 1));
  const stars: Record<string, number> = {};
  for (const [id, level] of Object.entries(isObj(p.stars) ? p.stars : {})) {
    const l = whole(level, 0);
    if (STAR_MAP[id] && l > 0) stars[id] = l;
  }
  p.stars = stars;
  p.setup.depth = whole(p.setup.depth, 1);
  p.rifts = Math.min(RIFTS.length, whole(p.rifts, 0));
  p.setup.rift = Math.min(RIFTS.length, whole(p.setup.rift, 1));
  if (!['standard', 'gauntlet', 'descent', 'rift'].includes(p.setup.mode)) p.setup.mode = 'standard';
  // Arcade: known stages only, whole stars from 1 to 3.
  const trick: Record<string, number> = {};
  for (const [id, n] of Object.entries(isObj(p.arcade.stars) ? p.arcade.stars : {})) {
    const stars = whole(n, 0);
    if (STAGE_MAP[id] && stars > 0) trick[id] = Math.min(3, stars);
  }
  for (const id of PAYLOADS) p.payloadBanks[id] = whole(p.payloadBanks[id], 0);
  p.relay.day = typeof p.relay.day === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(p.relay.day) ? p.relay.day : '';
  p.relay.best = p.relay.day ? whole(p.relay.best, 0) : 0;
  p.relay.medals = whole(p.relay.medals, 0);
  p.relay.practice = whole(p.relay.practice, 0);
  p.relay.record = Math.max(p.relay.best, whole(p.relay.record, 0));
  if (!p.relay.best || p.relay.ghost.length !== 5 || !p.relay.ghost.every(g =>
    g && Number.isSafeInteger(g.score) && g.score >= 0 && Array.isArray(g.path) &&
    g.path.length >= 4 && g.path.length <= 10 && g.path.length % 2 === 0 &&
    g.path.every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i % 2 ? 960 : 540)))) p.relay.ghost = [];
  p.arcade.stars = trick;
  p.arcade.siegeBest = whole(p.arcade.siegeBest, 0);
  p.arcade.reboundBest = whole(p.arcade.reboundBest, 0);
  p.arcade.reboundScore = whole(p.arcade.reboundScore, 0);
  p.arcade.runs = whole(p.arcade.runs, 0);
  p.arcade.milestones = p.arcade.milestones.filter((id) => typeof id === 'string');
  p.arcade.perfect = p.arcade.perfect.filter((n) => Number.isInteger(n));
  restorePaths(p);
  restoreExpeditions(p);
  return p;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const BACKUP_KEY = SAVE_KEY + '-backup';

export function hasSave(store: KeyValueStore | undefined): boolean {
  try { return !!(store?.getItem(SAVE_KEY) || store?.getItem(BACKUP_KEY)); } catch { return false; }
}

function readSave(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  const data: unknown = JSON.parse(raw);
  return isObj(data) && Object.keys(data).length ? data : null;
}

export function loadProfile(store: KeyValueStore | undefined): Profile {
  if (store) for (const key of [SAVE_KEY, BACKUP_KEY]) {
    try {
      const data = readSave(store.getItem(key));
      if (data) return migrate(data);
    } catch { /* One unreadable slot should not hide the other. */ }
  }
  return defaultProfile();
}

export function saveProfile(store: KeyValueStore | undefined, p: Profile): boolean {
  if (!store) return false;
  let previous: string | null = null;
  try { previous = store.getItem(SAVE_KEY); } catch { /* A write can still succeed. */ }
  try {
    // Replace the primary atomically before allocating any space to a backup.
    store.setItem(SAVE_KEY, JSON.stringify(p));
  } catch { return false; }
  try {
    if (previous && readSave(previous)) store.setItem(BACKUP_KEY, previous);
  } catch { /* Keep the last readable backup after recovery or a quota failure. */ }
  return true;
}

export function safeLocalStorage(): KeyValueStore | undefined {
  try {
    // A full store is still readable. Report actual save failures to the player.
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
