import { t, type UiKey } from '../i18n';
import { angleDiff, clamp, closestOnSegment, reflect, segmentsCross, type Vec2 } from '../core/math';
import { ballHitEnemy, sparkNearest, weakPointAt } from './combat';
import { Mark } from './highlight';
import { RelayRun, touchesNode, type RelayNode } from './relay';
import { isPickup, TrickshotRun, type Target } from './arcade';
import {
  FIELD_TOP, FLOOR_Y, H, LAUNCHER_X, LAUNCHER_Y, SIM_DT, TRAIL_LEN, W,
  type Ball, type Enemy, type Segment,
} from './types';
import { BANK_SURGE, momentumTier, POWER_MOMENTUM, TIER_SPEED, type World } from './world';
import { SIGNAL_MOMENTUM, SIGNAL_RADIUS } from './resonance';

/** Balls may never travel closer to horizontal than this (prevents endless side-to-side loops). */
export const MIN_DY = 0.14;
const HIT_COOLDOWN = 0.2;
/** A flying ball that makes no progress and hits nothing for this long is trapped and sent home. */
export const STUCK_TIME = 3;
const STUCK_RADIUS = 110;
/** A flying ball that has touched no enemy for this long is wandering uselessly and comes home. */
export const IDLE_FLIGHT_TIME = 15;
/** Consecutive portal jumps allowed without a bounce or hit in between. */
export const MAX_PORTAL_HOPS = 2;
const tmp: Vec2 = { x: 0, y: 0 };
const tmp2: Vec2 = { x: 0, y: 0 };
const rv: Vec2 = { x: 0, y: 0 };

/** Height at which Rift Phase re-enters the arena. */
export const phaseY = (r: number): number => FIELD_TOP + r + 6;

/**
 * Where a ball phasing to the top of the arena can re-enter. Corner deflectors close off small
 * pockets against the walls, so the exit slides toward the centre until it is clear of every
 * deflector and has a straight line into the open arena.
 */
export function phaseExitX(w: World, x: number, r: number): number {
  const y = phaseY(r);
  const cx = W / 2;
  const cy = H / 2;
  let px = clamp(x, r + 2, W - r - 2);
  for (let i = 0; i < 80; i++) {
    let ok = true;
    for (const s of w.segments) {
      if (s.kind !== 'deflector') continue;
      closestOnSegment(px, y, s.ax, s.ay, s.bx, s.by, tmp);
      if ((px - tmp.x) ** 2 + (y - tmp.y) ** 2 < (r + 2) ** 2 || segmentsCross(px, y, cx, cy, s.ax, s.ay, s.bx, s.by)) {
        ok = false;
        break;
      }
    }
    if (ok) return px;
    px += px < cx ? 4 : -4;
  }
  return cx;
}

export function enforceAngle(b: { dx: number; dy: number }): void {
  const l = Math.hypot(b.dx, b.dy) || 1;
  b.dx /= l;
  b.dy /= l;
  if (Math.abs(b.dy) < MIN_DY) {
    const sy = b.dy >= 0 ? 1 : -1;
    const sx = b.dx >= 0 ? 1 : -1;
    b.dy = sy * MIN_DY;
    b.dx = sx * Math.sqrt(1 - MIN_DY * MIN_DY);
  }
}

/** The parts of a ball that its speed and steering depend on (shared with the aim tracer). */
type Mover = Pick<Ball, 'x' | 'y' | 'dx' | 'dy' | 'wallBounces' | 'boost' | 'momentum'>;

export function effectiveTier(w: World, b: Pick<Ball, 'momentum'>): number {
  let t = momentumTier(b.momentum);
  if (w.combo.count >= 25 && w.build.has('combo_reactor')) t = Math.max(t, 2);
  return t;
}

export function ballSpeed(w: World, b: Mover): number {
  const st = w.build.stats;
  let s = st.speed * (1 + Math.min(st.wallAccel * b.wallBounces, 1)) * b.boost * TIER_SPEED[effectiveTier(w, b)];
  for (const e of w.fieldEnemies) {
    if (e.def.ai !== 'warden') continue;
    const dx = e.x - b.x;
    const dy = e.y - b.y;
    if (dx * dx + dy * dy < 115 * 115) s *= 0.55;
  }
  // The Chronarch's time stop and its stasis bubbles.
  if (w.timeStop > 0) s *= 0.12;
  for (const z of w.zones) {
    if (z.kind === 'stasis' && (z.x - b.x) ** 2 + (z.y - b.y) ** 2 < z.r * z.r) {
      s *= 0.5;
      break;
    }
  }
  if (w.arcade?.speedMult) s *= w.arcade.speedMult;
  return Math.max(40, s);
}

/** `stormDir` lets the aim tracer use a gravity-storm direction it has advanced ahead of time. */
function steer(w: World, b: Mover, dt: number, spd: number, stormDir?: number): void {
  const st = w.build.stats;
  let ax = 0;
  let ay = 0;
  if (st.magnetism > 0) {
    w.grid.query(b.x, b.y, 170, w.q);
    let best: Enemy | null = null;
    let bd = Infinity;
    for (const e of w.q) {
      if (!e.alive) continue;
      const dx = e.x - b.x;
      const dy = e.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bd && dx * b.dx + dy * b.dy > 0) {
        bd = d2;
        best = e;
      }
    }
    if (best) {
      const want = Math.atan2(best.y - b.y, best.x - b.x);
      const cur = Math.atan2(b.dy, b.dx);
      const turn = clamp(angleDiff(cur, want), -st.magnetism * dt, st.magnetism * dt);
      const na = cur + turn;
      b.dx = Math.cos(na);
      b.dy = Math.sin(na);
    }
  }
  for (const o of w.obstacles) {
    if (o.kind !== 'well') continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const d = Math.hypot(dx, dy);
    const range = o.r * 1.6;
    if (d < range && d > 1) {
      const pull = o.strength * (1 - d / range);
      ax += (dx / d) * pull;
      ay += (dy / d) * pull;
    }
  }
  for (const e of w.fieldEnemies) {
    const dx = e.x - b.x;
    const dy = e.y - b.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) continue;
    if (e.def.ai === 'magnet' && d < 150) {
      const pull = 650 * (1 - d / 150);
      ax += (dx / d) * pull;
      ay += (dy / d) * pull;
    } else if (e.def.id === 'boss_magnetar' && d < 320) {
      const pulse = e.t1 > 0;
      const pull = (pulse ? -2600 : 820 + e.phase * 300) * (1 - d / 320);
      ax += (dx / d) * pull;
      ay += (dy / d) * pull;
    } else if (e.def.id === 'boss_sovereign' && d < 280) {
      const pull = (560 + e.phase * 160) * (1 - d / 280);
      ax += (dx / d) * pull;
      ay += (dy / d) * pull;
    } else if (e.def.ai === 'pulsar' && e.t1 > 0 && d < 130) {
      const push = -2400 * (1 - d / 130);
      ax += (dx / d) * push;
      ay += (dy / d) * push;
    }
  }
  const storm = stormDir ?? (w.event?.id === 'gravity_storm' ? w.event.dir : 0);
  if (storm) ax += 380 * storm;
  if (ax !== 0 || ay !== 0) {
    b.dx += (ax * dt) / spd;
    b.dy += (ay * dt) / spd;
  }
  enforceAngle(b);
}

function recentlyHit(w: World, b: Ball, id: number): boolean {
  for (let i = 0; i < b.recentId.length; i++) {
    if (b.recentId[i] === id && w.time - b.recentT[i] < HIT_COOLDOWN) return true;
  }
  return false;
}

function markHit(w: World, b: Ball, id: number): void {
  b.recentId.push(id);
  b.recentT.push(w.time);
  if (b.recentId.length > 6) {
    b.recentId.shift();
    b.recentT.shift();
  }
}

export function onWallBounce(w: World, b: Ball, x: number, y: number, nx: number, ny: number, kind: Segment['kind'] | 'bumper' | 'crate' | 'pylon'): void {
  const st = w.build.stats;
  const double = w.event?.id === 'double_bounce';
  b.flight?.record(w.time, b, Mark.Bank);
  b.wallBounces += double ? 2 : 1;
  b.bounceChain++;
  b.pierceLeft = st.pierce;
  b.portalHops = 0;
  b.pulse = 1;
  if (b.wallBounces > w.run.maxWallChain) w.run.maxWallChain = b.wallBounces;
  if (b.bounceChain > w.run.maxBounceChain) w.run.maxBounceChain = b.bounceChain;
  w.emit({ t: 'wall', x, y, nx, ny, color: kind === 'shield' ? '#8fa8ff' : w.trailColors[1] });
  if (kind !== 'bumper') w.emit({ t: 'sfx', name: kind === 'shield' ? 'shield' : 'wall', pitch: 1 + Math.min(b.wallBounces, 20) * 0.03, vol: 0.35 });
  if (double) sparkNearest(w, b.x, b.y, st.damage * 0.6, '#8fa8ff');
  for (const [bh, p] of w.bh) bh.onWall?.(w, b, p, kind);
}

function collideSegments(w: World, b: Ball, segs: Segment[]): void {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    closestOnSegment(b.x, b.y, s.ax, s.ay, s.bx, s.by, tmp);
    const dx = b.x - tmp.x;
    const dy = b.y - tmp.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= b.r * b.r) continue;
    let nx: number;
    let ny: number;
    const d = Math.sqrt(d2);
    if (d < 1e-6) {
      nx = -(s.by - s.ay);
      ny = s.bx - s.ax;
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      if (nx * b.dx + ny * b.dy > 0) {
        nx = -nx;
        ny = -ny;
      }
    } else {
      nx = dx / d;
      ny = dy / d;
    }
    b.x = tmp.x + nx * (b.r + 0.01);
    b.y = tmp.y + ny * (b.r + 0.01);
    if (b.dx * nx + b.dy * ny < 0) {
      reflect(b.dx, b.dy, nx, ny, rv);
      b.dx = rv.x;
      b.dy = rv.y;
      enforceAngle(b);
      if (s.ref) s.ref.flash = 1;
      onWallBounce(w, b, tmp.x, tmp.y, nx, ny, s.kind);
    }
  }
}

function bounceCircle(b: Ball, cx: number, cy: number, cr: number): { nx: number; ny: number } | null {
  const dx = b.x - cx;
  const dy = b.y - cy;
  const rr = cr + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 1;
  const nx = dx / d;
  const ny = dy / d;
  b.x = cx + nx * (rr + 0.01);
  b.y = cy + ny * (rr + 0.01);
  if (b.dx * nx + b.dy * ny < 0) {
    reflect(b.dx, b.dy, nx, ny, rv);
    b.dx = rv.x;
    b.dy = rv.y;
    enforceAngle(b);
  }
  return { nx, ny };
}

function collideObstacles(w: World, b: Ball): void {
  for (let i = 0; i < w.obstacles.length; i++) {
    const o = w.obstacles[i];
    switch (o.kind) {
      case 'bumper': {
        const n = bounceCircle(b, o.x, o.y, o.r);
        if (n) {
          o.flash = 1;
          b.boost = 1.35;
          if (!recentlyHit(w, b, -1000 - i)) {
            markHit(w, b, -1000 - i);
            w.addCombo(1);
            w.emit({ t: 'sfx', name: 'bumper' });
            onWallBounce(w, b, o.x + n.nx * o.r, o.y + n.ny * o.r, n.nx, n.ny, 'bumper');
          }
        }
        break;
      }
      case 'barrel': {
        if (!o.alive) break;
        const n = bounceCircle(b, o.x, o.y, o.r);
        if (n) w.detonateBarrel(o, 0);
        break;
      }
      case 'spore': {
        if (!o.alive) break;
        const n = bounceCircle(b, o.x, o.y, o.r);
        if (n) w.burstSpore(o);
        break;
      }
      case 'pylon': {
        const n = bounceCircle(b, o.x, o.y, o.r);
        if (n) {
          o.flash = 1;
          if (!recentlyHit(w, b, -3000 - i)) {
            markHit(w, b, -3000 - i);
            w.addCombo(1);
            w.zapPylon(o);
            onWallBounce(w, b, o.x + n.nx * o.r, o.y + n.ny * o.r, n.nx, n.ny, 'pylon');
          }
        }
        break;
      }
      case 'booster': {
        if ((b.x - o.x) ** 2 + (b.y - o.y) ** 2 < o.r * o.r) {
          b.boost = Math.max(b.boost, 1.55);
          if (!recentlyHit(w, b, -4000 - i)) {
            markHit(w, b, -4000 - i);
            o.flash = 1;
            b.momentum += w.build.stats.momentumGain;
            w.emit({ t: 'sfx', name: 'bumper', pitch: 1.5, vol: 0.35 });
          }
        }
        break;
      }
      case 'prism': {
        // Launched balls split off two shards on the way through; shards and clones pass untouched.
        if (b.kind !== 'main' || (b.x - o.x) ** 2 + (b.y - o.y) ** 2 >= o.r * o.r || recentlyHit(w, b, -5000 - i)) break;
        markHit(w, b, -5000 - i);
        b.recentT[b.recentT.length - 1] = w.time + 0.6;
        o.flash = 1;
        for (const s of [-1, 1]) {
          const a = Math.atan2(b.dy, b.dx) + s * 0.38;
          const shard = w.spawnBall('shard', b.x, b.y, Math.cos(a), Math.sin(a), b);
          if (shard) {
            shard.life = 4;
            shard.prism = true;
          }
        }
        w.addCombo(1);
        w.emit({ t: 'ring', x: o.x, y: o.y, r: o.r * 1.8, color: '#ff9af0', dur: 0.3 });
        w.emit({ t: 'sfx', name: 'split', pitch: 1.3, vol: 0.5 });
        break;
      }
      case 'crate': {
        if (!o.alive) break;
        const cx = clamp(b.x, o.x, o.x + o.w);
        const cy = clamp(b.y, o.y, o.y + o.h);
        const dx = b.x - cx;
        const dy = b.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= b.r * b.r) break;
        let d = Math.sqrt(d2);
        let nx = dx;
        let ny = dy;
        if (d < 1e-6) {
          ny = b.dy > 0 ? -1 : 1;
          nx = 0;
          d = 1;
        }
        nx /= d;
        ny /= d;
        b.x = cx + nx * (b.r + 0.01);
        b.y = cy + ny * (b.r + 0.01);
        if (b.dx * nx + b.dy * ny < 0) {
          reflect(b.dx, b.dy, nx, ny, rv);
          b.dx = rv.x;
          b.dy = rv.y;
          enforceAngle(b);
          o.flash = 1;
          o.hp--;
          onWallBounce(w, b, cx, cy, nx, ny, 'crate');
          if (o.hp <= 0) {
            o.alive = false;
            o.respawn = 14;
            w.addCombo(2);
            w.emit({ t: 'burst', x: o.x + o.w / 2, y: o.y + o.h / 2, color: '#c9a36b', n: 16, speed: 220 });
            w.emit({ t: 'sfx', name: 'crate' });
          }
        }
        break;
      }
      case 'portal': {
        // A ball must bounce or strike something between jumps: no portal-to-portal loops.
        if (b.portalCd > 0 || b.portalHops >= MAX_PORTAL_HOPS) break;
        const inA = (b.x - o.ax) ** 2 + (b.y - o.ay) ** 2 < o.r * o.r;
        const inB = !inA && (b.x - o.bx) ** 2 + (b.y - o.by) ** 2 < o.r * o.r;
        if (inA || inB) {
          const [fx, fy, tx, ty] = inA ? [o.ax, o.ay, o.bx, o.by] : [o.bx, o.by, o.ax, o.ay];
          w.emit({ t: 'ring', x: fx, y: fy, r: 34, color: '#c77dff' });
          b.flight?.record(w.time, b, Mark.Bank);
          b.x = tx + b.dx * 2;
          b.y = ty + b.dy * 2;
          b.flight?.record(w.time, b, Mark.Jump);
          b.portalCd = 0.45;
          b.portalHops++;
          b.momentum += 2 * w.build.stats.momentumGain;
          b.trail.length = 0;
          w.addCombo(1);
          w.emit({ t: 'ring', x: tx, y: ty, r: 34, color: '#c77dff' });
          w.emit({ t: 'sfx', name: 'portal' });
        }
        break;
      }
      case 'oil': {
        if (o.burning > 0) break;
        if (!w.build.has('evo_inferno') && w.cfg.core !== 'pyro') break;
        if ((b.x - o.x) ** 2 + (b.y - o.y) ** 2 < o.r * o.r) {
          o.burning = 5;
          w.emit({ t: 'sfx', name: 'ignite' });
        }
        break;
      }
      default:
        break;
    }
  }
}

function shieldBlocks(e: Enemy, ny: number, after = 0): boolean {
  return e.def.ai === 'shielder' && e.phase < 3 && ny > 0.45 && e.st.frozenT <= after;
}

/** A direct first contact (including a block) spends this ball's chance. Other balls in
 * its volley can still win the bonus, even if another volley has launched in the meantime. */
function claimBank(w: World, b: Ball, e: Enemy, blocked: boolean): boolean {
  const bonus = b.bankBonus;
  if (!bonus) return false;
  b.bankBonus = undefined;
  if (bonus.claimed || !b.wallBounces) return false;
  bonus.claimed = true;
  w.powerBanks++;
  const battery = w.cfg.technique === 'battery';
  w.chargeSurge(BANK_SURGE + (battery ? 10 : 0));
  if (battery) w.recallCooldown = Math.max(0, w.recallCooldown - 3);
  if (blocked) e.phase = 3;
  const color = '#ffe39b';
  w.emit({ t: 'sfx', name: 'powerBank' });
  w.emit({ t: 'ring', x: e.x, y: e.y, r: e.r + 28, color, dur: .34 });
  w.emit({ t: 'burst', x: b.x, y: b.y, color: blocked ? '#4fd1ff' : color, n: 12, speed: 220 });
  w.emit({ t: 'text', x: e.x, y: e.y - e.r - 12, text: t(blocked ? 'fx.bankBreak' : 'fx.powerBank'), color });
  return true;
}

function collideEnemies(w: World, b: Ball): void {
  w.grid.query(b.x, b.y, b.r, w.q);
  for (const e of w.q) {
    if (!e.alive || e.spawnT < 0.1) continue;
    const dx = b.x - e.x;
    const dy = b.y - e.y;
    const rr = e.r + b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) continue;
    if (recentlyHit(w, b, e.id)) continue;
    markHit(w, b, e.id);
    // Striking enemies is progress, even from a tight ceiling trap.
    b.stuckT = 0;
    b.idleT = 0;
    b.portalHops = 0;
    const d = Math.sqrt(d2) || 1;
    const nx = dx / d;
    const ny = dy / d;
    // Shielder: frontal (downward-facing) shield deflects hits from below.
    const blocked = shieldBlocks(e, ny);
    const bank = claimBank(w, b, e, blocked);
    if (blocked && !bank) {
      b.flight?.record(w.time, b, Mark.Bank);
      bounceCircle(b, e.x, e.y, e.r);
      e.flash = 0.05;
      e.phase++; // shields crack after 3 blocks
      if (e.phase >= 3) {
        w.emit({ t: 'burst', x: e.x, y: e.y + e.r, color: '#4fd1ff', n: 14, speed: 200 });
        w.emit({ t: 'text', x: e.x, y: e.y - e.r - 8, text: t('fx.shieldBroken'), color: '#4fd1ff' });
        w.emit({ t: 'sfx', name: 'shieldbreak' });
      }
      w.emit({ t: 'wall', x: e.x + nx * e.r, y: e.y + ny * e.r, nx, ny, color: '#4fd1ff' });
      w.emit({ t: 'sfx', name: 'shield', vol: 0.5 });
      b.bounceChain++;
      return;
    }
    const passes = ballHitEnemy(w, b, e);
    if (b.flight) {
      b.flight.record(w.time, b, Mark.Hit);
      if (!w.bestFlight || b.flight.hits > w.bestFlight.hits) w.bestFlight = b.flight;
    }
    if (b.payload) w.payload.impact(b, e);
    if (!passes) {
      if (b.dx * nx + b.dy * ny < 0) {
        reflect(b.dx, b.dy, nx, ny, rv);
        b.dx = rv.x;
        b.dy = rv.y;
      }
      if (e.alive) {
        b.x = e.x + nx * (rr + 0.5);
        b.y = e.y + ny * (rr + 0.5);
      }
      if (e.def.directMult) b.boost = Math.max(b.boost, 1.15);
      enforceAngle(b);
    }
    return;
  }
}

/** Where a ball touches a target, as the surface normal; null when apart. Blocks are squares of half-size `r`. */
function targetContact(b: { x: number; y: number; r: number; dy: number }, tg: Target, out: Vec2): { nx: number; ny: number } | null {
  if (tg.shape === 'block') {
    const hh = tg.hh ?? tg.r;
    const cx = clamp(b.x, tg.x - tg.r, tg.x + tg.r);
    const cy = clamp(b.y, tg.y - hh, tg.y + hh);
    const dx = b.x - cx;
    const dy = b.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= b.r * b.r) return null;
    out.x = cx;
    out.y = cy;
    if (d2 < 1e-9) {
      // The centre is inside the block: leave by the nearest face.
      const ox = b.x - tg.x;
      const oy = b.y - tg.y;
      if (Math.abs(ox) / tg.r > Math.abs(oy) / hh) { out.x = tg.x + Math.sign(ox || 1) * tg.r; return { nx: Math.sign(ox || 1), ny: 0 }; }
      out.y = tg.y + Math.sign(oy || (b.dy > 0 ? -1 : 1)) * hh;
      return { nx: 0, ny: Math.sign(oy || (b.dy > 0 ? -1 : 1)) };
    }
    const d = Math.sqrt(d2);
    return { nx: dx / d, ny: dy / d };
  }
  const dx = b.x - tg.x;
  const dy = b.y - tg.y;
  const rr = tg.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 1;
  out.x = tg.x + (dx / d) * tg.r;
  out.y = tg.y + (dy / d) * tg.r;
  return { nx: dx / d, ny: dy / d };
}

/** Arcade targets: crystals and blocks reflect the ball (or let it through), pickups are flown through. */
function collideTargets(w: World, b: Ball): void {
  const a = w.arcade!;
  for (let i = 0; i < a.targets.length; i++) {
    const tg = a.targets[i];
    if (!tg.alive) continue;
    const n = targetContact(b, tg, tmp);
    if (!n) continue;
    if (isPickup(tg.kind)) {
      a.touch(b, tg);
      continue;
    }
    const cx = tmp.x;
    const cy = tmp.y;
    if (recentlyHit(w, b, tg.id)) {
      // Still overlapping a target it just struck: keep it outside rather than tunnelling.
      if (tg.alive && b.dx * n.nx + b.dy * n.ny < 0) {
        reflect(b.dx, b.dy, n.nx, n.ny, rv);
        b.dx = rv.x;
        b.dy = rv.y;
        enforceAngle(b);
      }
      continue;
    }
    markHit(w, b, tg.id);
    b.stuckT = 0;
    b.idleT = 0;
    b.portalHops = 0;
    if (a.hit(b, tg) === 'pass') continue;
    // Bounce: push out along the normal and reflect, counting it as a bounce (bank crystals accept it).
    if (tg.shape === 'block') {
      b.x = cx + n.nx * (b.r + 0.01);
      b.y = cy + n.ny * (b.r + 0.01);
    } else {
      b.x = tg.x + n.nx * (tg.r + b.r + 0.01);
      b.y = tg.y + n.ny * (tg.r + b.r + 0.01);
    }
    if (b.dx * n.nx + b.dy * n.ny < 0) {
      reflect(b.dx, b.dy, n.nx, n.ny, rv);
      b.dx = rv.x;
      b.dy = rv.y;
      enforceAngle(b);
    }
    onWallBounce(w, b, cx, cy, n.nx, n.ny, 'crate');
  }
}

function collideProjectiles(w: World, b: Ball): void {
  for (const p of w.projectiles) {
    if (!p.alive) continue;
    const rr = p.r + b.r + 4;
    if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 < rr * rr) {
      p.alive = false;
      w.addCombo(1);
      w.emit({ t: 'burst', x: p.x, y: p.y, color: p.color, n: 10, speed: 180 });
      w.emit({ t: 'sfx', name: 'intercept' });
    }
  }
}

function handleFloor(w: World, b: Ball): void {
  for (const [bh, p] of w.bh) {
    if (bh.onFloor?.(w, b, p)) return;
  }
  if (b.floorBounces > 0) {
    b.floorBounces--;
    b.y = FLOOR_Y - 0.5;
    b.flight?.record(w.time, b, Mark.Bank);
    b.dy = -Math.abs(b.dy);
    w.emit({ t: 'wall', x: b.x, y: FLOOR_Y, nx: 0, ny: -1, color: '#7dff8a' });
    w.emit({ t: 'sfx', name: 'net' });
    return;
  }
  if (b.kind !== 'main') {
    b.dead = true;
    w.emit({ t: 'burst', x: b.x, y: FLOOR_Y, color: w.trailColors[1], n: 5, speed: 90 });
    return;
  }
  sendHome(w, b, FLOOR_Y);
}

/** Ends a main ball's flight: it arcs back to the launcher, keeping momentum if the build allows. */
export function sendHome(w: World, b: Ball, fromY: number): void {
  // preserve momentum for the next launch if the build allows it
  let keep = 0;
  if (w.build.has('perpetual_motion')) keep = b.momentum;
  else if (w.build.has('stabilizer')) {
    const t = momentumTier(b.momentum);
    keep = t > 0 ? [0, 5, 12, 25, 45][t - 1] : 0;
  }
  if (keep > 0) w.savedMomentum.push(keep);
  b.state = 'returning';
  b.returnT = 0;
  b.rx = b.x;
  b.ry = fromY;
  b.trail.length = 0;
}

/**
 * Safety net against geometry traps (a ball wedged in a pocket bouncing forever). A ball that
 * stays within a small area without hitting an enemy is released: main balls return home,
 * temporary balls fizzle out. Legit ceiling traps keep hitting enemies, which resets the timer.
 */
function checkTrapped(w: World, b: Ball, dt: number): void {
  b.idleT += dt;
  const dx = b.x - b.anchorX;
  const dy = b.y - b.anchorY;
  if (dx * dx + dy * dy > STUCK_RADIUS * STUCK_RADIUS) {
    b.anchorX = b.x;
    b.anchorY = b.y;
    b.stuckT = 0;
  } else b.stuckT += dt;
  if (b.stuckT < STUCK_TIME && b.idleT < IDLE_FLIGHT_TIME) return;
  w.emit({ t: 'ring', x: b.x, y: b.y, r: 30, color: '#8debdc' });
  if (b.kind === 'main') sendHome(w, b, b.y);
  else b.dead = true;
}

export function stepBall(w: World, b: Ball, dt: number): void {
  if (b.state === 'returning') {
    b.returnT += dt * 4;
    const t = Math.min(1, b.returnT);
    const ease = 1 - Math.pow(1 - t, 3);
    b.x = b.rx + (LAUNCHER_X - b.rx) * ease;
    b.y = b.ry + (LAUNCHER_Y - 16 - b.ry) * ease - Math.sin(t * Math.PI) * 45;
    if (t >= 1) {
      b.dead = true;
      let mainInFlight = 0;
      for (const o of w.balls) if (o.kind === 'main' && !o.dead && o !== b) mainInFlight++;
      w.hand = Math.min(w.hand + 1, Math.max(0, w.maxBallsAllowed() - mainInFlight));
    }
    return;
  }
  if (b.life > 0) {
    b.life -= dt;
    if (b.life <= 0) {
      b.dead = true;
      w.emit({ t: 'burst', x: b.x, y: b.y, color: w.trailColors[1], n: 6, speed: 90 });
      return;
    }
  }
  b.portalCd -= dt;
  b.boost = 1 + (b.boost - 1) * Math.exp(-dt * 2.5);
  b.pulse = Math.max(0, b.pulse - dt * 6);

  let spd = ballSpeed(w, b);
  steer(w, b, dt, spd);
  const prevTier = momentumTier(b.momentum);

  let remaining = spd * dt;
  const maxStep = Math.max(2, b.r * 0.6);
  while (remaining > 0 && !b.dead && b.state === 'flight') {
    const s = Math.min(remaining, maxStep);
    remaining -= s;
    b.x += b.dx * s;
    b.y += b.dy * s;
    collideSegments(w, b, w.segments);
    if (w.dynSegments.length) collideSegments(w, b, w.dynSegments);
    collideObstacles(w, b);
    w.resonance.touch(b);
    if (w.arcade) {
      w.arcade.collideBall?.(b);
      collideTargets(w, b);
    } else collideEnemies(w, b);
    if (w.projectiles.length) collideProjectiles(w, b);
    if (b.y < FIELD_TOP + b.r - 2) b.y = FIELD_TOP + b.r; // safety clamp
    if (b.x < b.r - 2 || b.x > W - b.r + 2) b.x = clamp(b.x, b.r, W - b.r);
    if (b.y > FLOOR_Y) handleFloor(w, b);
  }
  b.flight?.record(w.time, b);
  if (b.state === 'flight' && !b.dead) checkTrapped(w, b, dt);

  const tier = momentumTier(b.momentum);
  if (tier > prevTier && b.kind === 'main') {
    if (tier > w.run.maxMomentumTier) w.run.maxMomentumTier = tier;
    w.bus.emit('momentum', { tier });
    w.emit({ t: 'text', x: b.x, y: b.y - 20, text: t(`momentum.pop${tier}` as UiKey), color: ['#fff', '#7ad7ff', '#ffe066', '#ff7ad9', '#ff3b3b'][tier] });
    w.emit({ t: 'ring', x: b.x, y: b.y, r: 30 + tier * 10, color: ['#fff', '#7ad7ff', '#ffe066', '#ff7ad9', '#ff3b3b'][tier] });
    w.emit({ t: 'sfx', name: 'tier', pitch: 1 + tier * 0.15 });
  }

  // trail sampling by distance keeps trails consistent at any speed
  const tr = b.trail;
  const n = tr.length;
  if (n < 2 || (tr[n - 2] - b.x) ** 2 + (tr[n - 1] - b.y) ** 2 > 36) {
    tr.push(b.x, b.y);
    if (tr.length > TRAIL_LEN * 2) tr.splice(0, 2);
  }
}

// ------------------------------------------------------------------ aim preview
/** Marks a teleport/phase in a traced polyline: renderers must not join across it. */
export const TRACE_BREAK = NaN;

export interface AimTrace {
  ex: number;
  ey: number;
  enemy: Enemy | null;
  target?: Target;
  mine?: RelayNode;
  signals: number;
  banked?: boolean;
  /** First contact assuming the target stays put. Cooldowns and weak point rotation advance. */
  contact?: 'shield' | 'weak' | 'hit' | 'bankRequired' | 'bankBreak' | 'powerBank';
}

/**
 * Traces the path a launched ball would take, stopping at the first enemy. It uses the
 * same reflection rules, speed and per-tick steering (gravity wells, magnets, homing,
 * gravity storms) as the real ball, and follows portals, Rift Phase and safety-net
 * floor bounces. Writes polyline points to `out`; a TRACE_BREAK pair separates jumps.
 */
export function traceAim(w: World, maxLen: number, maxBounces: number, out: number[], banks?: number[]): AimTrace {
  out.length = 0;
  if (banks) banks.length = 0;
  const st = w.build.stats;
  const g = {
    x: LAUNCHER_X, y: LAUNCHER_Y - 16, dx: w.aim.dx, dy: w.aim.dy, r: st.radius,
    wallBounces: 0, boost: 1, momentum: Math.max(st.momentumStart, w.savedMomentum[w.savedMomentum.length - 1] ?? 0),
  };
  out.push(g.x, g.y);
  const powered = w.isPowerWindow();
  if (powered) g.momentum += POWER_MOMENTUM * st.momentumGain;
  const nodes = w.resonance.nodes;
  const reach2 = (g.r + SIGNAL_RADIUS) ** 2;
  let signals = 0;
  let hasShield = false, defused: RelayNode | undefined;
  let flightTime = 0;
  let len = 0;
  let bounces = 0;
  let remaining = 0; // distance left in the current simulated tick
  let portalCd = 0;
  let portalHops = 0;
  let floorBounces = st.floorBounces;
  let phased = false;
  let curved = 0;
  // Gravity storms flip on a timer; advance a copy so long previews bend the right way.
  const ev = w.event;
  let storm = ev?.id === 'gravity_storm' ? { timer: ev.timer, dir: ev.dir, left: ev.dur - ev.t } : null;
  const maxStep = Math.max(2, g.r * 0.6);
  const segs = w.dynSegments.length ? w.segments.concat(w.dynSegments) : w.segments;
  const wall = (n = 1) => { g.wallBounces += w.event?.id === 'double_bounce' ? 2 * n : n; portalHops = 0; };
  const jump = (fx: number, fy: number) => out.push(fx, fy, TRACE_BREAK, TRACE_BREAK);
  path: while (len < maxLen) {
    if (remaining <= 0) {
      // One simulation tick, in the same order and sub-steps as stepBall.
      flightTime += SIM_DT;
      portalCd -= SIM_DT;
      if (storm) {
        storm.left -= SIM_DT;
        storm.timer -= SIM_DT;
        if (storm.timer <= 0) {
          storm.timer = 4;
          storm.dir = -storm.dir;
        }
        if (storm.left <= 0) storm = null;
      }
      g.boost = 1 + (g.boost - 1) * Math.exp(-SIM_DT * 2.5);
      const spd = ballSpeed(w, g);
      const dx = g.dx;
      const dy = g.dy;
      steer(w, g, SIM_DT, spd, storm ? storm.dir : 0);
      if (Math.abs(g.dx - dx) + Math.abs(g.dy - dy) > 1e-6) curved++;
      remaining = spd * SIM_DT;
    }
    const step = Math.min(remaining, maxStep);
    remaining -= step;
    g.x += g.dx * step;
    g.y += g.dy * step;
    len += step;
    let bounced = false;
    for (const s of segs) {
      closestOnSegment(g.x, g.y, s.ax, s.ay, s.bx, s.by, tmp);
      const dx = g.x - tmp.x;
      const dy = g.y - tmp.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= g.r * g.r) continue;
      const d = Math.sqrt(d2);
      let nx: number;
      let ny: number;
      if (d < 1e-6) {
        // Same fallback as collideSegments: the segment normal facing against travel.
        nx = -(s.by - s.ay);
        ny = s.bx - s.ax;
        const l = Math.hypot(nx, ny) || 1;
        nx /= l;
        ny /= l;
        if (nx * g.dx + ny * g.dy > 0) {
          nx = -nx;
          ny = -ny;
        }
      } else {
        nx = dx / d;
        ny = dy / d;
      }
      g.x = tmp.x + nx * (g.r + 0.01);
      g.y = tmp.y + ny * (g.r + 0.01);
      if (g.dx * nx + g.dy * ny < 0) {
        reflect(g.dx, g.dy, nx, ny, rv);
        g.dx = rv.x;
        g.dy = rv.y;
        enforceAngle(g);
        wall();
        bounced = true;
      }
    }
    for (const o of w.obstacles) {
      if (o.kind === 'bumper' || o.kind === 'pylon' || ((o.kind === 'barrel' || o.kind === 'spore') && o.alive)) {
        const dx = g.x - o.x;
        const dy = g.y - o.y;
        const rr = o.r + g.r;
        if (dx * dx + dy * dy < rr * rr) {
          const d = Math.hypot(dx, dy) || 1;
          const nx = dx / d;
          const ny = dy / d;
          g.x = o.x + nx * (rr + 0.01);
          g.y = o.y + ny * (rr + 0.01);
          if (o.kind === 'bumper') g.boost = 1.35;
          if (g.dx * nx + g.dy * ny < 0) {
            reflect(g.dx, g.dy, nx, ny, rv);
            g.dx = rv.x;
            g.dy = rv.y;
            enforceAngle(g);
            if (o.kind === 'bumper' || o.kind === 'pylon') wall();
            bounced = true;
          }
        }
      } else if (o.kind === 'booster') {
        if ((g.x - o.x) ** 2 + (g.y - o.y) ** 2 < o.r * o.r) g.boost = Math.max(g.boost, 1.55);
      } else if (o.kind === 'crate' && o.alive) {
        const cx = clamp(g.x, o.x, o.x + o.w);
        const cy = clamp(g.y, o.y, o.y + o.h);
        const dx = g.x - cx;
        const dy = g.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < g.r * g.r) {
          // Same fallback as collideObstacles when the center is inside the crate.
          const inside = d2 < 1e-12;
          const d = inside ? 1 : Math.sqrt(d2);
          const nx = inside ? 0 : dx / d;
          const ny = inside ? (g.dy > 0 ? -1 : 1) : dy / d;
          g.x = cx + nx * (g.r + 0.01);
          g.y = cy + ny * (g.r + 0.01);
          if (g.dx * nx + g.dy * ny < 0) {
            reflect(g.dx, g.dy, nx, ny, rv);
            g.dx = rv.x;
            g.dy = rv.y;
            enforceAngle(g);
            wall();
            bounced = true;
          }
        }
      } else if (o.kind === 'portal' && portalCd <= 0 && portalHops < MAX_PORTAL_HOPS) {
        const inA = (g.x - o.ax) ** 2 + (g.y - o.ay) ** 2 < o.r * o.r;
        const inB = !inA && (g.x - o.bx) ** 2 + (g.y - o.by) ** 2 < o.r * o.r;
        if (inA || inB) {
          jump(g.x, g.y);
          g.x = (inA ? o.bx : o.ax) + g.dx * 2;
          g.y = (inA ? o.by : o.ay) + g.dy * 2;
          g.momentum += 2 * st.momentumGain;
          portalCd = 0.45;
          portalHops++;
          out.push(g.x, g.y);
          curved = 0;
        }
      }
    }
    // Sample real substeps, never the line connecting the two ends of a portal.
    // Bits refer to currently dark signals, so circling back cannot credit one twice.
    if (nodes.length && flightTime < w.resonance.remaining) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.lit || signals & (1 << i)) continue;
        if ((g.x - n.x) ** 2 + (g.y - n.y) ** 2 <= reach2) {
          signals |= 1 << i;
          g.momentum += SIGNAL_MOMENTUM * st.momentumGain;
        }
      }
    }
    if (g.y < FIELD_TOP + g.r - 2) g.y = FIELD_TOP + g.r;
    if (g.x < g.r - 2 || g.x > W - g.r + 2) g.x = clamp(g.x, g.r, W - g.r);
    if (bounced) {
      out.push(g.x, g.y);
      banks?.push(g.x, g.y);
      curved = 0;
      bounces++;
      if (bounces > maxBounces) return { ex: g.x, ey: g.y, signals, enemy: null };
    } else if (curved >= 3) {
      // Sample bending paths often enough to draw them as curves.
      out.push(g.x, g.y);
      curved = 0;
    }
    w.grid.query(g.x, g.y, g.r, w.q2);
    for (const e of w.q2) {
      const after = flightTime - SIM_DT;
      if (e.alive && !e.phased && e.spawnT + after >= .1 && (e.x - g.x) ** 2 + (e.y - g.y) ** 2 < (e.r + g.r) ** 2) {
        out.push(g.x, g.y);
        const dx = g.x - e.x, dy = g.y - e.y;
        const bank = powered && g.wallBounces > 0;
        const frozenOnLaunch = powered && w.build.has('stasis_field') && after < (e.boss ? .3 : .9);
        const blocked = !frozenOnLaunch && shieldBlocks(e, dy / (Math.hypot(dx, dy) || 1), after);
        const contact = blocked ? (bank ? 'bankBreak' : 'shield')
          : weakPointAt(e, Math.atan2(dy, dx), after) ? 'weak' : bank ? 'powerBank' : 'hit';
        return { ex: g.x, ey: g.y, signals, enemy: e, contact, banked: g.wallBounces > 0 };
      }
    }
    if (w.arcade) {
      const a = w.arcade;
      if (a instanceof RelayRun) {
        for (const n of a.nodes) {
          if (n.kind === 'shield' && !defused && touchesNode(n, g)) hasShield = true;
          if (n.kind !== 'mine' || n === defused || !touchesNode(n, g)) continue;
          // Each board has at most one shield. Remember its spent mine through later substeps.
          if (hasShield) { defused = n; hasShield = false; continue; }
          out.push(g.x, g.y);
          return { ex: g.x, ey: g.y, signals, enemy: null, mine: n };
        }
      }
      for (const tg of a.targets) {
        if (!tg.alive || isPickup(tg.kind) || !targetContact(g, tg, tmp2)) continue;
        // A crystal that would shatter lets the preview fly on, as the ball will; anything it bounces off ends it.
        if (a instanceof TrickshotRun && a.passes(tg, g.wallBounces)) continue;
        out.push(g.x, g.y);
        const contact = tg.kind === 'bank' && !g.wallBounces ? 'bankRequired' : 'hit';
        return { ex: g.x, ey: g.y, signals, enemy: null, target: tg, contact };
      }
    }
    if (g.y > FLOOR_Y) {
      // Same order as handleFloor: Rift Phase first, then safety-net bounces.
      if (!phased && w.build.has('void_core')) {
        phased = true;
        jump(g.x, FLOOR_Y);
        g.x = phaseExitX(w, g.x, g.r);
        g.y = phaseY(g.r);
        g.dy = Math.abs(g.dy);
        out.push(g.x, g.y);
      } else if (floorBounces > 0) {
        floorBounces--;
        g.y = FLOOR_Y - 0.5;
        g.dy = -Math.abs(g.dy);
        out.push(g.x, g.y);
        banks?.push(g.x, g.y);
        bounces++;
        if (bounces > maxBounces) return { ex: g.x, ey: g.y, signals, enemy: null };
      } else break path;
      curved = 0;
    }
  }
  out.push(g.x, g.y);
  return { ex: g.x, ey: g.y, signals, enemy: null };
}
