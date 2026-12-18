import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit }[engine]).launch();
const out = process.env.SHOTS ?? 'smoke-shots/payload/' + engine;
fs.mkdirSync(out, { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(45000);
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.URL ?? 'http://localhost:4173');
  const { ui, ready, tab } = uiHelpers(page);
  await ready();
  await page.evaluate(() => { const g = window.game; g.profile.tutorialDone = true; g.save(); g.ui.home(); });
  await tab('armory');
  await ui.locator('.payload-row').tap(); await ready();
  await page.screenshot({ path: out + '/loadout.png' });
  await ui.locator('.payload-reserve').tap();
  assert.equal(await ui.locator('.payload-reserve').getAttribute('aria-checked'), 'true');
  await ui.locator('[data-payload="frost"]').tap(); await ready();
  assert.match(await ui.locator('.payload-row').innerText(), /Frost/i);
  await page.reload(); await ready();
  assert.equal(await page.evaluate(() => window.game.profile.loadout.payload), 'frost');
  for (const [width, height, language, kind] of [[390,844,'en','bomber'], [320,568,'fa','medic'], [568,320,'en','frost']]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(language => {
      const g = window.game;
      g.profile.settings.language = language; g.applySettings(); g.ui.home(); g.ui.runSheet();
    }, language);
    await ready();
    await ui.locator('.run-sheet .payload-row').tap(); await ready();
    assert.equal(await ui.locator('.payload-option').count(), 4);
    assert.equal(await ui.locator('.payload-progress').count(), 3);
    if (kind === 'bomber') {
      assert.equal(await ui.locator('.payload-reserve').getAttribute('aria-checked'), 'true');
      await ui.locator('.payload-reserve').tap();
    }
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.payload-option, .payload-copy, .sheet-body')].every(e => e.scrollWidth <= e.clientWidth + 1)), true);
    await page.screenshot({ path: out + '/sheet-' + width + '.png' });
    await ui.locator('[data-payload="' + kind + '"]').tap(); await ready();
    await ui.locator('.run-sheet .play-btn').tap();
    await page.waitForFunction(() => window.game.world);
    await page.evaluate(() => {
      const g = window.game, w = g.world;
      g.timeScale = 0;
      w.director.update = () => {}; w.enemies.length = 0; w.obstacles.length = 0; w.grid.clear();
      w.segments = w.segments.filter(s => s.kind === 'wall');
      const e = w.spawnEnemy('brute', 170, 414, { hpMult: 50 });
      e.speed = 0; e.spawnT = 1; w.grid.insert(e);
      w.hp -= 12;
      g.renderer.banners.length = w.fx.length = 0;
    });
    await ready();
    assert.equal(await page.evaluate(() => window.game.world.payload.kind), kind);
    const b = await page.locator('#game').boundingBox();
    await page.mouse.move(b.x + b.width / 6, b.y + b.height * 670 / 960);
    await page.mouse.down(); await ready();
    await page.screenshot({ path: out + '/aim-' + width + '.png' });
    await page.mouse.up();
    await page.evaluate(() => { window.game.timeScale = 1; });
    await page.waitForFunction(() => window.game.world.time > .95);
    assert.deepEqual(await page.evaluate(() => {
      const w = window.game.world;
      return [w.payload.hits, w.payload.banks, w.payload.ready];
    }), [1, 1, false]);
    await page.evaluate(() => window.game.finishRun(true)); await ready();
    assert.equal(await ui.locator('.payload-recap').count(), 1);
    await page.screenshot({ path: out + '/result-' + width + '.png' });
    await ui.locator('.shot-button:not(.shot-record)').tap(); await ready();
    assert.equal(await ui.locator('.film canvas').count(), 1);
    await page.screenshot({ path: out + '/replay-' + width + '.png' });
    await ui.locator('.film-rate').tap();
    await ui.locator('.film-play').tap();
    await page.waitForFunction(() => {
      const r = document.querySelector('.film input');
      return r && +r.value < +r.max;
    });
    const seek = ui.locator('.film input');
    await seek.focus(); await seek.press('Home');
    assert.equal(await seek.inputValue(), '0');
    await seek.press('End');
    assert.equal(await seek.inputValue(), await seek.getAttribute('max'));
    await ui.locator('.sheet-close').tap(); await ready();
    assert.equal(await ui.locator('.shot-button:not(.shot-record)').count(), 1);
    console.log(engine, kind, width, 'saved, launched, banked, replayed and scrubbed');
  }
  await page.reload(); await ready();
  await tab('armory'); await ui.locator('.shot-record').tap(); await ready();
  assert.equal(await ui.locator('.film canvas').count(), 1);
  await ui.locator('.sheet-close').tap(); await ready();
  await tab('battle'); await ready();
  await ui.locator('.settings-btn').tap(); await ready();
  const fast = ui.locator('[data-setting="fastFlight"]');
  assert.equal(await fast.getAttribute('aria-checked'), 'false');
  await fast.tap(); await page.reload(); await ready();
  assert.equal(await page.evaluate(() => window.game.profile.settings.fastFlight), true);
  const pace = await page.evaluate(() => {
    const g = window.game;
    g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 124 });
    const w = g.world;
    w.director.update = () => {}; w.obstacles.length = 0;
    w.segments = w.segments.filter(s => s.kind === 'wall');
    w.beginAim(); w.setAim(0, -1); w.release();
    for (let i = 0; i < 60; i++) w.step(1 / 120);
    const start = w.time;
    g.tick(1 / 60);
    const fast = w.time;
    w.beginAim(); g.tick(1 / 60);
    return [Math.round((fast - start) * 120), Math.round((w.time - fast) * 120), w.fastFlight];
  });
  assert.deepEqual(pace, [4, 2, false]);
  console.log(engine, 'Fast flight toggled, persisted, and stopped on aim');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
