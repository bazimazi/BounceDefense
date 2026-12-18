import { PAYLOAD_COLOR, PAYLOAD_COOLDOWN, payloadChoice, payloadRadius, type Payload } from '../data/payloads';
import { t } from '../i18n';
import { explode } from './combat';
import type { Ball, Enemy } from './types';
import type { World } from './world';

/** One charge per launcher. A shot keeps its original payload even if another is ready. */
export class PayloadSystem {
  readonly kind: Payload | 'none';
  readyAt = 0;
  hits = 0;
  banks = 0;

  constructor(private w: World) {
    this.kind = w.cfg.tutorial || w.cfg.daily || w.arcade ? 'none' : payloadChoice(w.cfg.payload);
  }

  get remaining(): number { return Math.max(0, this.readyAt - this.w.time); }
  get ready(): boolean { return this.kind !== 'none' && this.remaining === 0; }

  load(ball: Ball): void {
    if (this.w.cfg.reservePayload && !ball.powered) return;
    if (ball.kind !== 'main' || this.kind === 'none' || !this.ready) return;
    ball.payload = this.kind;
    this.readyAt = this.w.time + PAYLOAD_COOLDOWN;
  }

  /** Trigger once, after contact damage. A blocked hit leaves the payload intact. */
  impact(b: Ball, target: Enemy): void {
    const kind = b.payload;
    if (!kind || b.kind !== 'main') return;
    b.payload = undefined;
    const w = this.w;
    const bank = b.wallBounces > 0;
    this.hits++;
    if (bank) this.banks++;
    const { x, y } = target;
    const r = payloadRadius(bank);
    const color = PAYLOAD_COLOR[kind];
    if (kind === 'bomber') {
      w.credit('payload', () => explode(w, x, y, r, w.build.stats.damage * (bank ? 2 : 1.4), 1, { color }));
    } else if (kind === 'frost') {
      for (const e of w.enemies) {
        if (!e.alive || e.phased || e.spawnT < .1 || (e.x - x) ** 2 + (e.y - y) ** 2 > (r + e.r) ** 2) continue;
        if (e.st.frozenT <= 0) w.run.frozenCount++;
        e.st.frozenT = Math.max(e.st.frozenT, (bank ? 2.4 : 1.5) * (e.boss ? .3 : 1));
      }
      w.emit({ t: 'sfx', name: 'freeze', vol: .65 });
    } else {
      if (w.noHeal || w.hp >= w.maxHp) w.chargeSurge(bank ? 18 : 10);
      else w.heal(bank ? 5 : 3, false);
      w.emit({ t: 'sfx', name: 'resonate', pitch: 1.4 });
    }
    w.emit({ t: 'ring', x, y, r: kind === 'medic' ? 56 : r, color, dur: .4 });
    w.emit({ t: 'burst', x, y, color, n: 14, speed: 230, size: 3 });
    w.emit({ t: 'text', x, y: y + target.r + 14, text: t(`payload.${kind}`), color });
  }
}
