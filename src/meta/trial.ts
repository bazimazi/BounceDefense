import { TRIAL_IDS, TRIAL_SECONDS, type TrialId, type TrialResult } from '../sim/trial';
import type { Profile } from './types';

type Scores = Record<TrialId, number>;
export interface TrialRecord {
  day: string;
  scores: Scores;
  records: Scores;
  ghosts: Partial<Record<TrialId, number[]>>;
  medals: number;
}
export function emptyScores(): Scores { return { tesla: 0, blast: 0, gemini: 0 }; }
export function emptyTrials(): TrialRecord { return { day: '', scores: emptyScores(), records: emptyScores(), ghosts: {}, medals: 0 }; }
export function cleanTrials(book: TrialRecord): void {
  const whole = (n: number) => Number.isSafeInteger(n) && n > 0 ? n : 0;
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(book.day)) book.day = '';
  for (const id of TRIAL_IDS) {
    book.scores[id] = book.day ? whole(book.scores[id]) : 0;
    book.records[id] = Math.max(whole(book.records[id]), book.scores[id]);
    const samples = book.ghosts[id];
    if (!Array.isArray(samples) || samples.length !== TRIAL_SECONDS || samples[TRIAL_SECONDS - 1] !== book.scores[id] ||
        samples.some((n, i) => !Number.isSafeInteger(n) || n < (samples[i - 1] ?? 0))) delete book.ghosts[id];
  }
  book.medals = whole(book.medals);
}
export const TRIAL_MEDALS = [5000, 8000, 11000];
export const trialTier = (score: number): number => TRIAL_MEDALS.filter(at => score >= at).length;
export const TRIAL_TRAILS = [
  { at: 6, id: 'sunstreak' },
  { at: 24, id: 'nightfall' },
  { at: 60, id: 'corona' },
] as const;

export function awardTrialTrails(p: Profile): string[] {
  const unlocked = TRIAL_TRAILS.filter(tr => p.trials.medals >= tr.at && !p.cosmetics.includes(tr.id)).map(tr => tr.id);
  p.cosmetics.push(...unlocked);
  return unlocked;
}

export interface TrialReport { unlocked: string[]; previous: number; coins: number; newBest: boolean; earned: number }

export function applyTrial(p: Profile, result: TrialResult): TrialReport {
  const report: TrialReport = { coins: 0, newBest: false, earned: 0, unlocked: [], previous: 0 };
  const { day, id, score } = result;
  const book = p.trials;
  p.stats.playTime += result.time;
  if (!result.survived) return report;
  const key = (s: string) => s.split('-').reduce((n, v) => 100 * n + Number(v), 0);
  if (key(day) < key(book.day)) return report;
  if (day !== book.day) {
    book.day = day;
    book.scores = emptyScores();
    book.ghosts = {};
  }
  const prior = book.scores[id];
  report.previous = prior;
  report.newBest = score > prior;
  if (report.newBest) book.ghosts[id] = [...result.pace];
  report.earned = Math.max(0, trialTier(score) - trialTier(prior));
  report.coins = report.earned * 100;
  book.scores[id] = Math.max(prior, score);
  book.records[id] = Math.max(book.records[id], score);
  book.medals += report.earned;
  report.unlocked = awardTrialTrails(p);
  p.coins += report.coins;
  p.stats.coinsEarned += report.coins;
  return report;
}
