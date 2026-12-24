// Exercise actual pointer releases with a deterministic return arc, even on a slow WebView.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium, firefox, webkit, _android } from 'playwright-core';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const serial = process.env.ANDROID_SERIAL;
if (serial) assert.ok(serial.startsWith('emulator-'), 'Use a disposable emulator');
const devices = serial ? await _android.devices() : [];
const device = devices.find(d => d.serial() === serial);
const pkg = 'games.bazimazi.bouncedefense.debug';
const out = process.env.SHOTS ?? 'smoke-shots/shot-check';
fs.mkdirSync(out, { recursive: true });
let browser;
try {
  let page;
  if (serial) {
    assert.ok(device, 'Emulator missing');
    await device.shell('am start -n ' + pkg + '/games.bazimazi.bouncedefense.MainActivity');
    page = await (await device.webView({ pkg })).page();
    page.setDefaultTimeout(60000);
  } else {
    browser = await ({ chromium, firefox, webkit })[engine].launch();
    page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } });
    await page.goto(process.env.URL ?? 'http://localhost:4173');
  }
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.game?.ui, undefined, { timeout: 60000 });
  const { ready } = uiHelpers(page);
  await ready();
  await page.evaluate(() => {
    const g = window.game;
    g.profile.tutorialDone = true;
    g.profile.settings.aimMode = 'direct';
    g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 51 });
    const w = g.world;
    w.director.update = () => {};
    w.obstacles.length = 0;
    w.resonance.update(5.1);
    g.renderer.banners.length = w.fx.length = 0;
    g.timeScale = 0;
  });
  await ready();
  const canvas = await page.locator('#game').boundingBox();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height * .45);
  await page.mouse.down();
  await page.waitForFunction(() => window.game.world.aim.active);
  await page.evaluate(() => { window.game.world.aim.holdTime = .7; });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: out + '/route.png' });
  await page.mouse.up();
  await page.evaluate(() => { window.game.timeScale = 1; });
  await page.waitForFunction(() => window.game.world.resonance.lit > 0);
  assert.equal(await page.evaluate(() => window.game.world.powerShots), 1);
  await page.evaluate(() => {
    const g = window.game;
    g.timeScale = 0;
    g.world.activateRecall();
  });
  await page.mouse.move(canvas.x + canvas.width * .2, canvas.y + canvas.height * .55);
  await page.mouse.down(); await page.mouse.up();
  await page.evaluate(() => { window.game.timeScale = 1; });
  await page.waitForFunction(() => window.game.world.balls.some(b => b.state === 'flight' && b.dx < 0));
  await page.mouse.down();
  await page.evaluate(() => {
    const w = window.game.world;
    w.sendHome(w.balls[0]);
  });
  await page.waitForFunction(() => window.game.world.aim.streamed && window.game.world.balls.some(b => b.state === 'flight'));
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.game.world.powerShots), 1);
  console.log(serial ?? engine, 'power shot linked a signal, early release fired left, solo stream relaunched');
  // Stop simulation between taps so a slow device tests the same deadline as a fast one.
  for (const [language, leftHanded, width, height] of [['en', false, 390, 844], ['fa', true, 320, 568], ['en', true, 568, 320]]) {
    if (!device) await page.setViewportSize({ width, height });
    await page.evaluate(({ language, leftHanded }) => {
      const g = window.game;
      g.timeScale = 0;
      Object.assign(g.profile.settings, { language, leftHanded });
      g.applySettings();
      g.startRun({ arena: 'rift', difficulty: 0, pacts: [], seed: 177 });
      const w = g.world;
      w.director.update = () => {};
      w.hand = 0;
      w.spawnBall('main', 120, 340, -.8, -1);
      w.spawnProjectile(220, 725, -30, 120, 9);
      w.spawnProjectile(385, 740, 20, 120, 9);
      w.spawnProjectile(105, 640, -20, 120, 9);
      g.renderer.banners.length = w.fx.length = 0;
    }, { language, leftHanded });
    const recall = page.locator('.recall.parry');
    await recall.waitFor({ state: 'visible' });
    await ready();
    assert.ok(await recall.isEnabled());
    await page.screenshot({ path: out + '/parry-' + language + '-' + width + '.png' });
    if (device) {
      // Connected Android WebViews lack Playwright's hasTouch context flag.
      const [sw, sh] = (await device.shell('wm size')).toString().match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
      const { x, y } = await recall.evaluate(el => {
        const box = el.getBoundingClientRect();
        return { x: (innerWidth - box.x - box.width / 2) * devicePixelRatio,
          y: (innerHeight - box.y - box.height / 2) * devicePixelRatio };
      });
      await device.shell('input tap ' + Math.round(sw - x) + ' ' + Math.round(sh - y));
    } else await recall.tap();
    await page.waitForFunction(() => window.game.world.parried === 2);
    assert.deepEqual(await page.evaluate(() => {
      const w = window.game.world;
      return [w.projectiles.filter(p => p.alive).length, w.recalls, w.summary().parried, w.balls[0].state];
    }), [1, 1, 2, 'returning']);
    await page.waitForFunction(() => document.querySelector('.recall:disabled:not(.parry)'));
    await page.evaluate(() => { window.game.timeScale = 1; });
    await page.waitForFunction(() => window.game.world.hand > 0);
    assert.equal(await page.evaluate(() => window.game.world.hp === window.game.world.maxHp), true);
    await page.evaluate(() => window.game.finishRun(true));
    await page.waitForFunction(() => !window.game.world);
    assert.ok((await page.locator('#ui').innerText()).toLowerCase().includes(language === 'fa' ? 'پرتابه‌های دفع‌شده' : 'shots parried'));
    if (device) break;
  }
  assert.deepEqual(errors.slice(0, 4), []);
  console.log(serial ?? engine, 'timed Recall stopped two shots, kept the distant shot live and reported the result');
} finally {
  await browser?.close();
  for (const d of devices) await d.close();
}
