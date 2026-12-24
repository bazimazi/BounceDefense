import { hasOwn } from '../core/objects';
import { ARENA_MAP, DIFFICULTIES, PACT_MAP } from '../data/arenas';
import { CORE_MAP, TRAILS } from '../data/balls';
import { RELIC_MAP } from '../data/relics';
import { UPGRADE_MAP } from '../data/upgrades';
import { t } from '../i18n';
import { CHARTS, EXPEDITION_MILESTONES, MAX_SEALS, carryChoices, chartRecord, expeditionPrizes, expeditionTier, routesFor, sealCount } from '../meta/expeditions';
import { describeUnlock, rewardMultiplier } from '../meta/progress';
import type { Profile } from '../meta/types';
import type { RunOptions } from '../game';
import { amount, iconButton, meter, orb, sectionTitle } from './components';
import { h } from './dom';
import { icon } from './icons';

const sealsText = (p: Profile) => t('exp.seals', { n: sealCount(p), max: MAX_SEALS });

export function expeditionLink(p: Profile, open: () => void, unlocked = false): HTMLButtonElement {
  const record = p.expeditions[p.lastExpedition];
  return h('button', { class: 'exp-link', onclick: open },
    icon('pin'), h('span', {}, h('b', {}, t(unlocked ? 'exp.open' : 'exp.title')),
      h('small', {}, record?.crew.length ? t('exp.leg', { n: record.crew.length + 1 }) : t('exp.short'))),
    h('strong', {}, sealsText(p)), icon('forward'));
}

export function expeditionRelicHint(id: string): string {
  const m = EXPEDITION_MILESTONES.find(x => x.reward.type === 'relic' && x.reward.id === id);
  return m ? t('exp.lock', { n: m.seals }) : t('codex.relicLocked');
}

/** Selection is local to the sheet. Only completed runs change the checkpoint or the seal collection. */
export function expeditionPanel(p: Profile, thumb: (id: string) => HTMLElement, refresh: () => void, launch: (opts: RunOptions) => void) {
  const top = expeditionTier(p);
  let chart = CHARTS.find(c => p.lastExpedition.startsWith(c.id + '-')) ?? CHARTS[0];
  let difficulty = Number(p.lastExpedition.split('-')[1]) || 0;
  let route = 0;
  const cores = p.unlockedCores.filter(id => hasOwn(CORE_MAP, id));
  let core = cores.includes(p.loadout.core) ? p.loadout.core : 'striker';
  let carry: string | undefined;
  let expanded = false;
  const select = () => {
    const record = chartRecord(p, chart.id, difficulty);
    const routes = routesFor(p, chart, difficulty);
    const choices = carryChoices(record, routes[route].pacts);
    return { record, routes, choices };
  };
  const reset = () => {
    route = 0;
    const { choices, record } = select();
    carry = choices.find(id => !RELIC_MAP[id].cursed);
    core = [p.loadout.core, ...cores].find(id => cores.includes(id) && !record.crew.some(c => c.core === id)) ?? cores[0];
  };
  reset();
  const step = (delta: number) => { difficulty += delta; reset(); refresh(); };
  const switchCore = (delta: number) => { core = cores[(cores.indexOf(core) + delta + cores.length) % cores.length]; refresh(); };
  const body = () => {
    const { record, routes, choices } = select();
    const leg = record.crew.length;
    const total = sealCount(p);
    const next = EXPEDITION_MILESTONES.find(m => m.seals > total);
    const diff = DIFFICULTIES[difficulty];
    const active = CORE_MAP[core];
    const repeated = new Set([...record.crew.map(c => c.core), core]).size <= leg;
    const prizes = expeditionPrizes(difficulty);
    const before = iconButton('back', t('exp.previousTier'), () => step(-1));
    const after = iconButton('forward', t('exp.nextTier'), () => step(1));
    before.disabled = difficulty === 0;
    after.disabled = difficulty === top;
    const rewards = h('details', { class: 'exp-prizes', open: expanded },
      h('summary', {}, icon('trophy'), h('span', {}, next ? t('exp.nextReward', { n: next.seals, reward: describeUnlock(next.reward) }) : t('exp.all'))),
      sectionTitle(t('exp.track'), sealsText(p)), meter(total / MAX_SEALS, 'gold thin'),
      EXPEDITION_MILESTONES.map(({ seals, reward }) => {
        const trail = reward.type === 'cosmetic' ? TRAILS.find(tr => tr.id === reward.id) : undefined;
        return h('div', { class: seals <= total ? 'earned' : '' },
          h('b', {}, seals), h('span', {}, describeUnlock(reward),
            reward.type === 'relic' ? h('small', {}, RELIC_MAP[reward.id].desc) : null),
          trail ? h('i', { class: 'exp-swatch', style: 'background:linear-gradient(90deg,' + trail.colors.join(',') + ')' }) : null,
          seals <= total ? icon('check') : null);
      }));
    rewards.ontoggle = () => {
      if (!rewards.isConnected) return;
      if (rewards.open && !expanded) rewards.scrollIntoView({ block: 'start' });
      expanded = rewards.open;
    };
    return [
      h('div', { class: 'exp-panel', style: '--chart:' + chart.color },
        h('div', { class: 'exp-tier' }, before, h('b', { style: '--tier:' + diff.color }, diff.name), after),
        h('div', { class: 'exp-charts', role: 'group', 'aria-label': t('exp.title') }, CHARTS.map(c => {
          const r = chartRecord(p, c.id, difficulty);
          return h('button', { 'aria-pressed': String(chart === c), style: '--c:' + c.color, 'data-motion-key': 'chart:' + c.id,
            onclick: () => { chart = c; reset(); refresh(); } },
            h('b', {}, c.name), h('small', {}, r.crew.length ? t('exp.stage', { n: r.crew.length + 1 }) : t('exp.seals', { n: Number(r.wins > 0) + Number(r.diverse), max: 2 })));
        })),
        h('div', { class: 'exp-sky' },
          h('div', { class: 'exp-nodes' }, chart.legs.map((_, i) =>
            h('span', { class: i === leg ? 'now' : i < leg ? 'won' : '', title: record.crew[i] ? CORE_MAP[record.crew[i].core].name : t('exp.stage', { n: i + 1 }) },
              i < leg ? orb(CORE_MAP[record.crew[i].core].color, 'small') : i === leg ? icon('pin') : icon('flag')))),
          h('b', {}, t('exp.stage', { n: leg + 1 })), h('span', {}, sealsText(p))),
        h('p', { class: 'sheet-intro' }, leg ? t('exp.kept', { names: record.crew.map(c => UPGRADE_MAP[c.upgrade].name).join(' + ') }) : t('exp.intro')),
        sectionTitle(t('exp.routes')),
        h('div', { class: 'exp-routes', role: 'group', 'aria-label': t('exp.routes') }, routes.map((r, i) => {
          const arena = ARENA_MAP[r.arena], upgrade = UPGRADE_MAP[r.upgrade];
          return h('button', { class: 'exp-route', 'aria-pressed': String(route === i), 'data-motion-key': 'route:' + i,
            style: '--c:' + arena.theme.accent, onclick: () => {
              route = i;
              if (carry && !select().choices.includes(carry)) carry = undefined;
              refresh();
            } },
            h('span', { class: 'exp-land' }, thumb(arena.id), h('b', {}, arena.name), route === i ? icon('check') : null),
            h('span', { class: 'exp-gift' }, upgrade.icon, ' ', t('exp.startWith', { name: upgrade.name })),
            r.pacts.map(id => h('span', { class: 'exp-risk' }, h('b', {}, PACT_MAP[id].name), ' ', PACT_MAP[id].desc)));
        })),
        sectionTitle(t('exp.core')),
        h('div', { class: 'exp-core' },
          cores.length > 1 ? iconButton('back', t('exp.previousCore'), () => switchCore(-1)) : null,
          orb(active.color, 'small'), h('b', {}, active.name),
          cores.length > 1 ? iconButton('forward', t('exp.nextCore'), () => switchCore(1)) : null),
        record.relics.length ? [sectionTitle(t('exp.carry')), h('div', { class: 'exp-carry' }, [...record.relics, undefined].map(id => {
          const relic = id ? RELIC_MAP[id] : undefined;
          const blocked = !!id && !choices.includes(id);
          return h('button', { 'aria-pressed': String(carry === id), disabled: blocked, 'data-motion-key': 'carry:' + id,
            onclick: () => { carry = id; refresh(); } },
            h('span', {}, relic?.icon ?? '—'), h('span', {}, h('b', {}, relic?.name ?? t('exp.none')), relic ? h('small', {}, relic.desc) : null),
            blocked ? icon('lock') : carry === id ? icon('check') : null);
        }))] : null,
        sectionTitle(t('exp.track'), t('exp.seals', { n: Number(record.wins > 0) + Number(record.diverse), max: 2 })),
        h('div', { class: 'exp-seal' }, icon(record.wins ? 'check' : 'star'), t('exp.first'), amount('cores', prizes.cores)),
        h('div', { class: 'exp-seal' }, icon(record.diverse ? 'check' : 'star'), t('exp.diverse'), amount('research', prizes.research)),
        repeated && !record.diverse ? h('p', { class: 'sheet-intro' }, t('exp.repeat')) : null,
        rewards, top < DIFFICULTIES.length - 1 ? h('p', { class: 'sheet-intro' }, t('exp.tiers')) : null),
    ];
  };
  const footer = () => {
    const { record, routes } = select();
    const { arena, pacts } = routes[route];
    const multiplier = rewardMultiplier({ difficulty, pacts }).toFixed(2);
    return [
      h('div', { class: 'exp-summary' },
        h('span', {}, orb(CORE_MAP[core].color, 'tiny'), CORE_MAP[core].name,
          carry ? ' · ' + RELIC_MAP[carry].icon + ' ' + RELIC_MAP[carry].name : null),
        h('b', { title: t('setup.multiplier', { n: multiplier }) }, icon('coin'), '×' + multiplier)),
      h('button', { class: 'primary big play-btn exp-play', onclick: () =>
        launch({ mode: 'expedition', difficulty, arena, pacts, expedition: { chart: chart.id, core, route, carry } }) },
        icon('play'), t('exp.start', { n: record.crew.length + 1 })),
    ];
  };
  return { body, footer };
}
