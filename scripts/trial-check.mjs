import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit }[engine]).launch({ headless: true });
const out = process.env.SHOTS ?? 'smoke-shots/trial/' + engine;
fs.mkdirSync(out, { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('pageerror', e => errors.push(String(e)));
  page.setDefaultTimeout(12000);
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await page.goto(process.env.URL ?? 'http://localhost:4173', { waitUntil: 'networkidle' });
  const { ui, ready, tab } = uiHelpers(page);
  const tap = async sel => { await ready(); await ui.locator(sel).tap(); await ready(); };
  const original = await page.evaluate(() => {
    const g = window.game;
    g.profile.trials.medals = 5;
    g.profile.tutorialDone = true; g.save(); g.ui.home();
    return g.profile.loadout;
  });
  await tap('.arcade-btn');
  await tap('.trials-link');
  await tap('[data-rig="blast"]');
  const fits = () => page.evaluate(() => [...document.querySelectorAll('.trial-rig,.trial-progress,.trials-sheet .sheet-body,.trial-results .results-body')].every(el => el.scrollWidth <= el.clientWidth + 1));
  assert.ok(await fits());
  await page.screenshot({ path: out + '/selection.png' });
  await tap('.trial-play');
  await page.waitForFunction(() => window.game.world?.trial?.wave > 0);
  assert.equal(await page.evaluate(() => window.game.world.cfg.core), 'blast');
  const b = await page.locator('#game').boundingBox();
  await page.mouse.move(b.x + b.width * .36, b.y + b.height * .35);
  await page.mouse.down();
  await page.screenshot({ path: out + '/aim.png' });
  await page.mouse.up();
  await page.waitForFunction(() => window.game.world.balls.length > 0);
  await page.waitForFunction(() => window.game.world.enemies.some(e => e.bounty > 0));
  await page.screenshot({ path: out + '/target.png' });
  await tap('.pause-btn');
  await tap('.pause-overlay .overlay-actions .primary');
  await page.evaluate(() => { window.game.abandonRun(); window.game.timeScale = 0; });
  await ready();
  assert.equal(await ui.locator('.trial-results.ended').count(), 1);
  const replay = async (retry = false) => {
    await tap('.trial-results .primary');
    assert.equal(await page.evaluate(() => window.game.world.trial.ghost.length), retry ? 60 : 0);
    const r = await page.evaluate(() => {
      const g = window.game, w = g.world;
      for (let i = 0; i < 7600 && g.world; i++) {
        if (w.hand > 0 && !w.launchQueue) {
          const enemy = w.enemies.reduce((a, b) => !a || b.y > a.y ? b : a, null);
          w.beginAim();
          w.setAim(enemy ? enemy.x - 270 : 0, enemy ? enemy.y - 850 : -1);
          w.release();
        }
        w.step(1 / 120); w.fx.length = 0;
      }
      return { result: w.trial.result(), book: g.profile.trials, coins: g.profile.coins };
    });
    await ready();
    assert.equal(r.result.survived, true, JSON.stringify(r));
    assert.equal(r.result.time, 60);
    assert.equal(r.result.score, r.book.scores.blast);
    assert.ok(r.book.medals > 5);
    assert.equal(await page.evaluate(() => window.game.profile.cosmetics.filter(id => id === 'sunstreak').length), 1);
    return r;
  };
  const a = await replay();
  await page.screenshot({ path: out + '/results.png' });
  assert.ok(await fits());
  assert.deepEqual(await replay(true), a);
  assert.equal(await ui.locator('.trial-delta').count(), 1);
  await tap('.trial-results .home-btn');
  assert.equal(await ui.locator('[data-rig="blast"][aria-pressed=true]').count(), 1);
  await page.evaluate(() => { const g = window.game; g.profile.settings.language = 'fa'; g.save(); });
  await page.setViewportSize({ width: 568, height: 320 });
  await page.reload({ waitUntil: 'networkidle' });
  assert.deepEqual(await page.evaluate(() => window.game.profile.loadout), original);
  assert.deepEqual(await page.evaluate(() => window.game.profile.trials), a.book);
  await tab('armory');
  await tap('[data-motion-key="slot:trail"]');
  await tap('[data-motion-key="trail:sunstreak"]');
  assert.equal(await page.evaluate(() => window.game.profile.loadout.trail), 'sunstreak');
  await tab('battle');
  await tap('.arcade-btn');
  await tap('.trials-link');
  await tap('[data-rig="gemini"]');
  assert.ok(await fits());
  assert.ok(await ui.locator('.trial-play').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1));
  await page.screenshot({ path: out + '/landscape-fa.png' });
  await tap('.trial-play');
  assert.equal(await page.evaluate(() => window.game.world.cfg.core), 'gemini');
  await page.waitForFunction(() => window.game.world.time > 1);
  assert.equal(await page.evaluate(() => window.game.world.trial.delta), null);
  assert.deepEqual(errors, []);
  console.log(engine, 'trial controls, completion, retry, payout, reload and Persian landscape passed', a.result.score);
} finally { await browser.close(); }
