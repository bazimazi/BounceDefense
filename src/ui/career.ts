import { ARENAS, DIFFICULTIES } from '../data/arenas';
import { CORE_MAP, TRAILS } from '../data/balls';
import { t } from '../i18n';
import { legend, LEGEND_PRIZES, LEGEND_XP, tourBonus, tourTier, TOUR_TRAILS, type Prize } from '../meta/career';
import { isArenaUnlocked } from '../meta/progress';
import type { Profile } from '../meta/types';
import { amount, meter, sectionTitle } from './components';
import { h } from './dom';
import { icon } from './icons';

export function tourLink(p: Profile, open: () => void) {
  const { laps, stamps } = p.tour;
  return h('button', { class: 'tour-link', onclick: open }, icon('globe'),
    h('span', { class: 'path-copy' }, h('b', {}, t('tour.title'), ' · ', t('tour.lap',{ n:laps+1 })),
      h('small', {}, t('tour.tier', { name: DIFFICULTIES[tourTier(p)].name }), ' · ', t('tour.count',{ n:Object.keys(stamps).length }))),
    icon('forward','chev'));
}

export function tourPanel(p: Profile, thumb: (arena: string) => HTMLElement, select: (arena: string) => void) {
  const { laps, stamps } = p.tour;
  const core = p.loadout.core;
  return [h('div', { class: 'tour-panel' },
    h('div', { class: 'tour-heading' },
      h('b', {}, t('tour.lap',{ n:laps+1 }), ' · ', t('tour.tier', { name: DIFFICULTIES[tourTier(p)].name })),
      h('small', {}, t('tour.count', { n:Object.keys(stamps).length }))),
    h('p', { class: 'sheet-intro' }, t('tour.intro')),
    h('div', { class: 'tour-stops' }, ARENAS.map(a => {
      const owned = stamps[a.id];
      const locked = !isArenaUnlocked(p, a.id);
      return h('button', { class:'tour-stop', 'data-stop': a.id, disabled: !!owned || locked,
        style:'--ink:' + a.theme.accent, onclick: () => select(a.id) }, thumb(a.id),
        h('span', { class:'tour-pin' }, icon(owned ? 'check' : locked ? 'lock' : 'pin')),
        h('b', {}, a.name), h('small', {}, owned ? CORE_MAP[owned].name : locked ? a.unlockReq?.text : t('tour.go')));
    })),
    h('div', { class:'tour-heading' }, h('b', {}, t('tour.loadout', { name:CORE_MAP[core].name, n:tourBonus(p,core) }))),
    h('p', { class:'sheet-intro' }, t('tour.bonus')), sectionTitle(t('tour.trails')),
    h('div', { class:'path-rewards' }, TOUR_TRAILS.map(([at,id]) => {
      const tr = TRAILS.find(x => x.id === id)!;
      return h('div', {}, h('i', { style: 'background:linear-gradient(100deg,' + tr.colors.join(',') + ')' }),
        h('b', {}, tr.name), h('small', {}, icon(laps >= at ? 'check' : 'globe'), t('tour.lap', { n:at })));
    })))];
}

export function legendCard(p: Profile, open: () => void) {
  const track = legend(p)!;
  return h('button', { class:'rank-card legend-link', onclick:open },
    h('span', { class:'rank-badge' }, icon('trophy')),
    h('span', { class:'path-copy' }, h('b', {}, t('legend.title', { n:track.level })),
      meter(track.into/LEGEND_XP, 'gold thin'),
      h('small', {}, track.ready ? t('legend.ready', { n:track.ready }) : t('legend.next',{ n:LEGEND_XP-track.into }))),
    icon('forward','chev'));
}

export function legendPanel(p: Profile, batch: boolean, switchBatch: () => void, take: (prize: Prize, count: number) => void) {
  const track = legend(p)!;
  const count = batch && track.ready >= 10 ? 10 : 1;
  return [h('div', { class:'legend-panel' },
    h('div', { class:'tour-heading' }, h('b', {}, t('legend.title',{ n:track.level })), h('small', {}, t('legend.progress',{ n:track.into + '/' + LEGEND_XP }))),
    meter(track.into/LEGEND_XP, 'gold'), h('p', { class:'sheet-intro' }, t('legend.intro')),
    sectionTitle(t(track.ready ? 'legend.claim' : 'legend.locked')),
    h('div', { class:'prizes' }, (Object.keys(LEGEND_PRIZES) as Prize[]).map(id =>
      h('button', { 'data-prize':id, disabled:!track.ready, onclick:()=>take(id,count) },
        amount(id,LEGEND_PRIZES[id]*count), h('small',{},t(`common.${id}`))))),
    h('div', { class:'tour-heading', role:'status' }, h('b',{}, t('legend.ready',{ n:track.ready })),
      track.ready >= 10 ? h('button', { class:'batch', role:'switch', 'aria-checked':String(batch), onclick:switchBatch },
        icon(batch ? 'check':'reroll'), t('legend.batch')) : null))];
}
