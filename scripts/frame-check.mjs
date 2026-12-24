// Run against a production preview, or set ANDROID_SERIAL to a disposable emulator with a debug APK.
import { chromium, _android } from 'playwright-core';
import assert from 'node:assert/strict';

const pkg = 'games.bazimazi.bouncedefense.debug';
const serial = process.env.ANDROID_SERIAL;
if (serial) assert.ok(serial.startsWith('emulator-'), 'Use a disposable emulator');
const devices = serial ? await _android.devices() : [];
const device = devices.find(d => d.serial() === serial);
for (const other of devices) if (other !== device) await other.close();
if (serial) assert.ok(device, 'Emulator missing');
const browser = !device && await chromium.launch();
try {
  let page;
  if (device) {
    await device.shell('am start -n ' + pkg + '/games.bazimazi.bouncedefense.MainActivity');
    page = await (await device.webView({ pkg })).page();
  } else {
    page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true });
    if (process.env.CPU_RATE) {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU_RATE) });
    }
    await page.goto(process.env.URL ?? 'http://localhost:4173');
  }
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('crash', () => errors.push('page crashed'));
  await page.waitForFunction(() => window.game?.ui, undefined, { timeout: 60000 });
  console.log(await page.evaluate(() => [navigator.userAgent, innerWidth, innerHeight, devicePixelRatio]));
  for (const mode of (process.env.MODES ?? 'auto,balanced,low,high').split(',')) {
    const result = await page.evaluate(async ({ mode, ms, count }) => {
      const g = window.game, r = g.renderer;
      g.profile.tutorialDone = true;
      // Start Auto from its default tier even if a previous test saved a fallback.
      if (mode === 'auto') r.setGraphics('low');
      g.profile.settings.graphics = mode;
      g.applySettings();
      g.startRun({ arena: 'proving', difficulty: 0, pacts: [], seed: 7612 });
      const w = g.world;
      for (let i = 0; i < count; i++) {
        const e = w.spawnEnemy(['grunt', 'runner', 'shielder', 'brute'][i % 4], 40 + i % 10 * 50, 150 + Math.floor(i / 10) * 44, { hpMult: 100 });
        e.spawnT = 1;
      }
      w.hand = 5; w.beginAim(); w.setAim(.22, -1); w.release();
      const deltas = [], costs = [], tiers = [];
      const draw = r.draw;
      let last = performance.now();
      const start = last;
      r.draw = (...args) => {
        const before = performance.now();
        draw.apply(r, args);
        if (before - start > 500) { deltas.push(before - last); costs.push(performance.now() - before); }
        last = before;
        if (tiers.at(-1)?.[0] !== r.quality.tier) tiers.push([r.quality.tier, Math.round(before - start)]);
      };
      await new Promise(resolve => setTimeout(resolve, ms));
      r.draw = draw;
      const sum = deltas.reduce((a, b) => a + b, 0);
      const pct = (a, p) => +a.sort((a, b) => a - b)[Math.ceil(a.length * p) - 1]?.toFixed(2);
      return { mode, tiers, frames: deltas.length, fps: +(1000 * deltas.length / sum).toFixed(1), p95: pct(deltas, .95),
        drawMs: pct(costs, .5), max: pct(deltas, 1), size: [r.canvas.width, r.canvas.height], floor: [r.bg.width, r.bg.height],
        enemies: w.enemies.length, sim: +w.time.toFixed(2), state: w.state };
    }, { mode, ms: Number(process.env.MS ?? 5000), count: Number(process.env.COUNT ?? 40) });
    console.log(JSON.stringify(result));
    assert.deepEqual(errors.slice(0, 5), []);
    assert.ok(result.frames && result.sim > 0 && result.state === 'playing');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-' + mode + '.png' });
  }
} finally {
  if (device) await device.close();
  else await browser.close();
}
