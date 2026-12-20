import type { Language } from '../i18n';
export interface Loadout {
  core: string;
  shell: string;
  impact: string;
  momentum: string;
  trail: string;
  payload?: import('../data/payloads').Payload | 'none';
  reservePayload?: boolean;
}

export interface Settings {
  /** UI language; `en` unless chosen, or detected from the device on first launch. */
  language: Language;
  sfx: number;
  music: number;
  shake: boolean;
  damageNumbers: boolean;
  /** Live damage-by-skill panel over the arena. */
  damageMeter: boolean;
  aimMode: 'direct' | 'slingshot';
  debug: boolean;
  /** Short vibrations for hits taken, level-ups and big moments (devices with the Vibration API). */
  haptics: boolean;
  /** Mirrors Recall and Surge so the main action sits under the left thumb. */
  leftHanded: boolean;
  fastFlight: boolean;
  /** Softens full-screen flashes and the low-hull pulse. */
  reduceFlashes: boolean;
  /** Graphics tier; `auto` steps down on its own when the device cannot hold the frame rate. */
  graphics: 'auto' | 'high' | 'balanced' | 'low';
}

export interface LifetimeStats {
  runs: number;
  wins: number;
  kills: number;
  damage: number;
  bestCombo: number;
  maxWallChain: number;
  explosionKills: number;
  fireKills: number;
  lightningKills: number;
  frozen: number;
  bleedKills: number;
  healed: number;
  coinsEarned: number;
  evolutions: number;
  maxBallsInFlight: number;
  maxMomentumTier: number;
  elitesKilled: number;
  playTime: number;
  poisonKills: number;
  starfalls: number;
  goldenCaught: number;
  relicsFound: number;
  /** Highest Ascension level won. */
  maxAscension: number;
  contractsDone: number;
  /** Gauntlet runs won. */
  gauntletWins: number;
  /** Descent depths won (every win counts). */
  descentWins: number;
  /** Rift runs won (every win counts). */
  riftWins: number;
}

export type DiscoveryCat = 'enemies' | 'bosses' | 'synergies' | 'evolutions' | 'reactions' | 'upgrades' | 'arenas' | 'events' | 'relics';

export interface Profile {
  version: number;
  coins: number;
  cores: number;
  research: number;
  workshop: Record<string, number>;
  unlockedCores: string[];
  unlockedParts: string[];
  unlockedUpgrades: string[];
  researchNodes: string[];
  trials: import('./trial').TrialRecord;
  bestShot: import('../sim/highlight').Highlight | null;
  loadout: Loadout;
  payloadBanks: Record<import('../data/payloads').Payload, number>;
  presets: (Loadout & { name: string })[];
  mastery: Record<string, number>;
  /** Account-wide specialization, snapshotted when a run begins. */
  talents: Record<string, number>;
  discoveries: Record<DiscoveryCat, string[]>;
  achievements: string[];
  challenges: string[];
  cosmetics: string[];
  stats: LifetimeStats;
  /** arena id -> highest difficulty index cleared, -1 if never */
  cleared: Record<string, number>;
  bossKills: Record<string, number>;
  settings: Settings;
  tutorialDone: boolean;
  runsSinceUnlock: number;
  /** Daily Seed record for one UTC day: the first finished run claims a bonus. */
  daily: DailyRecord;
  /** Relics that can be found in runs, beyond the default set. */
  unlockedRelics: string[];
  /** Highest Ascension level open for play (0 until Abyss is won). */
  ascension: number;
  /** Pilot Rank experience: every run's Mastery XP also feeds it. */
  tour: import('./career').Tour;
  legendSpent: number;
  rally: Record<number, { losses: number; enabled: boolean }>;
  paths: Record<string, import('./paths').CorePath>;
  rankXp: number;
  contracts: ContractBoard;
  /** Core id -> Awakening rank (0 to 5), bought with Cores. */
  awakening: Record<string, number>;
  /** Highest difficulty index won in the Gauntlet, -1 before the first Gauntlet win. */
  gauntlet: number;
  /** The last Run setup the player launched, restored on the next visit (validated against what is open). */
  setup: RunSetup;
  /** A won run not yet claimed (victory screen or Endless): applied on the next load if the app closes first. */
  pendingRun: PendingRun | null;
  /** Aether: the Descent's currency, spent on Constellations. */
  aether: number;
  /** Descent record: the deepest depth won and the deepest depth open for play. */
  descent: { best: number; open: number };
  /** Constellation levels (star id -> level). */
  stars: Record<string, number>;
  /** Rifts cleared, in order (Rift n opens once n - 1 are cleared); each cleared Rift grants its Sigil. */
  rifts: number;
  /** Arcade records: Trickshot stars and the Siege record. */
  arcade: ArcadeRecord;
  relay: { day: string; best: number; record: number; medals: number; practice: number; ghost: import('../sim/relay').RelayGhost[] };
  /** Each expedition and difficulty has an independent checkpoint. */
  expeditions: Record<string, ExpeditionRecord>;
  lastExpedition: string;
}

export interface ExpeditionRecord {
  wins: number;
  diverse: boolean;
  /** Each winning core and its route upgrade, in order. */
  crew: { core: string; upgrade: string }[];
  /** Relics held at the end of the last won leg. */
  relics: string[];
}

export interface ExpeditionChoice {
  chart: string;
  route: number;
  core: string;
  carry?: string;
}

export interface ExpeditionLeg extends ExpeditionChoice {
  leg: number;
  crossing: number;
  upgrades: string[];
}

export interface ArcadeRecord {
  /** Trickshot stage id -> best stars (1 to 3). */
  stars: Record<string, number>;
  /** Most turns held in a Siege. */
  siegeBest: number;
  /** Rebound: furthest wave reached and best score. */
  reboundBest: number;
  reboundScore: number;
  /** Arcade milestones already paid. */
  milestones: string[];
  /** Trickshot chapters with every stage at three stars (their Research is paid once). */
  perfect: number[];
  /** Arcade runs finished. */
  runs: number;
}

export interface RunSetup {
  arena: string;
  difficulty: number;
  pacts: string[];
  ascension: number;
  mode: 'standard' | 'gauntlet' | 'descent' | 'rift';
  /** The Descent depth last chosen. */
  depth: number;
  /** The Rift last chosen (1-based). */
  rift: number;
}

export interface PendingRun {
  summary: RunSummary;
  discoveries: { cat: DiscoveryCat; id: string }[];
  /** UTC day the run started on (Daily Seed bonus). */
  day: string;
}

export interface ContractBoard {
  /** `dailyKey()` the daily board was drawn for. */
  day: string;
  daily: ContractSlot[];
  /** ISO-like week key the weekly contract belongs to. */
  week: string;
  weekly: ContractSlot | null;
}

export interface ContractSlot {
  id: string;
  target: number;
  progress: number;
  done: boolean;
  /** Player strength when the slot was drawn (difficulties won, 0 to 10): sets target, rewards and the minimum tier. */
  tier?: number;
}

export interface DailyRecord {
  /** `dailyKey()` of the day this record describes; a new day starts fresh. */
  day: string;
  claimed: boolean;
  /** Most enemies destroyed in a Daily Seed run that day. */
  best: number;
  runs: number;
}

export interface RunSummary {
  highlight?: import('../sim/highlight').Highlight;
  /** Damage meter: [skill, damage] pairs, largest first (see `World.damageBy`). */
  damageBy?: [string, number][];
  powerShots?: number;
  redirects?: number;
  lastStand?: {
    source: string;
    time: number;
    before: number;
    damage: number;
    hull: number[];
    tutorial: boolean;
  };
  powerBanks?: number;
  payload?: import('../data/payloads').Payload;
  payloadHits?: number;
  payloadBanks?: number;
  starfalls?: number;
  recalls?: number;
  parried?: number;
  arena: string;
  difficulty: number;
  core: string;
  pacts: string[];
  seed: number;
  daily: boolean;
  victory: boolean;
  time: number;
  level: number;
  kills: number;
  eliteKills: number;
  bossesDefeated: string[];
  bossFightTimes: number[];
  bossNoDamage: boolean;
  damageDealt: number;
  damageTaken: number;
  healed: number;
  bestCombo: number;
  maxWallChain: number;
  maxBounceChain: number;
  maxBallsInFlight: number;
  maxBallsOwned: number;
  maxMomentumTier: number;
  fireKills: number;
  lightningKills: number;
  explosionKills: number;
  bleedKills: number;
  frozenCount: number;
  barrelsExploded: number;
  goldenCaught: number;
  coinsCollected: number;
  coresCollected: number;
  reactions: string[];
  synergies: string[];
  evolutions: string[];
  upgrades: { id: string; level: number }[];
  enemiesSeen: string[];
  eventsSeen: string[];
  buildName: string;
  buildStats: Record<string, number>;
  poisonKills?: number;
  relics?: string[];
  /** Seconds survived after continuing into Endless. */
  endlessTime?: number;
  ascension?: number;
  /** Standard runs leave the mode out. */
  mode?: 'gauntlet' | 'descent' | 'rift' | 'expedition';
  expedition?: ExpeditionLeg;
  /** Descent depth played (Descent runs only). */
  depth?: number;
  /** Rift number played (Rift runs only, 1-based). */
  rift?: number;
  /** Bounty marks claimed. */
  bounties?: number;
  /** Weak points struck. */
  weakHits?: number;
}

export type Unlock =
  | { type: 'upgrade'; id: string }
  | { type: 'part'; id: string }
  | { type: 'core'; id: string }
  | { type: 'cosmetic'; id: string }
  | { type: 'flag'; id: string }
  | { type: 'coins'; amount: number }
  | { type: 'cores'; amount: number }
  | { type: 'research'; amount: number }
  | { type: 'relic'; id: string };
