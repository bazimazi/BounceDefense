import { ARENA_MAP } from '../data/arenas';
import { CORE_MAP, TRAILS } from '../data/balls';
import { EVOLUTION_MAP } from '../data/synergies';
import { t } from '../i18n';
import { PATH_TRAILS, TECHNIQUES, pathCrowns, pathGoals, techniqueCost, type Technique } from '../meta/paths';
import type { Profile } from '../meta/types';
import { meter, orb, sectionTitle } from './components';
import { h } from './dom';
import { icon } from './icons';

export function pathLink(p: Profile, core: string, open: () => void, gain = 0) {
  const rows = pathGoals(p, core);
  const medals = rows.filter(g => g.done).length;
  const next = rows.filter(g => !g.done).sort((a,b) => b.value/b.target - a.value/a.target)[0];
  const equipped = p.paths[core]?.equipped;
  const tip = equipped ? t(`path.${equipped}`) : medals >= 2 ? t('path.pick') :
    next ? t(`path.${next.key}`) : t('path.complete');
  return h('button', { class: 'path-link', 'data-motion-key': 'path:' + core, onclick: open },
    h('span', { class: 'path-seal' }, icon(medals === 6 ? 'trophy' : 'talents')),
    h('span', { class: 'path-copy' }, h('b', {}, t('path.title'), ' · ', t('path.medals', { n: medals })),
      h('small', {}, gain ? [gain === 1 ? t('path.new') : t('path.earned', { n: gain }), ' · '] : null, tip)),
    icon('forward', 'chev'));
}

export function pathPanel(p: Profile, core: string, toggle: (id: Technique) => void) {
  const c = CORE_MAP[core], r = p.paths[core];
  const goals = pathGoals(p, core);
  const medals = goals.filter(g => g.done).length;
  const crowns = pathCrowns(p);
  return [h('div', { class: 'path-panel' },
    h('div', { class: 'path-hero', style: '--ink:' + c.color }, orb(c.color, 'small'),
      h('div', { class: 'path-copy' }, h('b', {}, t('path.core', { name: c.name, n: medals })),
        h('div', { class: 'path-ribbon', 'aria-hidden': 'true' }, goals.map((_,i) =>
          h('i', { class: i < medals ? 'lit' : '' }, icon(i === 5 ? 'trophy' : 'star')))))),
    h('p', { class: 'sheet-intro' }, t('path.intro')),
    h('div', { class: 'path-goals' }, goals.map((g,i) => {
      const names = g.key === 'arenas' ? r?.arenas.map(id => ARENA_MAP[id].name) :
        g.key === 'evolutions' ? r?.evolutions.map(id => EVOLUTION_MAP[id].name) : [];
      return h('div', { class: 'path-task' + (g.done ? ' done' : '') },
        h('span', { class: 'path-index' }, g.done ? icon('check') : i + 1),
        h('div', { class: 'path-copy' }, h('b', {}, t(`path.${g.key}`)),
          !g.done && names?.length ? h('small', {}, names.join(' · ')) : null,
          !g.done ? meter(g.value / g.target, 'gold thin') : null),
        h('strong', { dir: 'ltr' }, `${g.value}/${g.target}`));
    })),
    sectionTitle(t('path.skills')), h('p', { class: 'sheet-intro' }, t('path.hint')),
    TECHNIQUES.map((id,i) => {
      const locked = medals < techniqueCost(id);
      const selected = r?.equipped === id;
      return h('button', { class: 'technique', disabled: locked, 'data-tech': id,
        'aria-pressed': String(selected), onclick: () => toggle(id) },
        icon((['recall','bolt','fire'] as const)[i]),
        h('span', { class: 'path-copy' }, h('b', {}, selected ? t('path.active', { name: t(`path.${id}`) }) : t(`path.${id}`),
          locked ? h('em', {}, t('path.at', { n: techniqueCost(id) })) : null),
          h('small', {}, t(`path.${id}Desc`))),
        icon(locked ? 'lock' : selected ? 'check' : 'forward'));
    }),
    sectionTitle(t('path.crowns', { n: crowns })), h('p', { class: 'sheet-intro' }, t('path.collection')),
    h('div', { class: 'path-rewards' }, PATH_TRAILS.map(([at,id]) => {
      const tr = TRAILS.find(x => x.id === id)!;
      return h('div', {}, h('i', { style: 'background:linear-gradient(100deg,' + tr.colors.join(',') + ')' }),
        h('b', {}, tr.name), h('small', {}, icon(crowns >= at ? 'check' : 'trophy'), at));
    })))];
}
