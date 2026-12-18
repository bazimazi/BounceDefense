import { describe, expect, it } from 'vitest';
import { formatScore } from '../src/core/math';
import { runHeadless } from '../src/sim/bot';
import { trialConfig, TRIAL_IDS, type TrialResult } from '../src/sim/trial';
import { World } from '../src/sim/world';
import { SIM_DT } from '../src/sim/types';
import { defaultProfile, migrate } from '../src/meta/profile';
import { applyTrial, emptyTrials } from '../src/meta/trial';

const day = '2026-12-18';
const result: TrialResult = { day, id: 'tesla', pace: Array(60).fill(8000), bonus: 0, bestChain: 0, marks: 0, score: 8000, kills: 80, banks: 0, falls: 0, parries: 0, survived: true, time: 60 };

describe('Build Trials', () => {
  it.each(TRIAL_IDS)('%s can clear the full minute with borrowed equipment', id => {
    const cfg = trialConfig({ id, day });
    const play = () => runHeadless(cfg, { maxTime: 62, botSeed: 66 }).world;
    const w = play();
    expect(w.state).toBe('over');
    w.continueEndless();
    expect(w.state).toBe('over');
    expect(w.trial!.wave).toBe(15);
    expect(w.level).toBe(1);
    const r = w.trial!.result();
    expect(r.survived).toBe(true);
    expect(r.time).toBe(60);
    expect(r.pace).toHaveLength(60);
    expect(r.pace[59]).toBe(r.score);
    expect(r.score).toBe(r.kills * 100 + r.banks * 150 + r.falls * 300 + r.parries * 50 + r.bonus);
    expect(play().trial!.result()).toEqual(r);
    w.run.kills++;
    expect(w.trial!.score).toBe(r.score);
  });

  it('matches the daily formations and punishes inaction', () => {
    const boards = TRIAL_IDS.map(id => {
      const w = new World(trialConfig({ id, day }));
      w.step(SIM_DT);
      const board = w.enemies.map(e => [e.id, e.x]);
      expect(w.canFastForward()).toBe(false);
      for (let i = 0; i < 7550 && w.state === 'playing'; i++) { w.step(SIM_DT); w.fx.length = 0; }
      expect(w.state).toBe('over');
      expect(w.trial!.result().survived).toBe(false);
      return board;
    });
    expect(boards[0]).toHaveLength(5);
    expect(boards[1]).toEqual(boards[0]);
    expect(boards[2]).toEqual(boards[0]);
  });

  it('pays only new medals for a surviving kit, retaining lifetime records across resets', () => {
    const p = defaultProfile();
    const original = JSON.stringify(p.loadout);
    const coins = p.coins;
    expect(applyTrial(p, { ...result, survived: false }).coins).toBe(0);
    expect(applyTrial(p, result).coins).toBe(200);
    expect(applyTrial(p, result).coins).toBe(0);
    expect(applyTrial(p, { ...result, score: 11200 }).coins).toBe(100);
    expect(applyTrial(p, { ...result, id: 'blast' }).coins).toBe(200);
    expect(applyTrial(p, { ...result, day: '2027-1-1' }).coins).toBe(200);
    expect(applyTrial(p, result).coins).toBe(0);
    expect(p.coins).toBe(coins + 700);
    expect(p.trials.scores.blast).toBe(0);
    expect(p.trials.records.tesla).toBe(11200);
    expect(p.trials.medals).toBe(7);
    expect(JSON.stringify(p.loadout)).toBe(original);
    expect(migrate(p).trials).toEqual(p.trials);
  });

  it('raises the prize on consecutive marks, caps it and resets after an escape', () => {
    const w = new World(trialConfig({ id: 'blast', day }));
    const a = w.trial!;
    const advance = (s: number) => {
      w.time = s;
      a.update();
      return w.enemies.find(e => e.bounty > 0);
    };
    advance(0);
    for (const time of [4, 12, 20, 28]) {
      const e = advance(time)!;
      expect(e.bounty).toBe(5);
      w.claimBounty(e);
      w.claimBounty(e);
      expect(advance(time + 4)).toBeUndefined();
    }
    expect(a.bonus).toBe(1800);
    expect(a.bestChain).toBe(4);
    expect(w.surge.charge).toBeGreaterThan(0);
    const missed = advance(36)!;
    expect(advance(41)).toBeUndefined();
    w.claimBounty(missed);
    expect(a.marks).toBe(4);
    expect(a.prize).toBe(200);
    expect(a.chain).toBe(0);
    expect(a.score).toBe(1800);
  });

  it('keeps the best pace per kit and compares only completed seconds', () => {
    const p = defaultProfile();
    const pace = Array.from({ length: 60 }, (_, i) => Math.floor(8000 * (i + 1) / 60));
    applyTrial(p, { ...result, pace });
    applyTrial(p, { ...result, score: 7990 });
    const w = new World(trialConfig({ day, id: 'tesla' }));
    const a = w.trial!;
    a.ghost = migrate(p).trials.ghosts.tesla!;
    expect(a.delta).toBeNull();
    w.run.kills = 2;
    for (let i = 0; i < 120; i++) w.step(SIM_DT);
    expect(a.delta).toBe(67);
    w.run.kills = 3;
    expect(a.delta).toBe(67);
    applyTrial(p, { ...result, id: 'blast', day: '2026-12-19' });
    expect(p.trials.ghosts.tesla).toBeUndefined();
    expect(formatScore(10950)).toBe('10,950');
  });

  it('unlocks each career trail once, never switching the equipped trail', () => {
    const p = defaultProfile();
    const earned = [];
    for (let i = 1; i <= 30; i++) {
      const entry = { ...result, day: '2026-12-' + i };
      earned.push(...applyTrial(p, entry).unlocked);
      expect(applyTrial(p, entry).unlocked).toEqual([]);
    }
    expect(earned).toEqual(['sunstreak', 'nightfall', 'corona']);
    expect(migrate(p).cosmetics).toEqual(expect.arrayContaining(earned));
    expect(p.loadout.trail).toBe('classic');
    p.trials.ghosts.tesla = [500];
    expect(migrate(p).trials.ghosts.tesla).toBeUndefined();
  });

  it('repairs missing and corrupt records', () => {
    for (const trials of [undefined, null, 'old', { scores: null, records: { blast: -800 }, medals: Infinity }]) {
      expect(migrate({ trials }).trials).toEqual(emptyTrials());
    }
  });
});
