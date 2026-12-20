// Real touch input with isolated browser saves. Fast-forward only the battle outcomes.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright-core';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const out = process.env.SHOTS ?? 'smoke-shots/expeditions/' + engine;
mkdirSync(out, { recursive: true });
const errors = [];
for (const [width, height, language] of [[390, 844, 'en'], [320, 568, 'fa'], [568, 320, 'en']]) {
  const browser = await ({ chromium, firefox, webkit })[engine].launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
    page.on('pageerror', e => errors.push(String(e)));
    page.setDefaultTimeout(30000);
    const { ready, ui, tick, closeSheet, tab } = uiHelpers(page);
    await page.goto(process.env.URL ?? 'http://localhost:4173');
    await ready();
    await page.evaluate(language => {
      const g = window.game;
      g.profile.settings.language = language;
      Object.assign(g.profile, { tutorialDone: true, cleared: { proving: 1 }, bossKills: { fortress: 1, magnetar: 1 },
        unlockedCores: ['striker', 'pyro', 'tesla'] });
      g.save();
      g.applySettings();
      g.ui.home();
    }, language);
    const tap = async selector => { await ready(); await ui.locator(selector).tap(); await ready(); };
    const shot = async name => {
      const overflow = await page.evaluate(() => [...document.querySelectorAll('.exp-panel, .exp-route, .exp-sheet .sheet-body, .exp-sheet .sheet-foot, .exp-link, .exp-result')]
        .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
      assert.deepEqual(overflow, []);
      await page.screenshot({ path: out + '/' + name + '-' + width + '.png' });
    };
    await tap('.watch-demo[aria-pressed="false"]');
    await page.waitForFunction(() => window.game.demo.time > 0);
    await tap('.run-card');
    await tap('.run-sheet .exp-link');
    await shot('map');
    await tap('.exp-prizes summary');
    await shot('prizes');
    await tap('.exp-prizes summary');
    const frozen = await page.evaluate(() => window.game.demo.time);
    await tap('.exp-tier button:last-child');
    await tap('.exp-charts button:nth-child(2)');
    await tap('.exp-routes button:last-child');
    await tick();
    assert.equal(await page.evaluate(() => window.game.demo.time), frozen);
    await closeSheet();
    await closeSheet();
    await page.waitForFunction(time => window.game.demo.time > time, frozen);
    await tab('goals');
    await tap('.exp-link');
    await tap('.exp-charts button:nth-child(2)');
    for (let leg = 1; leg <= 3; leg++) {
      if (leg === 2) {
        await tap('.exp-carry button:nth-child(2)');
        await shot('carry');
      }
      await tap('.exp-play');
      const cfg = await page.evaluate(() => window.game.world.cfg);
      assert.equal(cfg.expedition.leg, leg);
      assert.equal(cfg.expedition.chart, 'storm');
      assert.equal(cfg.expedition.upgrades.length, leg);
      assert.equal(cfg.core, ['striker', 'pyro', 'tesla'][leg - 1]);
      if (leg === 2) assert.equal(cfg.expedition.carry, 'war_drum');
      await page.evaluate(() => {
        const g = window.game, w = g.world;
        w.build.addRelic('iron_heart');
        w.build.addRelic('war_drum');
        w.finish(true);
        g.finishRun();
      });
      await ready();
      assert.equal(await ui.locator('.exp-result').count(), 1);
      if (leg === 1) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await ready();
        await tap('.run-card');
        await tap('.run-sheet .exp-link');
      } else if (leg < 3) await tap('.results-actions .primary');
    }
    await shot('complete');
    assert.deepEqual(await page.evaluate(() => window.game.profile.expeditions['storm-0']),
      { wins: 1, diverse: true, crew: [], relics: [] });
    assert.equal(await page.evaluate(() => window.game.profile.loadout.core), 'striker');
    console.log(engine, language, width, height, 'passed');
  } finally {
    await browser.close();
  }
}
assert.deepEqual(errors, []);
