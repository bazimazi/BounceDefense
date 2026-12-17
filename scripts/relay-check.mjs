import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiHelpers } from './ui-helpers.mjs';
import { relayBoard } from '../src/sim/relay.ts';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit }[engine]).launch({ headless: true });
const out = process.env.SHOTS ?? 'smoke-shots/relay/' + engine;
fs.mkdirSync(out, { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('pageerror', e => errors.push(String(e)));
  page.setDefaultTimeout(15000);
  await page.goto(process.env.URL ?? 'http://localhost:4173', { waitUntil: 'networkidle' });
  const { ui, ready } = uiHelpers(page);
  await page.evaluate(() => { const g = window.game; g.profile.tutorialDone = true; g.save(); g.ui.home(); });
  await ready();
  await ui.locator('.arcade-btn').tap();
  await ready();
  await ui.locator('[data-motion-key="arcade:relay"]').tap();
  await ready();
  await page.screenshot({ path: out + '/selection.png' });
  await ui.locator('.arcade-play').tap();
  const waitBoard = async n => page.waitForFunction(i => {
    const g = window.game;
    return !g.paused && g.world?.arcade?.board === i && g.world.arcade.canFire();
  }, n);
  await waitBoard(1);
  const getBoard = () => page.evaluate(() => window.game.world.arcade.nodes);
  const first = await getBoard();
  await ui.locator('.pause-btn').tap();
  await ready();
  await ui.locator('.arcade-pause .overlay-actions button', { hasText: /Restart/ }).tap();
  await waitBoard(1);
  assert.deepEqual(await getBoard(), first);
  const [seed, radius] = await page.evaluate(() => {
    const g = window.game;
    g.timeScale = 3;
    return [g.world.cfg.seed, g.world.build.stats.radius];
  });
  await page.waitForFunction(() => window.game.world?.time > 3);
  await page.screenshot({ path: out + '/board.png' });
  const b = await page.locator('#game').boundingBox();
  for (let i = 0; i < 5; i++) {
    await waitBoard(i + 1);
    const { slope } = relayBoard(seed, i, radius);
    if (i === 2) {
      assert.equal((await getBoard()).filter(n => n.kind === 'shield').length, 1);
      await page.screenshot({ path: out + '/shield.png' });
    }
    const dy = 235 / Math.max(1, Math.abs(slope));
    const x = b.x + (270 + slope * dy) * b.width / 540;
    const y = b.y + (850 - dy) * b.height / 960;
    await page.mouse.move(x, y); await page.mouse.down();
    if (i === 0) await page.screenshot({ path: out + '/aim.png' });
    await page.mouse.up();
  }
  await page.waitForSelector('.arcade-results');
  await ready();
  assert.equal(await ui.locator('.relay-splits b').count(), 5);
  const best = await page.evaluate(() => window.game.profile.relay.best);
  assert.ok(best >= 6000, 'five linked routes via pointer, got ' + best);
  assert.equal(await ui.locator('.relay-medals .won').count(), 3);
  assert.equal(await page.evaluate(() => window.game.profile.relay.medals), 3);
  await page.screenshot({ path: out + '/results.png' });
  await ui.locator('.results-actions .primary').tap();
  await waitBoard(1);
  assert.deepEqual(await getBoard(), first);
  await page.waitForFunction(() => window.game.world?.time > 2.8);
  await page.screenshot({ path: out + '/ghost.png' });
  await ui.locator('.relay-ghost').tap();
  assert.equal(await page.evaluate(() => window.game.world.arcade.ghostVisible), false);
  await ui.locator('.relay-boost').tap();
  assert.equal(await page.evaluate(() => window.game.world.arcade.armed), true);
  await page.keyboard.press('r');
  assert.equal(await page.evaluate(() => window.game.world.arcade.armed), false);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.evaluate(() => window.game.profile.relay.best), best);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const g = window.game;
    g.profile.settings.language = 'fa'; g.applySettings(); g.ui.home(); g.ui.arcadeSheet('relay');
  });
  await ready();
  assert.equal(await ui.locator('.relay-card').count(), 1);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('.relay-card, .arcade-mode, .arcade-sheet .sheet')].every(e => e.scrollWidth <= e.clientWidth + 1)));
  await page.screenshot({ path: out + '/selection-fa.png' });
  await ui.locator('.relay-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: out + '/medals-fa.png' });
  await ui.locator('.relay-shuffle').tap();
  await waitBoard(1);
  assert.notDeepEqual(await getBoard(), first);
  const practice = await getBoard();
  await page.evaluate(() => window.game.restartArcade('relay'));
  await waitBoard(1);
  assert.deepEqual(await getBoard(), practice);
  await page.evaluate(() => {
    const g = window.game;
    g.timeScale = 4;
    for (let i = 0; i < 5; i++) {
      const w = g.world;
      w.beginAim(); w.setAim(.8, -1); w.release();
      for (let k = 0; k < 700 && w.arcade.flying; k++) w.step(1 / 120);
    }
  });
  await page.waitForSelector('.arcade-results');
  await ready();
  assert.equal(await page.evaluate(() => window.game.profile.relay.medals), 3);
  assert.equal(await page.evaluate(() => window.game.profile.relay.best), best);
  assert.equal(await ui.locator('.relay-medals').count(), 0);
  assert.equal(await ui.locator('.relay-practice-stats .best-tag').count(), 0);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('.relay-splits, .results-actions, .results-body')].every(e => e.scrollWidth <= e.clientWidth + 1)));
  await page.screenshot({ path: out + '/practice-fa.png' });
  assert.deepEqual(errors, []);
  console.log(engine, 'Star Relay passed: restart, 5 pointer shots, retry, saved record, Persian layout. Score', best);
} finally { await browser.close(); }
