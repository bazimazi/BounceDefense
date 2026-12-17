// Real pointer input on a stationary target isolates the timing of the first contact.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium, firefox, webkit } from 'playwright-core';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const out = process.env.SHOTS ?? 'smoke-shots/contacts';
fs.mkdirSync(out, { recursive: true });
const browser = await ({ chromium, firefox, webkit })[engine].launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.URL ?? 'http://localhost:4173');
  const { ready } = uiHelpers(page);
  await ready();
  for (const test of ['shield', 'weak', 'trickshot', 'bank']) {
    await page.evaluate(test => {
      const g = window.game;
      g.profile.tutorialDone = true;
      g.timeScale = 0;
      g.profile.settings.language = test === 'weak' ? 'fa' : 'en';
      g.applySettings();
      if (test === 'trickshot') g.startArcade('trickshot', 't4');
      else g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 17 });
      g.applySettings();
      const w = g.world;
      w.director.update = () => {};
      w.obstacles.length = 0;
      if (!w.arcade) {
        const e = w.spawnEnemy('shielder', test === 'bank' ? 170 : 270, test === 'bank' ? 414 : 430, { hpMult: 50 });
        e.speed = 0;
        e.spawnT = 1;
        if (test === 'weak') {
          e.phase = 3;
          e.elite = ['regen'];
          e.weakA = Math.PI / 2 - (e.id % 2 ? 1 : -1) * .62;
        }
        w.grid.insert(e);
      }
      g.renderer.banners.length = w.fx.length = 0;
    }, test);
    await ready();
    const box = await page.locator('#game').boundingBox();
    await page.mouse.move(box.x + box.width * (test === 'bank' ? 1 / 6 : .5), box.y + box.height * (test === 'bank' ? 670 / 960 : .4));
    await page.mouse.down();
    if (test === 'bank') await page.evaluate(() => { window.game.world.aim.holdTime = .7; });
    await ready();
    await page.screenshot({ path: out + '/' + test + '.png' });
    await page.mouse.up();
    await page.evaluate(() => { window.game.timeScale = 1; });
    await page.waitForFunction(() => window.game.world.time >= .8);
    const result = await page.evaluate(() => {
      const g = window.game, w = g.world;
      return w.arcade ? [g.renderer.opts.previewBounces, w.arcade.remaining(), w.arcade.shotsUsed]
        : [w.enemies[0].phase, w.run.weakHits];
    });
    assert.deepEqual(result, { trickshot: [2, 4, 1], weak: [3, 1], shield: [1, 0], bank: [3, 0] }[test]);
    if (test === 'bank') {
      assert.deepEqual(await page.evaluate(() => {
        const w = window.game.world;
        return [w.powerBanks, w.surge.charge, w.enemies[0].hp < w.enemies[0].maxHp];
      }), [1, 9, true]);
      await page.evaluate(() => window.game.finishRun(true));
      await page.getByText('Power banks', { exact: true }).waitFor();
    }
    console.log(engine, test, result);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
