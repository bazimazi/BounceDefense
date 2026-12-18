import { formatScore } from '../core/math';
import { hashString, Rng } from '../core/rng';
import { t } from '../i18n';
import type { Enemy } from './types';
import type { RunConfig, World } from './world';

export const TRIAL_SECONDS = 60;
export const TRIAL_IDS = ['tesla', 'blast', 'gemini'] as const;
export type TrialId = typeof TRIAL_IDS[number];
export interface TrialChoice { id: TrialId; day: string }
export interface TrialResult extends TrialChoice {
  pace: number[];
  marks: number; bonus: number; bestChain: number;
  score: number; kills: number; banks: number; falls: number; parries: number; survived: boolean; time: number;
}
export const RIGS = {
  tesla: { arena: 'spire', payload: 'frost', upgrades: ['chain_lightning', 'static_charge', 'attunement', 'heavy_impact', 'extra_ball'] },
  blast: { arena: 'foundry', payload: 'bomber', upgrades: ['volatile', 'blast_radius', 'chain_reaction', 'heavy_impact', 'extra_ball'] },
  gemini: { arena: 'proving', payload: 'medic', upgrades: ['splitter', 'shard_forge', 'velocity', 'ricochet', 'splitter'] },
} as const;

/** Borrowed kits never inherit campaign progression or spend a player's equipment. */
export function trialConfig(choice: TrialChoice): RunConfig {
  const kit = RIGS[choice.id];
  return {
    seed: hashString('trial-' + choice.day), trial: { ...choice }, core: choice.id, arena: kit.arena,
    difficulty: 0, payload: kit.payload, parts: [], pacts: [], workshop: {}, flags: [],
    pool: [], known: {}, trail: 'classic',
  };
}

export class TrialRun {
  wave = 0;
  private pace: number[] = [];
  ghost: readonly number[] = [];

  /** Compare completed seconds only so a hit late in a second never looks like a lost lead. */
  get delta(): number | null {
    const i = this.pace.length - 1;
    return i >= 0 && this.ghost[i] !== undefined ? this.pace[i] - this.ghost[i] : null;
  }

  paceLabel(): string {
    const diff = this.delta;
    return diff === null ? t('arcade.hud.score') : t('trial.pace', { n: (diff > 0 ? '+' : '') + formatScore(diff) });
  }

  sample(): void {
    if (!this.final && this.pace.length < TRIAL_SECONDS && this.w.time + 1e-8 >= this.pace.length + 1) this.pace.push(this.score);
  }

  readonly markSeconds = 5;
  marks = 0;
  chain = 0;
  bestChain = 0;
  bonus = 0;
  private marked?: Enemy;
  private expires = 0;
  private readonly targets: Rng;
  private readonly rng: Rng;
  private final?: TrialResult;

  constructor(private w: World, readonly choice: TrialChoice) {
    this.targets = new Rng(w.cfg.seed).fork(169);
    this.rng = new Rng(w.cfg.seed).fork(168);
  }

  get left(): number { return Math.max(0, TRIAL_SECONDS - this.w.time); }
  get score(): number {
    const w = this.w;
    return this.final?.score ?? (100 * w.run.kills + 150 * w.powerBanks + 300 * w.resonance.completed + 50 * w.parried + this.bonus);
  }

  get prize(): number { return 200 * Math.min(3, 1 + this.chain); }

  claim(e: Enemy): void {
    if (this.final || this.marked !== e || e.bounty <= 0) return;
    const points = this.prize;
    this.bonus += points;
    this.marks++;
    this.bestChain = Math.max(this.bestChain, ++this.chain);
    this.marked = undefined;
    e.bounty = 0;
    this.w.chargeSurge(15);
    this.w.emit({ t: 'text', x: e.x, y: e.y - 30, text: '+' + points, color: '#ffdf7c' });
    this.w.emit({ t: 'ring', x: e.x, y: e.y, r: 65, color: '#ffd166', dur: .35 });
    this.w.emit({ t: 'sfx', name: 'combo', pitch: 1 + Math.min(3, this.chain) * .12 });
  }

  update(): void {
    if (this.final) return;
    const e = this.marked;
    if (e) {
      e.bounty = Math.max(0, this.expires - this.w.time);
      if (!e.alive || e.bounty < 1e-8) {
        e.bounty = 0;
        this.marked = undefined;
        this.chain = 0;
        this.w.emit({ t: 'text', x: e.x, y: e.y - 30, text: t('fx.bountyEscaped'), color: '#c9b38a' });
      }
    }
    if (this.wave >= 15 || this.w.time + 1e-8 < this.wave * 4) return;
    const group = Math.floor(this.wave / 5);
    const count = 5 + group;
    const ids = ['grunt', 'grunt', 'runner', this.wave % 2 ? 'shielder' : 'brute', 'runner'];
    if (group >= 1) ids.push(this.wave % 2 ? 'spitter' : 'splitter');
    if (group === 2) ids.push(this.rng.pick(['brute', 'healer', 'bomber']));
    this.rng.shuffle(ids);
    const target = this.wave % 2 ? this.targets.int(0, count - 1) : -1;
    const formation = this.rng.int(0, 2);
    for (let j = 0; j < count; j++) {
      const x = 48 + j * 444 / (count - 1) + this.rng.range(-10, 10);
      const y = 138 + (formation === 0 ? 0 : formation === 1 ? (j % 2) * 58 : Math.abs(j - (count - 1) / 2) * 23);
      const enemy = this.w.spawnEnemy(ids[j], x, y, { hpMult: 1.1 + group * .23 });
      if (enemy && j === target) {
        this.marked = enemy;
        enemy.bounty = this.markSeconds;
        this.expires = this.w.time + this.markSeconds;
      }
      if (enemy) enemy.speed *= 1.3 + group * .25;
    }
    this.wave++;
    if (this.wave === 6 || this.wave === 11) this.w.banner(t('trial.wave', { n: group + 1 }), '#ffd26f');
  }

  result(): TrialResult {
    const w = this.w;
    return this.final ?? { ...this.choice, pace: [...this.pace], score: this.score, marks: this.marks, bestChain: this.bestChain, bonus: this.bonus, kills: w.run.kills, banks: w.powerBanks,
      falls: w.resonance.completed, parries: w.parried, time: Math.min(w.time, TRIAL_SECONDS), survived: false };
  }

  seal(survived: boolean): void {
    if (!this.final) this.final = { ...this.result(), survived, time: survived ? TRIAL_SECONDS : this.w.time };
  }
}
