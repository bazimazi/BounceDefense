import { Rng } from '../core/rng';
import { t, localizeDigits } from '../i18n';
import { LAUNCHER_X, LAUNCHER_Y, W, type Ball } from './types';
import type { Arcade, ArcadeResult } from './arcade';
import type { World } from './world';

export const RELAY_BOARDS = 5;
export const RELAY_MEDALS = [1500, 3500, 6000] as const;
export const RELAY_COLORS = { star: '#69ffdf', sun: '#ffd166', mine: '#ff607f', shield: '#85afff' };
export interface RelayGhost { path: number[]; score: number }
export interface RelayNode {
  kind: keyof typeof RELAY_COLORS;
  x: number; y: number; r: number; taken: boolean;
}

export function touchesNode(n: RelayNode, b: Pick<Ball, 'x' | 'y' | 'r'>): boolean {
  return !n.taken && (n.x - b.x) ** 2 + (n.y - b.y) ** 2 <= (n.r + b.r) ** 2;
}

// Fold an uninterrupted ray back into the playfield at the two side rails.
function railX(slope: number, rise: number, r: number): number {
  const width = W - 2 * r;
  const x = (LAUNCHER_X - r + slope * rise) % (2 * width);
  return r + width - Math.abs(Math.abs(x) - width);
}

export function relayBoard(seed: number, board: number, radius: number) {
  const rng = new Rng(seed).fork(board);
  const nodes: RelayNode[] = [];
  const origin = LAUNCHER_Y - 16;
  const safe = rng.range(.53, 1.08 + board * .13) * (rng.chance(.5) ? -1 : 1);
  const alternate = -Math.sign(safe) * rng.range(.38, 1.8);
  function place(x: number, y: number, kind: RelayNode['kind']): boolean {
    if (nodes.some(n => (n.x - x) ** 2 + (n.y - y) ** 2 < 54 ** 2)) return false;
    nodes.push({ x, y, kind, r: kind === 'star' ? 16 : 19, taken: false });
    return true;
  }
  // Seed two lines of play. Keep the first one clear all the way to its sun.
  for (const slope of [safe, alternate]) {
    for (const rise of [125, 250, 375, 500, 630]) {
      const dy = rise + rng.range(-26, 26);
      const x = Math.max(24, Math.min(W - 24, railX(slope, dy, radius)));
      const shield = board >= 2 && slope === alternate && rise === 125;
      place(x, origin - dy, shield ? 'shield' : rise === 630 ? 'sun' : 'star');
    }
  }
  for (let i = 0; i < 300 && nodes.length < 17; i++) {
    place(rng.range(35, W - 35), rng.range(158, 728), nodes.filter(n => n.kind === 'sun').length < 2 ? 'sun' : 'star');
  }
  for (let i = 0; i < 300 && nodes.length < 20 + board; i++) {
    const x = rng.range(35, W - 35), y = rng.range(160, 713);
    if (Math.abs(x - railX(safe, origin - y, radius)) > 46 * Math.hypot(1, safe)) place(x, y, 'mine');
  }
  return { nodes: rng.shuffle(nodes), slope: safe };
}

export class RelayRun implements Arcade {
  readonly kind = 'relay';
  readonly walls = [];
  readonly gates = [];
  readonly targets = [];
  readonly launchGap = 0.1;
  readonly balls = 1;
  readonly preview = 3;
  timeScale = 1;
  nodes: RelayNode[];
  splits: number[] = [];
  score = 0;
  shot = 0;
  chain = 0;
  flying = false;
  armed = false;
  shielded = false;
  boostedBoard = 0;
  ghostVisible = true;
  ghost: RelayGhost[] = [];
  routes: RelayGhost[] = [];
  private path: number[] = [];
  private lastX = 0;
  private lastY = 0;

  get reference(): RelayGhost | undefined {
    return this.ghostVisible && !this.flying ? this.ghost[this.splits.length] : undefined;
  }

  toggleBoost(): void {
    if (this.canFire() && !this.boostedBoard) this.armed = !this.armed;
  }

  constructor(private w: World) {
    this.nodes = this.layout();
  }

  private layout(): RelayNode[] {
    return relayBoard(this.w.cfg.seed, this.splits.length, this.w.build.stats.radius).nodes;
  }

  get board(): number { return Math.min(RELAY_BOARDS, this.splits.length + 1); }
  canFire(): boolean { return !this.flying && this.splits.length < RELAY_BOARDS && this.w.hand > 0; }
  onFire(): void {
    this.flying = true;
    if (this.armed) this.boostedBoard = this.board;
    this.path = [LAUNCHER_X, LAUNCHER_Y - 16];
  }
  hit(): 'pass' { return 'pass'; }
  touch(): void {}

  collideBall(b: Ball): void {
    const w = this.w;
    this.lastX = b.x;
    this.lastY = b.y;
    if (b.wallBounces > 3) { w.sendHome(b); return; }
    if (this.path.length < 2 + 2 * b.wallBounces) this.path.push(b.x, b.y);
    for (const n of this.nodes) {
      if (!touchesNode(n, b)) continue;
      n.taken = true;
      const { x, y, kind } = n;
      const color = RELAY_COLORS[kind];
      w.emit({ t: 'ring', x, y, r: 48, color, dur: .32 });
      w.emit({ t: 'burst', x, y, n: 15, color, size: 3, speed: 195 });
      if (kind === 'shield') this.shielded = true;
      if (kind === 'mine') {
        if (this.shielded) {
          this.shielded = false;
          w.emit({ t: 'sfx', name: 'shield', pitch: 1.25 });
          w.emit({ t: 'text', x, y: y - 26, text: t('relay.defused'), color: RELAY_COLORS.shield });
          continue;
        }
        if (this.armed) {
          this.score -= this.shot;
          this.shot = 0;
        }
        w.emit({ t: 'sfx', name: 'explode', vol: .6 });
        w.emit({ t: 'text', x, y: y - 26, text: t(this.armed ? 'relay.bust' : 'relay.mine'), color });
        w.sendHome(b);
        return;
      }
      const points = ((kind === 'sun' ? 300 : 100) + 50 * this.chain++) * (this.armed ? 2 : 1);
      this.score += points;
      this.shot += points;
      w.emit({ t: 'sfx', name: kind === 'sun' ? 'relic' : 'shatter', pitch: .88 + this.chain * .12, vol: .7 });
      w.emit({ t: 'text', x, y: y - 24, text: localizeDigits('+' + points), color });
    }
  }

  update(): void {
    const w = this.w;
    if (!this.flying || w.launchQueue || w.balls.length) return;
    this.flying = false;
    this.armed = false;
    this.path.push(this.lastX, this.lastY);
    this.routes.push({ score: this.shot, path: this.path });
    this.splits.push(this.shot);
    this.shielded = false;
    if (this.splits.length === RELAY_BOARDS) {
      w.emit({ t: 'sfx', name: 'victory' });
      w.finish(true);
      w.endTimer = .45;
    } else {
      if (this.board === 3) w.banner(t('relay.shield'), RELAY_COLORS.shield, t('relay.guard'));
      this.shot = this.chain = 0;
      this.nodes = this.layout();
    }
  }

  result(): ArcadeResult {
    return { mode: this.kind, cleared: this.splits.length === RELAY_BOARDS, score: this.score, splits: [...this.splits],
      routes: [...this.routes], boostedBoard: this.boostedBoard, relayDay: this.w.cfg.relayDay, coins: 0, time: this.w.time };
  }
}
