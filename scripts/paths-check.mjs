import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiHelpers } from './ui-helpers.mjs';

const engine = process.env.ENGINE ?? 'chromium';
const browser = await ({ chromium, firefox, webkit }[engine]).launch();
const out = process.env.SHOTS ?? 'smoke-shots/paths/' + engine;
fs.mkdirSync(out, { recursive:true });
const errors = [];
try {
  for (const [width,height,lang] of [[390,844,'en'],[320,568,'fa'],[568,320,'en']]) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:true });
    page.on('pageerror', e => errors.push(String(e)));
    const { ui, ready, tab, closeSheet } = uiHelpers(page);
    const tap = async selector => { await ui.locator(selector).tap(); await ready(); };
    const check = async name => {
      const bad = await page.evaluate(() => [...document.querySelectorAll('.sheet,.sheet-body,.sheet button,.path-task,.tour-heading,.path-copy,.mastery-row')]
        .filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.className));
      assert.deepEqual(bad, [],name+' overflows: '+bad);
      await page.screenshot({path:out+'/'+name+'-'+width+'.png'});
    };
    await page.goto(process.env.URL ?? 'http://localhost:4173', {waitUntil:'networkidle'});
    await ready();
    await page.evaluate(lang => {
      const g = window.game,p=g.profile;
      p.settings.language=lang;
      p.tutorialDone=true; p.mastery.striker=4500;
      p.paths.striker={ signature:12,bosses:6,arenas:['proving'],evolutions:['inferno'],abyss:false };
      p.bossKills={fortress:1,magnetar:1,hydra:1};p.cleared.proving=4;p.rankXp=403200;p.stats.wins=21;
      p.tour={laps:1,stamps:{proving:'striker'}};
      g.applySettings(); g.save(); g.ui.home();
    },lang);
    await ready(); await tab('armory'); await tap('.path-link');
    await check('core-path');
    assert.equal(await ui.locator('.path-task.done').count(),2);
    assert.equal(await ui.locator('.technique:disabled').count(),2);
    await tap('[data-tech="echo"]');
    await page.reload(); await ready();
    assert.equal(await page.evaluate(() => window.game.profile.paths.striker.equipped),'echo');
    await tab('goals');
    await tap('.legend-link'); await check('legend');
    await tap('.batch'); await tap('[data-prize="research"]');
    await tap('[data-prize="coins"]');
    await closeSheet();
    await page.reload(); await ready();
    assert.deepEqual(await page.evaluate(() => {const p=window.game.profile;return [p.research,p.coins,p.legendSpent,p.rankXp];}),[20,2400,11,403200]);
    await tab('goals'); await tap('.tour-link'); await check('tour');
    assert.equal(await ui.locator('[data-stop="proving"]').isDisabled(),true);
    assert.equal(await ui.locator('[data-stop="citadel"]').isDisabled(),true);
    await tap('[data-stop="foundry"]'); await check('tour-setup');
    await tap('.run-sheet .play-btn');
    assert.deepEqual(await page.evaluate(() => {const w=window.game.world;return [w.cfg.arena,w.cfg.difficulty,w.cfg.technique];}),['foundry',1,'echo']);
    await page.evaluate(() => {
      const g=window.game,w=g.world;
      w.victory=true; w.time=120; w.run.kills=45; g.finishRun();
    });
    await ready(); await check('career-result');
    assert.ok(await ui.locator('.results-body .legend-link').evaluate(el => el.clientHeight >= 60));
    await tap('.results-body .path-link'); await closeSheet();
    assert.equal(await ui.locator('.results-body .tour-link').count(),1);
    await page.reload(); await ready();
    assert.equal(await page.evaluate(()=>window.game.profile.tour.stamps.foundry),'striker');
    if (width !== 568) {
      await page.evaluate(() => {
        const g=window.game;
        g.profile.rally[1] = {losses:1,enabled:false};
        g.startRun({arena:'foundry', difficulty:1,pacts:[],seed:831});
        g.world.hurt(999,210,'runner');
        g.finishRun();
      });
      await ready();
      await tap('.last-stand .rally-toggle');
      assert.equal(await ui.locator('.rally-toggle').getAttribute('aria-checked'),'true');
      await check('rally');
      await tap('.seed-retry');
      await page.waitForFunction(()=>window.game.world?.state === 'levelup');
      await ready();
      assert.equal(await page.evaluate(()=>window.game.world.cfg.rally),true);
      await check('rally-draft');
      await tap('.offer:first-child');
      assert.equal(await page.evaluate(()=>window.game.world.levelUps),1);
    }
    await page.close();
    console.log(engine,width,lang,'paths, rewards, tour, launch, results, Back and reload passed');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
