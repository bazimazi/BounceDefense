// Stress the production renderer and lifecycle in an isolated browser profile.
import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit })[engine].launch();
try {
  const errors = [];
  // An old WebView used to throw on Home, or silently fall back to a new
  // profile when migration called Object.hasOwn. Test with an existing save.
  const legacy = await browser.newPage({ hasTouch: true });
  legacy.on('pageerror', e => errors.push(String(e)));
  await legacy.addInitScript(() => {
    delete Array.prototype.at;
    delete Object.hasOwn;
    localStorage.setItem('bounce-defense-save', JSON.stringify({ version: 4, coins: 77, settings: { language: 'fa' } }));
  });
  await legacy.goto(process.env.URL ?? 'http://localhost:4173');
  assert.deepEqual(await legacy.evaluate(() => [
    window.game?.profile?.coins, document.documentElement.lang, !!document.querySelector('.launch-button'),
  ]), [77, 'fa', true]);
  await legacy.close();
  const page = await browser.newPage({ viewport: { width: 393, height: 873 }, deviceScaleFactor: 2.75, hasTouch: true });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('crash', () => errors.push('renderer crashed'));
  await page.addInitScript(() => {
    // Exercise unavailable device services at startup and when saving.
    for (const key of ['getItem', 'setItem', 'removeItem']) Storage.prototype[key] = () => { throw new Error('storage unavailable'); };
    window.AudioContext = class { constructor() { throw new Error('audio unavailable'); } };
  });
  await page.goto(process.env.URL ?? 'http://localhost:4173');
  await page.locator('.launch-button').tap();
  await page.waitForFunction(() => window.game.world?.time > .1);
  const lifecycle = await page.evaluate(async () => {
    const g = window.game, w = g.world, r = g.renderer;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const draw = r.draw;
    let draws = 0;
    r.draw = (...args) => { draws++; draw.apply(r, args); };
    const t = w.time;
    r.canvas.dispatchEvent(new Event('contextlost'));
    await frame(); await frame();
    if (w.time !== t || !g.paused || draws) throw Error('simulation continued without a canvas');
    r.canvas.dispatchEvent(new Event('contextrestored'));
    await frame(); await frame(); await frame();
    if (draws !== 1 || !g.paused || w.time !== t) throw Error('paused backdrop did not freeze');
    g.profile.settings.graphics = 'high';
    g.applySettings();
    await frame(); await frame();
    if (draws !== 2 || !r.bg.width) throw Error('paused graphics change did not repaint');
    g.resume();
    await frame(); await frame(); await frame();
    if (g.world !== w || w.time <= t) throw Error('lost run after resume');
    const activeTime = w.time;
    const floor = r.bg, lit = r.litFloor;
    document.dispatchEvent(new Event('bd-pause'));
    document.dispatchEvent(new Event('visibilitychange'));
    await frame(); await frame();
    if (!g.paused || w.time !== activeTime || !g.background) throw Error('activity pause was overridden');
    if (floor.width || lit?.width || r.bg || r.litFloor) throw Error('background retained arena surfaces');
    document.dispatchEvent(new Event('bd-resume'));
    await frame(); await frame();
    if (!g.paused || w.time !== activeTime || g.background) throw Error('activity resumed gameplay without input');
    if (!r.bg?.width || !r.litFloor?.width) throw Error('missing arena after foregrounding');
    g.resume();
    await frame(); await frame();
    if (w.time <= activeTime) throw Error('could not resume after backgrounding');
    r.draw = draw;
    return 'restored and resumed';
  });
  await page.setViewportSize({ width: 873, height: 393 });
  await page.waitForFunction(() => window.game.renderer.canvas.height < 750);
  await page.setViewportSize({ width: 393, height: 873 });
  await page.waitForFunction(() => window.game.renderer.canvas.height > 750);
  const stress = await page.evaluate(async () => {
    const g = window.game, r = g.renderer;
    g.profile.tutorialDone = true;
    const arenas = ['proving', 'foundry', 'rift', 'blight', 'spire', 'citadel'];
    const events = ['blackout', 'gravity_storm', 'time_warp'];
    const modes = ['auto', 'balanced', 'high', 'low'];
    const runs = arenas.length * modes.length;
    let peak = 0;
    for (let i = 0; i < runs; i++) {
      const pass = Math.floor(i / arenas.length);
      const mode = modes[(i % arenas.length + pass) % modes.length];
      g.profile.settings.graphics = mode;
      g.applySettings();
      g.startRun({ arena: arenas[i % arenas.length], difficulty: 0, pacts: [], seed: 56 + i });
      const w = g.world;
      w.startEvent(events[(i + pass) % events.length]);
      for (let j = 0; j < 140; j++) {
        const e = w.spawnEnemy(['grunt', 'runner', 'brute', 'shielder', 'magnet'][j % 5], 30 + j % 14 * 36, 140 + Math.floor(j / 14) * 47);
        e.spawnT = 1;
        if (j % 6 === 0) e.st.frozenT = 1;
        if (j % 7 === 0) e.st.burnT = 1;
      }
      for (let j = 0; j < 64; j++) w.spawnBall('main', 270, 810, Math.sin(j * .03 - 1), -Math.cos(j * .03 - 1));
      for (let j = 0; j < 200; j++) {
        const x = 25 + j * 53 % 490, y = 120 + j * 73 % 600;
        r.handleFx({ t: 'explosion', x, y, color: '#ffb13b', r: 55 });
        r.handleFx({ t: 'hit', x, y, color: '#ffffff', crit: true, mat: 'metal', power: 30 });
      }
      peak = Math.max(peak, r.particles.n);
      r.draw(w);
      // Auto can select High, depending on the browser's reported touch capability.
      if (r.quality.tier === 2) {
        if (r.litFloor?.width !== r.bg.width || r.litFloor?.height !== r.bg.height) throw Error('incorrect lighting resolution');
        const cached = r.litFloor;
        const frame = r.floorFrame;
        r.draw(w);
        if (cached !== r.litFloor || frame !== r.floorFrame) throw Error('static floor rebuilt between identical frames');
      } else if (r.litFloor) throw Error('high lighting surface retained on ' + mode);
      for (let j = 0; j < 4; j++) await new Promise(resolve => requestAnimationFrame(resolve));
      if (!Number.isFinite(w.time) || !w.time || g.world !== w || !r.bg.width) throw Error('stalled ' + mode + ' ' + w.arena.id);
      g.finishRun(true);
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (r.particles.n || r.booms.length) throw Error('leftover combat effects');
    }
    return { arenas: arenas.length, runs, peakParticles: peak };
  });
  assert.deepEqual(errors.slice(0, 5), []);
  console.log(engine, lifecycle, stress);
} finally { await browser.close(); }
