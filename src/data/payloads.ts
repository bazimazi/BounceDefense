import type { Unlock } from '../meta/types';

export const PAYLOADS = ['bomber', 'frost', 'medic'] as const;
export type Payload = typeof PAYLOADS[number];
export const PAYLOAD_TRAILS = { bomber: 'firework', frost: 'rime', medic: 'lifeline' } as const;
export const PAYLOAD_GOALS = [10, 50, 150] as const;
export function payloadReward(id: Payload, at: typeof PAYLOAD_GOALS[number]): Unlock {
  return at === 50 ? { type: 'cosmetic', id: PAYLOAD_TRAILS[id] } : { type: 'research', amount: at === 10 ? 2 : 6 };
}
export const PAYLOAD_COOLDOWN = 16;
export const PAYLOAD_COLOR = { bomber: '#ff9f64', frost: '#77d9ff', medic: '#82ffbf', none: '#a9bdcf' };
export function payloadChoice(id: unknown): Payload | 'none' {
  return PAYLOADS.find(k => k === id) ?? 'none';
}
export function payloadRadius(bank: boolean): number { return bank ? 140 : 96; }
