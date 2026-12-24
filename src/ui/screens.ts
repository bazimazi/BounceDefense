import { legend, redeemLegend, tourBonus, tourTier } from '../meta/career';
import { legendCard, legendPanel, tourLink, tourPanel } from './career';
import { pathLink, pathPanel } from './paths';
import { equipTechnique, pathCount } from '../meta/paths';
import { TRIAL_IDS, RIGS, type TrialId, type TrialResult } from '../sim/trial';
import { TRIAL_MEDALS, TRIAL_TRAILS, type TrialReport } from '../meta/trial';
import { formatMult, formatNum, formatScore, formatTime } from '../core/math';
import { dailySeed } from '../core/rng';
import { ARENAS, ARENA_MAP, DIFFICULTIES, EVENT_MAP, PACTS, PACT_MAP } from '../data/arenas';
import { CORES, CORE_MAP, PART_MAP, TRAILS } from '../data/balls';
import { ALL_BOSSES, BOSSES, BOSS_MAP, CODEX_ENEMIES, ENEMY_MAP } from '../data/enemies';
import {
  ACHIEVEMENTS, ALL_WORKSHOP, BLUEPRINTS, CHALLENGES, OVERDRIVE, OVERDRIVE_MAX, OVERDRIVE_PER_TIER, REFITS, REFIT_MASTERY_STEP, RESEARCH, WORKSHOP,
  WORKSHOP_MAP, masteryLevel, masteryRewards, rankLevel, rankRewards, type WorkshopDef,
} from '../data/meta';
import { ASCENSIONS, ASCENSION_REWARD, ASCENSION_TIER, ascensionCap, ascensionDifficulty } from '../data/ascension';
import { AWAKEN_MASTERY, AWAKEN_MAX, awakenRankText } from '../data/awakening';
import { CONTRACT_MAP } from '../data/contracts';
import { AFFLICTION_MAP, DESCENT, STARS, aetherFor, afflictionCount, descentAfflictions, descentBossHp, descentDamage, descentHp, fortuneMult } from '../data/descent';
import { RELICS, RELIC_COLOR, RELIC_MAP } from '../data/relics';
import { RIFTS, SIGIL_MAP, sigilTotals } from '../data/rifts';
import { FURY } from '../sim/director';
import { EVOLUTIONS, EVOLUTION_MAP, REACTIONS, SYNERGIES, SYNERGY_MAP } from '../data/synergies';
import { UPGRADES, UPGRADE_MAP } from '../data/upgrades';
import { TALENTS, talentSpent } from '../data/talents';
import type { PartSlot, Rarity, Tag } from '../data/types';
import {
  awaken, awakenCost, dailyOptions, buyPart, buyWorkshop, canAwaken, canResearch, canUnlockCore, contractBoard, contractSlotRewards, contractText, coreRequirementMet, dailyRecord, describeUnlock, doResearch,
  buyStar, canBuyStar, descentOpen, descentUnlocked, overdriveDeep, starCost, starWallet, starsUnlocked, aetherMult, profileSigils, riftOpen, riftsUnlocked,
  gauntletUnlocked, isArenaUnlocked, isRelicUnlocked, maxDifficulty, nextGoals, overdriveOpen, partsForSlot, researchLock, rewardMultiplier, unlockCore, workshopCap, workshopCost, workshopLock,
  type Goal, type RunReport,
} from '../meta/progress';
import { defaultProfile } from '../meta/profile';
import { talentPointsUsable } from '../meta/talents';
import { ARCADE_MILESTONES, arcadeUnlocked, milestoneProgress, milestoneText, nextStage, stageAfter, stageOpen, totalStars, type ArcadeReport } from '../meta/arcade';
import { CHAPTERS, CHAPTER_MAP, MAX_STARS, STAGES, STAGE_MAP } from '../data/trickshot';
import { SiegeRun, TrickshotRun, type ArcadeKind, type ArcadeResult } from '../sim/arcade';
import { highlightPlayer } from './highlight';
import type { Highlight } from '../sim/highlight';
import { PAYLOADS, PAYLOAD_COLOR, PAYLOAD_GOALS, payloadChoice, payloadReward, type Payload } from '../data/payloads';
import { dailyKey } from '../core/rng';
import { RelayRun, RELAY_MEDALS } from '../sim/relay';
import { ReboundRun } from '../sim/rebound';
import type { DiscoveryCat, RunSetup, RunSummary } from '../meta/types';

type SetupMode = RunSetup['mode'];
import { createArenaSurface } from '../render/arena';
import { MAX_DISTINCT_UPGRADES, feedsEvolutions, previewSynergies, type Offer } from '../sim/offers';
import { STAT_FORMATS, statLabel, type StatKey } from '../sim/stats';
import { FIELD_TOP } from '../sim/types';
import type { RunMode, World } from '../sim/world';
import type { Game } from '../game';
import { LANGUAGES, localizeDigits, t, type UiKey } from '../i18n';
import { amount, badge, iconButton, meter, orb, pips, richText, sectionTitle, segmented, statTile, wallet } from './components';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { Navigation } from './navigation';
import { cancelWithin, enter, feedback, retire, revealItems, revealView, tabFeedback, type MotionDirection } from './motion';
import { newTalentState, talentPanel } from './talents';
import { damageReport, LiveDamageMeter } from './damage-meter';
import { CHARTS, expeditionTier, MAX_SEALS } from '../meta/expeditions';
import { expeditionLink, expeditionPanel, expeditionRelicHint } from './expeditions';

const rarityLabel = (r: Rarity) => t(`rarity.${r}` as UiKey);
const tierLabel = (tier: 'known' | 'hidden' | 'legendary') => t(`tier.${tier}` as UiKey);
const tagLabel = (tag: Tag) => t(`tag.${tag}` as UiKey);
const discoveryLabel = (cat: DiscoveryCat) => t(`discovery.${cat}` as UiKey);
const elementName = (el: string) => t(`elementName.${el}` as UiKey);

/** "Striker Explosive": the distinguishing word of the core and impact, derived live so it follows the language. */
function presetLabel(preset: { core: string; impact: string }): string {
  const short = (name: string) => {
    const words = name.split(' ');
    return words[t('loadout.presetWord') === 'last' ? words.length - 1 : 0];
  };
  return t('loadout.presetName', { core: short(CORE_MAP[preset.core]?.name ?? preset.core), impact: short(PART_MAP[preset.impact]?.name ?? '') }).trim();
}

export type HubTab = 'armory' | 'forge' | 'battle' | 'codex' | 'goals';
const HUB_TABS: HubTab[] = ['armory', 'forge', 'battle', 'codex', 'goals'];
type ForgeSegment = 'workshop' | 'research' | 'talents' | 'stars';
type WorkshopTab = 'classic' | 'blueprints' | 'refits' | 'overdrive';
type ResearchTab = 'core' | 'advanced' | 'apex';
const RESEARCH_TABS: ResearchTab[] = ['core', 'advanced', 'apex'];
const researchBranch = (r: { branch?: 'advanced' | 'apex' }): ResearchTab => r.branch ?? 'core';
const WORKSHOP_TABS: [WorkshopTab, WorkshopDef[]][] = [['classic', WORKSHOP], ['blueprints', BLUEPRINTS], ['refits', REFITS], ['overdrive', OVERDRIVE]];
type GoalSegment = 'next' | 'challenges' | 'badges' | 'mastery';
const DRAFT_ARM_MS = 420;

/** Arena floors are baked once and cropped into the Battle carousel: each card shows the real place. */
const arenaThumbs = new Map<string, HTMLCanvasElement>();
function arenaThumb(id: string): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'arena-thumb', width: 270, height: 150, 'aria-hidden': 'true' });
  try {
    let cached = arenaThumbs.get(id);
    if (!cached) {
      // Keep only a detached crop. A live canvas would retain its entire sheet and handlers.
      cached = h('canvas', { width: 270, height: 150 });
      const floor = createArenaSurface(ARENA_MAP[id], .5);
      cached.getContext('2d')?.drawImage(floor, 0, 75, 270, 150, 0, 0, 270, 150);
      floor.width = 0;
      arenaThumbs.set(id, cached);
    }
    canvas.getContext('2d')?.drawImage(cached, 0, 0);
  } catch { /* A missing 2D context only loses the preview image. */ }
  return canvas;
}

interface CodexEntry { id: string; known: boolean; name: string; glyph: Node | string; color?: string; lines: (string | Node)[]; hint: string }

/** Tab-like controls whose selection moves a pill, and the containers whose scroll survives a re-render. */
const SEGMENTS = '.segmented, .talent-tabs, .codex-tabs, .workshop-tabs, .research-tabs';
const SELECTED = '[aria-selected="true"], [aria-checked="true"], .on';
const SCROLLERS = '.scroll, .chip-scroller';
const segmentKind = (tabs: Element) => ['segmented', 'talent-tabs', 'codex-tabs', 'workshop-tabs', 'research-tabs'].find(c => tabs.classList.contains(c)) ?? '';
interface ViewSnapshot {
  scrolls: [number, number][];
  segments: Record<string, { index: number; rect?: DOMRect }>;
  tabbar?: DOMRect;
  body: string | null;
  wallet: string | null;
}

/** Seconds for a cooldown label: whole numbers stay whole, otherwise one decimal. */
function fmtSeconds(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export class UI {
  readonly navigation = new Navigation();
  private root: HTMLElement;
  private hudEl: HTMLElement | null = null;
  private surgeBtn: HTMLButtonElement | null = null;
  private recallBtn: HTMLButtonElement | null = null;
  private updateRelayHud?: () => void;
  private compactTelemetry: HTMLElement | null = null;
  private meterBtn: HTMLButtonElement | null = null;
  private readonly liveMeter = new LiveDamageMeter();
  private hintEl: HTMLElement | null = null;
  private handEl: HTMLElement | null = null;
  private overlay: HTMLElement | null = null;
  private screenEl: HTMLElement | null = null;
  private setup = { arena: 'proving', difficulty: 0, pacts: new Set<string>(), ascension: 0, mode: 'standard' as SetupMode };
  private forgeSegment: ForgeSegment = 'workshop';
  private workshopTab: WorkshopTab = 'classic';
  private researchTab: ResearchTab = 'core';
  private goalSegment: GoalSegment = 'next';
  private codexTab = 'balls';
  private armoryIndex = -1;
  private talentState = newTalentState();
  private banishMode = false;
  private interactionKey: string | null = null;
  private rerollLockedUntil = 0;
  /** The Arcade sheet's chosen mode and Trickshot stage. */
  private arcadeMode: ArcadeKind = 'trickshot';
  private arcadeStage: string | null = null;

  constructor(root: HTMLElement, private game: Game) {
    this.root = root;
    // Restore the last Run setup; battlePage() still clamps it to what this profile has open.
    const saved = game.profile.setup;
    this.setup = { arena: saved.arena, difficulty: Math.max(0, Math.floor(saved.difficulty) || 0), pacts: new Set(saved.pacts),
      ascension: Math.max(0, Math.floor(saved.ascension) || 0), mode: saved.mode === 'gauntlet' || saved.mode === 'descent' || saved.mode === 'rift' ? saved.mode : 'standard' };
    root.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest<HTMLElement>('button, [role="button"]');
      if (!control || control.matches(':disabled')) return;
      this.interactionKey = event.target.closest<HTMLElement>('[data-motion-key]')?.dataset.motionKey ?? null;
      queueMicrotask(() => {
        if (root.contains(control) && !control.getAnimations().some(animation => animation.id === 'ui:feedback')) feedback(control);
      });
    }, true);
  }

  layout(rect: { x: number; y: number; w: number; h: number }): void {
    Object.assign(this.root.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    this.root.style.setProperty('--s', String(rect.w / 540));
    // Home fades the live arena into the page: where its field begins, and how far the canvas
    // sits inside the centered menu column (desktop and landscape letterbox it at the sides).
    this.root.style.setProperty('--field-top', `${Math.round(rect.y + FIELD_TOP * rect.w / 540)}px`);
    this.root.style.setProperty('--stage-inset', `${Math.max(0, Math.round(rect.x - Math.max(0, (innerWidth - (innerHeight <= 500 ? 820 : 560)) / 2)))}px`);
    this.root.toggleAttribute('data-compact-hud', rect.w < 300 && innerWidth > innerHeight);
    this.root.toggleAttribute('data-small-controls', rect.w < 360);
  }

  private get p() {
    return this.game.profile;
  }

  get arenaHudVisible(): boolean {
    return !this.screenEl && !this.overlay;
  }

  private watching = false;

  get demoVisible(): boolean {
    return this.watching && this.screenEl?.dataset.tab === 'battle' && !this.overlay;
  }

  private click(): void {
    this.game.audio.play('click');
  }

  private get motionDirection(): MotionDirection {
    return this.navigation.direction === 'back' ? -1 : 1;
  }

  // ------------------------------------------------------------------ view plumbing
  /**
   * Everything a re-render must carry over, read while the old view is still attached and before
   * its animations are cancelled: a detached element measures as 0,0, and a cancelled indicator
   * jumps to its end. Indicators are measured where they are drawn, so a rapid second tap retargets
   * the pill from mid-flight instead of restarting it.
   */
  private snapshot(el: HTMLElement | null): ViewSnapshot {
    const selected = (tabs: Element) => [...tabs.children].findIndex(c => c.matches(SELECTED));
    const at = (tabs: Element | null | undefined) => {
      if (!tabs) return undefined;
      const indicator = tabs.querySelector<HTMLElement>(':scope > .ui-tab-indicator');
      return (indicator && indicator.offsetWidth ? indicator : tabs.children[selected(tabs)])?.getBoundingClientRect();
    };
    return {
      scrolls: el ? [...el.querySelectorAll<HTMLElement>(SCROLLERS)].map(s => [s.scrollTop, s.scrollLeft]) : [],
      segments: Object.fromEntries(el ? [...el.querySelectorAll<HTMLElement>(SEGMENTS)].map(tabs => [segmentKind(tabs), { index: selected(tabs), rect: at(tabs) }]) : []),
      tabbar: at(el?.querySelector('.tabbar')),
      body: el?.querySelector<HTMLElement>('[data-segment-body]')?.dataset.segmentBody ?? null,
      wallet: el?.querySelector('.wallet')?.textContent ?? null,
    };
  }

  private restoreScroll(el: HTMLElement, snap: ViewSnapshot, keepBody: boolean): void {
    el.querySelectorAll<HTMLElement>(SCROLLERS).forEach((s, i) => {
      const [top, left] = snap.scrolls[i] ?? [0, 0];
      // A new segment starts at its top; rails and the rest of the page keep their place.
      if (top && (keepBody || !s.hasAttribute('data-segment-body'))) s.scrollTop = top;
      if (left) s.scrollLeft = left;
    });
    // A chosen chip at the edge of a sideways rail is brought fully into view.
    for (const rail of el.querySelectorAll<HTMLElement>('.chip-scroller')) {
      const chip = rail.querySelector<HTMLElement>(SELECTED);
      if (!chip) continue;
      const r = rail.getBoundingClientRect(), c = chip.getBoundingClientRect();
      if (c.left < r.left) rail.scrollLeft -= r.left - c.left + 16;
      else if (c.right > r.right) rail.scrollLeft += c.right - r.right + 16;
    }
  }

  /** A local change re-renders in place: keep the scroll position and acknowledge the touched control. */
  private settle(snap: ViewSnapshot, el: HTMLElement, interactionKey: string | null): void {
    const body = el.querySelector<HTMLElement>('[data-segment-body]');
    const segmentChanged = !!body && snap.body !== null && body.dataset.segmentBody !== snap.body;
    this.restoreScroll(el, snap, !segmentChanged);
    for (const tabs of el.querySelectorAll<HTMLElement>(SEGMENTS)) {
      const before = snap.segments[segmentKind(tabs)];
      tabFeedback(tabs, before?.rect);
      const index = [...tabs.children].findIndex(c => c.matches(SELECTED));
      if (!before || before.index < 0 || index < 0 || index === before.index) continue;
      // Each control slides the content it switches: a page segment its body, the talent tabs their tree.
      const target = tabs.dataset.body ? el.querySelector<HTMLElement>(tabs.dataset.body) : segmentChanged ? body : null;
      if (target) enter(target, 'content', index > before.index ? 1 : -1);
    }
    // The sliding pill is a segment's acknowledgement; a second pulse ring would compete with it.
    const target = interactionKey ? el.querySelector<HTMLElement>(`[data-motion-key="${CSS.escape(interactionKey)}"]`) : null;
    if (target && !target.closest(SEGMENTS)) requestAnimationFrame(() => { if (target.isConnected) feedback(target); });
    if (snap.wallet !== null && snap.wallet !== el.querySelector('.wallet')?.textContent) feedback(el.querySelector('.wallet'));
  }

  private show(el: HTMLElement): void {
    this.closeOverlay();
    if (this.screenEl === el) return;
    const old = this.screenEl;
    const same = !!old && old.dataset.view === this.navigation.key;
    const interactionKey = this.interactionKey; this.interactionKey = null;
    const snap = this.snapshot(same ? old : null);
    if (!same) retire(old, 'page', this.motionDirection);
    cancelWithin(old);
    old?.remove();
    this.screenEl = el;
    el.dataset.view = this.navigation.key;
    this.root.append(el);
    if (same) this.settle(snap, el, interactionKey);
    else {
      enter(el, 'page', this.motionDirection);
      revealView(el);
    }
  }

  /**
   * The hub chrome (wallet, tab bar) stays put; only the page body changes. The outgoing page is
   * removed at once rather than cross-faded: two half-transparent pages over each other read as a
   * glitch. The incoming page slides in from the side of the tab that was tapped.
   */
  private renderHub(tab: HubTab, page: HTMLElement): void {
    const old = this.screenEl;
    const oldTab = old?.classList.contains('hub') && old.isConnected ? old.dataset.tab as HubTab : null;
    const shell = this.hubShell(tab, page);
    if (!oldTab || !old) { this.show(shell); return; }
    this.closeOverlay();
    const interactionKey = this.interactionKey; this.interactionKey = null;
    const same = oldTab === tab;
    const snap = this.snapshot(old);
    const direction: MotionDirection = HUB_TABS.indexOf(tab) > HUB_TABS.indexOf(oldTab) ? 1 : -1;
    cancelWithin(old);
    old.remove();
    this.screenEl = shell;
    shell.dataset.view = this.navigation.key;
    this.root.append(shell);
    const tabbar = shell.querySelector<HTMLElement>('.tabbar');
    if (tabbar) tabFeedback(tabbar, snap.tabbar);
    if (same) this.settle(snap, shell, interactionKey);
    else {
      enter(shell.querySelector<HTMLElement>('.hub-page')!, 'content', direction);
      for (const tabs of shell.querySelectorAll<HTMLElement>(SEGMENTS)) tabFeedback(tabs);
    }
  }

  private hubShell(tab: HubTab, page: HTMLElement): HTMLElement {
    const p = this.p;
    const first = !p.tutorialDone;
    // Battle carries the big logo, so its header is only the wallet and Settings.
    const title = tab === 'battle' ? null : t(`tab.${tab}` as UiKey);
    const badges = this.badges();
    return h('div', { class: `screen hub hub-${tab}`, 'data-tab': tab },
      h('header', { class: 'hub-top' },
        title ? h('h2', { class: 'hub-title' }, title) : null,
        first ? null : wallet(p),
        iconButton('gear', t('common.settings'), () => { this.click(); this.settings(); }, 'settings-btn')),
      h('main', { class: 'hub-page' }, page),
      first ? null : h('nav', { class: 'tabbar', role: 'tablist', 'aria-label': t('tab.label') }, HUB_TABS.map(id =>
        h('button', {
          role: 'tab', class: `tab tab-${id}`, 'aria-selected': String(id === tab), 'data-tab': id,
          onclick: () => { if (id !== tab) { this.click(); this.openTab(id); } },
        },
        h('span', { class: 'tab-icon' }, icon(id as IconName), badge(badges[id])),
        h('span', { class: 'tab-label' }, t(`tab.${id}` as UiKey))))),
    );
  }

  /** Red dots mean "something here can be done now", never just "something is new". */
  private badges(): Record<HubTab, number | boolean> {
    const p = this.p;
    const coreReady = CORES.some(c => canUnlockCore(p, c.id) || canAwaken(p, c.id));
    const partReady = (['shell', 'impact', 'momentum'] as PartSlot[]).some(s => partsForSlot(p, s).some(x => !x.unlocked && x.def.unlock?.coins && p.coins >= x.def.unlock.coins));
    const talentPoints = talentPointsUsable(p);
    return {
      armory: coreReady || partReady,
      forge: this.workshopReady() || RESEARCH.some(r => canResearch(p, r.id)) || talentPoints > 0,
      battle: false,
      codex: false,
      goals: !!legend(p)?.ready,
    };
  }

  private workshopReady(list: WorkshopDef[] = ALL_WORKSHOP): boolean {
    return list.some(wd => { const c = workshopCost(this.p, wd.id); return c !== null && this.p.coins >= c; });
  }

  private openTab(tab: HubTab): void {
    if (tab === 'battle') {
      if (this.navigation.key !== 'home') this.navigation.back();
      else this.home();
      return;
    }
    const restore = () => this.renderTab(tab);
    if ((HUB_TABS as string[]).includes(this.navigation.key) && this.navigation.key !== 'home') this.navigation.replace(tab, restore);
    else this.navigation.view(tab, restore);
    this.renderTab(tab);
  }

  private renderTab(tab: HubTab): void {
    if (tab === 'battle') { this.home(); return; }
    const page = tab === 'armory' ? this.armoryPage() : tab === 'forge' ? this.forgePage() : tab === 'codex' ? this.codexPage() : this.goalsPage();
    this.renderHub(tab, page);
  }

  private rerender(): void {
    const key = this.navigation.key;
    if (key === 'home') this.home();
    else if ((HUB_TABS as string[]).includes(key)) this.renderTab(key as HubTab);
  }

  clearScreen(): void {
    retire(this.screenEl, 'page', this.motionDirection);
    cancelWithin(this.screenEl);
    this.screenEl?.remove();
    this.screenEl = null;
  }

  toast(text: string, glyph: IconName = 'check'): void {
    const el = h('div', { class: 'toast', role: 'status' }, icon(glyph), h('span', {}, text));
    this.root.append(el);
    enter(el, 'notice', 0);
    setTimeout(() => { retire(el, 'notice', 0); cancelWithin(el); el.remove(); }, 1900);
  }

  back(): boolean {
    return this.navigation.back();
  }

  private topbar(title: string, showWallet = true): HTMLElement {
    return h('div', { class: 'topbar menu-topbar' },
      iconButton('back', t('common.back'), () => { this.click(); this.back(); }, 'back-btn'),
      h('h2', {}, title),
      showWallet ? wallet(this.p) : null,
    );
  }

  private goalCard(g: Goal, onclick?: () => void): HTMLElement {
    return h(onclick ? 'button' : 'div', { class: 'goal-card', onclick },
      h('span', { class: 'goal-icon' }, icon('flag')),
      h('span', { class: 'goal-copy' },
        h('span', { class: 'goal-text' }, g.text),
        g.max > 1 ? meter(g.cur / g.max, 'gold thin') : null,
        h('span', { class: 'goal-reward' }, icon('star'), g.reward)),
      g.max > 1 ? h('span', { class: 'goal-count' }, `${Math.floor(Math.min(g.cur, g.max))}/${g.max}`) : null);
  }

  // ------------------------------------------------------------------ sheets & dialogs
  /** Bottom sheets keep the page underneath in view and close with Back, the scrim or ×. */
  private openSheet(key: string, title: string, build: () => (Node | null)[], cls = '', footer?: () => (Node | null)[]): void {
    const render = () => {
      const close = () => { this.click(); this.navigation.dismiss(); };
      const el = h('div', { class: `levelup sheet-layer ${cls}`.trim(), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'sheet-scrim', onclick: close }),
        h('div', { class: 'sheet' },
          h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }),
          h('div', { class: 'sheet-head' }, h('h3', {}, title), iconButton('close', t('common.close'), close, 'sheet-close')),
          h('div', { class: 'sheet-body scroll' }, build()),
          footer ? h('div', { class: 'sheet-foot' }, footer()) : null));
      this.showOverlay(el, `sheet:${key}`);
    };
    this.navigation.view(`sheet:${key}`, render);
    render();
  }

  private confirmAction(title: string, message: string, label: string, proceed: () => void, cancel: () => void, cancelLabel = t('pause.keepPlaying'), relevant = () => true): void {
    const world = this.game.world;
    if (world && !this.game.paused) this.game.pause();
    this.navigation.view(`confirm:${title}`, () => this.confirmAction(title, message, label, proceed, cancel, cancelLabel, relevant), {
      cancel, valid: () => (!world || this.game.world === world) && relevant(),
    });
    const back = h('button', { onclick: () => this.navigation.dismiss() }, cancelLabel);
    const confirm = h('button', { class: 'danger', onclick: () => { this.closeOverlay(); proceed(); } }, label);
    const overlay = h('div', { class: 'levelup confirm-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal' },
        h('div', { class: 'modal-icon' }, icon('info')),
        h('div', { class: 'lvtitle' }, title), h('p', {}, message),
        h('div', { class: 'row modal-actions' }, back, confirm)));
    overlay.addEventListener('keydown', e => {
      if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === back ? confirm : back).focus(); }
    });
    this.showOverlay(overlay, `confirm:${title}`); back.focus({ preventScroll: true });
  }

  private showOverlay(el: HTMLElement, key: string): void {
    const same = this.overlay?.dataset.view === key;
    if (!same) retire(this.overlay, 'panel', 0);
    cancelWithin(this.overlay);
    this.overlay?.remove();
    this.overlay = el; el.dataset.view = key;
    if (key === 'upgrade' || key === 'relic') {
      el.querySelectorAll<HTMLButtonElement>('.offer').forEach((btn, i) => {
        btn.setAttribute('aria-keyshortcuts', String(i + 1));
        btn.querySelector('.oicon')?.append(h('kbd', { 'aria-hidden': 'true' }, i + 1));
      });
    }
    this.root.append(el);
    if (same) return;
    const panel = el.querySelector<HTMLElement>('.sheet, .modal') ?? el;
    enter(panel, panel === el ? 'panel' : 'sheet', 0);
    revealView(el);
  }

  private closeOverlay(): void {
    retire(this.overlay, 'panel', 0);
    cancelWithin(this.overlay);
    this.overlay?.remove();
    this.overlay = null;
  }

  // ------------------------------------------------------------------ battle (home)
  home(): void {
    this.navigation.reset(() => this.home());
    this.game.toMenu();
    this.renderHub('battle', this.battlePage());
  }

  /** Kept for callers of the former Run Setup page: the Battle tab now holds every launch choice. */
  runSetup(): void {
    this.home();
  }

  /**
   * Home is a lobby: the live arena and the logo above, then one decision and one action. Run
   * options live behind the run card in a sheet, so the page never stacks more than two controls
   * above the tab bar.
   */
  private battlePage(): HTMLElement {
    const p = this.p;
    const s = this.setup;
    const first = !p.tutorialDone;
    const choice = this.setupChoices();
    if (!ARENA_MAP[s.arena]) s.arena = 'proving';
    s.difficulty = Math.min(s.difficulty, maxDifficulty(p));
    if (s.mode === 'gauntlet' && !gauntletUnlocked(p)) s.mode = 'standard';
    if (s.mode === 'descent' && !descentUnlocked(p)) s.mode = 'standard';
    if (s.mode === 'rift' && !riftsUnlocked(p)) s.mode = 'standard';
    if (!choice.pacts) s.pacts.clear();
    for (const id of [...s.pacts]) if (!this.pactAvailable(id)) s.pacts.delete(id);
    if (!choice.arena) s.arena = ARENAS.find(a => isArenaUnlocked(p, a.id))?.id ?? 'proving';
    this.game.previewArena(first ? 'proving' : s.arena);
    // English splits the logo over two lines; a one-word brand (Persian "توپاد") leaves the second empty.
    const title2 = t('home.title2');
    const goal = first ? undefined : nextGoals(p, 1)[0];
    const core = CORE_MAP[p.loadout.core] ?? CORES[0];
    const watch = h('button', { class: 'watch-demo', 'aria-pressed': String(this.watching), onclick: () => {
      this.click();
      this.watching = !this.watching;
      stage.classList.toggle('watching', this.watching);
      watch.setAttribute('aria-pressed', String(this.watching));
      watch.replaceChildren(icon(this.watching ? 'close' : 'eye'), t(this.watching ? 'home.closeDemo' : 'home.demo'));
    } }, icon(this.watching ? 'close' : 'eye'), t(this.watching ? 'home.closeDemo' : 'home.demo'));
    const stage = h('div', { class: 'battle-stage' + (this.watching ? ' watching' : '') },
      h('div', { class: 'battle-poster', 'aria-hidden': 'true' }),
      h('h1', { class: 'title logo' }, t('home.title1'), title2 ? h('span', {}, title2) : null),
      first ? h('p', { class: 'tagline' }, t('home.subtitle')) : null,
      h('div', { class: 'battle-tools' },
        first ? null : h('button', { class: 'active-core', onclick: () => { this.click(); this.loadout(); } },
          orb(core.color, 'tiny'), h('b', {}, core.name), icon('forward', 'chev')),
        watch),
      goal ? this.goalChip(goal) : null);
    // First visit: the logo and one button. The run itself teaches aiming with a guide hand.
    if (first) return h('div', { class: 'battle first-run' }, stage, h('div', { class: 'battle-panel' }, this.playButton({ arena: 'proving', difficulty: 0, pacts: [] })));

    // Every choice appears only once it is a real choice: a second arena, a second difficulty
    // (after the first clear, which also opens the Daily Seed) or researched pacts.
    const configurable = choice.arena || choice.difficulty || choice.pacts;
    const daily = dailyRecord(p);
    return h('div', { class: `battle ${configurable || arcadeUnlocked(p) ? '' : 'lean'}` }, stage,
      h('div', { class: 'battle-panel reveal' },
        configurable ? this.runCard(choice.arena) : null,
        h('div', { class: 'play-row' },
          arcadeUnlocked(p) ? h('button', {
            class: 'arcade-btn', 'aria-label': t('arcade.title'), title: t('arcade.title'), onclick: () => { this.click(); this.arcadeSheet(); },
          }, icon('arcade'), h('span', {}, t('home.arcade')), h('small', { class: 'arcade-stars' }, `${formatNum(totalStars(p))}★`)) : null,
          choice.difficulty ? h('button', {
            class: 'daily-btn', 'aria-label': this.dailyLabel(), title: this.dailyLabel(), onclick: () => { this.click(); this.dailyRun(); },
          },
            icon('daily'), h('span', {}, t('home.dailyShort')), daily.runs ? h('small', { class: 'daily-best' }, formatNum(daily.best)) : null, badge(!daily.claimed)) : null,
          this.playButton(this.runOptions(), this.canLaunch()))));
  }

  /** Saves the Run setup (the chosen Ascension, not the clamped one) so the next visit opens on it. */
  private rememberSetup(): void {
    const s = this.setup;
    this.p.setup = { arena: s.arena, difficulty: s.difficulty, pacts: [...s.pacts], ascension: s.ascension, mode: s.mode, depth: this.depthChoice(), rift: this.riftChoice() };
    this.game.save();
  }

  /** The current setup as run options; Ascension only rides along on Abyss and above. */
  private runOptions(): { arena: string; difficulty: number; pacts: string[]; ascension: number; mode: RunMode; depth?: number; rift?: number } {
    const s = this.setup;
    if (s.mode === 'descent') return { arena: s.arena, difficulty: DESCENT.tier, pacts: [...s.pacts], ascension: 0, mode: s.mode, depth: this.depthChoice() };
    // A Rift brings its own pacts.
    if (s.mode === 'rift') return { arena: s.arena, difficulty: DESCENT.tier, pacts: [], ascension: 0, mode: s.mode, rift: this.riftChoice() };
    const gauntlet = s.mode === 'gauntlet';
    return { arena: s.arena, difficulty: s.difficulty, pacts: [...s.pacts], ascension: s.difficulty >= ASCENSION_TIER && !gauntlet ? this.ascensionFor(s.difficulty) : 0, mode: s.mode };
  }

  /** The chosen Rift (any of them can be browsed; only open ones can be played). */
  private riftChoice(): number {
    return Math.max(1, Math.min(RIFTS.length, Math.floor(this.p.setup.rift) || 1));
  }

  /** Play is live when the arena is open and, in the Rifts, the chosen Rift is open. */
  private canLaunch(): boolean {
    const s = this.setup;
    return isArenaUnlocked(this.p, s.arena) && (s.mode !== 'rift' || this.riftChoice() <= riftOpen(this.p));
  }

  /** The chosen Descent depth, kept within the depths this profile has opened. */
  private depthChoice(): number {
    return Math.max(1, Math.min(descentOpen(this.p), Math.floor(this.p.setup.depth) || 1));
  }

  /** The chosen Ascension as far as this difficulty's band and the ladder allow (the choice itself is kept for harder tiers). */
  private ascensionFor(difficulty: number): number {
    return Math.max(0, Math.min(this.setup.ascension, this.p.ascension, ascensionCap(difficulty)));
  }

  private pactAvailable(id: string): boolean {
    const pc = PACTS.find(x => x.id === id);
    return !!pc && (!pc.flag || this.game.flags().includes(pc.flag));
  }

  private setupChoices(): { arena: boolean; difficulty: boolean; pacts: boolean } {
    const p = this.p;
    return {
      arena: ARENAS.filter(a => isArenaUnlocked(p, a.id)).length > 1,
      difficulty: maxDifficulty(p) > 0,
      pacts: this.game.flags().includes('pacts'),
    };
  }

  private playButton(config: { arena: string; difficulty: number; pacts: string[]; ascension?: number; mode?: RunMode; depth?: number }, enabled = true): HTMLButtonElement {
    return h('button', {
      class: 'primary big launch-button play-btn', disabled: !enabled,
      onclick: () => { this.click(); this.rememberSetup(); this.game.startRun(config); },
    }, icon(enabled ? 'play' : 'lock'), h('strong', {}, t('home.play')));
  }

  /** The next goal, one line under the logo; its bottom edge fills as it nears completion. */
  private goalChip(goal: Goal): HTMLElement {
    const progress = goal.max > 1 ? Math.max(0, Math.min(1, goal.cur / goal.max)) : 0;
    return h('button', {
      class: 'goal-chip', style: `--p:${progress.toFixed(3)}`, 'aria-label': `${t('home.nextGoal')}: ${goal.text}`,
      onclick: () => { this.click(); this.goalSegment = 'next'; this.openTab('goals'); },
    }, icon('flag'), h('span', { class: 'goal-chip-text' }, goal.text), icon('forward', 'chev'));
  }

  private moveArena(d: number): void {
    const s = this.setup;
    const index = Math.max(0, ARENAS.findIndex(a => a.id === s.arena));
    s.arena = ARENAS[(index + d + ARENAS.length) % ARENAS.length].id;
    this.click();
    this.game.previewArena(s.arena);
  }

  /** The current setup in one line; it opens the Run setup sheet, and swipes through arenas. */
  private runCard(arenaChoice: boolean): HTMLElement {
    const p = this.p;
    const s = this.setup;
    const arena = ARENA_MAP[s.arena];
    const unlocked = isArenaUnlocked(p, arena.id);
    const difficulty = DIFFICULTIES[s.difficulty];
    const opts = this.runOptions();
    const mult = rewardMultiplier(opts);
    const tier = opts.ascension ? t('home.ascensionTag', { difficulty: difficulty.name, n: opts.ascension }) : difficulty.name;
    const diffName = opts.mode === 'gauntlet' ? t('home.gauntletTag', { difficulty: tier }) : opts.mode === 'descent' ? t('home.depthTag', { n: opts.depth ?? 1 })
      : opts.mode === 'rift' ? t('home.riftTag', { n: opts.rift ?? 1 }) : tier;
    const card = h('button', {
      class: `run-card ${unlocked ? '' : 'locked'}`, style: `--accent:${arena.theme.accent}`, 'data-motion-key': `arena:${arena.id}`,
      onclick: () => { this.click(); this.runSheet(); },
    },
    h('span', { class: 'run-emblem', 'aria-hidden': 'true' }, icon(unlocked ? 'pin' : 'lock')),
    h('span', { class: 'run-copy' },
      h('b', {}, arena.name),
      h('small', {}, unlocked
        ? [h('i', { class: 'dot', style: `background:${difficulty.color}` }), mult !== 1 ? t('home.playReward', { difficulty: diffName, n: mult.toFixed(2) }) : diffName]
        : arena.unlockReq?.text ?? '')),
    s.pacts.size ? h('span', { class: 'run-pacts', title: t('home.pactsOn', { n: s.pacts.size }) }, icon('pact'), h('b', {}, String(s.pacts.size))) : null,
    icon('forward', 'chev'));
    if (arenaChoice) this.swipe(card, d => { this.moveArena(d); this.home(); });
    return card;
  }

  private swipe(el: HTMLElement, move: (d: number) => void): void {
    let start: { x: number; y: number } | null = null;
    let swiped = 0;
    el.addEventListener('pointerdown', e => { start = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointercancel', () => { start = null; });
    el.addEventListener('pointerup', e => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        swiped = performance.now();
        move((dx < 0 ? 1 : -1) * (document.dir === 'rtl' ? -1 : 1));
      }
    });
    // A swipe on a tappable card is not also a tap.
    el.addEventListener('click', e => { if (performance.now() - swiped < 400) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  /** Arena, difficulty and pacts in one sheet, with Play at hand once the run is set. */
  runSheet(): void {
    const title = t('home.setup');
    const build = () => this.runSheetBody();
    const footer = () => {
      const s = this.setup;
      const opts = this.runOptions();
      const mult = rewardMultiplier(opts);
      return [
        mult !== 1 ? h('div', { class: 'run-total' }, icon('star'), t('setup.multiplier', { n: mult.toFixed(2) })) : null,
        this.playButton(opts, this.canLaunch()),
      ];
    };
    this.runSheetRender = () => this.openSheetInPlace('run', title, build, footer);
    this.openSheet('run', title, build, 'run-sheet', footer);
  }

  private runSheetRender: (() => void) | null = null;

  private rallyToggle(tier: number): HTMLElement | null {
    const row = this.p.rally[tier];
    if (!row || row.losses < 2) return null;
    const label = h('strong', {}, t(row.enabled ? 'rally.on' : 'rally.off'));
    const control = h('button', { class:'rally-toggle', role:'switch', 'aria-checked':String(row.enabled),
      onclick: () => {
        row.enabled = !row.enabled;
        this.click();
        control.setAttribute('aria-checked', String(row.enabled));
        label.replaceChildren(t(row.enabled ? 'rally.on' : 'rally.off'));
        this.game.save();
      } }, icon('shield'), h('span', { class:'path-copy' },
        h('b', {}, t('rally.title', { name: DIFFICULTIES[tier].name })), h('small', {}, t('rally.tip'))), label);
    return control;
  }

  private tourSheet(): void {
    this.click();
    this.openSheet('tour', t('tour.title'), () => tourPanel(this.p, arenaThumb, arena => {
      this.click();
      const s = this.setup;
      s.mode = 'standard';
      s.arena = arena;
      s.difficulty = Math.max(tourTier(this.p), Math.min(maxDifficulty(this.p), s.difficulty));
      this.runSheet();
    }), 'tour-sheet');
  }

  private legendSheet(): void {
    this.click();
    let batch = false;
    const title = t('legend.heading');
    const refresh = () => this.openSheetInPlace('legend', title, body);
    const body = () => legendPanel(this.p, batch, () => { batch = !batch; this.click(); refresh(); }, (id, count) => {
      const n = redeemLegend(this.p, id, count);
      if (!n) return;
      this.game.save();
      this.game.audio.play('synergy');
      this.toast(t('legend.taken', { n, currency:t(`common.${id}`) }));
      refresh();
    });
    this.openSheet('legend', title, body, 'legend-sheet');
  }

  expeditionSheet(): void {
    if (expeditionTier(this.p) < 0) return;
    this.click();
    const title = t('exp.title');
    const panel = expeditionPanel(this.p, arenaThumb, () => {
      this.click();
      this.openSheetInPlace('expedition', title, panel.body, panel.footer);
    }, opts => { this.click(); this.game.startRun(opts); });
    this.openSheet('expedition', title, panel.body, 'exp-sheet', panel.footer);
  }

  private runSheetBody(): (Node | null)[] {
    const p = this.p;
    const s = this.setup;
    const choice = this.setupChoices();
    const update = () => this.runSheetRender?.();
    const arena = ARENA_MAP[s.arena];
    const index = ARENAS.indexOf(arena);
    const unlocked = isArenaUnlocked(p, arena.id);
    const cleared = p.cleared[arena.id] ?? -1;
    const boss = BOSSES.find(b => b.id === arena.bossId);
    const card = h('div', { class: `arena-card ${unlocked ? '' : 'locked'}`, style: `--accent:${arena.theme.accent}`, 'data-motion-key': `arena:${arena.id}` },
      arenaThumb(arena.id),
      h('div', { class: 'arena-info' },
        h('div', { class: 'arena-eyebrow' }, t('home.arenaN', { n: index + 1, total: ARENAS.length })),
        h('div', { class: 'arena-name' }, unlocked ? arena.name : t('common.lockedName', { name: arena.name })),
        h('div', { class: 'arena-meta' }, unlocked ? [icon('skull'), boss?.name ?? ''] : [icon('lock'), arena.unlockReq?.text ?? '']),
        cleared >= 0 ? h('span', { class: 'arena-cleared', style: `--c:${DIFFICULTIES[cleared].color}` }, icon('check'), DIFFICULTIES[cleared].name) : null));
    const move = (d: number) => { this.moveArena(d); update(); };
    if (choice.arena) this.swipe(card, move);
    const difficulty = DIFFICULTIES[s.difficulty];
    return [
      expeditionTier(p) >= 0 ? expeditionLink(p, () => this.expeditionSheet()) : null,
      s.mode === 'standard' && unlocked && !p.tour.stamps[arena.id] && s.difficulty >= tourTier(p) && p.stats.wins > 0
        ? h('button', { class: 'tour-boost', onclick: () => this.tourSheet() }, icon('globe'), t('tour.boost', { n:tourBonus(p,p.loadout.core) }), icon('forward')) : null,
      s.mode === 'standard' && !this.runOptions().ascension ? this.rallyToggle(s.difficulty) : null,
      ...(choice.difficulty ? this.modePicker(update) : []),
      sectionTitle(t('setup.arena')),
      choice.arena ? h('div', { class: 'arena-carousel' },
        iconButton('back', t('home.prevArena'), () => move(-1), 'carousel-btn'),
        card,
        iconButton('forward', t('home.nextArena'), () => move(1), 'carousel-btn')) : card,
      ...(s.mode === 'descent' ? this.depthPicker(update) : []),
      ...(s.mode === 'rift' ? this.riftPicker(update) : []),
      ...(choice.difficulty && s.mode !== 'descent' && s.mode !== 'rift' ? [
        sectionTitle(t('setup.difficulty')),
        // Unlocked tiers plus the next one as a visible goal; later tiers stay out of the way.
        h('div', { class: 'difficulty-options', role: 'radiogroup', 'aria-label': t('setup.difficulty') }, DIFFICULTIES.slice(0, maxDifficulty(p) + 2).map((d, i) => {
          const ok = i <= maxDifficulty(p);
          return h('button', {
            role: 'radio', 'aria-checked': String(s.difficulty === i), disabled: !ok, class: s.difficulty === i ? 'on' : '',
            'data-motion-key': `difficulty:${i}`, style: `--c:${d.color}`,
            onclick: () => { if (s.difficulty === i) return; s.difficulty = i; this.click(); update(); },
          }, ok ? null : icon('lock'), h('span', {}, d.name));
        })),
        h('p', { class: 'difficulty-info' }, h('span', { class: 'dot', style: `background:${difficulty.color}` }), difficulty.desc),
        // Apex tiers name the bosses waiting at the end of the run.
        difficulty.apex?.length ? h('p', { class: 'difficulty-info difficulty-apex' }, icon('skull'), difficulty.rules[0]) : null,
        ...(s.difficulty >= ASCENSION_TIER && s.mode !== 'gauntlet' ? this.ascensionPicker(update) : []),
      ] : []),
      p.tutorialDone ? this.payloadRow() : null,
      ...(choice.pacts && s.mode !== 'rift' ? [
        sectionTitle(t('setup.pacts')),
        h('p', { class: 'sheet-intro' }, t('home.pactsIntro')),
        h('div', { class: 'pact-list' }, PACTS.filter(pc => this.pactAvailable(pc.id)).map(pc => h('button', {
          class: `pact-row ${s.pacts.has(pc.id) ? 'on' : ''}`, role: 'switch', 'aria-checked': String(s.pacts.has(pc.id)),
          'data-motion-key': `pact:${pc.id}`,
          onclick: () => { if (s.pacts.has(pc.id)) s.pacts.delete(pc.id); else s.pacts.add(pc.id); this.click(); update(); },
        },
        h('span', { class: 'pact-icon' }, pc.icon),
        h('span', { class: 'pact-copy' }, h('b', {}, pc.name), h('small', {}, pc.desc)),
        h('span', { class: 'pact-reward' }, t('setup.pactReward', { n: Math.round(pc.reward * 100) })),
        h('span', { class: 'check' }, icon('check'))))),
      ] : []),
    ];
  }

  /**
   * Standard or Gauntlet. Until every classic boss has fallen the Gauntlet shows as a goal with its
   * progress, so the mode is discovered before it opens.
   */
  private modePicker(update: () => void): (Node | null)[] {
    const p = this.p;
    const s = this.setup;
    const gauntlet = gauntletUnlocked(p);
    const descent = descentUnlocked(p);
    const beaten = BOSSES.filter(b => (p.bossKills[b.id] ?? 0) > 0).length;
    const gauntletHint = h('p', { class: 'sheet-intro mode-hint' }, icon('lock'), t('setup.gauntletLocked', { n: beaten, max: BOSSES.length }));
    // Before any second mode opens, the next one shows as a goal with its progress.
    if (!gauntlet && !descent) return [gauntletHint];
    const option = (mode: SetupMode, title: string, desc: string) => h('button', {
      role: 'radio', 'aria-checked': String(s.mode === mode), class: `mode-option ${s.mode === mode ? 'on' : ''}`, 'data-motion-key': `mode:${mode}`,
      onclick: () => { if (s.mode === mode) return; s.mode = mode; this.click(); update(); },
    }, h('b', {}, title), h('small', {}, desc));
    return [
      sectionTitle(t('setup.mode')),
      h('div', { class: 'mode-options', role: 'radiogroup', 'aria-label': t('setup.mode') },
        option('standard', t('setup.modeStandard'), t('setup.modeStandardDesc')),
        gauntlet ? option('gauntlet', t('setup.modeGauntlet'), t('setup.modeGauntletDesc')) : null,
        descent ? option('descent', t('setup.modeDescent'), t('setup.modeDescentDesc')) : null,
        riftsUnlocked(p) ? option('rift', t('setup.modeRift'), t('setup.modeRiftDesc')) : null),
      gauntlet ? null : gauntletHint,
      s.mode === 'gauntlet' && p.gauntlet >= 0 ? h('p', { class: 'difficulty-info' }, icon('trophy'), t('setup.gauntletBest', { name: DIFFICULTIES[p.gauntlet].name })) : null,
      descent ? null : h('p', { class: 'sheet-intro mode-hint' }, icon('lock'), t('setup.descentLocked', { name: DIFFICULTIES[DESCENT.tier].name })),
    ];
  }

  /**
   * The Rifts: a stepper over all ten (the locked ones can be studied too), with what the chosen Rift is
   * (its pressure, rules, Rift Lords and Boss Fury) and the Sigil its first clear grants.
   */
  private riftPicker(update: () => void): (Node | null)[] {
    const p = this.p;
    const n = this.riftChoice();
    const r = RIFTS[n - 1];
    const open = riftOpen(p);
    const set = (v: number) => { const c = Math.max(1, Math.min(RIFTS.length, v)); if (c === n) return; p.setup.rift = c; this.click(); update(); };
    const minus = iconButton('back', t('setup.riftPrev'), () => set(n - 1), 'carousel-btn');
    const plus = iconButton('forward', t('setup.riftNext'), () => set(n + 1), 'carousel-btn');
    minus.disabled = n <= 1;
    plus.disabled = n >= RIFTS.length;
    const cleared = n <= p.rifts;
    const status = cleared ? t('setup.riftCleared') : n <= open ? t('setup.riftOpen') : t('setup.riftLocked', { name: RIFTS[n - 2]?.name ?? '' });
    const sigil = SIGIL_MAP[r.sigil];
    const rules = [...r.pacts.map(id => PACT_MAP[id]).filter(Boolean).map(pc => ({ icon: pc.icon, name: pc.name, desc: pc.desc })),
      ...r.afflictions.map(id => AFFLICTION_MAP[id]).map(a => ({ icon: a.icon, name: a.name, desc: a.desc }))];
    const lords = r.lords.map(id => BOSS_MAP[id]?.name ?? id).join(' · ');
    const held = profileSigils(p).map(id => SIGIL_MAP[id]).filter(Boolean);
    return [
      sectionTitle(t('setup.rift')),
      h('div', { class: 'ascension-stepper rift-stepper', 'data-motion-key': 'rift' },
        minus,
        h('div', { class: 'ascension-value' },
          h('b', {}, `${r.icon} ${r.name}`),
          h('small', {}, t('setup.riftN', { n, total: RIFTS.length }))),
        plus),
      h('p', { class: `difficulty-info rift-status ${cleared ? 'cleared' : n <= open ? 'open' : 'locked'}` }, icon(cleared ? 'check' : n <= open ? 'play' : 'lock'), status),
      h('p', { class: 'sheet-intro' }, r.desc),
      h('p', { class: 'difficulty-info' }, icon('skull'), t('setup.riftPower', { n: r.power, hp: formatMult(descentHp(r.power)), boss: formatMult(descentBossHp(r.power)), dmg: formatMult(descentDamage(r.power)) })),
      h('p', { class: 'difficulty-info' }, icon('skull'), t('setup.riftLords', { names: lords })),
      h('p', { class: 'difficulty-info rift-fury' }, icon('fire'), t('setup.riftFury', { n: Math.round(r.fury + sigilTotals(profileSigils(p)).fury), m: Math.round(r.fury * FURY.apex + sigilTotals(profileSigils(p)).fury) })),
      rules.length ? h('div', { class: 'affliction-list' }, rules.map(a => h('div', { class: 'affliction-row' },
        h('span', { class: 'pact-icon' }, a.icon), h('span', { class: 'pact-copy' }, h('b', {}, a.name), h('small', {}, a.desc))))) : null,
      sectionTitle(cleared ? t('setup.riftSigilEarned') : t('setup.riftSigil')),
      h('div', { class: `sigil-card ${cleared ? 'earned' : ''}` },
        h('span', { class: 'pact-icon' }, sigil.icon),
        h('span', { class: 'pact-copy' }, h('b', {}, sigil.name), h('small', {}, sigil.desc)),
        cleared ? h('span', { class: 'check' }, icon('check')) : null),
      h('p', { class: 'difficulty-info depth-info' }, icon('aether'), t('setup.riftReward', { n: formatNum(Math.round(aetherFor(r.power) * aetherMult(p))) }),
        cleared ? null : h('span', { class: 'depth-best' }, t('setup.riftFirstClear', { cores: r.cores, research: r.research }))),
      held.length ? h('details', { class: 'ascension-rules sigil-list' },
        h('summary', {}, t('setup.sigilsHeld'), h('b', {}, `${held.length}/${RIFTS.length}`)),
        h('ol', {}, held.map(sg => h('li', {}, `${sg.icon} ${sg.name}: ${sg.desc}`)))) : h('p', { class: 'sheet-intro' }, t('setup.riftIntro')),
    ];
  }

  /**
   * The Descent: a depth stepper over every depth opened so far, what the chosen depth does (enemy health,
   * line damage, its Afflictions) and what it pays.
   */
  private depthPicker(update: () => void): (Node | null)[] {
    const p = this.p;
    const open = descentOpen(p);
    const depth = this.depthChoice();
    const set = (n: number) => { const v = Math.max(1, Math.min(open, n)); if (v === depth) return; p.setup.depth = v; this.click(); update(); };
    const minus = iconButton('back', t('setup.depthMinus'), () => set(depth - 1), 'carousel-btn');
    const plus = iconButton('forward', t('setup.depthPlus'), () => set(depth + 1), 'carousel-btn');
    minus.disabled = depth <= 1;
    plus.disabled = depth >= open;
    const afflictions = descentAfflictions(depth).map(id => AFFLICTION_MAP[id]);
    const next = afflictionCount(depth) < 6 ? (Math.floor((depth + 2) / 5) + 1) * 5 - 2 : 0;
    return [
      sectionTitle(t('setup.depth')),
      h('div', { class: 'ascension-stepper depth-stepper', 'data-motion-key': 'depth' },
        minus,
        h('div', { class: 'ascension-value' },
          h('b', {}, t('setup.depthLevel', { n: depth })),
          h('small', {}, t('setup.depthStats', { hp: formatMult(descentHp(depth)), boss: formatMult(descentBossHp(depth)), dmg: formatMult(descentDamage(depth)) }))),
        plus),
      h('p', { class: 'difficulty-info depth-info' }, icon('aether'), t('setup.depthReward', { n: formatNum(Math.round(aetherFor(depth) * fortuneMult(p.stars))) }),
        p.descent.best > 0 ? h('span', { class: 'depth-best' }, t('setup.depthBest', { n: p.descent.best })) : null),
      afflictions.length ? h('div', { class: 'affliction-list' }, afflictions.map(a => h('div', { class: 'affliction-row' },
        h('span', { class: 'pact-icon' }, a.icon), h('span', { class: 'pact-copy' }, h('b', {}, a.name), h('small', {}, a.desc))))) :
        h('p', { class: 'sheet-intro' }, t('setup.depthClean')),
      next ? h('p', { class: 'difficulty-info' }, icon('skull'), t('setup.depthNextAffliction', { n: next })) : null,
      h('p', { class: 'sheet-intro' }, t('setup.depthIntro', { hp: Math.round((DESCENT.hp - 1) * 100), dmg: Math.round((DESCENT.damage - 1) * 100) })),
    ];
  }

  /** Abyss and every tier above it carry the Ascension ladder: a stepper and the rules it adds. */
  private ascensionPicker(update: () => void): (Node | null)[] {
    const p = this.p;
    const s = this.setup;
    if (p.ascension <= 0) return [h('p', { class: 'sheet-intro ascension-hint' }, icon('lock'), t('setup.ascensionHint'))];
    const cap = Math.min(p.ascension, ascensionCap(s.difficulty));
    const level = this.ascensionFor(s.difficulty);
    const set = (n: number) => { const v = Math.max(0, Math.min(cap, n)); if (v === level) return; s.ascension = v; this.click(); update(); };
    const rules = ASCENSIONS.filter(a => a.level <= level);
    const minus = iconButton('back', t('setup.ascensionMinus'), () => set(level - 1), 'carousel-btn');
    const plus = iconButton('forward', t('setup.ascensionPlus'), () => set(level + 1), 'carousel-btn');
    minus.disabled = level <= 0;
    plus.disabled = level >= cap;
    // Levels the ladder has opened but this tier cannot host: say where they are played.
    const band = p.ascension > cap ? t('setup.ascensionBand', { n: cap + 1, difficulty: DIFFICULTIES[ascensionDifficulty(cap + 1)].name }) : null;
    return [
      sectionTitle(t('setup.ascension')),
      h('div', { class: 'ascension-stepper', 'data-motion-key': 'ascension' },
        minus,
        h('div', { class: 'ascension-value' },
          h('b', {}, level ? t('setup.ascensionLevel', { n: level }) : t('setup.ascensionOff')),
          level ? h('small', {}, t('setup.pactReward', { n: Math.round(ASCENSION_REWARD * level * 100) })) : null),
        plus),
      band ? h('p', { class: 'difficulty-info ascension-band' }, icon('lock'), band) : null,
      rules.length ? h('details', { class: 'ascension-rules' },
        h('summary', {}, t('setup.ascensionRules'), h('b', {}, String(rules.length))),
        h('ol', {}, rules.map(a => h('li', {}, a.desc)))) : null,
    ];
  }

  /** Re-render an open sheet's contents without a new history entry. */
  private openSheetInPlace(key: string, title: string, build: () => (Node | null)[], footer?: () => (Node | null)[]): void {
    if (this.overlay?.dataset.view !== `sheet:${key}`) return;
    const body = this.overlay.querySelector<HTMLElement>('.sheet-body');
    if (!body) return;
    const top = body.scrollTop;
    const interactionKey = this.interactionKey; this.interactionKey = null;
    body.replaceChildren(...build().filter((x): x is Node => !!x));
    body.scrollTop = top;
    const foot = this.overlay.querySelector<HTMLElement>('.sheet-foot');
    if (foot && footer) foot.replaceChildren(...footer().filter((x): x is Node => !!x));
    this.overlay.setAttribute('aria-label', title);
    const target = interactionKey ? this.overlay.querySelector<HTMLElement>(`[data-motion-key="${CSS.escape(interactionKey)}"]`) : null;
    if (target) feedback(target);
  }

  /** The Daily button names today's challenge, which grows with the player, and today's best once played. */
  private dailyLabel(): string {
    const p = this.p;
    const daily = dailyRecord(p);
    const o = dailyOptions(p, dailySeed());
    const name = DIFFICULTIES[o.difficulty].name;
    const tier = [o.ascension ? t('home.ascensionTag', { difficulty: name, n: o.ascension }) : name, ...o.pacts.map(id => PACT_MAP[id]?.name ?? id)].join(' · ');
    const head = daily.runs ? t('home.dailyBestLabel', { n: formatNum(daily.best) }) : t('home.nav.daily');
    return t('home.dailyToday', { head, tier });
  }

  private dailyRun(): void {
    this.game.startRun(dailyOptions(this.p, dailySeed()));
  }

  // ------------------------------------------------------------------ armory
  loadout(): void {
    this.armoryIndex = -1;
    this.openTab('armory');
  }

  private armoryPage(): HTMLElement {
    const p = this.p;
    const l = p.loadout;
    const n = CORES.length;
    const index = this.armoryIndex >= 0 ? this.armoryIndex : Math.max(0, CORES.findIndex(c => c.id === l.core));
    const c = CORES[index];
    const owned = p.unlockedCores.includes(c.id);
    const reqOk = coreRequirementMet(p, c.id);
    const m = masteryLevel(p.mastery[c.id] ?? 0);
    const save = () => { this.game.save(); this.rerender(); };
    const move = (d: number) => {
      this.armoryIndex = (index + d + n) % n;
      const next = CORES[this.armoryIndex];
      if (p.unlockedCores.includes(next.id)) l.core = next.id;
      this.click(); save();
    };
    const stage = h('div', { class: 'core-stage', 'data-motion-key': `core:${c.id}` },
      iconButton('back', t('loadout.prevCore'), () => move(-1), 'carousel-btn'),
      h('div', { class: 'core-orb-wrap' }, orb(c.color, `core-orb ${owned ? '' : 'locked'}`), owned ? null : h('span', { class: 'orb-lock' }, icon('lock'))),
      iconButton('forward', t('loadout.nextCore'), () => move(1), 'carousel-btn'));
    this.swipe(stage, move);
    const slotRow = (slot: PartSlot) => {
      const part = PART_MAP[(l as unknown as Record<string, string>)[slot]];
      const ready = partsForSlot(p, slot).some(x => !x.unlocked && x.def.unlock?.coins && p.coins >= x.def.unlock.coins);
      return h('button', { class: 'slot-row', 'data-motion-key': `slot:${slot}`, onclick: () => { this.click(); this.partSheet(slot); } },
        h('span', { class: 'slot-icon' }, part?.icon ?? '◌'),
        h('span', { class: 'slot-copy' }, h('small', {}, t(`loadout.${slot}` as UiKey)), h('b', {}, part?.name ?? '—'), part ? h('span', { class: 'slot-desc' }, part.desc) : null),
        badge(ready), icon('forward', 'chev'));
    };
    const trail = TRAILS.find(tr => tr.id === l.trail) ?? TRAILS[0];
    return h('div', { class: 'armory scroll' },
      h('section', { class: 'core-showcase', style: `--core:${c.color}` },
        stage,
        h('div', { class: 'carousel-dots', 'aria-hidden': 'true' }, CORES.map((x, i) => h('i', { class: `${i === index ? 'on' : ''} ${p.unlockedCores.includes(x.id) ? '' : 'locked'}` }))),
        h('div', { class: 'core-title' }, h('h2', {}, c.name), owned && l.core === c.id ? h('span', { class: 'chip equipped' }, icon('check'), t('loadout.equipped')) : null),
        h('p', { class: 'core-desc' }, c.desc),
        h('div', { class: 'core-passive' }, icon('star'), richText(c.passive)),
        owned
          ? h('div', { class: 'core-mastery-row' },
            h('div', { class: 'row' }, h('b', {}, t('loadout.masteryLabel', { level: m.level })), h('span', { class: 'spacer' }), h('small', {}, m.need ? `${Math.floor(m.into)}/${m.need}` : t('common.max'))),
            meter(m.need ? m.into / m.need : 1, 'pink'),
            this.awakenRow(c.id, save))
          : h('div', { class: 'core-unlock' },
            h('small', {}, reqOk ? t('loadout.costs', { n: c.unlockCost }) : t('common.lockedText', { text: c.unlockReq?.text ?? '' })),
            h('button', {
              class: 'gold', disabled: !canUnlockCore(p, c.id),
              onclick: () => { if (unlockCore(p, c.id)) { l.core = c.id; this.game.audio.play('synergy'); this.toast(t('loadout.coreUnlocked', { icon: c.icon, name: c.name }), 'star'); save(); } },
            }, t('loadout.unlockShort'), amount('cores', c.unlockCost)))),
      owned && p.tutorialDone ? this.corePathLink(c.id) : null,
      sectionTitle(t('loadout.parts')),
      h('div', { class: 'slot-list reveal' },
        slotRow('shell'), slotRow('impact'), slotRow('momentum'),
        p.tutorialDone ? this.payloadRow() : null,
        h('button', { class: 'slot-row', 'data-motion-key': 'slot:trail', onclick: () => { this.click(); this.trailSheet(); } },
          h('span', { class: 'slot-icon trail-swatch', style: `background:linear-gradient(135deg,${trail.colors[0]},${trail.colors[1]})` }),
          h('span', { class: 'slot-copy' }, h('small', {}, t('loadout.trail')), h('b', {}, trail.name)),
          icon('forward', 'chev'))),
      p.bestShot ? this.shotButton(p.bestShot, true) : null,
      sectionTitle(t('loadout.presets')),
      h('div', { class: 'preset-row presets' }, [0, 1, 2].map(i => {
        const pr = p.presets[i];
        return h('div', { class: 'preset-card', 'data-motion-key': `preset:${i}` },
          h('div', { class: 'preset-name' }, pr ? [orb(CORE_MAP[pr.core]?.color ?? '#fff', 'tiny'), presetLabel(pr)] : t('loadout.slot', { n: i + 1 })),
          h('div', { class: 'preset-actions' },
            // The stored name is kept for older saves; the card shows a label derived from the parts.
            h('button', { class: 'small-btn', onclick: () => { p.presets[i] = { ...l, name: presetLabel(l) }; this.toast(t('loadout.presetSaved')); save(); } }, t('common.save')),
            pr ? h('button', { class: 'small-btn', onclick: () => { Object.assign(l, { core: pr.core, shell: pr.shell, impact: pr.impact, momentum: pr.momentum, trail: pr.trail, payload: payloadChoice(pr.payload), reservePayload: !!pr.reservePayload }); this.armoryIndex = -1; save(); } }, t('common.load')) : null));
      })));
  }

  /** Awakening: five Cores-bought ranks per core, each opened by Mastery; the fifth is the core's own perk. */
  private awakenRow(core: string, save: () => void): HTMLElement {
    const p = this.p;
    const c = CORE_MAP[core];
    const rank = p.awakening[core] ?? 0;
    const cost = awakenCost(p, core);
    const maxed = rank >= AWAKEN_MAX;
    const closed = !maxed && cost === null;
    return h('div', { class: `awaken-row ${maxed ? 'maxed' : ''}`, 'data-motion-key': `awaken:${core}` },
      h('div', { class: 'row' },
        h('b', { class: 'awaken-title' }, icon('star'), t('loadout.awakening')),
        pips(rank, AWAKEN_MAX, !closed && !maxed),
        h('span', { class: 'spacer' }),
        h('small', {}, maxed ? t('loadout.awakenFull') : t('loadout.awakenRank', { rank, max: AWAKEN_MAX }))),
      h('div', { class: 'awaken-text' }, richText(maxed ? awakenRankText(core, AWAKEN_MAX) : t('loadout.awakenNext', { text: awakenRankText(core, rank + 1) }))),
      maxed ? null : closed
        ? h('div', { class: 'shop-req' }, icon('lock'), t('loadout.awakenNeeds', { level: AWAKEN_MASTERY[rank] }))
        : h('button', {
          class: 'gold awaken-btn', disabled: !canAwaken(p, core), 'aria-label': t('loadout.awakenBuy', { name: c.name, n: cost ?? 0 }),
          onclick: () => {
            if (!awaken(p, core)) return;
            this.game.audio.play('synergy');
            this.toast(t('loadout.awakened', { name: c.name, rank: p.awakening[core] }), 'star');
            save();
          },
        }, t('loadout.awaken'), amount('cores', cost ?? 0)));
  }

  private partSheet(slot: PartSlot): void {
    const p = this.p;
    const l = p.loadout as unknown as Record<string, string>;
    const choose = (id: string) => { l[slot] = id; this.game.save(); this.navigation.dismiss(); };
    this.openSheet(`part:${slot}`, t(`loadout.${slot}` as UiKey), () => partsForSlot(p, slot).map(({ def, unlocked }) => {
      const selected = l[slot] === def.id;
      const cost = def.unlock?.coins;
      const affordable = !!cost && p.coins >= cost;
      return h('button', {
        class: `option-row ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'}`, 'data-motion-key': `part:${def.id}`,
        disabled: !unlocked && !affordable,
        onclick: () => {
          if (unlocked) { this.click(); choose(def.id); }
          else if (cost && buyPart(p, def.id)) { this.game.audio.play('select'); this.toast(t('loadout.partUnlocked', { name: def.name })); choose(def.id); }
        },
      },
      h('span', { class: 'option-icon' }, def.icon),
      h('span', { class: 'option-copy' }, h('b', {}, def.name), h('small', {}, richText(def.desc)),
        !unlocked ? h('small', { class: 'option-lock' }, icon('lock'), def.unlock!.text) : null),
      selected ? h('span', { class: 'option-state' }, icon('check')) : !unlocked && cost ? h('span', { class: `option-price ${affordable ? 'ok' : ''}` }, amount('coins', cost)) : null);
    }));
  }

  private shotButton(shot: Highlight, record = false): HTMLElement {
    const title = t(record ? 'film.record' : 'film.best');
    return h('button', { class: 'shot-button' + (record ? ' shot-record' : ''), onclick: () => {
      this.click();
      this.openSheet('highlight', title, () => [highlightPlayer(shot)], 'film-sheet');
    } }, icon('play'), h('b', {}, title), h('span', {}, t('film.count', { n: shot.hits })), icon('forward'));
  }

  private payloadRow(): HTMLElement {
    const id = payloadChoice(this.p.loadout.payload);
    return h('button', { class: 'slot-row payload-row', 'data-motion-key': 'slot:payload',
      onclick: () => { this.click(); this.payloadSheet(); } },
      h('span', { class: 'slot-icon', style: `color:${PAYLOAD_COLOR[id]}` }, icon(id === 'none' ? 'bolt' : id)),
      h('span', { class: 'slot-copy' }, h('small', {}, t('payload.title')), h('b', {}, t(`payload.${id}`))),
      icon('forward', 'chev'));
  }

  private payloadProgress(id: Payload): HTMLElement {
    const n = this.p.payloadBanks[id];
    const max = PAYLOAD_GOALS.find(at => n < at);
    const text = max ? t('payload.track', { n, max, reward: describeUnlock(payloadReward(id, max)) }) : t('payload.mastered', { n });
    return h('span', { class: 'payload-progress', style: `--ink:${PAYLOAD_COLOR[id]}` },
      h('span', {}, text), h('span', { class: 'payload-bar' }, h('i', { style: `width:${max ? 100 * n / max : 100}%` })));
  }

  private corePathLink(core: string, gain = 0): HTMLElement {
    return pathLink(this.p, core, () => { this.click(); this.pathSheet(core); }, gain);
  }

  private pathSheet(core: string): void {
    this.openSheet('paths', t('path.title'), () => pathPanel(this.p, core, id => {
      if (equipTechnique(this.p, core, this.p.paths[core]?.equipped === id ? undefined : id)) {
        this.game.save();
        this.game.audio.play('select');
        this.navigation.dismiss();
      }
    }), 'path-sheet');
  }

  private payloadSheet(): void {
    const l = this.p.loadout;
    this.openSheet('payload', t('payload.title'), () => [
      h('p', { class: 'sheet-intro' }, t('payload.intro')),
      h('button', { class: 'payload-reserve', role: 'switch', 'aria-checked': String(!!l.reservePayload),
        onclick: (event: Event) => {
          l.reservePayload = !l.reservePayload;
          (event.currentTarget as HTMLElement).setAttribute('aria-checked', String(l.reservePayload));
          this.click(); this.game.save();
        } }, h('span', { class: 'payload-copy' }, h('b', {}, t('payload.reserve')), h('small', {}, t('payload.reserveDesc'))),
        h('span', { class: 'payload-switch', 'aria-hidden': 'true' })),
      h('div', { class: 'payload-options' }, [...PAYLOADS, 'none' as const].map(id =>
        h('button', { class: 'payload-option', style: `--ink:${PAYLOAD_COLOR[id]}`, 'data-payload': id,
          'aria-pressed': String(payloadChoice(l.payload) === id),
          onclick: () => { l.payload = id; this.game.save(); this.click(); this.navigation.dismiss(); } },
          h('span', { class: 'payload-emblem' }, icon(id === 'none' ? 'bolt' : id)),
          h('span', { class: 'payload-copy' }, h('b', {}, t(`payload.${id}`)), h('small', {}, t(`payload.${id}Desc`)), id === 'none' ? null : this.payloadProgress(id)),
          payloadChoice(l.payload) === id ? icon('check') : null))),
    ], 'payload-sheet');
  }

  private trailSheet(): void {
    const p = this.p;
    this.openSheet('trail', t('loadout.trail'), () => [h('div', { class: 'trail-grid' }, TRAILS.map(tr => {
      const owned = p.cosmetics.includes(tr.id);
      return h('button', {
        class: `trail-option ${p.loadout.trail === tr.id ? 'selected' : ''}`, disabled: !owned, 'data-motion-key': `trail:${tr.id}`,
        onclick: () => { p.loadout.trail = tr.id; this.click(); this.game.save(); this.navigation.dismiss(); },
      }, h('span', { class: 'trail-swatch', style: `background:linear-gradient(90deg,${tr.colors[0]},${tr.colors[1]})` }), h('b', {}, owned ? tr.name : t('loadout.lockedTrail')), owned ? null : icon('lock'));
    }))]);
  }

  // ------------------------------------------------------------------ forge
  workshop(): void { this.forgeSegment = 'workshop'; this.openTab('forge'); }
  research(): void { this.forgeSegment = 'research'; this.openTab('forge'); }
  talents(): void { this.forgeSegment = 'talents'; this.openTab('forge'); }
  stars(): void { this.forgeSegment = 'stars'; this.openTab('forge'); }

  private forgePage(): HTMLElement {
    const p = this.p;
    const available = talentPointsUsable(p);
    const choose = (id: string) => { this.forgeSegment = id as ForgeSegment; this.click(); this.renderTab('forge'); };
    // Constellations join the Forge once the Descent is open.
    if (this.forgeSegment === 'stars' && !descentUnlocked(p)) this.forgeSegment = 'workshop';
    const body = this.forgeSegment === 'workshop' ? this.workshopBody() : this.forgeSegment === 'research' ? this.researchBody() : this.forgeSegment === 'stars' ? this.starsBody() : this.talentBody();
    return h('div', { class: 'forge' },
      segmented([
        { id: 'workshop', label: t('home.nav.workshop'), dot: this.workshopReady() },
        { id: 'research', label: t('home.nav.research'), dot: RESEARCH.some(r => canResearch(p, r.id)) },
        { id: 'talents', label: t('home.nav.talents'), count: available > 0 ? String(available) : undefined },
        ...(descentUnlocked(p) ? [{ id: 'stars', label: t('home.nav.stars'), dot: STARS.some(st => canBuyStar(p, st.id)) }] : []),
      ], this.forgeSegment, choose, t('tab.forge')),
      this.forgeSegment === 'workshop' ? this.workshopTabs() : this.forgeSegment === 'research' ? this.researchTabs() : null,
      h('div', {
        class: 'scroll forge-body',
        'data-segment-body': this.forgeSegment === 'workshop' ? `workshop:${this.workshopTab}` : this.forgeSegment === 'research' ? `research:${this.researchTab}` : this.forgeSegment,
      }, body));
  }

  /** Three Research branches: the founding tree, then the Advanced and Apex branches that wins open. */
  private researchTabs(): HTMLElement {
    const p = this.p;
    return h('div', { class: 'tabs research-tabs chip-scroller', role: 'tablist', 'aria-label': t('research.tabs') }, RESEARCH_TABS.map((id) => {
      const list = RESEARCH.filter((r) => researchBranch(r) === id);
      const done = list.filter((r) => p.researchNodes.includes(r.id)).length;
      return h('button', {
        role: 'tab', 'aria-selected': String(this.researchTab === id), class: this.researchTab === id ? 'on' : '', 'data-motion-key': `research-tab:${id}`,
        onclick: () => { if (this.researchTab === id) return; this.researchTab = id; this.click(); this.renderTab('forge'); },
      }, h('span', {}, t(`research.tab.${id}` as UiKey)), h('small', {}, `${done}/${list.length}`),
      list.some((r) => canResearch(p, r.id)) ? h('span', { class: 'badge dot', 'aria-hidden': 'true' }) : null);
    }));
  }

  /** Four Workshop sections, from the first coins to the endgame: each chip shows levels bought and a dot when one is affordable. */
  private workshopTabs(): HTMLElement {
    const p = this.p;
    return h('div', { class: 'tabs workshop-tabs chip-scroller', role: 'tablist', 'aria-label': t('workshop.tabs') }, WORKSHOP_TABS.map(([id, list]) => {
      const bought = list.reduce((a, wd) => a + Math.min(wd.maxLevel, p.workshop[wd.id] ?? 0), 0);
      const total = list.reduce((a, wd) => a + wd.maxLevel, 0);
      return h('button', {
        role: 'tab', 'aria-selected': String(this.workshopTab === id), class: this.workshopTab === id ? 'on' : '', 'data-motion-key': `workshop-tab:${id}`,
        onclick: () => { if (this.workshopTab === id) return; this.workshopTab = id; this.click(); this.renderTab('forge'); },
      }, h('span', {}, t(`workshop.tab.${id}` as UiKey)), h('small', {}, `${bought}/${total}`),
      this.workshopReady(list) ? h('span', { class: 'badge dot', 'aria-hidden': 'true' }) : null);
    }));
  }

  private workshopBody(): HTMLElement[] {
    const p = this.p;
    const open = overdriveOpen(p);
    const next = maxDifficulty(p);
    // What raises the Overdrive cap next: the first win, then a win on the next tier up.
    const hint = open >= OVERDRIVE_MAX ? t('workshop.overdriveDeepHint') : open === 0
      ? t('workshop.overdriveFirst', { n: OVERDRIVE_PER_TIER })
      : t('workshop.overdriveNext', { name: DIFFICULTIES[next].name, n: OVERDRIVE_PER_TIER });
    const bought = ALL_WORKSHOP.reduce((a, wd) => a + Math.min(wd.maxLevel, p.workshop[wd.id] ?? 0), 0);
    const total = ALL_WORKSHOP.reduce((a, wd) => a + wd.maxLevel, 0);
    const completion = h('div', { class: 'workshop-completion' },
      h('div', {}, h('b', {}, t('workshop.completion', { pct: Math.floor((bought / total) * 100) })), h('small', {}, t('workshop.completionSub', { n: bought, max: total }))),
      meter(bought / total, 'workshop-meter'));
    const rows = (list: WorkshopDef[]) => h('div', { class: 'shop-list reveal' }, list.map((wd) => this.workshopRow(wd, hint)));
    switch (this.workshopTab) {
      case 'blueprints':
        return [completion, h('p', { class: 'page-intro' }, t('workshop.blueprintsIntro')), rows(BLUEPRINTS)];
      case 'refits': {
        // Cores in play first: a locked core's refit waits at the bottom.
        const sorted = [...REFITS].sort((a, b) => Number(p.unlockedCores.includes(b.core!)) - Number(p.unlockedCores.includes(a.core!)));
        return [completion, h('p', { class: 'page-intro' }, t('workshop.refitsIntro', { n: REFIT_MASTERY_STEP })), rows(sorted)];
      }
      case 'overdrive':
        return [
          completion,
          h('p', { class: 'page-intro overdrive-intro' }, t('workshop.overdriveIntro', { n: OVERDRIVE_PER_TIER })),
          h('div', { class: 'overdrive-status' },
            h('b', {}, t('workshop.overdriveOpen', { open, max: OVERDRIVE_MAX })),
            meter(open / OVERDRIVE_MAX, 'overdrive-meter'),
            hint ? h('small', {}, icon('lock'), hint) : null),
          rows(OVERDRIVE),
        ];
      default:
        return [completion, h('p', { class: 'page-intro' }, t('workshop.intro')), rows(WORKSHOP)];
    }
  }

  /** Why a Workshop line's next level is closed, in words. */
  private workshopLockText(wd: WorkshopDef, hint: string): string | null {
    const lock = workshopLock(this.p, wd.id);
    if (!lock) return null;
    switch (lock.kind) {
      case 'overdrive': return t('workshop.overdriveCapped', { hint });
      case 'win': return t('workshop.lockWin', { name: DIFFICULTIES[lock.difficulty]?.name ?? '' });
      case 'needs': return t('workshop.lockNeeds', { name: WORKSHOP_MAP[lock.id]?.name ?? lock.id });
      case 'core': return t('workshop.lockCore', { name: CORE_MAP[lock.core]?.name ?? lock.core });
      case 'mastery': return t('workshop.lockMastery', { name: CORE_MAP[lock.core]?.name ?? lock.core, level: lock.level });
    }
  }

  private workshopRow(wd: WorkshopDef, hint: string): HTMLElement {
    const p = this.p;
    const lvl = p.workshop[wd.id] ?? 0;
    const cost = workshopCost(p, wd.id);
    const affordable = cost !== null && p.coins >= cost;
    // Overdrive never tops out: Descent depths keep opening levels past fifty.
    const maxed = !wd.overdrive && lvl >= wd.maxLevel;
    const lock = maxed ? null : this.workshopLockText(wd, hint);
    // Long lines show a level counter instead of a row of pips.
    const level = wd.maxLevel > 5
      ? h('span', { class: 'chip level-chip', 'aria-label': t('common.levelOf', { level: lvl, max: wd.maxLevel }) }, t('workshop.level', { level: lvl, max: workshopCap(p, wd.id) }))
      : pips(lvl, wd.maxLevel, cost !== null);
    return h('div', { class: `shop-row ${affordable ? 'affordable' : ''} ${maxed ? 'maxed' : ''} ${lock && lvl === 0 ? 'locked' : ''}`, 'data-motion-key': `workshop:${wd.id}` },
      h('span', { class: 'shop-icon' }, wd.icon),
      h('div', { class: 'shop-copy' },
        h('div', { class: 'shop-name' }, h('b', {}, wd.name), level),
        h('div', { class: 'shop-desc' }, richText(lvl > 0 ? t('workshop.now', { text: wd.desc(lvl) }) : wd.desc(1))),
        !maxed && lvl > 0 ? h('div', { class: 'shop-next' }, richText(t('workshop.next', { text: wd.desc(lvl + 1) }))) : null,
        lock ? h('div', { class: 'shop-req' }, icon('lock'), lock) : null),
      cost === null
        ? (maxed ? h('span', { class: 'chip max-chip' }, t('common.max')) : h('span', { class: 'chip max-chip' }, icon('lock')))
        : h('button', {
          class: 'gold buy-btn', disabled: !affordable, 'aria-label': t('workshop.buy', { name: wd.name, n: cost }),
          onclick: () => { if (buyWorkshop(p, wd.id)) { this.game.audio.play('select'); this.game.save(); this.renderTab('forge'); } },
        }, icon('coin'), h('b', {}, formatNum(cost, 'up'))));
  }

  /** Constellations: endless lines paid in Aether, Cores and Research, opened by the first Descent win. */
  private starsBody(): HTMLElement[] {
    const p = this.p;
    const open = starsUnlocked(p);
    const intro = h('p', { class: 'page-intro' }, t(open ? 'stars.intro' : 'stars.locked'));
    const status = h('div', { class: 'overdrive-status stars-status' },
      h('b', {}, p.descent.best > 0 ? t('stars.best', { n: p.descent.best }) : t('stars.noBest')),
      h('small', {}, icon('workshop'), overdriveDeep(p) > 0 ? t('stars.overdriveDeep', { n: overdriveDeep(p) }) : t('stars.overdriveHint')));
    const rows = h('div', { class: 'shop-list reveal' }, STARS.map(st => {
      const lvl = p.stars[st.id] ?? 0;
      const cost = starCost(p, st.id);
      const affordable = cost !== null && starWallet(p, st.currency) >= cost;
      const glyph = st.currency === 'aether' ? 'aether' : st.currency === 'cores' ? 'gem' : 'flask';
      return h('div', { class: `shop-row star-row ${affordable ? 'affordable' : ''} ${open ? '' : 'locked'}`, 'data-motion-key': `star:${st.id}` },
        h('span', { class: 'shop-icon' }, st.icon),
        h('div', { class: 'shop-copy' },
          h('div', { class: 'shop-name' }, h('b', {}, st.name), h('span', { class: 'chip level-chip' }, t('stars.level', { level: lvl })), h('span', { class: 'star-step' }, t('stars.step', { step: st.step }))),
          h('div', { class: 'shop-desc' }, richText(lvl > 0 ? t('workshop.now', { text: st.desc(lvl) }) : st.desc(1))),
          lvl > 0 ? h('div', { class: 'shop-next' }, richText(t('workshop.next', { text: st.desc(lvl + 1) }))) : null),
        cost === null ? h('span', { class: 'chip max-chip' }, icon('lock')) : h('button', {
          class: `buy-btn star-btn ${st.currency}`, disabled: !affordable, 'aria-label': t('stars.buy', { name: st.name, n: cost }),
          onclick: () => { if (buyStar(p, st.id)) { this.game.audio.play('select'); this.game.save(); this.renderTab('forge'); } },
        }, icon(glyph), h('b', {}, formatNum(cost, 'up'))));
    }));
    return [intro, status, rows];
  }

  private researchBody(): HTMLElement[] {
    const p = this.p;
    const name = (id: string) => RESEARCH.find((y) => y.id === id)?.name ?? id;
    // Open first, then closed, then studied.
    const state = (id: string) => p.researchNodes.includes(id) ? 2 : researchLock(p, id) ? 1 : 0;
    const list = RESEARCH.filter((r) => researchBranch(r) === this.researchTab);
    const sorted = [...list].sort((a, b) => state(a.id) - state(b.id));
    const done = RESEARCH.filter((r) => p.researchNodes.includes(r.id)).length;
    const spent = RESEARCH.filter((r) => p.researchNodes.includes(r.id)).reduce((a, r) => a + r.cost, 0);
    const total = RESEARCH.reduce((a, r) => a + r.cost, 0);
    const lockText = (id: string): string | null => {
      const lock = researchLock(p, id);
      if (!lock) return null;
      if (lock.kind === 'win') return t('research.lockWin', { name: DIFFICULTIES[lock.difficulty]?.name ?? '' });
      if (lock.kind === 'apex') return t('research.lockApex');
      return lock.ids.length > 3 ? t('research.requiresMany', { n: lock.ids.length }) : t('research.requires', { list: lock.ids.map(name).join(', ') });
    };
    const intro = this.researchTab === 'core' ? t('research.intro') : t(this.researchTab === 'advanced' ? 'research.advancedIntro' : 'research.apexIntro');
    return [
      h('div', { class: 'workshop-completion' },
        h('div', {}, h('b', {}, t('research.completion', { pct: Math.floor((spent / total) * 100) })), h('small', {}, t('research.completionSub', { n: done, max: RESEARCH.length }))),
        meter(spent / total, 'research-meter')),
      h('p', { class: 'page-intro' }, h('span', { class: 'intro-amount' }, amount('research', p.research)), intro),
      h('div', { class: 'shop-list reveal' }, sorted.map((r) => {
        const studied = p.researchNodes.includes(r.id);
        const lock = studied ? null : lockText(r.id);
        return h('div', { class: `shop-row research-row ${studied ? 'done' : ''} ${lock ? 'locked' : ''} ${canResearch(p, r.id) ? 'affordable' : ''} ${r.branch ?? ''}`, 'data-motion-key': `research:${r.id}` },
          h('span', { class: 'shop-icon' }, r.icon),
          h('div', { class: 'shop-copy' },
            h('div', { class: 'shop-name' }, h('b', {}, r.name)),
            h('div', { class: 'shop-desc' }, richText(r.desc)),
            lock ? h('div', { class: 'shop-req' }, icon('lock'), lock) : null),
          studied ? h('span', { class: 'chip done-chip' }, icon('check')) : h('button', {
            class: 'buy-btn research-btn', disabled: !canResearch(p, r.id), 'aria-label': t('research.buy', { name: r.name, n: r.cost }),
            onclick: () => {
              const got = doResearch(p, r.id);
              this.game.audio.play('synergy');
              this.toast(got[0] ?? t('research.done', { name: r.name }), 'research');
              this.game.save();
              this.renderTab('forge');
            },
          }, icon('flask'), h('b', {}, String(r.cost))));
      })),
    ];
  }

  private talentBody(): HTMLElement[] {
    return [talentPanel(this.p, this.talentState, (sound) => {
      this.game.audio.play(sound === 'learn' ? 'select' : 'click');
      this.game.save();
      this.renderTab('forge');
    })];
  }

  // ------------------------------------------------------------------ codex
  codex(): void { this.openTab('codex'); }

  private codexEntries(): CodexEntry[] {
    const p = this.p;
    const d = p.discoveries;
    const flag = this.game.flags().includes('codex');
    switch (this.codexTab) {
      case 'balls': return CORES.map(c => ({ id: c.id, known: p.unlockedCores.includes(c.id), name: c.name, glyph: orb(c.color, 'tiny'), color: c.color, lines: [c.desc, richText(c.passive)], hint: c.unlockReq?.text ?? t('codex.coresCost', { n: c.unlockCost }) }));
      case 'upgrades': return UPGRADES.map(u => ({ id: u.id, known: d.upgrades.includes(u.id), name: u.name, glyph: u.icon, color: `var(--${u.rarity})`, lines: [richText(u.desc(1)), `${rarityLabel(u.rarity)} · ${u.tags.map(tagLabel).join(' · ')}`], hint: u.locked ? t('codex.lockedUpgrade') : t('codex.takeUpgrade') }));
      case 'synergies': return SYNERGIES.map(s => ({ id: s.id, known: d.synergies.includes(s.id), name: s.name, glyph: s.icon, lines: [tierLabel(s.tier), richText(s.desc), s.hint], hint: s.tier === 'known' ? t('codex.hint', { hint: s.hint }) : s.hint }));
      case 'evolutions': return EVOLUTIONS.map(e => {
        const recipe = e.recipe.map((r) => r.level > 1 ? t('codex.recipeLevel', { name: UPGRADE_MAP[r.id].name, level: r.level }) : UPGRADE_MAP[r.id].name).join(' + ');
        const known = d.evolutions.includes(e.id);
        return { id: e.id, known, name: e.name, glyph: e.icon, color: e.color, lines: [richText(e.desc), recipe], hint: flag ? `${t('codex.notEvolved')} ${recipe}` : t('codex.evolutionHint') };
      });
      case 'reactions': return REACTIONS.map(r => ({ id: r.id, known: d.reactions.includes(r.id), name: r.name, glyph: r.icon, lines: [richText(r.desc)], hint: t('codex.reactionHint', { a: elementName(r.elements[0]), b: elementName(r.elements[1]) }) }));
      case 'enemies': return CODEX_ENEMIES.map(e => ({ id: e.id, known: d.enemies.includes(e.id), name: e.name, glyph: orb(e.color, 'tiny enemy'), color: e.color, lines: [e.desc, t('codex.tip', { tip: e.tip })], hint: t('codex.notEncountered') }));
      case 'relics': return RELICS.map(r => ({
        id: r.id, known: !!d.relics?.includes(r.id), name: r.name, glyph: r.icon, color: r.cursed ? '#ff5d73' : RELIC_COLOR[r.rarity],
        lines: [richText(r.desc), `${t(`relic.${r.rarity}` as UiKey)}${r.cursed ? ` · ${t('relic.cursed')}` : ''}`],
        hint: isRelicUnlocked(p, r.id) ? t('codex.relicFind') : expeditionRelicHint(r.id),
      }));
      case 'bosses': return ALL_BOSSES.map(b => ({ id: b.id, known: d.bosses.includes(b.id), name: b.name, glyph: icon('skull'), color: b.apex ? '#ff3b9a' : '#ff5d73', lines: [b.apex ? `${t('codex.apex')} · ${b.title}` : b.title, b.desc, t('codex.defeated', { n: p.bossKills[b.id] ?? 0 })], hint: t('codex.bossUnknown') }));
      default: return ARENAS.map(a => ({ id: a.id, known: d.arenas.includes(a.id), name: a.name, glyph: icon('flag'), color: a.theme.accent, lines: [a.desc, t('codex.events', { list: a.events.map((e) => EVENT_MAP[e].name).join(', ') })], hint: a.unlockReq?.text ?? '' }));
    }
  }

  private codexPage(): HTMLElement {
    const p = this.p;
    const d = p.discoveries;
    const tabs: [string, string, number, number][] = [
      ['balls', t('codex.balls'), p.unlockedCores.length, CORES.length],
      ['upgrades', t('codex.upgrades'), d.upgrades.length, UPGRADES.length],
      ['synergies', t('codex.synergies'), d.synergies.length, SYNERGIES.length],
      ['evolutions', t('codex.evolutions'), d.evolutions.length, EVOLUTIONS.length],
      ['reactions', t('codex.reactions'), d.reactions.length, REACTIONS.length],
      ['relics', t('codex.relics'), d.relics?.length ?? 0, RELICS.length],
      ['enemies', t('codex.enemies'), d.enemies.length, CODEX_ENEMIES.length],
      ['bosses', t('codex.bosses'), d.bosses.length, ALL_BOSSES.length],
      ['arenas', t('codex.arenas'), d.arenas.length, ARENAS.length],
    ];
    const total = tabs.reduce((a, tab) => a + Math.min(tab[2], tab[3]), 0);
    const max = tabs.reduce((a, tab) => a + tab[3], 0);
    const pct = Math.round((total / max) * 100);
    // Discoveries lead each category so the first rows show what the player has found.
    const entries = this.codexEntries().sort((a, b) => Number(b.known) - Number(a.known));
    return h('div', { class: 'codex' },
      h('div', { class: 'codex-head' },
        h('div', { class: 'ring', style: `--p:${pct}`, role: 'img', 'aria-label': t('codex.title', { pct }) }, h('b', {}, `${pct}%`)),
        h('div', { class: 'codex-head-copy' }, h('b', {}, t('codex.completion')), h('small', {}, t('codex.found', { n: total, max })))),
      h('div', { class: 'tabs codex-tabs chip-scroller', role: 'tablist', 'aria-label': t('codex.categories') }, tabs.map(([id, label, n, m]) => h('button', {
        role: 'tab', 'aria-selected': String(this.codexTab === id), class: this.codexTab === id ? 'on' : '',
        'data-motion-key': `codex:${id}`,
        onclick: () => { if (this.codexTab === id) return; this.codexTab = id; this.click(); this.renderTab('codex'); },
      }, h('span', {}, label), h('small', {}, `${Math.min(n, m)}/${m}`)))),
      h('div', { class: 'scroll codex-body', 'data-segment-body': this.codexTab },
        h('div', { class: 'codex-grid reveal' }, entries.map(e => h('button', {
          class: `codex-tile ${e.known ? '' : 'unknown'}`, style: e.color ? `--c:${e.color}` : '', 'data-motion-key': `codex-entry:${e.id}`,
          onclick: () => { this.click(); this.codexSheet(e); },
        }, h('span', { class: 'codex-glyph' }, e.known ? e.glyph : '?'), h('span', { class: 'codex-name' }, e.known ? e.name : t('codex.unknownShort')))))));
  }

  private codexSheet(e: CodexEntry): void {
    this.openSheet(`codex:${e.id}`, e.known ? e.name : t('codex.unknownShort'), () => [
      h('div', { class: 'codex-detail', style: e.color ? `--c:${e.color}` : '' },
        h('span', { class: 'codex-glyph big' }, e.known ? e.glyph instanceof Node ? e.glyph.cloneNode(true) : e.glyph : '?'),
        e.known ? h('div', { class: 'codex-lines' }, e.lines.map(line => h('p', {}, line instanceof Node ? line.cloneNode(true) : line)))
          : h('div', { class: 'codex-lines' }, h('p', { class: 'muted' }, e.hint))),
    ]);
  }

  // ------------------------------------------------------------------ goals
  goals(): void { this.openTab('goals'); }

  private goalsPage(): HTMLElement {
    const p = this.p;
    const choose = (id: string) => { this.goalSegment = id as GoalSegment; this.click(); this.renderTab('goals'); };
    let body: HTMLElement[];
    switch (this.goalSegment) {
      case 'challenges':
        body = [h('div', { class: 'achievement-list reveal' }, CHALLENGES.map((c) => {
          const done = p.challenges.includes(c.id);
          return h('div', { class: `achievement ${done ? 'done' : ''}` },
            h('span', { class: 'achievement-icon' }, c.icon),
            h('div', { class: 'achievement-copy' }, h('b', {}, c.name), h('small', {}, c.desc),
              h('span', { class: 'achievement-reward' }, icon('star'), c.rewards.map(describeUnlock).join(', '))),
            done ? h('span', { class: 'done-mark' }, icon('check')) : null);
        }))];
        break;
      case 'badges':
        body = [h('div', { class: 'achievement-list reveal' }, ACHIEVEMENTS.map((a) => {
          const done = p.achievements.includes(a.id);
          const [cur, max] = a.progress(p);
          return h('div', { class: `achievement ${done ? 'done' : ''}` },
            h('span', { class: 'achievement-icon' }, a.icon),
            h('div', { class: 'achievement-copy' }, h('b', {}, a.name), h('small', {}, a.desc),
              done ? null : h('div', { class: 'achievement-progress' }, meter(cur / max, 'gold thin'), h('small', {}, `${formatNum(Math.min(cur, max))}/${formatNum(max)}`))),
            done ? h('span', { class: 'done-mark' }, icon('check')) : null);
        }))];
        break;
      case 'mastery':
        body = [h('div', { class: 'achievement-list reveal' }, CORES.filter((c) => p.unlockedCores.includes(c.id)).map((c) => {
          const m = masteryLevel(p.mastery[c.id] ?? 0);
          const next = masteryRewards(c.id).find((r) => r.level === m.level + 1);
          return h('button', { class: 'achievement mastery-row', onclick: () => { this.click(); this.pathSheet(c.id); } },
            orb(c.color, 'small'),
            h('div', { class: 'achievement-copy' }, h('b', {}, t('goals.masteryLevel', { icon: '', name: c.name, level: m.level }).trim()),
              h('small', {}, next ? t('goals.nextReward', { text: next.text }) : t('goals.mastered')),
              meter(m.need ? m.into / m.need : 1, 'pink thin'),
              h('small', { class: 'path-short' }, t('path.title'), ' · ', t('path.medals', { n: pathCount(p,c.id) }))), icon('forward', 'chev'));
        }))];
        break;
      default:
        body = [this.rankCard(), ...(p.stats.wins || Object.keys(p.tour.stamps).length ? [tourLink(p, () => this.tourSheet())] : []), ...(expeditionTier(p) >= 0 ? [expeditionLink(p, () => this.expeditionSheet())] : []),
          ...this.contractCards(), h('div', { class: 'goal-list reveal' }, nextGoals(p, 5).map(g => this.goalCard(g))),
          h('div', { class: 'lifetime reveal' },
            statTile(t('home.runs'), formatNum(p.stats.runs)), statTile(t('home.wins'), formatNum(p.stats.wins)),
            statTile(t('home.bestCombo'), formatNum(p.stats.bestCombo)), statTile(t('goals.kills'), formatNum(p.stats.kills)))];
    }
    return h('div', { class: 'goals' },
      segmented([
        { id: 'next', label: t('goals.nextShort') },
        { id: 'challenges', label: t('goals.challengesShort'), count: `${p.challenges.length}/${CHALLENGES.length}` },
        { id: 'badges', label: t('goals.badges'), count: `${p.achievements.length}/${ACHIEVEMENTS.length}` },
        { id: 'mastery', label: t('goals.mastery') },
      ], this.goalSegment, choose, t('tab.goals')),
      h('div', { class: 'scroll goals-body', 'data-segment-body': this.goalSegment }, body));
  }

  /** Pilot Rank: the account-wide bar every run fills, with the next reward in sight. */
  private rankCard(): HTMLElement {
    if (legend(this.p)) return legendCard(this.p, () => this.legendSheet());
    const r = rankLevel(this.p.rankXp);
    const next = r.need ? rankRewards(r.level + 1).map(describeUnlock).join(', ') : '';
    return h('div', { class: 'rank-card reveal' },
      h('span', { class: 'rank-badge' }, h('b', {}, String(r.level))),
      h('div', { class: 'rank-copy' },
        h('div', { class: 'row' }, h('b', {}, t('goals.rank', { n: r.level })), h('span', { class: 'spacer' }), h('small', {}, r.need ? `${formatNum(Math.floor(r.into))}/${formatNum(r.need)}` : t('common.max'))),
        meter(r.need ? r.into / r.need : 1, 'gold thin'),
        h('small', { class: 'rank-next' }, r.need ? t('goals.rankNext', { text: next }) : t('goals.rankMax'))));
  }

  /** Today's three contracts and the weekly one; they pay out automatically when finished. */
  private contractCards(): HTMLElement[] {
    const p = this.p;
    if (!p.tutorialDone) return [];
    const board = contractBoard(p);
    const row = (slot: (typeof board.daily)[number]) => {
      const def = CONTRACT_MAP[slot.id];
      return h('div', { class: `contract-row ${slot.done ? 'done' : ''}` },
        h('span', { class: 'contract-icon' }, def?.icon ?? '•'),
        h('div', { class: 'contract-copy' },
          h('b', {}, contractText(slot)),
          slot.done ? null : meter(slot.progress / Math.max(1, slot.target), 'gold thin'),
          // What it pays: rewards grow with the player, like the jobs themselves.
          slot.done ? null : h('span', { class: 'contract-reward' }, contractSlotRewards(p, slot).map(u =>
            u.type === 'coins' || u.type === 'cores' || u.type === 'research' ? amount(u.type, u.amount) : null))),
        slot.done ? h('span', { class: 'done-mark' }, icon('check')) : h('small', { class: 'contract-count' }, `${formatNum(Math.floor(slot.progress))}/${formatNum(slot.target)}`));
    };
    return [
      sectionTitle(t('goals.contracts')),
      h('div', { class: 'contract-list reveal' }, board.daily.map(row)),
      ...(board.weekly ? [sectionTitle(t('goals.weekly')), h('div', { class: 'contract-list weekly reveal' }, row(board.weekly))] : []),
    ];
  }

  // ------------------------------------------------------------------ settings
  settings(): void {
    const world = this.game.world;
    // Forward can return here from the live run: the run beneath a page is always paused.
    if (world && !this.game.paused) this.game.pause();
    this.navigation.view('settings', () => this.settings(), { valid: () => !world || this.game.world === world });
    const s = this.p.settings;
    const apply = () => { this.game.applySettings(); this.game.save(); };
    const switchState = (on: boolean) => (on ? t('settings.on') : t('settings.off'));
    type ToggleKey = 'shake' | 'damageNumbers' | 'damageMeter' | 'debug' | 'haptics' | 'leftHanded' | 'fastFlight' | 'reduceFlashes';
    const toggle = (glyph: IconName, label: string, desc: string, key: ToggleKey) =>
      h('button', {
        type: 'button', class: 'setting-switch', role: 'switch', 'aria-label': label, 'aria-checked': String(s[key]), 'data-setting': key,
        onclick: (e: MouseEvent) => {
          this.click(); s[key] = !s[key]; apply();
          const button = e.currentTarget as HTMLButtonElement;
          button.setAttribute('aria-checked', String(s[key]));
          button.querySelector('.switch-state')!.textContent = switchState(s[key]);
          if (key === 'haptics' && s.haptics) this.game.haptic('select');
          feedback(button);
        },
      },
      h('span', { class: 'setting-icon' }, icon(glyph)),
      h('span', { class: 'setting-copy' }, h('span', { class: 'setting-name' }, label), h('small', { class: 'setting-desc' }, desc)),
      h('span', { class: 'switch-rail', 'aria-hidden': 'true' }, h('span', { class: 'switch-state' }, switchState(s[key])), h('span', { class: 'switch-knob' })));
    const slider = (label: string, key: 'sfx' | 'music') => {
      const percent = Math.round(s[key] * 100), id = `setting-${key}`;
      const readout = h('output', { class: 'setting-value', for: id }, `${percent}%`);
      return h('div', { class: 'setting-volume' },
        h('div', { class: 'setting-volume-head' }, h('label', { for: id, class: 'setting-name' }, label), readout),
        h('input', {
          id, class: 'setting-range', type: 'range', min: 0, max: 100, step: 5, value: percent,
          'aria-valuetext': `${percent}%`, style: `--volume:${percent}%`,
          oninput: (e: Event) => {
            const input = e.target as HTMLInputElement, value = Number(input.value);
            s[key] = value / 100; readout.textContent = localizeDigits(`${value}%`);
            input.style.setProperty('--volume', `${value}%`); input.setAttribute('aria-valuetext', localizeDigits(`${value}%`)); apply();
          },
        }));
    };
    const section = (title: string, ...controls: (HTMLElement | null)[]) =>
      h('section', { class: 'settings-section', 'aria-label': title }, h('h3', { class: 'settings-heading' }, title), ...controls);
    // Each option shows its native name (in its own script and direction) plus the name in the
    // current language, so a player can always find their way back.
    const languages = h('div', { class: 'aim-modes language-options', role: 'group', 'aria-label': t('settings.language') },
      LANGUAGES.map((lang) => {
        const translated = t(`lang.${lang.id}` as UiKey);
        return h('button', {
          type: 'button', class: 'aim-option language-option', 'data-language': lang.id, 'aria-label': `${lang.name}${translated !== lang.name ? ` (${translated})` : ''}`,
          'aria-pressed': String(s.language === lang.id),
          onclick: () => {
            if (s.language === lang.id) return;
            this.click(); s.language = lang.id; apply();
            // Rebuild this screen in the new language; the page underneath re-renders on return.
            this.settings();
          },
        },
        h('span', { class: 'aim-check', 'aria-hidden': 'true' }, icon('check')),
        h('span', { class: 'setting-name', lang: lang.id, dir: lang.dir }, lang.name),
        translated !== lang.name ? h('small', { class: 'setting-desc' }, translated) : null);
      }));
    const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
    this.show(h('div', { class: 'screen solid settings-screen' },
      this.topbar(t('settings.title'), false),
      h('div', { class: 'scroll settings-content' },
        section(t('settings.language'), languages),
        section(t('settings.audio'), h('div', { class: 'settings-audio' }, slider(t('settings.sfx'), 'sfx'), slider(t('settings.music'), 'music'))),
        section(t('settings.aim'), h('div', { class: 'aim-modes', role: 'group', 'aria-label': t('settings.aim') },
          (['direct', 'slingshot'] as const).map((m) => h('button', {
            type: 'button', class: 'aim-option', 'data-mode': m, 'aria-pressed': String(s.aimMode === m),
            onclick: (e: MouseEvent) => {
              if (s.aimMode === m) return;
              this.click(); s.aimMode = m; apply();
              for (const button of (e.currentTarget as HTMLElement).parentElement!.querySelectorAll<HTMLButtonElement>('button'))
                button.setAttribute('aria-pressed', String(button.dataset.mode === m));
              feedback(e.currentTarget as HTMLElement);
            },
          },
          h('span', { class: 'aim-icon', 'aria-hidden': 'true' }, icon(m === 'direct' ? 'aim' : 'recall')),
          h('span', { class: 'aim-check', 'aria-hidden': 'true' }, icon('check')),
          h('span', { class: 'setting-name' }, m === 'direct' ? t('settings.aimDirect') : t('settings.aimSlingshot')),
          h('small', { class: 'setting-desc' }, m === 'direct' ? t('settings.aimDirectDesc') : t('settings.aimSlingshotDesc'))))),
          toggle('bolt', t('settings.fastFlight'), t('settings.fastFlightDesc'), 'fastFlight'),
          toggle('armory', t('settings.leftHanded'), t('settings.leftHandedDesc'), 'leftHanded')),
        section(t('settings.combat'),
          toggle('shake', t('settings.shake'), t('settings.shakeDesc'), 'shake'),
          toggle('number', t('settings.damageNumbers'), t('settings.damageNumbersDesc'), 'damageNumbers'),
          toggle('chart', t('settings.damageMeter'), t('settings.damageMeterDesc'), 'damageMeter'),
          toggle('eye', t('settings.reduceFlashes'), t('settings.reduceFlashesDesc'), 'reduceFlashes'),
          canVibrate ? toggle('vibrate', t('settings.haptics'), t('settings.hapticsDesc'), 'haptics') : null),
        section(t('settings.graphics'), h('div', { class: 'aim-modes', role: 'group', 'aria-label': t('settings.graphics') },
          (['auto', 'high', 'balanced', 'low'] as const).map((m) => {
            const name = { auto: 'Auto', high: 'High', balanced: 'Balanced', low: 'Low' }[m];
            return h('button', {
              type: 'button', class: 'aim-option', 'data-graphics': m, 'aria-pressed': String(s.graphics === m),
              onclick: (e: MouseEvent) => {
                if (s.graphics === m) return;
                this.click(); s.graphics = m; apply();
                for (const button of (e.currentTarget as HTMLElement).parentElement!.querySelectorAll<HTMLButtonElement>('button'))
                  button.setAttribute('aria-pressed', String(button.dataset.graphics === m));
                feedback(e.currentTarget as HTMLElement);
              },
            },
            h('span', { class: 'aim-check', 'aria-hidden': 'true' }, icon('check')),
            h('span', { class: 'setting-name' }, t(`settings.gfx${name}` as UiKey)),
            h('small', { class: 'setting-desc' }, t(`settings.gfx${name}Desc` as UiKey)));
          }))),
        section(t('settings.system'), toggle('bug', t('settings.debug'), t('settings.debugDesc'), 'debug')),
        h('div', { class: 'settings-footer' },
          h('button', {
            class: 'danger',
            onclick: () => {
              this.confirmAction(t('settings.resetTitle'), t('settings.resetMessage'), t('settings.erase'), () => {
                const settings = { ...s };
                Object.assign(this.p, defaultProfile(), { settings });
                this.talentState = newTalentState();
                this.armoryIndex = -1;
                this.game.save();
                this.home();
              }, () => this.root.querySelector<HTMLButtonElement>('.settings-footer button')?.focus({ preventScroll: true }), t('common.cancel'));
            },
          }, t('settings.reset'))),
        h('div', { class: 'settings-help' }, t('settings.help')),
      ),
    ));
  }

  // ------------------------------------------------------------------ in-run HUD
  beginRun(w: World): void {
    // Returning to the run from a page above it (Settings, the end-run prompt) finds it paused.
    const restore = () => {
      if (!this.game.paused) { this.game.resume(); return; }
      this.clearScreen();
      this.game.pause();
    };
    const options = {
      valid: () => this.game.world === w,
      guard: {
        when: () => this.game.world === w,
        // Pause is a mode of the run entry, not a page: Back pauses and Back resumes, and
        // neither adds history (an entry added in answer to Back would be skippable in Chromium).
        // Banish targeting is a sub-mode of the upgrade choice: Back leaves it before pausing.
        act: (direct: boolean) => {
          if (this.overlay?.dataset.view === 'planner' && w.state === 'levelup') {
            this.click();
            this.levelUp(w);
          } else if (this.banishMode && w.state === 'levelup' && this.overlay?.dataset.view === 'upgrade') {
            this.banishMode = false;
            this.click();
            this.levelUp(w);
          } else if (direct && this.game.paused) this.game.resume();
          else this.game.pause();
        },
      },
    };
    // Keep two guarded entries even for First Contact/Daily, which start from Home.
    // Two queued browser Back presses must stay in this document until popstate runs.
    this.navigation.view('run-boundary', restore, options);
    this.navigation.view('run', restore, options);
    this.hud();
  }

  hud(): void {
    this.closeOverlay();
    this.clearScreen();
    cancelWithin(this.hudEl); this.hudEl?.remove();
    this.root.toggleAttribute('data-left-handed', this.p.settings.leftHanded);
    const pause = h('button', { class: 'hudbtn pause-btn', 'aria-label': t('hud.pause'), onclick: () => { this.click(); this.navigation.hold(); this.game.pause(); } }, icon('pause'));
    const surge = h('button', { class: 'surge', 'aria-label': t('hud.surge'), title: t('hud.surgeTitle'), onclick: () => this.game.world?.activateSurge() },
      h('span', { class: 'surge-face' }, icon('bolt'), h('b', { class: 'surge-text' }, t('hud.surgeLabel')))) as HTMLButtonElement;
    const recall = h('button', { class: 'recall', 'aria-label': t('hud.recall'), title: t('hud.recallTitle', { n: fmtSeconds(this.game.world?.build.stats.recallCooldown ?? 10) }), onclick: () => this.game.world?.activateRecall() },
      h('span', { class: 'recall-icon', 'aria-hidden': 'true' }, icon('recall')), h('span', { class: 'recall-label' }, t('hud.recallLabel')), h('small', {}, t('hud.ready'))) as HTMLButtonElement;
    this.surgeBtn = surge;
    this.updateRelayHud = undefined;
    this.recallBtn = recall;
    const telemetry = h('div', { class: 'compact-telemetry' },
      h('div', { class: 'compact-main' },
        h('div', {}, h('small', {}, t('hud.hull')), h('b', { class: 'compact-hull' })),
        h('div', {}, h('small', {}, t('hud.run')), h('b', { class: 'compact-run' })),
        h('div', {}, h('small', {}, t('hud.combo')), h('b', { class: 'compact-combo' })),
        h('div', {}, h('small', {}, t('hud.resonance')), h('b', { class: 'compact-signal' })),
        this.game.world?.payload.kind && this.game.world.payload.kind !== 'none' ?
          h('div', {}, h('small', {}, t(`payload.${this.game.world.payload.kind}`)), h('b', { class: 'compact-payload' })) : null),
      h('div', { class: 'compact-details' },
        h('div', {}, h('small', {}, t('hud.runDetails')), h('b', { class: 'compact-level' })),
        h('div', {}, h('small', {}, t(this.game.world?.trial ? 'relay.today' : 'hud.event')), h('b', { class: 'compact-event' })),
        h('div', {}, h('small', {}, t(this.game.world?.trial ? 'arcade.result.score' : 'hud.boss')), h('b', { class: 'compact-boss' })),
        h('div', {}, h('small', {}, t(this.game.world?.trial ? 'trial.title' : 'hud.nextUpgrade')), h('div', { class: 'compact-xp' }, h('span')))));
    this.compactTelemetry = telemetry;
    this.meterBtn = h('button', {
      class: 'hudbtn meter-btn', 'aria-label': t('hud.damageMeter'), title: t('hud.damageMeter'), 'aria-pressed': String(this.p.settings.damageMeter),
      onclick: () => { this.click(); this.toggleDamageMeter(); },
    }, icon('chart')) as HTMLButtonElement;
    this.liveMeter.el.hidden = !this.p.settings.damageMeter;
    this.liveMeter.refresh(this.game.world);
    if (this.game.world?.arcade) {
      // Arcade boards have no Surge, damage meter or hull telemetry: Pause and Recall (end the shot or volley) only.
      this.surgeBtn = null;
      this.meterBtn = null;
      this.compactTelemetry = null;
      this.liveMeter.el.hidden = true;
      // Rebound has no Recall either: calling the ball home would throw it away.
      if (this.game.world.arcade.kind === 'rebound') this.recallBtn = null;
      const relay = this.game.world.arcade;
      if (relay instanceof RelayRun) {
        this.recallBtn = null;
        const boost = h('button', { class: 'recall relay-boost', title: t('relay.risk'), 'aria-label': t('relay.risk'),
          'aria-pressed': 'false', onclick: () => { this.click(); relay.toggleBoost(); } },
          h('b', {}, '×' + formatNum(2)), h('span', {}, t('relay.boost'))) as HTMLButtonElement;
        const ghost = relay.ghost.length ? h('button', { class: 'recall relay-ghost', 'aria-pressed': 'true',
          onclick: () => { this.click(); relay.ghostVisible = !relay.ghostVisible; } },
          h('b', {}, t('relay.ghost')), h('span')) : null;
        this.updateRelayHud = () => {
          const disabled = !relay.canFire() || !!relay.boostedBoard;
          if (boost.disabled !== disabled) boost.disabled = disabled;
          if (boost.getAttribute('aria-pressed') !== String(relay.armed)) boost.setAttribute('aria-pressed', String(relay.armed));
          if (!ghost) return;
          if (ghost.getAttribute('aria-pressed') !== String(relay.ghostVisible)) ghost.setAttribute('aria-pressed', String(relay.ghostVisible));
          if (ghost.dataset.board !== String(relay.board)) {
            ghost.dataset.board = String(relay.board);
            ghost.lastElementChild!.textContent = formatNum(relay.ghost[relay.board - 1].score);
          }
        };
        this.updateRelayHud();
        this.hudEl = h('div', { class: 'game-hud arcade-hud' }, pause, boost, ghost);
      } else this.hudEl = h('div', { class: 'game-hud arcade-hud' }, pause, this.recallBtn);
    } else this.hudEl = h('div', { class: 'game-hud' }, this.liveMeter.el, pause, this.meterBtn, surge, recall, telemetry);
    this.root.append(this.hudEl);
    enter(this.hudEl, 'hud', 0);
    revealItems(this.hudEl);
  }

  hideHud(): void {
    this.updateRelayHud = undefined;
    retire(this.hudEl, 'hud', 0);
    cancelWithin(this.hudEl);
    this.hudEl?.remove();
    this.hudEl = null;
    this.surgeBtn = null;
    this.recallBtn = null;
    this.compactTelemetry = null;
    this.meterBtn = null;
    this.hint(null);
    this.guideHand(false);
  }

  /** Shows or hides the live damage meter; the choice is saved with the other settings. */
  toggleDamageMeter(): void {
    const s = this.p.settings;
    s.damageMeter = !s.damageMeter;
    this.game.save();
    this.meterBtn?.setAttribute('aria-pressed', String(s.damageMeter));
    this.liveMeter.el.hidden = !s.damageMeter;
    if (s.damageMeter) this.liveMeter.refresh(this.game.world);
  }

  updateHud(w: World): void {
    this.updateRelayHud?.();
    if (w.arcade && this.recallBtn) this.updateRecall(w);
    if (!this.surgeBtn) return;
    if (this.p.settings.damageMeter) this.liveMeter.update(w);
    const frac = w.surge.charge / w.surge.max;
    this.surgeBtn.style.setProperty('--p', `${Math.round(frac * 100)}%`);
    const ready = w.canSurge();
    const wasReady = this.surgeBtn.classList.contains('ready');
    const disabled = !ready || !this.game.controlsEnabled;
    if (this.surgeBtn.disabled !== disabled) this.surgeBtn.disabled = disabled;
    this.surgeBtn.classList.toggle('ready', ready);
    this.surgeBtn.classList.toggle('active', w.surge.active > 0);
    if (ready !== wasReady && ready) { feedback(this.surgeBtn); this.game.haptic('ready'); }
    const label = this.surgeBtn.querySelector('.surge-text')!;
    const text = localizeDigits(w.surge.active > 0 ? t('hud.surgeActive') : ready ? t('hud.surgeReady') : `${Math.floor(frac * 100)}%`);
    if (label.textContent !== text) label.textContent = text;
    if (this.recallBtn) this.updateRecall(w);
    if (this.compactTelemetry && this.root.hasAttribute('data-compact-hud')) {
      const signal = w.resonance.overdrive > 0 ? t('hud.overdrive', { n: Math.ceil(w.resonance.overdrive) }) :
        w.resonance.nodes.length ? t('hud.circuit', { lit: w.resonance.lit, n: Math.ceil(w.resonance.remaining) }) : t('hud.in', { n: Math.max(0, Math.ceil(w.resonance.cooldown)) });
      const bosses = w.enemies.filter(e => e.alive && e.boss);
      const bossHp = bosses.reduce((sum, e) => sum + e.hp, 0), bossMax = bosses.reduce((sum, e) => sum + e.maxHp, 0);
      const labels: Record<string, string> = {
        hull: `${formatNum(Math.ceil(w.hp))} / ${formatNum(w.maxHp)}`,
        run: formatTime(w.trial ? Math.ceil(w.trial.left) : w.time),
        combo: `${formatNum(w.combo.count)}×`, signal,
        ...(w.payload.kind !== 'none' ? { payload: w.payload.ready ? t(w.cfg.reservePayload && !w.isPowerWindow() ? 'payload.gold' : 'payload.ready') :
          t('hud.in', { n: Math.ceil(w.payload.remaining) }) } : {}),
        level: w.trial ? t('trial.wave', { n: Math.min(3, 1 + Math.floor(w.time / 20)) }) : t('hud.level', { level: w.level, kills: formatNum(w.run.kills) }),
        event: w.trial ? (w.trial.delta === null ? '—' : w.trial.paceLabel()) : w.event ? t('hud.eventTimer', { name: EVENT_MAP[w.event.id].name, n: Math.ceil(w.event.dur - w.event.t) }) : t('hud.clear'),
        boss: w.trial ? formatScore(w.trial.score) : w.director.bossActive ? t('hud.bossHp', { name: BOSS_MAP[w.director.bossId]?.name ?? t('hud.boss'), pct: Math.ceil(bossHp / (bossMax || 1) * 100) }) :
          t('hud.bossIn', { time: formatTime(Math.max(0, w.director.bossTime - w.time)) }),
      };
      for (const [key, raw] of Object.entries(labels)) {
        const el = this.compactTelemetry.querySelector(`.compact-${key}`)!, value = localizeDigits(raw);
        if (el.textContent !== value) el.textContent = value;
      }
      const xp = this.compactTelemetry.querySelector('.compact-xp > span') as HTMLElement;
      xp.style.width = `${Math.min(100, (w.trial ? w.time / 60 : w.xp / w.xpNext) * 100)}%`;
    }
  }

  private updateRecall(w: World): void {
    const btn = this.recallBtn;
    if (!btn) return;
    const disabled = !w.canRecall() || !this.game.controlsEnabled;
    const parry = !disabled && w.canParry();
    if (parry !== btn.classList.contains('parry')) {
      btn.classList.toggle('parry', parry);
      btn.querySelector('.recall-icon')!.replaceChildren(icon(parry ? 'pact' : 'recall'));
      btn.setAttribute('aria-label', t(parry ? 'hud.parryAction' : 'hud.recall'));
    }
    if (btn.disabled !== disabled) btn.disabled = disabled;
    btn.style.setProperty('--recall-p', `${(1 - w.recallCooldown / w.build.stats.recallCooldown) * 100}%`);
    const small = btn.querySelector('small')!;
    const status = localizeDigits(parry ? t('hud.parry') : w.recallCooldown > 0 ? t('hud.seconds', { n: Math.ceil(w.recallCooldown) }) : w.canRecall() ? t('hud.ready') : t('hud.noBalls'));
    if (small.textContent !== status) small.textContent = status;
  }

  hint(text: string | null): void {
    if (!text) {
      retire(this.hintEl, 'notice', 0);
      cancelWithin(this.hintEl);
      this.hintEl?.remove();
      this.hintEl = null;
      return;
    }
    if (this.hintEl?.textContent === localizeDigits(text)) return;
    retire(this.hintEl, 'notice', 0);
    cancelWithin(this.hintEl);
    this.hintEl?.remove();
    this.hintEl = h('div', { class: 'hint', role: 'status' }, icon('info'), h('span', {}, text));
    this.root.append(this.hintEl);
    enter(this.hintEl, 'notice', 0);
  }

  /** First Contact shows a ghost hand dragging from the launcher until the first shot. */
  guideHand(show: boolean, slingshot = false): void {
    if (!show) { this.handEl?.remove(); this.handEl = null; return; }
    if (this.handEl?.dataset.mode === (slingshot ? 'slingshot' : 'direct')) return;
    this.handEl?.remove();
    this.handEl = h('div', { class: `guide-hand ${slingshot ? 'slingshot' : ''}`, 'aria-hidden': 'true', 'data-mode': slingshot ? 'slingshot' : 'direct' },
      h('span', { class: 'guide-trail' }), h('span', { class: 'guide-finger' }));
    this.root.append(this.handEl);
  }

  // ------------------------------------------------------------------ level up
  private buildStrip(w: World, cls = ''): HTMLElement {
    const entries = [...w.build.upgrades.entries()];
    return h('div', { class: `build-strip ${cls}`.trim(), 'aria-label': t('pause.upgrades') },
      entries.length ? entries.map(([id, lv]) => h('span', { class: `build-chip ${UPGRADE_MAP[id].rarity}`, title: `${UPGRADE_MAP[id].name} ${lv}` },
        h('span', { class: 'build-chip-icon' }, UPGRADE_MAP[id].icon), h('b', {}, String(lv))))
        : h('span', { class: 'build-empty' }, t('levelup.emptyBuild')),
      [...w.build.evolutions].map(id => h('span', { class: 'build-chip evolution', title: EVOLUTION_MAP[id].name }, h('span', { class: 'build-chip-icon' }, EVOLUTION_MAP[id].icon))),
      w.build.relics.map(id => h('span', { class: `build-chip relic ${RELIC_MAP[id].rarity}`, title: RELIC_MAP[id].name }, h('span', { class: 'build-chip-icon' }, RELIC_MAP[id].icon))));
  }

  /** A relic cache: pick one of three relics (no rerolls), or take coins instead. */
  private relicDraft(w: World): void {
    const fresh = this.overlay?.dataset.view !== 'relic';
    const card = (o: Offer, i: number) => {
      if (o.kind !== 'relic') return null;
      const r = RELIC_MAP[o.id];
      const color = r.cursed ? '#ff5d73' : RELIC_COLOR[r.rarity];
      return h('button', { class: `offer relic-offer ${r.rarity} ${r.cursed ? 'cursed' : ''}`, style: `--i:${i};--c:${color}`, onclick: () => this.pick(w, o, overlay) },
        h('span', { class: 'offer-gem', 'aria-hidden': 'true' }),
        h('span', { class: 'oicon' }, r.icon),
        h('span', { class: 'obody' },
          h('span', { class: 'okicker', style: `color:${color}` }, `${t(`relic.${r.rarity}` as UiKey)}${r.cursed ? ` · ${t('relic.cursed')}` : ''}`),
          h('span', { class: 'oname' }, r.name),
          h('span', { class: 'odesc' }, richText(r.desc))));
    };
    const peek = h('button', { class: 'draft-action peek-btn', 'aria-label': t('levelup.peek'), title: t('levelup.peek') }, icon('eye'), h('span', {}, t('levelup.peekShort')));
    const hold = (on: boolean) => overlay.classList.toggle('peeking', on);
    peek.addEventListener('pointerdown', (e) => { e.preventDefault(); hold(true); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) peek.addEventListener(type, () => hold(false));
    peek.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true); } });
    peek.addEventListener('keyup', () => hold(false));
    const skip = h('button', { class: 'draft-action ghost', 'aria-label': t('relic.skipLabel'), title: t('relic.skipLabel'), onclick: () => this.pick(w, { kind: 'coins' }, overlay) },
      icon('coin'), h('span', {}, t('relic.skip')));
    const overlay: HTMLElement = h('div', { class: 'levelup draft relic-draft', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('relic.kicker') },
      h('div', { class: 'draft-head' },
        h('div', { class: 'draft-kicker' }, icon('star'), t('relic.kicker'), w.build.relics.length ? h('span', { class: 'draft-queue' }, t('relic.owned', { n: w.build.relics.length })) : null),
        h('div', { class: 'lvtitle' }, t('relic.title')),
        // A cache that opens the run (Relic Cache, Grand Unification) has no build to show yet.
        w.build.upgrades.size || w.build.relics.length ? this.buildStrip(w) : null),
      h('div', { class: 'col offer-list' }, w.offers.map(card)),
      h('div', { class: 'offer-actions' }, peek, skip));
    if (fresh) {
      overlay.setAttribute('data-arming', '');
      setTimeout(() => overlay.removeAttribute('data-arming'), DRAFT_ARM_MS);
      this.dealSound(w);
      this.game.haptic('levelup');
    }
    this.showOverlay(overlay, 'relic');
  }

  private planProgress(w: World, id: string): string {
    let have = 0, need = 0;
    for (const r of EVOLUTION_MAP[id].recipe) {
      const n = w.build.recipeLevel(r.level);
      have += Math.min(n, w.build.level(r.id));
      need += n;
    }
    return have === need ? t('plan.ready') : `${have}/${need}`;
  }

  private planner(w: World, plans: string[]): void {
    const back = () => { this.click(); this.levelUp(w); };
    const choose = (id?: string) => {
      if (this.game.world !== w || this.overlay?.dataset.view !== 'planner') return;
      if (w.focusEvolution(id)) back();
    };
    const progress = (id: string) => {
      if (id === w.evolutionFocus) return 2;
      const recipe = EVOLUTION_MAP[id].recipe;
      return recipe.reduce((s, r) => s + Math.min(1, w.build.level(r.id) / w.build.recipeLevel(r.level)), 0) / recipe.length;
    };
    const panel = h('div', { class: 'levelup planner', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('plan.title') },
      h('div', { class: 'topbar' }, iconButton('back', t('common.back'), back), h('h2', {}, t('plan.title')),
        w.evolutionFocus ? h('button', { class: 'small-btn plan-clear', onclick: () => choose() }, t('plan.clear')) : null),
      h('p', { class: 'sheet-intro' }, t('plan.tip')),
      h('div', { class: 'scroll plan-list' }, plans.slice().sort((a,b) => progress(b) - progress(a)).map(id => {
        const evo = EVOLUTION_MAP[id];
        const on = w.evolutionFocus === id;
        return h('button', { class: 'plan-card', 'aria-pressed': String(on), 'data-plan': id, style: '--ink:' + evo.color,
          onclick: () => choose(on ? undefined : id) },
          h('span', { class: 'plan-name' }, evo.icon, h('b', {}, evo.name), on ? icon('check') : null, h('strong', {}, this.planProgress(w, id))),
          h('span', { class: 'plan-desc' }, richText(evo.desc)),
          h('span', { class: 'plan-parts' }, evo.recipe.map(r => {
            const need = w.build.recipeLevel(r.level), have = Math.min(need, w.build.level(r.id));
            return h('span', { class: have === need ? 'met' : '' }, UPGRADE_MAP[r.id].name, ' ', h('b', { class: 'num' }, `${have}/${need}`));
          })));
      })));
    this.showOverlay(panel, 'planner');
    panel.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  levelUp(w: World): void {
    if (w.draft === 'relic') { this.relicDraft(w); return; }
    const plans = w.plans();
    const focus = w.evolutionFocus ? EVOLUTION_MAP[w.evolutionFocus] : undefined;
    const freeSlots = MAX_DISTINCT_UPGRADES + w.sigils.slots - w.build.upgrades.size;
    const missing = focus?.recipe.filter(r => !w.build.level(r.id)).length ?? 0;
    const fresh = this.overlay?.dataset.view !== 'upgrade';
    const card = (o: Offer, i: number) => {
      const style = `--i:${i}`;
      if (o.kind === 'evolution') {
        const e = EVOLUTION_MAP[o.id];
        return h('button', { class: 'offer evolution legendary', style: `${style};--c:${e.color}`, disabled: this.banishMode, onclick: () => this.pick(w, o, overlay) },
          h('span', { class: 'offer-gem', 'aria-hidden': 'true' }),
          h('span', { class: 'oicon' }, e.icon),
          h('span', { class: 'obody' },
            h('span', { class: 'okicker' }, t('levelup.evolutionKicker')),
            h('span', { class: 'oname', style: `color:${e.color}` }, t('levelup.evolve', { name: e.name })),
            h('span', { class: 'odesc' }, richText(e.desc))));
      }
      if (o.kind !== 'upgrade') {
        return h('button', { class: 'offer utility', style, disabled: this.banishMode, onclick: () => this.pick(w, o, overlay) },
          h('span', { class: 'offer-gem', 'aria-hidden': 'true' }),
          h('span', { class: 'oicon' }, o.kind === 'heal' ? icon('heart') : icon('coin')),
          h('span', { class: 'obody' }, h('span', { class: 'oname' }, o.kind === 'heal' ? t('levelup.repair') : t('levelup.salvage')),
            h('span', { class: 'odesc' }, richText(o.kind === 'heal' ? t('levelup.repairDesc') : t('levelup.salvageDesc')))));
      }
      const u = UPGRADE_MAP[o.id];
      const syn = previewSynergies(w.build, o.id);
      const feeds = feedsEvolutions(o.id).filter(id => plans.includes(id) &&
        EVOLUTION_MAP[id].recipe.some(r => r.id === o.id && w.build.level(r.id) < w.build.recipeLevel(r.level)));
      const focused = focus && feeds.includes(focus.id);
      const blocks = focus && ((this.banishMode && focused) || (!this.banishMode && !focused && o.level === 1 && missing === freeSlots));
      const hints: HTMLElement[] = [];
      for (const s of syn) {
        const sd = SYNERGY_MAP[s];
        const known = w.seen.synergies.has(s) || sd.tier === 'known';
        hints.push(h('span', { class: 'ohint synergy' }, known ? t('levelup.activates', { icon: sd.icon, name: sd.name }) : t('levelup.hidden')));
      }
      if (blocks) hints.push(h('span', { class: 'ohint blocked' }, t('plan.block')));
      else if (focused && focus) hints.unshift(h('span', { class: 'ohint focused' }, icon('codex'), focus.name, ' +1'));
      else if (!focus && feeds.length) {
        hints.push(h('span', { class: 'ohint evolution-hint' }, icon('codex'), EVOLUTION_MAP[feeds[0]].name,
          feeds.length > 1 ? ' +' + (feeds.length - 1) : null));
      }
      const max = w.build.maxLevel(o.id);
      return h('button', {
        class: `offer ${u.rarity} ${focused ? 'is-focus' : ''} ${this.banishMode ? 'banish-mode' : ''} ${hints.length ? 'has-hint' : ''}`, style,
        onclick: () => {
          if (this.banishMode) {
            this.banishMode = false;
            this.game.audio.play('shieldbreak');
            w.banish(o.id);
          } else this.pick(w, o, overlay);
        },
      },
      h('span', { class: 'offer-gem', 'aria-hidden': 'true' }),
      h('span', { class: 'oicon' }, u.icon),
      h('span', { class: 'obody' },
        h('span', { class: 'ohead' }, h('span', { class: 'oname' }, u.name),
          o.level === 1 ? h('span', { class: 'olv new' }, t('levelup.new')) : h('span', { class: 'olv', 'aria-label': t('levelup.level', { level: o.level, max }) }, pips(o.level - 1, max, true))),
        h('span', { class: 'odesc' }, richText(u.desc(o.level))),
        hints.length ? h('span', { class: 'ohints' }, hints) : null,
        h('span', { class: 'otags' }, t('levelup.tags', { rarity: rarityLabel(u.rarity), tags: u.tags.map(tagLabel).join(' · ') }))));
    };
    const tutorial = w.cfg.tutorial && w.levelUps === 0;
    const queued = Math.max(0, w.pendingLevels - 1);
    const reroll = h('button', {
      class: 'draft-action', disabled: w.rerolls <= 0,
      onclick: () => {
        if (performance.now() < this.rerollLockedUntil) return;
        this.rerollLockedUntil = performance.now() + 350;
        this.click(); if (w.reroll()) this.dealSound(w);
      },
    }, icon('reroll'), h('span', {}, t('levelup.rerollShort')), h('b', {}, String(w.rerolls)));
    const banish = w.banishes > 0 || w.flags.has('banish') ? h('button', {
      class: `draft-action ${this.banishMode ? 'danger' : ''}`, disabled: w.banishes <= 0,
      onclick: () => { this.click(); this.banishMode = !this.banishMode; this.levelUp(w); },
    }, icon('banish'), h('span', {}, this.banishMode ? t('levelup.tapCard') : t('levelup.banishShort')), this.banishMode ? null : h('b', {}, String(w.banishes))) : null;
    const peek = h('button', { class: 'draft-action peek-btn', 'aria-label': t('levelup.peek'), title: t('levelup.peek') }, icon('eye'), h('span', {}, t('levelup.peekShort')));
    const hold = (on: boolean) => overlay.classList.toggle('peeking', on);
    peek.addEventListener('pointerdown', (e) => { e.preventDefault(); hold(true); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) peek.addEventListener(type, () => hold(false));
    peek.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true); } });
    peek.addEventListener('keyup', () => hold(false));
    const skip = h('button', { class: 'draft-action ghost', 'aria-label': t('levelup.skipLabel'), title: t('levelup.skipLabel'), onclick: () => this.pick(w, { kind: 'coins' }, overlay) },
      icon('skip'), h('span', {}, t('levelup.skip')));
    const overlay: HTMLElement = h('div', { class: `levelup draft skill-draft ${this.banishMode ? 'banishing' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('levelup.kicker') },
      h('div', { class: 'draft-head' },
        h('div', { class: 'draft-kicker' }, icon('arrowUp'), t('levelup.kicker'), queued ? h('span', { class: 'draft-queue' }, t('levelup.queue', { n: queued })) : null),
        h('div', { class: 'draft-title-row' },
          h('div', { class: 'lvtitle' }, w.cfg.rally && w.levelUps === 0 ? t('rally.draft') : t('levelup.title', { n: Math.max(1,w.level - w.pendingLevels + 1) })),
          plans.length ? h('button', { class: 'plan-open', disabled: this.banishMode, onclick: () => {
            if (overlay.hasAttribute('data-arming')) return;
            this.click(); this.planner(w, plans);
          } }, icon('codex'), h('span', {}, focus ? focus.name : t('plan.title')),
          focus ? h('b', {}, this.planProgress(w, focus.id)) : null) : null),
        this.buildStrip(w)),
      tutorial ? h('div', { class: 'draft-tip' }, icon('info'), t('levelup.tutorial')) : null,
      h('div', { class: 'col offer-list' }, w.offers.map(card)),
      h('div', { class: 'offer-actions' }, reroll, banish, peek, skip),
    );
    if (fresh) {
      // A tap meant for the board must not pick a card the instant the draft opens.
      overlay.setAttribute('data-arming', '');
      setTimeout(() => overlay.removeAttribute('data-arming'), DRAFT_ARM_MS);
      this.dealSound(w);
      this.game.haptic('levelup');
    }
    this.showOverlay(overlay, 'upgrade');
  }

  /** Cards land one after another with a rising pitch; a legendary or evolution adds a chime. */
  private dealSound(w: World): void {
    w.offers.forEach((o, i) => setTimeout(() => this.game.audio.play('pickup', 1 + i * 0.14, 0.7), 70 + i * 90));
    if (w.offers.some(o => o.kind === 'evolution' || (o.kind === 'upgrade' && ['epic', 'legendary'].includes(UPGRADE_MAP[o.id].rarity))))
      setTimeout(() => this.game.audio.play('synergy', 1.2, 0.5), 340);
  }

  pickNumber(n: number): boolean {
    const draft = this.overlay;
    if (!draft?.matches('.draft:not([data-arming]):not(.peeking)') || this.banishMode) return false;
    const btn = draft.querySelectorAll<HTMLButtonElement>('.offer')[n - 1];
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }

  private pick(w: World, o: Offer, overlay?: HTMLElement): void {
    if (overlay?.hasAttribute('data-arming')) return;
    this.banishMode = false;
    this.game.audio.play('select');
    this.closeOverlay();
    this.game.onOfferChosen(o);
  }

  // ------------------------------------------------------------------ pause
  pauseMenu(w: World): void {
    if (w.arcade) {
      this.arcadePause(w);
      return;
    }
    // Balls include milestone balls, which are not an upgrade stat.
    const st = { ...w.build.stats, maxBalls: w.maxBallsAllowed() };
    const keys: StatKey[] = ['damage', 'critChance', 'critMult', 'speed', 'maxBalls', 'pierce', 'burnChance', 'chillChance', 'chainChance', 'explosionChance', 'splitChance', 'bleedChance', 'lifesteal', 'maxHp', 'armor'];
    const core = CORE_MAP[w.cfg.core];
    const guide = (title: string, text: string) => h('div', { class: 'combat-guide' }, h('b', {}, title), h('p', {}, text));
    const overlay = h('div', { class: 'levelup pause-overlay' },
      h('div', { class: 'pause-head' },
        h('div', { class: 'lvtitle' }, t('pause.title')),
        h('div', { class: 'pause-run' }, w.trial ? t('trial.title') + ' · ' + formatTime(Math.ceil(w.trial.left)) + ' · ' + formatScore(w.trial.score) : t('pause.runLine', { arena: w.arena.name, difficulty: w.gauntlet ? t('home.gauntletTag', { difficulty: w.diff.name }) : w.depth ? t('home.depthTag', { n: w.depth }) : w.rift ? w.rift.name : w.asc.size ? t('home.ascensionTag', { difficulty: w.diff.name, n: w.asc.size }) : w.diff.name, time: formatTime(w.time), level: w.level, kills: formatNum(w.run.kills) }))),
      h('div', { class: 'scroll pause-body' },
        w.cfg.technique ? guide(t('path.active', { name:t(`path.${w.cfg.technique}`) }), t(`path.${w.cfg.technique}Desc`)) : null,
        w.trial ? guide(t('trial.tip'), t('trial.hunt') + ' ' + t('trial.rules')) : null,
        w.cfg.expedition ? guide(t('exp.leg', { n: w.cfg.expedition.leg }), w.cfg.pacts.map(id => PACT_MAP[id].name + ' · ' + PACT_MAP[id].desc).join(' ')) : null,
        // A Descent depth's Afflictions stay readable mid-run.
        w.afflictions.size || w.rift?.pacts.length ? h('div', { class: 'build-tags pause-afflictions', 'aria-label': t('pause.afflictions') },
          (w.rift?.pacts ?? []).map(id => PACT_MAP[id]).filter(Boolean).map(pc => h('span', { class: 'tag affliction', title: pc.desc }, `${pc.icon} ${pc.name}`)),
          [...w.afflictions].map(id => h('span', { class: 'tag affliction', title: AFFLICTION_MAP[id].desc }, `${AFFLICTION_MAP[id].icon} ${AFFLICTION_MAP[id].name}`))) : null,
        h('div', { class: 'buildcard', style: `--core:${core.color}` },
          h('div', { class: 'buildcard-head' }, orb(core.color, 'small'), h('div', {}, h('small', {}, t('pause.currentBuild')), h('div', { class: 'buildname' }, this.game.buildName()))),
          this.buildStrip(w, 'wrap'),
          [...w.build.synergies].length || w.build.evolutions.size ? h('div', { class: 'build-tags' },
            [...w.build.evolutions].map(id => h('span', { class: 'tag evo', style: `--c:${EVOLUTION_MAP[id].color}`, title: EVOLUTION_MAP[id].desc }, `${EVOLUTION_MAP[id].icon} ${EVOLUTION_MAP[id].name}`)),
            [...w.build.synergies].map(id => h('span', { class: 'tag syn', title: SYNERGY_MAP[id].desc }, `${SYNERGY_MAP[id].icon} ${SYNERGY_MAP[id].name}`))) : null,
          w.build.relics.length ? h('div', { class: 'build-tags relics-line' }, w.build.relics.map(id =>
            h('span', { class: `tag relic ${RELIC_MAP[id].cursed ? 'cursed' : ''}`, style: `--c:${RELIC_COLOR[RELIC_MAP[id].rarity]}`, title: RELIC_MAP[id].desc }, `${RELIC_MAP[id].icon} ${RELIC_MAP[id].name}`))) : null),
        h('div', { class: 'stat-grid' }, keys.filter((k) => st[k] > 0 && STAT_FORMATS[k]).map((k) => statTile(statLabel(k), STAT_FORMATS[k]!(st[k])))),
        sectionTitle(t('pause.damage')),
        damageReport(w.damageReport(), w.time),
        talentSpent(w.talents) ? h('div', { class: 'build-tags talents-line' }, TALENTS.filter(tl => w.talents[tl.id]).map(tl =>
          h('span', { class: 'tag', title: tl.desc(w.talents[tl.id]) }, t('pause.talentChip', { icon: tl.icon, name: tl.name, rank: w.talents[tl.id], max: tl.maxRank })))) : null,
        h('details', { class: 'manual' },
          h('summary', {}, icon('info'), t('pause.manual')),
          w.payload.kind !== 'none' ? guide(t(`payload.${w.payload.kind}`), t('payload.intro') + ' ' + t(`payload.${w.payload.kind}Desc`)) : null,
          guide(t('pause.precision'), t('pause.precisionDesc')),
          !w.trial ? guide(t('pause.redirect'), t('pause.redirectDesc')) : null,
          guide(t('pause.powerShot'), t('pause.powerShotDesc')),
          guide(t('fx.powerBank'), t('pause.bankDesc')),
          guide(t('pause.resonance'), t('pause.resonanceDesc')),
          guide(t('pause.recallSurge'), t('pause.recallSurgeDesc', { n: fmtSeconds(w.build.stats.recallCooldown) })))),
      h('div', { class: 'col overlay-actions' },
        h('button', { class: 'primary big', onclick: () => { this.click(); this.game.resume(); } }, icon('play'), t('pause.resume')),
        h('div', { class: 'row' },
          h('button', { style: 'flex:1', onclick: () => { this.click(); this.settings(); } }, icon('gear'), t('pause.settings')),
          // Returning to the Pause entry already re-renders the menu; cancelling only restores focus.
          h('button', { class: 'danger', style: 'flex:1', onclick: () => this.confirmAction(t('pause.endTitle'), t('pause.endMessage'), t('pause.endRun'), () => this.game.abandonRun(),
            () => this.root.querySelector<HTMLButtonElement>('.pause-overlay .overlay-actions .danger')?.focus({ preventScroll: true })) }, icon('flag'), t('pause.abandon')),
        ),
      ),
    );
    this.showOverlay(overlay, 'pause');
  }

  private arcadePause(w: World): void {
    const a = w.arcade!;
    const guide = (title: string, text: string) => h('div', { class: 'combat-guide' }, h('b', {}, title), h('p', {}, text));
    const line = a instanceof RelayRun ? t('relay.board', { n: a.board }) : a instanceof TrickshotRun
      ? t('arcade.pause.stage', { name: a.stage.name, n: Math.min(a.stage.shots, a.shotsUsed + 1), max: a.stage.shots })
      : a instanceof SiegeRun ? t('arcade.pause.siege', { n: Math.max(1, a.turn - 1), balls: a.balls })
        : a instanceof ReboundRun ? t('arcade.pause.rebound', { n: a.wave, lives: a.lives }) : '';
    const restart = () => {
      this.click();
      const mode = a.kind;
      const stage = a instanceof TrickshotRun ? a.stage.id : undefined;
      // Restarting ends this attempt as abandoning would: a Siege still pays the turns it held (announced by a toast).
      this.game.restartArcade(mode, stage);
    };
    const overlay = h('div', { class: 'levelup pause-overlay arcade-pause' },
      h('div', { class: 'pause-head' },
        h('div', { class: 'lvtitle' }, t('pause.title')),
        h('div', { class: 'pause-run' }, line)),
      h('div', { class: 'scroll pause-body' },
        a instanceof TrickshotRun ? h('div', { class: 'arcade-stage-card', style: `--accent:${CHAPTER_MAP[a.stage.chapter]?.color ?? '#7ef0d2'}` },
          h('b', {}, a.stage.name), h('p', {}, a.stage.tip),
          h('small', {}, t('arcade.stageInfo', { shots: a.stage.shots, bounces: a.stage.bounces, par: a.stage.par }))) : null,
        a.kind === 'trickshot' ? guide(t('arcade.manual.crystals'), t('arcade.manual.crystalsDesc'))
          : a.kind === 'relay' ? guide(t('relay.name'), [t('relay.rules'), t('relay.guard'), t('relay.risk')].join(' '))
          : a.kind === 'rebound' ? guide(t('arcade.manual.rebound'), t('arcade.manual.reboundDesc'))
            : guide(t('arcade.manual.siege'), t('arcade.manual.siegeDesc'))),
      h('div', { class: 'col overlay-actions' },
        h('button', { class: 'primary big', onclick: () => { this.click(); this.game.resume(); } }, icon('play'), t('pause.resume')),
        h('div', { class: 'row' },
          h('button', { style: 'flex:1', onclick: restart }, icon('restart'), t('arcade.pause.restart')),
          h('button', { style: 'flex:1', onclick: () => { this.click(); this.settings(); } }, icon('gear'), t('pause.settings')),
          h('button', { class: 'danger', style: 'flex:1', onclick: () => this.confirmAction(t('pause.endTitle'), t('pause.endMessage'), t('pause.endRun'), () => this.game.abandonRun(),
            () => this.root.querySelector<HTMLButtonElement>('.pause-overlay .overlay-actions .danger')?.focus({ preventScroll: true })) }, icon('flag'), t('pause.abandon')))));
    this.showOverlay(overlay, 'pause');
  }

  // ------------------------------------------------------------------ arcade
  /** Arcade selection, records and rewards, with launch controls pinned below. */
  arcadeSheet(mode?: ArcadeKind): void {
    if (mode) this.arcadeMode = mode;
    const p = this.p;
    if (!this.arcadeStage || !STAGE_MAP[this.arcadeStage] || !stageOpen(p, this.arcadeStage)) this.arcadeStage = nextStage(p);
    const title = t('arcade.title');
    const build = () => this.arcadeBody();
    const footer = () => this.arcadeMode === 'relay'
      ? [h('div', { class: 'relay-actions' }, this.shuffleButton(), this.arcadePlayButton())]
      : [this.arcadePlayButton()];
    this.arcadeRender = () => this.openSheetInPlace('arcade', title, build, footer);
    this.openSheet('arcade', title, build, 'arcade-sheet', footer);
  }

  private arcadeRender: (() => void) | null = null;

  private shuffleButton(): HTMLButtonElement {
    return h('button', { class: 'relay-shuffle', title: t('relay.practiceTip'), onclick: () => {
      this.click(); this.game.shuffleRelay();
    } }, icon('restart'), t('relay.remix')) as HTMLButtonElement;
  }

  private medalTrack(score: number, thresholds: readonly number[] = RELAY_MEDALS): HTMLElement {
    return h('div', { class: 'relay-medals', 'aria-label': t('relay.earned') },
      thresholds.map(at => h('div', { class: score >= at ? 'won' : '' },
        icon(score >= at ? 'check' : 'trophy'), h('b', { class: 'num' }, formatScore(at)))));
  }

  private arcadePlayButton(): HTMLButtonElement {
    const stage = this.arcadeMode === 'trickshot' ? STAGE_MAP[this.arcadeStage ?? ''] : undefined;
    return h('button', {
      class: 'primary big launch-button play-btn arcade-play',
      onclick: () => { this.click(); this.game.startArcade(this.arcadeMode, stage?.id); },
    }, icon('play'), h('strong', {}, t(this.arcadeMode === 'relay' ? 'relay.daily' : 'arcade.play')),
    stage ? h('small', { class: 'arcade-play-sub' }, t('arcade.result.stageLine', { chapter: stage.chapter, n: STAGES.filter(s => s.chapter === stage.chapter).indexOf(stage) + 1 })) : null) as HTMLButtonElement;
  }

  private trialProgress(unlocked?: string): HTMLElement {
    const n = this.p.trials.medals;
    const next = TRIAL_TRAILS.find(item => n < item.at);
    const trail = TRAILS.find(tr => tr.id === (unlocked ?? next?.id ?? 'corona'))!;
    const label = unlocked ? t('trial.unlock', { trail: trail.name }) :
      next ? t('trial.progress', { n, goal: next.at, trail: trail.name }) : t('trial.owned');
    return h('div', { class: 'trial-progress' }, icon(unlocked || !next ? 'check' : 'trophy'),
      h('div', {}, h('b', {}, label), h('div', { class: 'trial-track' },
        h('span', { style: `width:${unlocked || !next ? 100 : 100 * n / next.at}%;background:linear-gradient(90deg,${trail.colors.join(',')})` }))));
  }

  private trialsSheet(initial: TrialId = 'tesla'): void {
    let id = initial;
    const title = t('trial.title');
    const today = (key: TrialId) => this.p.trials.day === dailyKey() ? this.p.trials.scores[key] : 0;
    const build = () => [
      h('p', { class: 'sheet-intro' }, t('trial.intro')),
      ...TRIAL_IDS.map(key => {
        const core = CORE_MAP[key];
        return h('button', { class: 'trial-rig', 'data-rig': key, 'aria-pressed': String(id === key),
          style: `--rig:${core.color}`, onclick: () => {
            this.click();
            id = key;
            this.openSheetInPlace('trials', title, build, footer);
            this.overlay?.querySelector<HTMLButtonElement>(`[data-rig="${key}"]`)?.focus({ preventScroll: true });
          } },
          orb(core.color, 'small'),
          h('span', {}, h('b', {}, core.name, ' · ', t(`payload.${RIGS[key].payload}`)), h('small', {}, t(`trial.${key}`))),
          h('span', { class: 'trial-daily' }, icon(id === key ? 'check' : 'trophy'), formatScore(today(key))));
      }),
      h('div', { class: 'trial-info' },
        h('b', {}, t('relay.today'), ' · ', formatScore(today(id)), '  /  ', t('relay.record'), ' · ', formatScore(this.p.trials.records[id])),
        this.medalTrack(today(id), TRIAL_MEDALS),
        this.trialProgress(),
        h('p', {}, t('trial.hunt')), h('p', {}, t('trial.payout')), h('p', {}, t('trial.rules')),
        today(id) ? h('p', {}, t('trial.ghost')) : null),
    ];
    const footer = () => [h('button', { class: 'primary big launch-button trial-play', onclick: () => {
      this.click(); this.game.startTrial(id);
    } }, icon('play'), t('trial.play', { core: CORE_MAP[id].name }))];
    this.openSheet('trials', title, build, 'trials-sheet', footer);
  }

  private arcadeBody(): (Node | null)[] {
    const p = this.p;
    const update = () => this.arcadeRender?.();
    const option = (mode: ArcadeKind, glyph: IconName, title: string, desc: string, stat: string) => h('button', {
      role: 'radio', 'aria-checked': String(this.arcadeMode === mode), class: `mode-option arcade-mode ${this.arcadeMode === mode ? 'on' : ''}`, 'data-motion-key': `arcade:${mode}`,
      onclick: () => {
        if (this.arcadeMode === mode) return;
        this.arcadeMode = mode; this.click(); update();
        if (mode === 'relay') this.overlay?.querySelector('.relay-card')?.scrollIntoView({ block: 'nearest' });
      },
    }, h('span', { class: 'arcade-mode-icon' }, icon(glyph)), h('b', {}, title), h('small', {}, desc), h('span', { class: 'arcade-mode-stat' }, stat));
    const stars = totalStars(p);
    const milestones = (mode: ArcadeKind) => {
      const have = milestoneProgress(p, mode);
      return h('div', { class: 'arcade-milestones' }, ARCADE_MILESTONES.filter(m => m.mode === mode).map(m => {
        const done = p.arcade.milestones.includes(m.id) || have >= m.at;
        return h('div', { class: `arcade-milestone ${done ? 'done' : ''}` },
          h('span', { class: 'arcade-milestone-icon' }, icon(done ? 'check' : mode === 'trickshot' || mode === 'relay' ? 'star' : mode === 'rebound' ? 'paddle' : 'siege')),
          h('span', { class: 'arcade-milestone-copy' }, h('b', {}, milestoneText(m)), h('small', {}, describeUnlock(m.reward))),
          h('span', { class: 'arcade-milestone-progress num' }, `${formatNum(Math.min(have, m.at))}/${formatNum(m.at)}`));
      }));
    };
    const body: (Node | null)[] = [
      h('button', { class: 'trials-link', onclick: () => { this.click(); this.trialsSheet(); } },
        icon('trophy'), h('span', {}, h('b', {}, t('trial.title')), h('small', {}, t('trial.tip'))), icon('play')),
      h('div', { class: 'mode-options arcade-modes', role: 'radiogroup', 'aria-label': t('arcade.title') },
        option('trickshot', 'crystal', t('arcade.trickshot'), t('arcade.trickshotDesc'), t('arcade.stars', { n: stars, max: MAX_STARS })),
        option('siege', 'siege', t('arcade.siege'), t('arcade.siegeDesc'), p.arcade.siegeBest ? t('arcade.siegeBest', { n: p.arcade.siegeBest }) : t('arcade.siegeNoBest')),
        option('rebound', 'paddle', t('arcade.rebound'), t('arcade.reboundDesc'), p.arcade.reboundBest ? t('arcade.reboundBest', { n: p.arcade.reboundBest }) : t('arcade.reboundNoBest')),
        option('relay', 'star', t('relay.name'), t('relay.desc'), p.relay.day === dailyKey() ? t('relay.today') + ' · ' + formatNum(p.relay.best) : t('relay.daily'))),
    ];
    if (this.arcadeMode === 'relay') {
      body.push(h('div', { class: 'arcade-siege-card relay-card' },
        h('b', {}, t('relay.daily')),
        this.medalTrack(p.relay.day === dailyKey() ? p.relay.best : 0),
        h('p', {}, t('relay.payout')),
        h('p', {}, t('relay.rules'), ' ', t('relay.guard')),
        h('p', {}, t('relay.risk')),
        h('small', {}, t('relay.record'), ' · ', formatNum(p.relay.record)),
        h('p', {}, t('relay.practiceTip')),
        h('small', {}, t('relay.practice'), ' · ', formatNum(p.relay.practice))),
        sectionTitle(t('arcade.milestones'), h('span', { class: 'num' }, t('relay.medals', { n: p.relay.medals }))), milestones('relay'));
      return body;
    }
    if (this.arcadeMode === 'rebound') {
      body.push(
        h('div', { class: 'arcade-siege-card arcade-rebound-card' },
          h('div', { class: 'arcade-rebound-art', 'aria-hidden': 'true' },
            ...[0, 1, 2].map(row => h('div', { class: 'brick-row' }, ...[0, 1, 2, 3, 4, 5, 6].map(i => h('i', { style: `--i:${i + row * 2}` })))),
            h('span', { class: 'rebound-ball' }), h('span', { class: 'rebound-paddle' })),
          h('b', {}, p.arcade.reboundBest ? t('arcade.reboundBest', { n: p.arcade.reboundBest }) : t('arcade.reboundNoBest')),
          p.arcade.reboundScore ? h('small', { class: 'num' }, `${t('arcade.result.score')}: ${formatNum(p.arcade.reboundScore)}`) : null,
          h('p', {}, t('arcade.manual.reboundDesc'))),
        sectionTitle(t('arcade.milestones')), milestones('rebound'));
      return body;
    }
    if (this.arcadeMode === 'siege') {
      body.push(
        h('div', { class: 'arcade-siege-card' },
          h('div', { class: 'arcade-siege-art', 'aria-hidden': 'true' }, ...[3, 5, 2, 8, 4, 1, 6].map((n, i) => h('i', { style: `--i:${i}` }, String(n)))),
          h('b', {}, p.arcade.siegeBest ? t('arcade.siegeBest', { n: p.arcade.siegeBest }) : t('arcade.siegeNoBest')),
          h('p', {}, t('arcade.manual.siegeDesc'))),
        sectionTitle(t('arcade.milestones')), milestones('siege'));
      return body;
    }
    const chosen = STAGE_MAP[this.arcadeStage ?? ''] ?? STAGES[0];
    for (const ch of CHAPTERS) {
      const stages = STAGES.filter(s => s.chapter === ch.n);
      const got = stages.reduce((n, s) => n + (p.arcade.stars[s.id] ?? 0), 0);
      body.push(sectionTitle(t('arcade.chapter', { n: ch.n, name: ch.name }), h('span', { class: 'num chapter-stars' }, `${formatNum(got)}/${formatNum(stages.length * 3)}★`)));
      body.push(h('div', { class: 'stage-grid', style: `--accent:${ch.color}`, role: 'radiogroup', 'aria-label': ch.name }, stages.map((s, i) => {
        const open = stageOpen(p, s.id);
        const st = p.arcade.stars[s.id] ?? 0;
        return h('button', {
          role: 'radio', 'aria-checked': String(s.id === chosen.id), disabled: !open, class: `stage-tile ${s.id === chosen.id ? 'on' : ''} ${st >= 3 ? 'perfect' : ''}`,
          'aria-label': `${s.name} ${st}/3`, title: open ? s.name : t('arcade.stageLocked'), 'data-motion-key': `stage:${s.id}`,
          onclick: () => { if (this.arcadeStage === s.id) return; this.arcadeStage = s.id; this.click(); update(); },
        }, open ? h('b', { class: 'num' }, String(i + 1)) : icon('lock'), h('span', { class: 'stage-stars', 'aria-hidden': 'true' }, [0, 1, 2].map(k => h('i', { class: k < st ? 'got' : '' }))));
      })));
      if (chosen.chapter === ch.n) {
        body.push(h('div', { class: 'arcade-stage-card', style: `--accent:${ch.color}` },
          h('b', {}, chosen.name), h('p', {}, chosen.tip),
          h('small', {}, t('arcade.stageInfo', { shots: chosen.shots, bounces: chosen.bounces, par: chosen.par }))));
      }
    }
    body.push(sectionTitle(t('arcade.milestones')), milestones('trickshot'));
    return body;
  }

  /** Compare the finished trial with the previous best before showing the updated record. */
  trialResults(r: TrialResult, report: TrialReport, abandoned: boolean): void {
    this.navigation.reset(() => this.home(), { key: 'results', restore: () => this.trialResults(r, report, abandoned) });
    this.hideHud();
    this.closeOverlay();
    const book = this.p.trials;
    const outcome = r.survived ? 'win' : abandoned ? 'ended' : 'lose';
    const screen = h('div', { class: 'screen solid results trial-results ' + outcome },
      h('div', { class: 'results-head' },
        h('div', { class: 'results-emblem' }, icon(r.survived ? 'trophy' : 'flag')),
        h('div', { class: 'result-title ' + outcome }, t(r.survived ? 'trial.complete' : 'arcade.result.ended')),
        h('div', { class: 'results-sub' }, CORE_MAP[r.id].name, ' · ', formatTime(r.time), r.survived ? null : ' · ' + t('trial.tip'))),
      h('div', { class: 'scroll results-body' },
        h('div', { class: 'siege-score' }, h('b', { class: 'num' }, formatScore(r.score)),
          h('span', {}, t(report.newBest ? 'arcade.result.newBest' : 'arcade.result.score'))),
        r.survived && report.previous ? h('div', { class: 'trial-delta' }, t('trial.pace', {
          n: (r.score > report.previous ? '+' : '') + formatScore(r.score - report.previous),
        }), ' · ', t('trial.previous'), ' ', formatScore(report.previous)) : null,
        r.survived ? this.medalTrack(r.score, TRIAL_MEDALS) : null,
        this.trialProgress(report.unlocked[0]),
        report.coins ? h('div', { class: 'reward-row' }, h('div', { class: 'reward-tile coins' },
          icon('coin'), h('b', {}, '+' + formatNum(report.coins)), h('span', {}, t('common.coins')))) : null,
        h('div', { class: 'stat-grid' },
          statTile(t('relay.today'), formatScore(book.day === r.day ? book.scores[r.id] : 0), report.newBest),
          statTile(t('relay.record'), formatScore(book.records[r.id])),
          statTile(t('trial.bonus'), '+' + formatNum(r.bonus)),
          statTile(t('trial.marks'), formatNum(r.marks) + ' / ' + formatNum(7)), statTile(t('trial.chain'), r.bestChain),
          statTile(t('results.kills'), r.kills), statTile(t('results.powerBanks'), r.banks),
          statTile(t('results.starfalls'), r.falls), statTile(t('results.parried'), r.parries))),
      h('div', { class: 'results-actions' },
        h('button', { class: 'home-btn', onclick: () => { this.click(); this.home(); this.arcadeSheet(); this.trialsSheet(r.id); } }, icon('arcade'), t('trial.title')),
        h('button', { class: 'primary big', onclick: () => { this.click(); this.game.replay(); } }, icon('restart'), t('arcade.result.retry'))));
    this.show(screen);
    this.celebrate(screen, r.survived);
  }

  /** Arcade results: stars or turns, rewards counting up, milestones, and Next / Retry. */
  arcadeResults(r: ArcadeResult, report: ArcadeReport, abandoned = false): void {
    this.navigation.reset(() => this.home(), { key: 'results', restore: () => this.arcadeResults(r, report, abandoned) });
    this.hideHud();
    this.closeOverlay();
    const trick = r.mode === 'trickshot';
    const rebound = r.mode === 'rebound';
    const stage = trick && r.stage ? STAGE_MAP[r.stage] : undefined;
    const relay = r.mode === 'relay';
    const practice = relay && !r.relayDay;
    const win = (trick || relay) && r.cleared;
    const outcome = !trick && !relay ? 'siege' : win ? 'win' : abandoned ? 'ended' : 'lose';
    const title = relay ? t('relay.name') : trick ? (r.cleared ? t('arcade.result.clear') : abandoned ? t('arcade.result.ended') : t('arcade.result.failed')) : rebound ? t('arcade.result.rebound') : t('arcade.result.siege');
    const sub = relay ? t(!r.cleared ? 'arcade.result.ended' : practice ? 'relay.remix' : 'relay.daily') : stage ? `${stage.name} · ${t('arcade.result.stageLine', { chapter: stage.chapter, n: STAGES.filter(s => s.chapter === stage.chapter).indexOf(stage) + 1 })}`
      : rebound ? t('arcade.result.reboundLine', { time: formatTime(r.time) }) : t('arcade.result.siegeLine', { time: formatTime(r.time) });
    const reward = (currency: 'coins' | 'research', n: number) => h('div', { class: `reward-tile ${currency}` },
      icon(currency === 'coins' ? 'coin' : 'flask'), h('b', { 'data-count': String(n) }, `+${formatNum(n)}`), h('span', {}, t(`common.${currency}`)));
    const next = stage && r.cleared ? stageAfter(this.p, stage.id) : null;
    const lines: [IconName, string][] = [
      ...(trick && report.starsAfter > report.starsBefore ? [['star', t('arcade.result.newStars', { n: report.starsAfter - report.starsBefore })] as [IconName, string]] : []),
      ...(report.perfected ? [['crystal', t('arcade.result.chapterDone', { n: report.research })] as [IconName, string]] : []),
      ...(!trick && report.newBest ? [['trophy', t('arcade.result.newBest')] as [IconName, string]] : []),
      ...report.unlocks.map((u): [IconName, string] => ['star', u]),
    ];
    const screen = h('div', { class: `screen solid results arcade-results ${outcome}` },
      h('div', { class: 'results-head' },
        h('div', { class: 'results-emblem', 'aria-hidden': 'true' }, icon(relay ? 'star' : trick ? (r.cleared ? 'crystal' : abandoned ? 'flag' : 'skull') : rebound ? 'paddle' : 'siege')),
        h('div', { class: `result-title ${win ? 'win' : abandoned ? 'ended' : 'lose'}` }, title),
        h('div', { class: 'results-sub' }, sub)),
      h('div', { class: 'scroll results-body' },
        trick ? h('div', { class: 'result-stars', role: 'img', 'aria-label': `${r.stars ?? 0}/3` }, [0, 1, 2].map(k => h('span', { class: `result-star ${k < (r.stars ?? 0) ? 'got' : ''}`, style: `--k:${k}` }, icon('star')))) : null,
        !trick ? h('div', { class: 'siege-score' }, h('b', { class: 'num' }, formatNum(rebound || relay ? r.score ?? 0 : r.turns ?? 0)), h('span', {}, rebound || relay ? t('arcade.result.score') : t('arcade.result.turns'))) : null,
        relay && !practice && r.cleared ? this.medalTrack(this.p.relay.best) : null,
        relay ? h('div', { class: 'relay-splits' }, (r.splits ?? []).map((score, i) =>
          h('div', {}, h('small', {}, t('relay.board', { n: i + 1 })), h('b', {}, formatNum(score)), r.boostedBoard === i + 1 ? h('small', {}, '×' + formatNum(2)) : null))) : null,
        report.coins || report.research ? h('div', { class: 'reward-row reveal' }, report.coins ? reward('coins', report.coins) : null, report.research ? reward('research', report.research) : null) : null,
        lines.length ? h('div', { class: 'unlock-list reveal' }, lines.map(([glyph, text]) => h('div', { class: 'unlock-card' }, h('span', { class: 'unlock-icon' }, icon(glyph)), h('span', {}, text)))) : null,
        h('div', { class: practice ? 'stat-grid reveal relay-practice-stats' : 'stat-grid reveal' },
          ...(practice ? [
            statTile(t('relay.practice'), formatNum(this.p.relay.practice)),
            statTile(t('arcade.result.time'), formatTime(r.time)),
          ] : relay ? [
            statTile(t('relay.today'), formatNum(this.p.relay.day === r.relayDay ? this.p.relay.best : 0)),
            statTile(t('relay.record'), formatNum(this.p.relay.record)),
            statTile(t('arcade.result.time'), formatTime(r.time)),
          ] : trick ? [
            statTile(t('arcade.result.shots'), r.shots ?? 0),
            statTile(t('arcade.result.par'), stage?.par ?? 0),
            statTile(t('arcade.result.time'), formatTime(r.time)),
          ] : rebound ? [
            statTile(t('arcade.result.wave'), formatNum(r.wave ?? 0), report.newBest && (r.wave ?? 0) > report.bestBefore),
            statTile(t('arcade.result.blocks'), formatNum(r.blocks ?? 0)),
            statTile(t('arcade.result.time'), formatTime(r.time)),
          ] : [
            statTile(t('arcade.result.turns'), formatNum(r.turns ?? 0), report.newBest),
            statTile(t('arcade.result.blocks'), formatNum(r.blocks ?? 0)),
            statTile(t('arcade.result.balls'), formatNum(r.balls ?? 0)),
          ])),
        relay && !practice ? h('div', { class: 'relay-recap' },
          h('b', {}, t('relay.medals', { n: this.p.relay.medals })),
          this.p.relay.ghost.length && r.relayDay === this.p.relay.day ? h('p', {}, t('relay.ghostTip')) : null) : null,
        relay ? this.shuffleButton() : null,
        trick || relay ? null : h('p', { class: 'difficulty-info' }, icon('trophy'), rebound ? t('arcade.reboundBest', { n: this.p.arcade.reboundBest }) : t('arcade.siegeBest', { n: this.p.arcade.siegeBest }))),
      h('div', { class: 'results-actions' },
        h('button', { class: 'home-btn', onclick: () => { this.click(); this.home(); this.arcadeSheet(r.mode); } }, icon('arcade'), t('arcade.title')),
        h('button', { class: 'primary big', onclick: () => { this.click(); this.game.replay(); } }, icon(next ? 'play' : 'restart'),
          next ? t('arcade.result.next') : t('arcade.result.retry'))),
    );
    this.show(screen);
    this.celebrate(screen, win);
  }

  // ------------------------------------------------------------------ victory choice
  victoryChoice(w: World): void {
    const overlay = h('div', { class: 'levelup victory-overlay' },
      h('div', { class: 'victory-burst', 'aria-hidden': 'true' }, icon('trophy')),
      h('div', { class: 'result-title win' }, t('victory.title')),
      h('div', { class: 'results-sub' }, t('victory.cleared', { arena: ARENA_MAP[w.arena.id].name, difficulty: w.depth ? t('home.depthTag', { n: w.depth }) : w.rift ? w.rift.name : w.diff.name, time: formatTime(w.time) })),
      h('div', { class: 'col victory-actions' },
        h('button', { class: 'primary big', onclick: () => { this.click(); this.closeOverlay(); this.game.finishRun(); } }, icon('trophy'), t('victory.claim')),
        h('button', { class: 'big endless-btn', onclick: () => { this.click(); this.closeOverlay(); this.game.continueEndless(); } }, icon('fire'), t('victory.endless')),
        h('div', { class: 'victory-note' }, t('victory.endlessDesc'))),
    );
    this.showOverlay(overlay, 'victory');
  }

  // ------------------------------------------------------------------ post run
  private lastStandCard(s: RunSummary): HTMLElement | null {
    const hit = s.lastStand;
    if (!hit) return null;
    const enemy = ENEMY_MAP[hit.source];
    const title = hit.source === 'projectile' ? t('stand.shot') : hit.source === 'fury' ? t('stand.fury') :
      enemy ? t('stand.breach', { name: enemy.name }) : t('stand.line');
    const tip = hit.source === 'projectile' ? t('stand.shotTip') : hit.source === 'fury' ? t('stand.furyTip') :
      enemy && hit.source !== 'grunt' ? enemy.tip : t('stand.tip');
    const retry = !hit.tutorial && !s.daily && !s.expedition && !s.victory;
    return h('section', { class: 'last-stand' },
      h('div', { class: 'stand-title' }, icon('shield'), h('b', {}, title), h('time', { class: 'num' }, formatTime(hit.time))),
      h('small', {}, t('stand.hit', { n: formatNum(hit.damage), hp: formatNum(hit.before) })),
      hit.hull.length >= 5 ? h('div', { class: 'stand-trace' },
        h('small', {}, t('stand.hull', { n: hit.hull.length - 1 })),
        h('div', { class: 'stand-bars', 'aria-hidden': 'true' }, hit.hull.map(pct =>
          h('i', { style: `height:${Math.max(7, pct)}%;background:${pct <= 30 ? '#ff7183' : pct <= 60 ? '#ffd477' : '#67e7d2'}` })))) : null,
      h('p', {}, tip),
      retry && !s.mode && !s.ascension ? this.rallyToggle(s.difficulty) : null,
      retry ? h('button', { class: 'seed-retry', onclick: () => {
        this.click();
        this.game.startRun({ arena: s.arena, difficulty: s.difficulty, pacts: [...s.pacts], seed: s.seed,
          mode: s.mode, ascension: s.ascension, depth: s.depth, rift: s.rift });
      } }, icon('restart'), t('stand.retry')) : null);
  }

  postRun(s: RunSummary, r: RunReport, abandoned = false, best: { combo: number; chain: number } | null = null): void {
    this.navigation.reset(() => this.home(), { key: 'results', restore: () => this.postRun(s, r, abandoned, best) });
    this.hideHud();
    this.closeOverlay();
    const bs = s.buildStats;
    const core = CORE_MAP[s.core];
    const unlockLines: [IconName, string][] = [
      ...r.unlocks.map((u): [IconName, string] => ['star', u]),
      ...r.achievements.map((a): [IconName, string] => ['trophy', t('results.achievementShort', { name: a })]),
      ...r.challenges.map((c): [IconName, string] => ['flag', t('results.challengeShort', { name: c })]),
      ...(r.arenaUnlocked ? [['battle', t('results.newArenaShort', { name: r.arenaUnlocked })] as [IconName, string]] : []),
      ...(r.difficultyUnlocked ? [['fire', t('results.newDifficultyShort', { name: r.difficultyUnlocked })] as [IconName, string]] : []),
      ...(r.ascensionUnlocked ? [['fire', ascensionDifficulty(r.ascensionUnlocked) > s.difficulty
        ? t('results.ascensionBandShort', { n: r.ascensionUnlocked, difficulty: DIFFICULTIES[ascensionDifficulty(r.ascensionUnlocked)].name })
        : t('results.ascensionShort', { n: r.ascensionUnlocked })] as [IconName, string]] : []),
      ...(r.depthUnlocked ? [['aether', t('results.depthShort', { n: r.depthUnlocked })] as [IconName, string]] : []),
      ...(r.sigil && SIGIL_MAP[r.sigil] ? [['star', t('results.sigilShort', { name: `${SIGIL_MAP[r.sigil].icon} ${SIGIL_MAP[r.sigil].name}` })] as [IconName, string]] : []),
      ...r.contracts.map((c): [IconName, string] => ['daily', t('results.contractShort', { name: c })]),
      ...(r.daily?.bonus ? [['daily', t('results.dailyBonusShort')] as [IconName, string]] : []),
      ...(r.daily?.newBest ? [['daily', t('results.dailyBestShort', { n: formatNum(r.daily.best) })] as [IconName, string]] : []),
      ...r.mastery.rewards.map((text): [IconName, string] => ['star', text]),
    ];
    const outcome = s.victory ? 'win' : abandoned ? 'ended' : 'lose';
    const reward = (currency: 'coins' | 'cores' | 'research' | 'aether', n: number) => h('div', { class: `reward-tile ${currency}` },
      icon(currency === 'coins' ? 'coin' : currency === 'cores' ? 'gem' : currency === 'aether' ? 'aether' : 'flask'),
      h('b', { 'data-count': String(n) }, `+${formatNum(n)}`), h('span', {}, t(`common.${currency}`)));
    const leveled = r.mastery.after > r.mastery.before;
    const masteryFrac = r.mastery.need ? r.mastery.into / r.mastery.need : 1;
    const exp = r.expedition;
    const chart = CHARTS.find(c => c.id === s.expedition?.chart);
    const screen = h('div', { class: `screen solid results ${outcome}` },
      h('div', { class: 'results-head' },
        h('div', { class: 'results-emblem', 'aria-hidden': 'true' }, icon(s.victory ? 'trophy' : abandoned ? 'flag' : 'skull')),
        h('div', { class: `result-title ${outcome}` }, s.victory ? t('results.complete') : abandoned ? t('results.ended') : t('results.defeated')),
        h('div', { class: 'results-sub' }, `${t('results.summary', { arena: ARENA_MAP[s.arena].name, difficulty: DIFFICULTIES[s.difficulty].name, time: formatTime(s.time) })}${s.ascension ? t('results.ascensionTag', { n: s.ascension }) : ''}${s.mode === 'gauntlet' ? t('results.gauntlet') : ''}${s.depth ? t('results.depthTag', { n: s.depth }) : ''}${s.rift && RIFTS[s.rift - 1] ? t('results.riftTag', { name: RIFTS[s.rift - 1].name }) : ''}${s.daily ? t('results.daily') : ''}`)),
      h('div', { class: 'scroll results-body' },
        !abandoned ? this.lastStandCard(s) : null,
        h('div', { class: 'reward-row reveal' },
          reward('coins', r.rewards.coins),
          r.rewards.cores ? reward('cores', r.rewards.cores) : null,
          r.rewards.research ? reward('research', r.rewards.research) : null,
          r.rewards.aether ? reward('aether', r.rewards.aether) : null),
        exp && chart && s.expedition ? h('div', { class: 'exp-result', style: '--chart:' + chart.color },
          icon(exp.finished ? 'trophy' : 'pin'),
          h('span', {}, h('b', {}, chart.name), h('small', {}, exp.finished ? t('exp.done') : t(s.victory ? 'exp.saved' : 'exp.loss', { n: s.expedition.leg }))),
          h('strong', {}, exp.gained ? t('exp.earned', { n: exp.gained }) : t('exp.seals', { n: exp.total, max: MAX_SEALS })))
          : r.expeditionUnlocked ? expeditionLink(this.p, () => this.expeditionSheet(), true) : null,
        h('div', { class: `mastery-card ${leveled ? 'leveled' : ''}`, style: `--core:${core.color}` },
          orb(core.color, 'small'),
          h('div', { class: 'mastery-copy' },
            h('div', { class: 'row' }, h('b', {}, t('results.masteryShort', { name: core.name, level: r.mastery.after })), leveled ? h('span', { class: 'level-up-tag' }, icon('arrowUp'), t('results.levelUp')) : null),
            h('div', { class: 'meter pink', role: 'presentation' }, h('i', { style: 'width:0%', 'data-to': String(masteryFrac * 100) })))),
        legend(this.p) ? legendCard(this.p, () => this.legendSheet()) :
        h('div', { class: `mastery-card rank-line ${r.rank.after > r.rank.before ? 'leveled' : ''}` },
          h('span', { class: 'rank-badge small' }, h('b', {}, String(r.rank.after))),
          h('div', { class: 'mastery-copy' },
            h('div', { class: 'row' }, h('b', {}, t('results.rankShort', { n: r.rank.after })), r.rank.after > r.rank.before ? h('span', { class: 'level-up-tag' }, icon('arrowUp'), t('results.levelUp')) : null),
            h('div', { class: 'meter gold', role: 'presentation' }, h('i', { style: 'width:0%', 'data-to': String(r.rank.need ? r.rank.into / r.rank.need * 100 : 100) })))),
        r.stamp ? h('button', { class:'tour-link', onclick: () => this.tourSheet() }, icon('globe'),
          h('span', { class:'path-copy' }, h('b', {}, t('tour.title'), ' · ', t('tour.count', { n:r.stamp.count })),
            h('small', {}, t(r.stamp.complete ? 'tour.finish' : 'tour.stamped', { n:r.stamp.xp, lap:r.stamp.lap }))), icon('forward','chev')) : null,
        r.path ? this.corePathLink(s.core, r.path.after - r.path.before) : null,
        s.payload ? h('div', { class: 'payload-recap' },
          h('b', {}, t(`payload.${s.payload}`), ' · ', t('payload.progress')), this.payloadProgress(s.payload),
          abandoned && !s.victory && s.time < 90 ? h('small', {}, t('payload.early')) : null) : null,
        s.highlight ? this.shotButton(s.highlight) : null,
        s.highlight && this.p.bestShot && this.p.bestShot.hits > s.highlight.hits ? this.shotButton(this.p.bestShot, true) : null,
        unlockLines.length ? h('div', { class: 'unlock-list reveal' }, unlockLines.map(([glyph, text]) => h('div', { class: 'unlock-card' }, h('span', { class: 'unlock-icon' }, icon(glyph)), h('span', {}, text)))) : null,
        h('div', { class: 'stat-grid reveal' },
          statTile(t('results.kills'), formatNum(s.kills)),
          statTile(t('results.bestCombo'), formatNum(s.bestCombo), !!best && s.bestCombo > best.combo && best.combo > 0),
          statTile(t('results.damageDealt'), formatNum(s.damageDealt)),
          statTile(t('results.level'), s.level),
          statTile(t('results.bounceChain'), s.maxWallChain, !!best && s.maxWallChain > best.chain && best.chain > 0),
          statTile(t('results.bosses'), s.bossesDefeated.length),
          statTile(t('results.powerShots'), s.powerShots ?? 0),
          s.payload ? statTile(t('payload.hits'), s.payloadHits ?? 0) : null,
          s.payload ? statTile(t('payload.banks'), s.payloadBanks ?? 0) : null,
          s.powerBanks ? statTile(t('results.powerBanks'), s.powerBanks) : null,
          statTile(t('results.starfalls'), s.starfalls ?? 0),
          statTile(t('results.recalls'), s.recalls ?? 0),
          s.redirects ? statTile(t('results.redirects'), s.redirects) : null,
          (s.parried ?? 0) > 0 ? statTile(t('results.parried'), s.parried!) : null,
          (s.bounties ?? 0) > 0 ? statTile(t('results.bounties'), s.bounties ?? 0) : null,
          (s.weakHits ?? 0) > 0 ? statTile(t('results.weakHits'), s.weakHits ?? 0) : null,
          // Unending asks for ten minutes of Endless: show how far this run got.
          (s.endlessTime ?? 0) > 0 ? statTile(t('results.endless'), formatTime(s.endlessTime ?? 0)) : null),
        s.damageBy?.length ? [sectionTitle(t('results.damageReport')), damageReport(s.damageBy, s.time)] : null,
        h('div', { class: 'buildcard', style: `--core:${core.color}` },
          h('div', { class: 'buildcard-head' }, orb(core.color, 'small'), h('div', {}, h('small', {}, t('results.yourBuild')), h('div', { class: 'buildname' }, s.buildName))),
          h('div', { class: 'build-strip wrap' }, s.upgrades.map(u => UPGRADE_MAP[u.id] ? h('span', { class: `build-chip ${UPGRADE_MAP[u.id].rarity}`, title: UPGRADE_MAP[u.id].name }, h('span', { class: 'build-chip-icon' }, UPGRADE_MAP[u.id].icon), h('b', {}, String(u.level))) : null),
            (s.relics ?? []).map(id => RELIC_MAP[id] ? h('span', { class: `build-chip relic ${RELIC_MAP[id].rarity}`, title: RELIC_MAP[id].name }, h('span', { class: 'build-chip-icon' }, RELIC_MAP[id].icon)) : null)),
          h('div', { class: 'statgrid' },
            ...[[t('results.damage'), bs.damage.toFixed(0)], [t('results.crit'), `${Math.round(bs.critChance * 100)}%`], [t('results.speed'), Math.round(bs.speed)], [t('results.balls'), bs.balls],
              ...(bs.chain ? [[t('results.chain'), bs.chain]] : []), ...(bs.lifesteal ? [[t('results.lifesteal'), `${(bs.lifesteal * 100).toFixed(1)}%`]] : [])]
              .map(([k, v]) => h('div', {}, h('span', {}, String(k)), h('b', {}, String(v))))),
          s.synergies.length || s.evolutions.length ? h('div', { class: 'build-tags' },
            s.evolutions.map(id => h('span', { class: 'tag evo', style: `--c:${EVOLUTION_MAP[id].color}` }, `${EVOLUTION_MAP[id].icon} ${EVOLUTION_MAP[id].name}`)),
            s.synergies.map(id => h('span', { class: 'tag syn' }, `${SYNERGY_MAP[id].icon} ${SYNERGY_MAP[id].name}`))) : null),
        r.discoveries.some((d) => d.cat !== 'upgrades') ? [sectionTitle(t('results.discoveries')), h('div', { class: 'build-tags discoveries' },
          r.discoveries.filter((d) => d.cat !== 'upgrades').slice(0, 10).map((d) => h('span', { class: 'tag syn' }, t('results.discovery', { cat: discoveryLabel(d.cat), name: d.name }))))] : null,
        r.goals.length ? [sectionTitle(t('results.nextGoals')), h('div', { class: 'goal-list' }, r.goals.slice(0, 2).map(g => this.goalCard(g)))] : null,
      ),
      h('div', { class: 'results-actions' },
        h('button', { class: 'home-btn', onclick: () => { this.click(); this.home(); } }, icon('home'), t('results.home')),
        h('button', { class: 'primary big', onclick: () => { this.click(); this.game.replay(); } }, icon('play'),
          exp ? t(exp.finished ? 'exp.title' : s.victory ? 'exp.next' : 'exp.retry')
            : s.depth && s.victory && !s.daily ? t('results.descend', { n: this.game.nextDepth })
            : s.rift && r.sigil && this.game.nextRift !== s.rift ? t('results.nextRift', { n: this.game.nextRift }) : t('results.playAgain'))),
    );
    this.show(screen);
    this.celebrate(screen, s.victory);
  }

  /** Rewards roll up with rising ticks and the mastery bar fills: the payoff is felt, not just read. */
  private celebrate(screen: HTMLElement, victory: boolean): void {
    const counters = [...screen.querySelectorAll<HTMLElement>('.reward-tile b[data-count]')];
    const start = performance.now() + 250, dur = 900;
    let ticks = 0;
    const step = (now: number) => {
      if (!screen.isConnected) return;
      const k = Math.max(0, Math.min(1, (now - start) / dur));
      const e = 1 - Math.pow(1 - k, 3);
      for (const c of counters) c.textContent = localizeDigits(`+${formatNum(Math.round(Number(c.dataset.count) * e))}`);
      const due = Math.floor(k * 8);
      if (k > 0 && due > ticks && counters.length) { ticks = due; this.game.audio.play('coin', 1 + ticks * 0.06, 0.45); }
      if (k < 1) requestAnimationFrame(step);
      else for (const c of counters) feedback(c.closest<HTMLElement>('.reward-tile'));
    };
    requestAnimationFrame(step);
    setTimeout(() => {
      for (const bar of screen.querySelectorAll<HTMLElement>('.mastery-card .meter > i')) bar.style.width = `${bar.dataset.to}%`;
    }, 450);
    if (victory) this.game.haptic('victory');
  }
}
