import { afterEach, describe, expect, it, vi } from 'vitest';
import { QualityGovernor } from '../src/render/quality';
import { Renderer } from '../src/render/renderer';
import { AudioEngine } from '../src/audio/audio';

afterEach(() => vi.unstubAllGlobals());

describe('graphics governor', () => {
  it('starts conservatively on touch and reacts even when each frame takes seconds', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 5 });
    const q = new QualityGovernor();
    expect(q.tier).toBe(1);
    for (const t of [0, 1700, 3400]) expect(q.sample(t)).toBe(false);
    expect(q.sample(5100)).toBe(true);
    expect(q.tier).toBe(0);
  });

  it('ignores a single stall and a background gap, then responds to sustained 30 fps', () => {
    const q = new QualityGovernor(2);
    let time = 0;
    for (let i = 0; i < 100; i++) expect(q.sample(time += i === 9 ? 500 : 17)).toBe(false);
    q.restart();
    expect(q.sample(time += 60000)).toBe(false);
    for (let i = 0; i < 32; i++) q.sample(time += 33);
    expect(q.tier).toBe(1);
    for (let i = 0; i < 120; i++) q.sample(time += 16);
    expect(q.tier).toBe(1);
  });

  it('remembers Auto, lets the player retry it and keeps manual effects while scaling', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k), setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    const q = new QualityGovernor(1);
    for (let i = 0; i < 10; i++) q.sample(i * 100);
    expect(new QualityGovernor(1).tier).toBe(0);
    for (const mode of ['high', 'balanced'] as const) {
      q.setMode(mode);
      const before = q.pixelRatio(3, 400, 710);
      for (let i = 0; i < 10; i++) q.sample(i * 100);
      expect(q.tier).toBe(mode === 'high' ? 2 : 1);
      expect(q.pixelRatio(3, 400, 710)).toBeLessThan(before);
    }
    q.setMode('auto');
    expect(q.tier).toBe(1);
    expect(store.size).toBe(0);
  });

  it('can read, step down and reset when WebView storage methods throw', () => {
    const fail = () => { throw Error('unavailable'); };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail });
    const q = new QualityGovernor(1);
    for (let i = 0; i < 10; i++) q.sample(i * 100);
    expect(q.tier).toBe(0);
    q.setMode('low');
    q.setMode('auto');
    expect(q.tier).toBe(1);
  });

  it('bounds total pixels even on large high-DPI screens', () => {
    const q = new QualityGovernor(2);
    expect(q.pixelRatio(4, 2160, 3840) ** 2 * 2160 * 3840).toBeLessThanOrEqual(945 * 1680);
    expect(q.pixelRatio(1, 320, 568)).toBe(1);
  });
});

it('bounds large bursts, lets effects expire and renders later hits', () => {
  const r = new Renderer({ getContext: () => ({}) } as unknown as HTMLCanvasElement);
  r.setGraphics('balanced');
  const pos = { x: 100, y: 120, r: 60, color: '#ff00ff' };
  for (let i = 0; i < 2000; i++) {
    r.handleFx({ t: 'explosion', ...pos });
    r.handleFx({ t: 'kill', ...pos, big: i % 2 === 0 });
    r.handleFx({ t: 'lightning', pts: [12, 13, 14, 15], color: pos.color });
    r.handleFx({ t: 'beam', x0: 0, y0: 0, x1: 12, y1: 12, color: pos.color });
    r.handleFx({ t: 'text', ...pos, text: 'hit' });
  }
  expect(r.particles.n).toBeLessThanOrEqual(400);
  for (const group of [r.booms, r.rings, r.bolts, r.beams, r.debris, r.texts]) expect(group.length).toBeLessThanOrEqual(72);
  r.update(10);
  expect(r.particles.n).toBe(0);
  expect(r.booms).toHaveLength(0);
  r.handleFx({ t: 'explosion', ...pos });
  expect(r.booms).toHaveLength(1);
});

it('remains playable if audio initialization fails partway through', () => {
  const close = vi.fn(async () => {});
  vi.stubGlobal('window', { AudioContext: class {
    createDynamicsCompressor() { throw Error('out of audio resources'); }
    close = close;
  } });
  const audio = new AudioEngine();
  audio.unlock();
  audio.startMusic();
  audio.play('hit');
  audio.setVolumes(1, 1);
  expect(close).toHaveBeenCalledOnce();
});

it('queues audio resume even when a quick app switch beats the suspend request', () => {
  const suspend = vi.fn(async () => {});
  const resume = vi.fn(async () => {});
  const audio = new AudioEngine();
  Object.assign(audio, { ctx: { state: 'running', suspend, resume } });
  audio.setBackground(true);
  audio.unlock();
  expect(resume).not.toHaveBeenCalled();
  audio.setBackground(false);
  expect(suspend).toHaveBeenCalledOnce();
  expect(resume).toHaveBeenCalledOnce();
});
