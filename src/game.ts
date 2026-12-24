import { AudioEngine } from './audio/audio';
import { analytics } from './core/analytics';
import { clamp } from './core/math';
import { dailyKey, hashString, Rng } from './core/rng';
import { createDebugPanel } from './debug/debug';
import { applyRun, researchFlags, runConfig } from './meta/progress';
import { hasSave, loadProfile, safeLocalStorage, saveProfile } from './meta/profile';
import { detectLanguage, setLanguage, t as i18n } from './i18n';
import type { ExpeditionChoice, Profile } from './meta/types';
import { Renderer } from './render/renderer';
import { botChoose, botStep, defaultConfig, FULL_POOL } from './sim/bot';
import { buildName } from './sim/build';
import type { Offer } from './sim/offers';
import { DEFENSE_Y, LAUNCHER_X, LAUNCHER_Y, SIM_DT } from './sim/types';
import { World, isArcadeMode, type RunMode } from './sim/world';
import { RIFTS } from './data/rifts';
import { trialConfig, type TrialChoice, type TrialId } from './sim/trial';
import { applyTrial } from './meta/trial';
import { RelayRun } from './sim/relay';
import { arcadeRunConfig, type ArcadeKind } from './sim/arcade';
import { CHAPTER_MAP, STAGE_MAP } from './data/trickshot';
import { applyArcade, stageAfter } from './meta/arcade';
import { UI } from './ui/screens';

export interface RunOptions {
  arena: string;
  difficulty: number;
  pacts: string[];
  seed?: number;
  daily?: boolean;
  /** Ascension level for an Abyss run. */
  ascension?: number;
  /** The Gauntlet (every boss back to back) or the Descent instead of a Standard run. */
  mode?: RunMode;
  expedition?: ExpeditionChoice;
  /** Descent depth. */
  depth?: number;
  /** Rift number (1-based). */
  rift?: number;
  /** Trickshot stage id. */
  stage?: string;
  relayDay?: string;
  trial?: TrialChoice;
}

/** Owns the app lifecycle: menus, runs, input, the frame loop, saving. */
export class Game {
  readonly store = safeLocalStorage();
  profile: Profile = loadProfile(this.store);
  readonly audio = new AudioEngine();
  readonly renderer: Renderer;
  readonly ui: UI;
  world: World | null = null;
  /** Debug-panel time scale; multiplies every simulation and effect step. */
  timeScale = 1;
  private demo: World | null = null;
  private demoFrozen = false;
  private runFrozen = false;
  private contextLost = false;
  private background = false;
  /** The arena Home has selected; the attract demo plays there. */
  private demoArena: string | null = null;
  private demoRng = new Rng(99);
  private mode: 'menu' | 'run' = 'menu';
  /** Read by the UI; test fixtures also set it to freeze a frame without the pause overlay. */
  paused = false;
  private acc = 0;
  private last = 0;
  private slow = { t: 0, scale: 1 };
  private readonly playSurface: HTMLElement;
  private pointer = { redirect: false, id: -1, sx: 0, sy: 0, x: 0, y: 0, outside: false };
  private turn = { key: '', direction: 0, fine: false, delay: 0 };
  private tut = { launched: false, t: 0, eliteHint: 0, surgeHinted: false, holdHinted: false, idle: 0 };
  private debugEl: HTMLElement | null = null;
  private runOpts: RunOptions | null = null;
  /** The depth Play Again starts after a Descent run: the next one after a win, the same one after a loss. */
  nextDepth = 1;
  /** The Rift Play Again starts after a Rift run: the next one after a first clear, the same one otherwise. */
  nextRift = 1;
  /** UTC day the current run started on: a Daily Seed run that crosses midnight still belongs to its own day. */
  private runDay = '';
  /** Game time of the last pending-victory snapshot taken during Endless. */
  private pendingAt = 0;
  /** Rewards of a won run recovered on load (the app closed before it was claimed), announced once Home is up. */
  private recovered: number | null = null;
  private unsaved = false;
  private lastHaptic = 0;

  constructor(private canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.playSurface = canvas.parentElement ?? canvas;
    // A first launch follows the device language; afterwards the saved choice is kept.
    if (!hasSave(this.store)) this.profile.settings.language = detectLanguage();
    setLanguage(this.profile.settings.language);
    // A victory that was never claimed (the app closed on the victory screen or during Endless) still counts.
    const pending = this.profile.pendingRun;
    if (pending) {
      this.profile.pendingRun = null;
      try {
        this.recovered = applyRun(this.profile, pending.summary, pending.discoveries, pending.day).rewards.coins;
      } catch (err) {
        console.error(err);
      }
      this.save();
    }
    this.renderer = new Renderer(canvas);
    this.ui = new UI(uiRoot, this);
  }

  start(): void {
    const onResize = () => {
      this.runFrozen = false;
      this.demoFrozen = false;
      this.ui.layout(this.renderer.resize());
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    onResize();
    this.canvas.addEventListener('contextlost', () => {
      this.contextLost = true;
      if (this.world?.state === 'playing' && !this.paused) this.pause();
    });
    this.canvas.addEventListener('contextrestored', () => {
      this.contextLost = false;
      this.renderer.releaseArt();
      this.last = 0;
      onResize();
    });
    this.bindInput();
    this.applySettings();
    // Activity and WebView visibility can change independently and in either order.
    let activityPaused = false;
    const syncVisibility = () => {
      const hidden = activityPaused || document.hidden;
      if (this.background === hidden) return;
      this.background = hidden;
      if (hidden) {
        if (this.mode === 'run' && !this.paused && this.world?.state === 'playing') this.pause();
        if (this.mode === 'run' && this.world?.victory && !this.world.arcade) this.storePending(this.world);
        else this.save();
        this.renderer.releaseArt();
        // Paused runs and stationary menus still need one fresh frame on return.
        this.runFrozen = this.demoFrozen = false;
      }
      this.last = 0;
      this.renderer.quality.restart();
      this.audio.setBackground(hidden);
      if (!hidden && this.unsaved) this.ui.toast(i18n('toast.unsaved'), 'info');
    };
    document.addEventListener('visibilitychange', syncVisibility);
    document.addEventListener('bd-pause', () => { activityPaused = true; syncVisibility(); });
    document.addEventListener('bd-resume', () => { activityPaused = false; syncVisibility(); });
    syncVisibility();
    this.ui.home();
    if (this.unsaved) this.ui.toast(i18n('toast.unsaved'), 'info');
    else if (this.recovered !== null) this.ui.toast(i18n('toast.victoryRecovered', { n: this.recovered }));
    this.recovered = null;
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Keeps a won run in the save until it is claimed, so closing the app cannot lose it. */
  private storePending(w: World): void {
    if (!w.victory || this.world !== w || w.arcade || w.trial) return;
    this.profile.pendingRun = { summary: w.summary(), discoveries: [...w.newDiscoveries], day: this.runDay };
    this.pendingAt = w.time;
    this.save();
  }

  // ------------------------------------------------------------------ profile
  save(): void {
    const failed = !saveProfile(this.store, this.profile);
    if (failed && !this.unsaved && !this.background) this.ui?.toast(i18n('toast.unsaved'), 'info');
    this.unsaved = failed;
  }

  flags(): string[] {
    return researchFlags(this.profile);
  }

  /** Aim preview bounces: one, plus Extended Scope and Chronometry. */
  previewBounces(): number {
    const f = this.flags();
    return 1 + (f.includes('scope') ? 1 : 0) + (f.includes('scope2') ? 1 : 0);
  }

  applySettings(): void {
    this.runFrozen = false;
    this.demoFrozen = false;
    const s = this.profile.settings;
    setLanguage(s.language);
    this.audio.setVolumes(s.sfx, s.music);
    this.renderer.opts.shake = s.shake;
    this.renderer.opts.damageNumbers = s.damageNumbers;
    this.renderer.opts.reduceFlashes = s.reduceFlashes;
    this.renderer.setGraphics(s.graphics);
    this.renderer.opts.previewBounces = this.world?.trial ? 2 : this.world?.arcade?.preview ?? this.previewBounces();
    const wantDebug = s.debug || new URLSearchParams(location.search).has('debug');
    if (wantDebug && !this.debugEl) {
      this.debugEl = createDebugPanel(this);
      document.getElementById('app')!.append(this.debugEl);
    } else if (!wantDebug && this.debugEl) {
      this.debugEl.remove();
      this.timeScale = 1;
      this.debugEl = null;
    }
  }

  /**
   * Short vibrations on Android and other devices with the Vibration API. Rate-limited so a
   * busy fight never turns into a constant buzz; only meaningful moments reach the hand.
   */
  haptic(kind: 'select' | 'ready' | 'hurt' | 'heavy' | 'levelup' | 'starfall' | 'victory' | 'defeat'): void {
    if (!this.profile.settings.haptics || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const now = performance.now();
    const major = kind === 'victory' || kind === 'defeat' || kind === 'starfall';
    if (!major && now - this.lastHaptic < 120) return;
    this.lastHaptic = now;
    const pattern: Record<typeof kind, number | number[]> = {
      select: 10, ready: 18, hurt: 40, heavy: 24, levelup: [14, 40, 22], starfall: [18, 40, 26, 40, 60], victory: [30, 60, 30, 60, 90], defeat: [70, 50, 110],
    };
    try { navigator.vibrate(pattern[kind]); } catch { /* Vibration is best-effort. */ }
  }

  /** Results' Play Again: the same arena, difficulty and pacts, straight into a new run. */
  replay(): void {
    const opts = this.runOpts;
    if (opts?.mode === 'expedition') {
      this.ui.expeditionSheet();
      return;
    }
    if (opts?.trial) { this.startTrial(opts.trial.id); return; }
    if (opts && isArcadeMode(opts.mode)) {
      this.startRun({ ...opts, pacts: [] });
      return;
    }
    if (!opts || opts.daily) {
      if (opts?.daily) this.ui.home();
      else this.startRun({ arena: 'proving', difficulty: 0, pacts: [] });
      return;
    }
    this.startRun({ arena: opts.arena, difficulty: opts.difficulty, pacts: [...opts.pacts], ascension: opts.ascension, mode: opts.mode, depth: this.replayDepth(), rift: opts.mode === 'rift' ? this.nextRift : undefined });
  }

  /** Play Again in the Descent goes on after a win and retries the same depth after a loss. */
  replayDepth(): number | undefined {
    const opts = this.runOpts;
    return opts?.mode === 'descent' ? this.nextDepth : opts?.depth;
  }

  buildName(): string {
    return this.world ? buildName(this.world.build) : '';
  }

  get controlsEnabled(): boolean {
    return this.mode === 'run' && !this.background && !this.contextLost && !this.paused && this.world?.state === 'playing' && this.world.endTimer < 0;
  }

  // ------------------------------------------------------------------ modes
  toMenu(): void {
    this.mode = 'menu';
    this.world = null;
    this.paused = false;
    this.ui.hideHud();
    this.audio.intensity = 0.1;
    this.audio.boss = false;
    if (!this.demo) this.newDemo();
  }

  /** Home shows the arena the player has chosen, live, behind the menu. */
  previewArena(id: string): void {
    if (this.demoArena === id && this.demo?.cfg.core === this.profile.loadout.core) return;
    this.demoArena = id;
    if (this.mode === 'menu' && this.demo && (this.demo.arena.id !== id || this.demo.cfg.core !== this.profile.loadout.core)) this.newDemo();
  }

  private newDemo(): void {
    this.demoFrozen = false;
    this.renderer.reset();
    const arenas = ['proving', 'foundry', 'rift', 'blight', 'spire', 'citadel'];
    this.demo = new World(defaultConfig({
      seed: this.demoRng.int(1, 1e9), arena: this.demoArena ?? this.demoRng.pick(arenas), core: this.profile.loadout.core,
      pool: FULL_POOL,
    }));
    this.demo.hp = this.demo.maxHp = 400;
  }

  startRun(opts: RunOptions): void {
    this.clearInput();
    this.runFrozen = false;
    this.renderer.quality.restart();
    this.audio.unlock();
    this.audio.startMusic();
    this.runOpts = opts;
    this.runDay = dailyKey();
    this.pendingAt = 0;
    const seed = opts.seed ?? (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    const l = this.profile.loadout;
    const cfg = opts.trial && this.profile.tutorialDone ? trialConfig(opts.trial) : isArcadeMode(opts.mode) && this.profile.tutorialDone
      ? arcadeRunConfig(opts.mode, seed, { stage: opts.stage, relayDay: opts.relayDay, trail: this.profile.cosmetics.includes(l.trail) ? l.trail : 'classic' })
      : runConfig(this.profile, { ...opts, seed });
    this.world = new World(cfg);
    if (this.world.trial && opts.trial?.day === this.profile.trials.day) {
      this.world.trial.ghost = this.profile.trials.ghosts[opts.trial.id] ?? [];
    }
    if (this.world.arcade instanceof RelayRun && opts.relayDay === this.profile.relay.day) {
      this.world.arcade.ghost = this.profile.relay.ghost;
    }
    this.demo = null;
    this.renderer.reset();
    // Research bought since the last settings change (Extended Scope, Chronometry) applies from this run on.
    // Arcade boards set their own preview.
    this.renderer.opts.previewBounces = this.world.trial ? 2 : this.world.arcade?.preview ?? this.previewBounces();
    this.renderer.siegeBest = this.profile.arcade.siegeBest;
    this.renderer.reboundBest = this.profile.arcade.reboundBest;
    this.mode = 'run';
    this.paused = false;
    this.acc = 0;
    this.slow = { t: 0, scale: 1 };
    this.tut = { launched: false, t: 0, eliteHint: 0, surgeHinted: false, holdHinted: false, idle: 0 };
    const w = this.world;
    this.ui.beginRun(w);
    // Name the battlefield as the run opens; the tutorial keeps the screen clear for its hints.
    const tier = w.asc.size ? i18n('home.ascensionTag', { difficulty: w.diff.name, n: w.asc.size }) : w.diff.name;
    const diffName = w.gauntlet ? i18n('home.gauntletTag', { difficulty: tier }) : w.rift ? `${w.rift.icon} ${w.rift.name}` : tier;
    const stage = cfg.stage ? STAGE_MAP[cfg.stage] : undefined;
    if (w.trial) w.banner(i18n('trial.title'), '#ffdb77', i18n('trial.tip'));
    else if (w.arcade?.kind === 'trickshot' && stage) w.banner(stage.name.toUpperCase(), CHAPTER_MAP[stage.chapter]?.color ?? '#7ef0d2', stage.tip);
    else if (w.arcade?.kind === 'relay') w.banner(i18n(opts.relayDay ? 'relay.name' : 'relay.remix'), '#ffd166', i18n('relay.tip'));
    else if (w.arcade?.kind === 'rebound') w.banner(i18n('arcade.rebound').toUpperCase(), '#7ef0d2', i18n('arcade.reboundTip'));
    else if (w.arcade) w.banner(i18n('arcade.siege').toUpperCase(), '#ffd166', i18n('arcade.siegeDesc'));
    else if (!cfg.tutorial) w.banner(w.arena.name.toUpperCase(), w.arena.theme.accent, cfg.expedition ? i18n('exp.leg', { n: cfg.expedition.leg }) : opts.daily ? i18n('fx.dailySub', { difficulty: w.diff.name }) : diffName);
    w.bus.on('levelUp', () => this.ui.levelUp(w));
    w.bus.on('over', ({ victory }) => {
      if (w.arcade || w.trial) this.finishRun();
      else if (victory && !w.director.endless) {
        this.storePending(w);
        this.ui.victoryChoice(w);
      } else this.finishRun();
    });
    w.bus.on('evolution', () => this.ui.hint(null));
    analytics.emit('RunStarted', { arena: cfg.arena, difficulty: cfg.difficulty, core: cfg.core, pacts: cfg.pacts, seed: cfg.seed });
  }

  onOfferChosen(o: Offer): void {
    const w = this.world;
    if (!w) return;
    analytics.emit('UpgradeSelected', {
      id: o.kind === 'upgrade' || o.kind === 'evolution' || o.kind === 'relic' ? o.id : o.kind,
      level: o.kind === 'upgrade' ? o.level : 1,
      offered: w.offers.map((x) => (x.kind === 'upgrade' || x.kind === 'evolution' || x.kind === 'relic' ? x.id : x.kind)),
      runTime: w.time,
    });
    w.choose(o);
  }

  pause(): void {
    if (this.mode !== 'run' || !this.world) return;
    this.paused = true;
    this.clearInput();
    this.runFrozen = false;
    this.ui.pauseMenu(this.world);
  }

  resume(): void {
    if (!this.world) return;
    this.paused = false;
    this.last = performance.now();
    this.ui.hud();
    if (this.world.state === 'levelup') this.ui.levelUp(this.world);
    if (this.world.state === 'over' && this.world.victory && !this.world.director.endless) this.ui.victoryChoice(this.world);
  }

  abandonRun(): void {
    if (!this.world) return;
    // Back can pause during the final slow-motion; a run that already ended keeps its real outcome.
    this.finishRun(this.world.endTimer < 0 && this.world.state !== 'over');
  }

  continueEndless(): void {
    this.world?.continueEndless();
  }

  finishRun(abandoned = false): void {
    const w = this.world;
    if (!w) return;
    if (w.arcade) {
      this.finishArcade(w, abandoned);
      return;
    }
    if (w.trial) {
      const result = w.trial.result();
      const report = applyTrial(this.profile, result);
      analytics.emit(result.survived ? 'RunCompleted' : 'RunFailed', {
        arena: w.arena.id, difficulty: 0, time: result.time, level: 0, kills: result.kills, build: ['trial', result.id],
      });
      this.save();
      this.world = null;
      this.mode = 'menu';
      this.paused = false;
      this.newDemo();
      this.haptic(result.survived ? 'victory' : abandoned ? 'select' : 'defeat');
      this.ui.trialResults(result, report, abandoned);
      return;
    }
    const s = w.summary();
    // Records before this run, so Results can flag a new personal best.
    const best = { combo: this.profile.stats.bestCombo, chain: this.profile.stats.maxWallChain };
    this.profile.pendingRun = null;
    const report = applyRun(this.profile, s, w.newDiscoveries, this.runDay || dailyKey(), new Date(), { abandoned });
    // A won depth moves Run setup on (to the deepest depth it opened, or the next one); a lost one stays put.
    if (s.mode === 'descent' && s.depth) {
      this.nextDepth = s.victory ? report.depthUnlocked ?? Math.min(this.profile.descent.open, s.depth + 1) : s.depth;
      this.profile.setup.depth = this.nextDepth;
    }
    // A first Rift clear moves Run setup on to the Rift it opened.
    if (s.mode === 'rift' && s.rift) {
      this.nextRift = report.sigil ? Math.min(s.rift + 1, Math.max(1, this.profile.rifts + 1), RIFTS.length) : s.rift;
      this.profile.setup.rift = this.nextRift;
    }
    const build = s.upgrades.map((u) => u.id);
    analytics.emit(s.victory ? 'RunCompleted' : 'RunFailed', { arena: s.arena, difficulty: s.difficulty, time: s.time, level: s.level, kills: s.kills, build });
    this.save();
    this.world = null;
    this.mode = 'menu';
    this.paused = false;
    this.newDemo();
    this.haptic(s.victory ? 'victory' : abandoned ? 'select' : 'defeat');
    this.ui.postRun(s, report, abandoned, best);
  }

  /** Arcade pays separate rewards without advancing Mastery or contracts. */
  private finishArcade(w: World, abandoned: boolean): void {
    const a = w.arcade!;
    const result = a.result();
    const report = applyArcade(this.profile, result);
    // Play Again after a clear moves on to the next stage; otherwise it retries the same one.
    if (result.mode === 'trickshot' && result.stage && this.runOpts) {
      this.runOpts = { ...this.runOpts, stage: result.cleared ? stageAfter(this.profile, result.stage) ?? result.stage : result.stage };
    }
    analytics.emit(result.cleared ? 'RunCompleted' : 'RunFailed', { arena: w.arena.id, difficulty: 0, time: result.time, level: 0, kills: w.run.kills, build: [result.mode] });
    this.save();
    this.world = null;
    this.mode = 'menu';
    this.paused = false;
    this.newDemo();
    this.haptic(result.cleared ? 'victory' : abandoned ? 'select' : 'defeat');
    this.ui.arcadeResults(result, report, abandoned);
  }

  /** Pause's Restart: the attempt ends (a Siege still pays the turns it held) and the same board starts over. */
  restartArcade(mode: ArcadeKind, stage?: string): void {
    const w = this.world;
    if (!w?.arcade) return;
    const report = applyArcade(this.profile, w.arcade.result());
    this.save();
    this.world = null;
    if (mode === 'relay') this.replay();
    else this.startArcade(mode, stage);
    if (report.coins > 0) this.ui.toast(i18n('arcade.restartPaid', { n: report.coins }), 'coin');
  }

  /** Practice has its own record. Save the seed so Retry plays the same five boards. */
  shuffleRelay(): void {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    this.startRun({ arena: 'proving', difficulty: 0, pacts: [], mode: 'relay', seed });
  }

  startTrial(id: TrialId): void {
    this.startRun({ arena: 'proving', difficulty: 0, pacts: [], trial: { id, day: dailyKey() } });
  }

  /** Launch an arcade board with no upgrades. */
  startArcade(mode: ArcadeKind, stage?: string): void {
    const relayDay = mode === 'relay' ? dailyKey() : undefined;
    this.startRun({ arena: 'proving', difficulty: 0, pacts: [], mode, stage, relayDay, seed: relayDay ? hashString('relay-' + relayDay) : undefined });
  }

  /** The stage the arcade results' Play button starts (the next one after a clear). */
  get arcadeStage(): string | undefined {
    return this.runOpts?.stage;
  }

  // ------------------------------------------------------------------ input
  private clearInput(): void {
    this.turn.key = '';
    this.renderer.pull = null;
    this.world?.cancelAim();
    if (this.pointer.id >= 0 && this.playSurface.hasPointerCapture(this.pointer.id)) this.playSurface.releasePointerCapture(this.pointer.id);
    this.pointer.id = -1;
  }

  private rotateAim(w: World, degrees: number): void {
    const angle = Math.atan2(w.aim.dy, w.aim.dx) + degrees * Math.PI / 180;
    w.setAim(Math.cos(angle), Math.sin(angle));
  }

  private toLogical(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const s = this.renderer.scale;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }

  private aimAt(x: number, y: number): void {
    const w = this.world;
    if (!w) return;
    // Rebound steers its paddle with the pointer instead of aiming the launcher.
    if (w.arcade?.pointer) {
      w.arcade.pointer(x, y);
      return;
    }
    const sling = this.profile.settings.aimMode === 'slingshot';
    if (sling) {
      this.pointer.x = x;
      this.pointer.y = y;
      this.renderer.pull = this.pointer;
    }
    const cx = sling ? this.pointer.sx : LAUNCHER_X;
    const cy = sling ? this.pointer.sy : LAUNCHER_Y;
    const distance = Math.hypot(x - cx, y - cy);
    // A tap on the launcher still fires. A deliberate drag back into it can be abandoned.
    // Two radii keep a shaky finger from repeatedly restarting the charge at the edge.
    if (distance >= (sling ? 24 : 56)) this.pointer.outside = true;
    if ((sling || this.pointer.outside) && distance < (sling ? 18 : 40) + (w.aim.cancelAt ? 6 : 0)) {
      w.aim.cancelAt ??= { x: cx, y: cy };
      return;
    }
    if (w.aim.cancelAt) w.beginAim();
    if (sling) w.setAim(cx - x, cy - y);
    else w.setAim(x - cx, Math.min(y - cy, -10));
  }

  private bindInput(): void {
    // Aim from the whole play surface, including passive HUD layers and letterbox space.
    const surface = this.playSurface;
    surface.addEventListener('pointerdown', (e) => {
      const w = this.world;
      if (!w || !this.controlsEnabled || !this.ui.arenaHudVisible || !e.isPrimary || e.button !== 0 || this.pointer.id >= 0) return;
      if (e.target instanceof Element && e.target.closest('button, a, input, select, textarea, [role="button"], [role="switch"], .screen, .levelup, .debug')) return;
      this.audio.unlock();
      e.preventDefault();
      this.turn.key = '';
      this.pointer.id = e.pointerId;
      this.pointer.redirect = w.canRedirect();
      const p = this.toLogical(e);
      this.pointer.sx = p.x;
      this.pointer.sy = p.y;
      this.pointer.outside = false;
      surface.setPointerCapture(e.pointerId);
      w.beginAim();
      if (w.aim.active) this.aimAt(p.x, p.y);
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer.id || !this.controlsEnabled || !this.world?.aim.active) return;
      e.preventDefault();
      const p = this.toLogical(e);
      if (Math.hypot(p.x - this.pointer.sx, p.y - this.pointer.sy) > 24) this.pointer.redirect = false;
      this.aimAt(p.x, p.y);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer.id) return;
      this.renderer.pull = null;
      this.pointer.id = -1;
      if (surface.hasPointerCapture(e.pointerId)) surface.releasePointerCapture(e.pointerId);
      const w = this.world;
      if (!w || !w.aim.active) return;
      if (e.type === 'pointerup' && this.controlsEnabled && this.pointer.redirect && w.aim.holdTime <= .28 &&
          Math.hypot(this.toLogical(e).x - this.pointer.sx, this.toLogical(e).y - this.pointer.sy) <= 24 &&
          w.redirect(this.pointer.sx, this.pointer.sy)) {
        w.cancelAim();
        this.haptic('select');
        return;
      }
      if (e.type === 'pointercancel' || e.type === 'lostpointercapture' || !this.controlsEnabled || w.aim.cancelAt) w.cancelAim();
      else {
        w.release();
        this.tut.launched = true;
      }
    };
    surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', up);
    surface.addEventListener('lostpointercapture', up);
    window.addEventListener('blur', () => this.clearInput());
    window.addEventListener('keyup', (e) => {
      if (e.code === this.turn.key) this.turn.key = '';
      this.turn.fine = e.shiftKey;
      const w = this.world;
      if (e.code !== 'KeyF' || !w?.aim.active || this.pointer.id >= 0 || w.arcade?.pointer) return;
      if (!this.controlsEnabled || !this.ui.arenaHudVisible) return this.clearInput();
      this.turn.key = '';
      w.release();
      this.tut.launched = true;
    });
    window.addEventListener('keydown', (e) => {
      const w = this.world;
      if (e.code === 'Escape' || (e.code === 'KeyP' && w)) {
        e.preventDefault();
        if (!e.repeat) this.ui.back();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing ||
        (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], .debug'))) return;
      if (w?.state === 'levelup' && !this.paused && !e.repeat && !e.shiftKey && /^(Digit|Numpad)[1-5]$/.test(e.code)) {
        if (this.ui.pickNumber(Number(e.code.slice(-1)))) e.preventDefault();
        return;
      }
      if (w && this.controlsEnabled && this.ui.arenaHudVisible && !w.arcade?.pointer) {
        this.turn.fine = e.shiftKey;
        if (e.code === 'KeyQ' && !e.repeat && w.redirectThreat()) { this.haptic('select'); return; }
        if (e.code === 'KeyX') { this.clearInput(); return; }
        const direction = e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : e.code === 'ArrowRight' || e.code === 'KeyD' ? 1 : 0;
        if (direction || e.code === 'KeyF') {
          e.preventDefault();
          if (e.repeat || this.pointer.id >= 0 || (w.arcade && !w.arcade.canFire())) return;
          if (direction) {
            // Looking along the line is free. Only F starts a hold or streams returning balls.
            if (!w.aim.active) { w.cancelAim(); w.aim.preview = true; }
            this.turn = { key: e.code, direction, fine: e.shiftKey, delay: .15 };
            this.rotateAim(w, direction * (e.shiftKey ? .25 : 2));
          } else {
            this.audio.unlock();
            w.beginAim();
          }
          return;
        }
      }
      if (e.code === 'Space' && w && this.controlsEnabled) {
        e.preventDefault();
        // Rebound launches the docked ball with Space.
        if (w.arcade?.pointer) { if (!e.repeat) { w.beginAim(); w.release(); } }
        else w.activateSurge();
      }
      // Rebound's paddle also slides with the arrow keys.
      if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') && w?.arcade?.pointer && !this.paused) {
        e.preventDefault();
        const r = w.arcade as unknown as { paddle: { tx: number } };
        w.arcade.pointer(r.paddle.tx + (e.code === 'ArrowLeft' || e.code === 'KeyA' ? -70 : 70), 0);
      }
      if (e.code === 'KeyR' && w?.arcade instanceof RelayRun && this.controlsEnabled && !e.repeat) w.arcade.toggleBoost();
      else if (e.code === 'KeyR' && w && !this.paused && !e.repeat && w.state === 'playing') w.activateRecall();
      if (e.code === 'KeyM' && w && !this.paused && !e.repeat) this.ui.toggleDamageMeter();
      if (e.code === 'Backquote') {
        this.profile.settings.debug = !this.profile.settings.debug;
        this.applySettings();
      }
    });
  }

  // ------------------------------------------------------------------ frame loop
  private frame(t: number): void {
    const dt = clamp((t - (this.last || t)) / 1000, 0, 0.1);
    this.last = t;
    try {
      this.tick(dt);
    } catch (err) {
      console.error(err);
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }

  private tick(dt: number): void {
    if (this.background || this.contextLost || !this.canvas.width || !this.canvas.height) return;
    // Paint the paused/draft backdrop once, including after layout and graphics changes.
    // The DOM overlay remains interactive and the previous frame is available for Peek.
    const frozen = this.mode === 'run' && (this.paused || this.world?.state !== 'playing');
    this.audio.resting = this.mode === 'menu' || frozen;
    if (frozen && this.runFrozen) return;
    if (this.runFrozen) this.renderer.quality.restart();
    this.runFrozen = frozen;
    if (this.slow.t > 0) this.slow.t -= dt;
    const w = this.mode === 'run' ? this.world : this.demo;
    // Siege fast-forwards long volleys.
    const ts = (this.slow.t > 0 ? this.slow.scale : 1) * this.timeScale * (this.mode === 'run' ? this.world?.arcade?.timeScale ?? 1 : 1);
    if (!w) return;

    if (this.turn.key) {
      if (!this.controlsEnabled || !(w.aim.preview || w.aim.active)) this.turn.key = '';
      else {
        this.turn.delay -= dt;
        if (this.turn.delay < 0) this.rotateAim(w, this.turn.direction * (this.turn.fine ? 14 : 100) * Math.min(dt, -this.turn.delay));
      }
    }

    if (this.mode === 'menu' && this.demo) {
      // Keep the last painted frame behind menus. Never simulate missed time on return.
      if (!this.ui.demoVisible) {
        if (!this.demoFrozen) this.renderer.draw(this.demo, false);
        this.demoFrozen = true;
        return;
      }
      if (this.demoFrozen) {
        this.renderer.quality.restart();
        this.demoFrozen = false;
      }
      // attract mode: an autoplayer shows off the game behind the menus
      if (this.demo.state === 'levelup') this.demo.choose(botChoose(this.demo, this.demoRng, 'focused'));
      if (this.demo.state === 'over' || this.demo.time > 240) this.newDemo();
      botStep(this.demo, this.demoRng);
    }

    if (!frozen) {
      this.acc += dt * ts;
      let steps = 0, extra = 0;
      const cur = this.mode === 'run' ? this.world : this.demo;
      const accelerate = this.mode === 'run' && this.profile.settings.fastFlight && this.slow.t <= 0 && this.timeScale === 1;
      if (cur && (!accelerate || this.acc >= SIM_DT)) cur.fastFlight = false;
      while (cur && cur.state === 'playing' && this.acc >= SIM_DT && steps < 12) {
        cur.step(SIM_DT);
        this.acc -= SIM_DT;
        steps++;
        // Never queue accelerated time. Recheck after each normal step to stop for a return or parry.
        if (accelerate && steps < 12 && cur.canFastForward()) {
          cur.step(SIM_DT);
          cur.fastFlight = cur.canFastForward();
          steps++; extra++;
        }
      }
      if (steps >= 12 || cur?.state !== 'playing') this.acc = 0; // device too slow: slow the game rather than spiral
      if (cur) this.consumeFx(cur);
      this.renderer.update(dt * ts + extra * SIM_DT);
    }

    const drawW = this.mode === 'run' ? this.world : this.demo;
    if (drawW) this.renderer.draw(drawW, this.mode === 'run' && this.ui.arenaHudVisible);

    if (this.mode === 'run' && this.world) {
      // Endless keeps the claimable victory fresh in the save.
      if (this.world.director.endless && this.world.time - this.pendingAt > 20) this.storePending(this.world);
      this.ui.updateHud(this.world);
      this.updateAudioIntensity(this.world);
      if (this.world.cfg.tutorial) this.updateTutorial(this.world, frozen ? 0 : dt);
    }
  }

  private consumeFx(w: World): void {
    const isRun = this.mode === 'run';
    for (const f of w.fx) {
      if (f.t === 'sfx') {
        if (isRun) {
          this.audio.play(f.name, f.pitch, f.vol);
          if (f.name === 'charged') this.haptic('select');
          if (f.name === 'parry' || f.name === 'powerBank') this.haptic('ready');
        }
      } else if (f.t === 'slowmo') {
        if (isRun) { this.slow = { t: f.dur, scale: f.scale }; this.haptic('heavy'); }
      } else if (f.t === 'text' && isRun && w.cfg.tutorial && f.elite) {
        this.tut.eliteHint = 4;
        this.renderer.handleFx(f);
      } else if (isRun || (f.t !== 'banner' && f.t !== 'shake' && f.t !== 'flash')) {
        this.renderer.handleFx(f);
        if (isRun) {
          if (f.t === 'hurt') this.haptic('hurt');
          else if (f.t === 'starfall') this.haptic('starfall');
          else if (f.t === 'kill' && f.big) this.haptic('heavy');
        }
      }
    }
    w.fx.length = 0;
  }

  private updateAudioIntensity(w: World): void {
    let near = 0;
    for (const e of w.enemies) if (e.y > DEFENSE_Y - 200) near++;
    this.audio.intensity = clamp(w.combo.count / 60 + near * 0.06 + w.time / 600, 0, 1);
    this.audio.boss = w.director.bossActive;
  }

  private updateTutorial(w: World, dt: number): void {
    const t = this.tut;
    t.t += dt;
    if (t.eliteHint > 0) t.eliteHint -= dt;
    const inFlight = w.balls.some((b) => b.state === 'flight' && b.kind === 'main');
    t.idle = inFlight ? 0 : t.idle + dt;
    // Surge disables canSurge() the moment it fires, so record its first use here.
    if (w.surge.active > 0) t.surgeHinted = true;
    let hint: string | null = null;
    this.ui.guideHand(!t.launched && w.state === 'playing' && !this.paused && !w.aim.active && !w.aim.preview, this.profile.settings.aimMode === 'slingshot');
    if (w.state !== 'playing' || this.paused) hint = null;
    else if (w.aim.preview || w.aim.cancelAt) hint = null;
    else if (!t.launched) hint = this.profile.settings.aimMode === 'slingshot' ? i18n('hint.slingshot') : i18n('hint.drag');
    else if (t.t < 9 && w.run.kills < 3) hint = i18n('hint.power');
    else if (t.t < 20 && w.resonance.nodes.length && !w.resonance.completed) hint = i18n('hint.signals');
    else if (t.t >= 20 && t.t < 26 && inFlight) hint = i18n('hint.recall');
    else if (t.t >= 26 && t.t < 36 && !w.redirects && w.canRedirect() && !w.aim.active) hint = i18n('hint.redirect');
    else if (t.eliteHint > 0) hint = i18n('hint.elite');
    else if (w.canSurge() && !t.surgeHinted) hint = i18n('hint.surge');
    else if (w.maxBallsAllowed() > 1 && !t.holdHinted && t.idle > 2.5) {
      hint = i18n('hint.hold');
      if (w.aim.active) t.holdHinted = true;
    }
    this.ui.hint(hint);
  }
}
