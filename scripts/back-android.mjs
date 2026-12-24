// Android system Back on a real device or emulator: KEYCODE_BACK and the edge-swipe gesture go
// through the Activity (MainActivity's bridge) exactly as a player's do, and taps are real
// touchscreen input. Needs a debug build installed (WebView debugging on) and adb running:
//   npx tauri android build --debug --apk --target x86_64 && adb install -r <apk>
//   npm run test:android:back
import { _android } from 'playwright-core';
import assert from 'node:assert/strict';
import { uiHelpers } from './ui-helpers.mjs';

const pkg = process.env.PKG ?? 'games.bazimazi.bouncedefense.debug';
const devices = await _android.devices();
const device = devices.find(d => d.serial() === process.env.ANDROID_SERIAL) ??
  (!process.env.ANDROID_SERIAL && devices.length === 1 ? devices[0] : undefined);
for (const other of devices) if (other !== device) await other.close();
if (!device && devices.length) throw new Error('Set ANDROID_SERIAL to the test device. This test resets the debug save.');
if (!device) throw new Error('No Android device or emulator found by adb.');
const checks = [];
try {
  const focused = async () => (await device.shell('dumpsys window | grep mCurrentFocus')).toString().includes(pkg);
  await device.shell(`am force-stop ${pkg}`);
  await device.shell(`am start -n ${pkg}/games.bazimazi.bouncedefense.MainActivity`);
  const page = await (await device.webView({ pkg })).page();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  // The canvas id also exposes window.game before the game has finished booting.
  await page.waitForFunction(() => window.game?.ui, undefined, { timeout: 60000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.game?.ui);
  const { ui, ready, isHome, row } = uiHelpers(page);
  await ready();
  // Count the presses the game receives from MainActivity, so the bridge is known to be in use.
  await page.evaluate(() => { window.__bridge = 0; document.addEventListener('backbutton', () => window.__bridge++, true); });

  // With a display override, the final line is the active input coordinate space.
  const [screenW, screenH] = (await device.shell('wm size')).toString().match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
  /** A real touchscreen tap on an element: the WebView fills the screen below any cutout. */
  const tap = async locator => {
    await ready(); await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    const { dpr, w, h } = await page.evaluate(() => ({ dpr: devicePixelRatio, w: innerWidth, h: innerHeight }));
    const x = screenW - w * dpr + (box.x + box.width / 2) * dpr, y = screenH - h * dpr + (box.y + box.height / 2) * dpr;
    await device.shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
    await page.waitForTimeout(400); await ready();
  };
  const settle = async () => { await page.waitForTimeout(500); await ready(); };
  const back = async () => { await ready(); await device.shell('input keyevent KEYCODE_BACK'); await settle(); };
  const swipeBack = async () => {
    await ready();
    const before = await page.evaluate(() => window.__bridge);
    // Let Android sample the drag even under software rendering. Require exactly one native Back.
    await device.shell(`input swipe 1 ${screenH >> 1} ${screenW >> 1} ${screenH >> 1} 300`);
    await page.waitForFunction(n => window.__bridge > n, before);
    await settle();
    assert.equal(await page.evaluate(() => window.__bridge), before + 1);
  };
  const state = () => page.evaluate(() => ({ paused: window.game.paused, run: !!window.game.world, synced: window.game.ui.navigation.current.depth === history.state.depth }));
  const mark = text => checks.push(text);

  await tap(ui.locator('.launch-button'));
  assert.equal((await state()).run, true);
  await back(); assert.equal((await state()).paused, true, 'Back pauses First Contact');
  await back(); assert.equal((await state()).paused, false, 'Back resumes');
  for (const gap of [60, 250]) {
    await device.shell('input keyevent KEYCODE_BACK'); await page.waitForTimeout(gap); await device.shell('input keyevent KEYCODE_BACK');
    await settle();
    const s = await state();
    assert.ok(s.run && s.synced && await focused(), `double Back ${gap}ms keeps the app and the run: ${JSON.stringify(s)}`);
    if (s.paused) await back();
  }
  mark('Back pauses and resumes; double Back at 60/250 ms never leaves the app or the run');

  await page.evaluate(() => {
    window.__run = window.game.world;
    document.addEventListener('bd-pause', () => {
      if (window.game.paused) window.__pausedAt = window.__run.time;
    }, { once: true });
  });
  await device.shell('input keyevent KEYCODE_HOME');
  // Background WebViews can suspend timers, including Playwright's in-page poller.
  await page.waitForTimeout(2000);
  assert.equal(await focused(), false);
  await device.shell(`am start -n ${pkg}/games.bazimazi.bouncedefense.MainActivity`);
  await page.waitForFunction(() => !document.hidden);
  await ready();
  const pausedTime = await page.evaluate(() => window.__pausedAt);
  assert.equal(typeof pausedTime, 'number', 'Activity paused the world before leaving');
  assert.ok(await page.evaluate(t => window.game.paused && window.game.world === window.__run && window.game.world.time === t, pausedTime));
  await back();
  await page.waitForFunction(t => !window.game.paused && window.game.world.time > t, pausedTime);
  mark('Android Home pauses the run and returning resumes the same world on request');

  await page.evaluate(() => { const g = window.game; g.profile.tutorialDone = true; g.profile.coins = 50000; g.profile.cleared.proving = 2; g.profile.bossKills.fortress = 1; g.save(); g.finishRun(true); });
  await ready();
  await back(); assert.equal(await isHome(), true, 'Results return to Battle');
  for (const id of ['armory', 'forge', 'codex', 'goals']) {
    await tap(ui.locator(`.tabbar .tab-${id}`)); await back();
    assert.equal(await isHome(), true, `Back from ${id}`);
  }
  await tap(ui.locator('.tabbar .tab-armory')); await tap(row('.slot-row', 'Shell'));
  await back(); assert.equal(await ui.locator('.sheet-layer').count(), 0, 'Back closes a sheet');
  assert.equal(await ui.locator('.hub').getAttribute('data-tab'), 'armory');
  await back(); assert.equal(await isHome(), true);
  await tap(ui.locator('.settings-btn')); await back(); assert.equal(await isHome(), true, 'Back from Settings');
  mark('Results, every tab, a sheet and Settings are one Back step');

  await tap(ui.locator('.run-card')); await tap(ui.locator('.sheet .play-btn'));
  await back(); assert.equal((await state()).paused, true);
  await tap(page.getByRole('button', { name: 'Settings', exact: true }));
  await back(); assert.equal(await ui.locator('.pause-overlay').count(), 1, 'Settings returns to Pause');
  await tap(page.getByRole('button', { name: 'Abandon', exact: true }));
  await back(); assert.equal(await ui.locator('.pause-overlay').count(), 1, 'Back cancels the end-run prompt');
  await back(); assert.equal((await state()).paused, false);
  await swipeBack(); assert.equal((await state()).paused, true, 'The edge-swipe gesture pauses too');
  await swipeBack(); assert.equal((await state()).paused, false);
  await back();
  await tap(page.getByRole('button', { name: 'Abandon', exact: true }));
  await tap(page.getByRole('button', { name: 'End run', exact: true }));
  await back(); assert.equal(await isHome(), true);
  mark('paused Settings, end-run prompt and the swipe gesture');

  const bridged = await page.evaluate(() => window.__bridge);
  assert.ok(bridged > 20, `MainActivity forwards Back to the game (${bridged} presses)`);
  assert.deepEqual(errors, []);
  for (let i = 0; i < 3; i++) {
    await device.shell('input keyevent KEYCODE_BACK');
    await page.waitForTimeout(2000);
    assert.equal(await focused(), false, 'Back from Battle leaves the app');
    if (i === 2) break;
    await device.shell(`am start -n ${pkg}/games.bazimazi.bouncedefense.MainActivity`);
    await page.waitForFunction(() => !window.game.background);
    await ready();
    assert.equal(await isHome(), true);
    assert.equal(await page.evaluate(() => window.__bridge), bridged + i + 1, 'same WebView returned');
  }
  assert.deepEqual(errors, []);
  mark(`${bridged + 3} Back events reached the game, including three exits and two warm returns`);
  console.log(`android (${device.model()}): Back passed\n  ${checks.join('\n  ')}`);
} finally { await device.close(); }
