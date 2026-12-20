import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit }[engine]).launch();
const out = process.env.SHOTS ?? 'smoke-shots/field/' + engine;
fs.mkdirSync(out, { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const { ui, ready } = uiHelpers(page);
  page.on('pageerror', e => errors.push(String(e)));
  page.setDefaultTimeout(16000);
  await page.goto(process.env.URL ?? 'http://localhost:4173', { waitUntil: 'networkidle' });
  await ready();
  const tap = async sel => { await ui.locator(sel).tap(); await ready(); };
  await page.screenshot({ path: out + '/arrival.png' });
  assert.equal(await page.evaluate(() => window.game.demo.time), 0);
  await tap('.watch-demo');
  await page.waitForFunction(() => window.game.demo.time > .2);
  await tap('.watch-demo');
  const frozen = await page.evaluate(() => window.game.demo.time);
  await ready();
  assert.equal(await page.evaluate(() => window.game.demo.time), frozen);
  await page.evaluate(() => {
    const g = window.game;
    Object.assign(g.profile, { tutorialDone: true, unlockedCores: ['striker', 'pyro'], cleared: { proving: 1 } });
    g.profile.loadout.core = 'pyro'; g.save(); g.ui.home();
  });
  await ready();
  await page.screenshot({ path: out + '/battle.png' });
  await tap('.active-core');
  assert.match(await ui.locator('.core-title').innerText(), /Pyro/i);
  await tap('.tab-battle');
  await tap('.play-btn');
  const box = await page.locator('#game').boundingBox();
  const point = (x, y) => [box.x + box.width * x / 540, box.y + box.height * y / 960];
  for (const mode of ['direct', 'slingshot']) {
    await page.evaluate(mode => {
      const g = window.game;
      g.profile.settings.aimMode = mode;
      g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 13 });
      g.timeScale = 0;
      const w = g.world;
      w.director.update = () => {};
      w.obstacles = []; w.segments = w.segments.filter(s => s.kind === 'wall');
      w.beginAim(); w.setAim(0, -1); w.release();
      for (let i = 0; i < 50; i++) w.step(1/120);
      g.renderer.banners.length = w.fx.length = 0;
    }, mode);
    await ready();
    await page.screenshot({ path: out + '/ready-' + mode + '.png' });
    await page.touchscreen.tap(...point(60, 200));
    assert.deepEqual(await page.evaluate(() => {
      const w = window.game.world;
      return [w.redirects, w.balls[0].dx < 0, w.aim.active, w.launchQueue];
    }), [1, true, false, 0]);
    await page.touchscreen.tap(...point(430, 200));
    assert.equal(await page.evaluate(() => window.game.world.redirects), 1);
    await page.evaluate(() => {
      const w = window.game.world;
      w.time = w.redirectReadyAt;
      w.spawnEnemy('grunt', 475, 230);
    });
    await page.mouse.move(...point(145, 300)); await page.mouse.down();
    await page.mouse.move(...point(405, 380)); await page.mouse.up();
    assert.equal(await page.evaluate(() => window.game.world.redirects), 1);
    await page.keyboard.press('q');
    assert.equal(await page.evaluate(() => window.game.world.redirects), 2);
    await page.screenshot({ path: out + '/redirect-' + mode + '.png' });
  }
  for (const [width, height, lang] of [[390,844,'en'], [320,568,'fa'], [568,320,'en']]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(lang => {
      const g = window.game;
      g.profile.settings.language = lang;
      g.applySettings();
      g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 7501 });
      g.timeScale = 0;
      const w = g.world;
      w.flags.add('codex');
      w.pool.add('ignite'); w.pool.add('volatile');
      w.level = 8; w.pendingLevels = 1; w.openLevelUp();
      w.offers = ['ignite', 'heavy_impact', 'velocity'].map(id => ({ kind:'upgrade', id, level:w.build.level(id)+1 }));
      g.ui.levelUp(w);
    }, lang);
    await ready();
    const dealt = await page.evaluate(() => window.game.world.offers);
    await tap('.plan-open');
    await page.screenshot({path: out + '/planner-' + width + '.png'});
    await page.keyboard.press('Escape');
    await ready();
    await tap('.plan-open');
    await tap('[data-plan="inferno"]');
    assert.deepEqual(await page.evaluate(() => window.game.world.offers), dealt);
    assert.equal(await ui.locator('.offer.is-focus').count(), 1);
    await page.screenshot({path: out + '/draft-' + width + '.png'});
    await page.waitForFunction(() => window.game.audio.resting);
    if (lang === 'fa') await tap('.offer.is-focus');
    else {
      await page.keyboard.press('1');
      await ready();
    }
    await page.waitForFunction(() => !window.game.audio.resting);
    assert.equal(await page.evaluate(() => window.game.world.build.level('ignite')), dealt[0].level);
    await page.evaluate(() => {
      const g = window.game, w = g.world;
      w.director.update = () => {};
      for (let i = 0; i < 3900; i++) {
        w.step(1/120);
        if (i > 0 && i % 600 === 0) w.hurt(10, 160, 'grunt');
        w.fx.length = 0;
      }
      w.hurt(200, 150, 'runner');
      for (let i = 0; i < 190 && g.world; i++) w.step(1/120);
    });
    await ready();
    await page.screenshot({path: out + '/report-' + width + '.png'});
    assert.equal(await ui.locator('.stand-bars i').count(), 31);
    assert.ok((await ui.locator('.results-sub').innerText()).includes(await ui.locator('.stand-title time').innerText()));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.last-stand, .seed-retry, .results-body')].every(el => el.scrollWidth <= el.clientWidth + 1)));
    await tap('.seed-retry');
    assert.deepEqual(await page.evaluate(() => {
      const w = window.game.world;
      return [w.cfg.seed, w.state, w.evolutionFocus ?? null, w.redirects];
    }), [7501, 'playing', null, 0]);
    await page.evaluate(() => {
      const g = window.game;
      const store = g.store;
      g.store = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
      g.save();
      g.save();
      g.store = store;
      g.save();
    });
    const warning = ui.locator('.toast').filter({ hasText: lang === 'fa' ? /[\u0600-\u06ff]/ : 'only in memory' });
    assert.equal(await warning.count(), 1);
    assert.equal(await page.evaluate(() => window.game.unsaved), false);
  }
  assert.deepEqual(errors, []);
  console.log(engine, 'poster, preview, core shortcut, touch, slingshot, drag, cooldown, keyboard, planner, last stand, seed retry and save warning passed');
} finally { await browser.close(); }
