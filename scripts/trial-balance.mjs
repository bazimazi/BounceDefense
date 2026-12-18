// Repeatable comparison of six play styles on identical formations.
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.ts';
import { trialTier } from '../src/meta/trial.ts';
import { botStep } from '../src/sim/bot.ts';
import { traceAim } from '../src/sim/physics.ts';
import { TRIAL_IDS, trialConfig } from '../src/sim/trial.ts';
import { LAUNCHER_X, LAUNCHER_Y, SIM_DT } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';

const trace = [];
function hunt(w, rng) {
  if (!w.hand || w.launchQueue) return;
  const target = w.enemies.find(e => e.alive && e.bounty > 0);
  if (target) {
    const angle = Math.atan2(target.y - LAUNCHER_Y, target.x - LAUNCHER_X);
    for (const offset of [0, .015, -.015, .03, -.03]) {
      w.setAim(Math.cos(angle + offset), Math.sin(angle + offset));
      if (traceAim(w, 1400, 4, trace).enemy === target) {
        w.beginAim();
        w.release();
        return;
      }
    }
  }
  botStep(w, rng);
}

const rows = [];
for (const id of TRIAL_IDS) {
  for (const style of ['idle', 'six angles', 'eighteen angles', 'hunt', '350 ms delay', '750 ms delay']) {
    const results = [];
    for (let day = 1; day <= 20; day++) {
      const w = new World(trialConfig({ id, day: '2026-12-' + day }));
      const rng = new Rng(66);
      const delay = style === '350 ms delay' ? .35 : style === '750 ms delay' ? .75 : 0;
      let ready = 0;
      while (w.time < 65 && w.state === 'playing') {
        if (delay) {
          // Start the reaction clock when a ball is available, including after a return.
          if (!w.hand || w.launchQueue) ready = 0;
          else if (!ready) ready = w.time + delay;
          else if (w.time >= ready) { botStep(w, rng, .4); ready = 0; }
        } else if (style === 'hunt') hunt(w, rng);
        else if (style !== 'idle') botStep(w, rng, style === 'six angles' ? .4 : 1);
        w.step(SIM_DT);
        w.fx.length = 0;
      }
      assert.equal(w.state, 'over');
      results.push(w.trial.result());
    }
    const mean = key => Math.round(results.reduce((sum, r) => sum + r[key], 0) / results.length);
    const wins = results.filter(r => r.survived);
    const gold = wins.filter(r => trialTier(r.score) === 3).length;
    rows.push({ id, style, clears: wins.length, gold, avgKills: mean('kills'), avgBonus: mean('bonus'), avgScore: mean('score') });
    if (style === 'idle') assert.equal(wins.length, 0);
    else assert.ok(wins.length > 0, id + ' never survived using ' + style);
  }
}
console.table(rows);
