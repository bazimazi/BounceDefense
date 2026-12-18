import { ARENA_MAP } from '../data/arenas';
import { CORE_MAP } from '../data/balls';
import { formatNum } from '../core/math';
import { localizeDigits, t } from '../i18n';
import { Mark, type Highlight } from '../sim/highlight';
import { h } from './dom';
import { icon } from './icons';

/** A trajectory replay, driven entirely by the recorded simulation clock. */
export function highlightPlayer(shot: Highlight): HTMLElement {
  const frames = shot.frames;
  const duration = Math.max(1, frames[frames.length - 1][0]);
  const canvas = h('canvas', { width: 540, height: 840, 'aria-label': t('film.path') });
  const c = canvas.getContext('2d')!;
  const color = CORE_MAP[shot.core]?.color ?? '#7ef0d2';
  const hits = h('strong', { class: 'num' });
  const timer = h('small', { class: 'num' });
  const range = h('input', { type: 'range', min: 0, max: duration, step: 1, value: duration, 'aria-label': t('film.seek') });
  const play = h('button', { class: 'film-play' }, icon('play'), t('film.play'));
  const rate = h('button', { class: 'film-rate', 'aria-label': t('film.speed') });
  let ms = duration, playing = false, last = 0, request = 0;
  const speeds = [.5, 1, 2, .25];
  let speed = 0;
  const speedLabel = () => rate.textContent = localizeDigits(speeds[speed] + '×');
  speedLabel();
  function dot(x: number, y: number, r: number, ink: string) {
    c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fillStyle = ink; c.fill();
  }
  function draw() {
    c.setTransform(1, 0, 0, 1, 0, -70);
    c.fillStyle = '#061120'; c.fillRect(0, 70, 540, 840);
    for (let x = 30; x < 540; x += 40) for (let y = 110; y < 890; y += 40) dot(x,y,2,'#25425b');
    c.strokeStyle = '#45647d'; c.lineWidth = 4; c.strokeRect(5,95,530,787);
    c.fillStyle = '#25425b'; c.fillRect(8,787,524,4);
    dot(270,834,31,'#1f4259'); dot(270,834,18,'#061120');
    let x = frames[0][1], y = frames[0][2], count = 0;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(x,y);
    for (let i = 1; i < frames.length; i++) {
      const [time, px, py, n, mark] = frames[i];
      if (time > ms) {
        if (mark !== Mark.Jump) {
          const start = frames[i-1][0], k = (ms - start) / (time - start);
          x += (px - x) * k; y += (py - y) * k;
          c.lineTo(x,y);
        }
        break;
      }
      if (mark === Mark.Jump) c.moveTo(px,py); else c.lineTo(px,py);
      count = n; x = px; y = py;
    }
    c.strokeStyle = color + '40'; c.lineWidth = 17; c.stroke();
    c.strokeStyle = color; c.lineWidth = 5; c.stroke();
    for (const [time, px, py, , mark] of frames) {
      if (time > ms) break;
      if (mark === Mark.Move) continue;
      const hit = mark === Mark.Hit;
      const ink = hit ? '#ffd074' : mark === Mark.Jump ? '#cd95ff' : '#87ddff';
      dot(px, py, hit ? 13 : 8, ink); dot(px, py, hit ? 6 : 4, '#101728');
      if (hit && ms - time < 260) {
        c.beginPath(); c.arc(px, py, 18 + (ms - time) * .15, 0, Math.PI * 2);
        c.strokeStyle = ink; c.lineWidth = 3; c.stroke();
      }
    }
    if (ms >= duration) {
      c.beginPath(); c.arc(x, y, 23, 0, Math.PI * 2);
      c.strokeStyle = '#ffd074'; c.lineWidth = 5; c.stroke();
    }
    c.shadowColor = color; c.shadowBlur = 25;
    dot(x,y,16,color); dot(x,y,10,'white'); c.shadowBlur = 0;
    range.value = String(ms);
    hits.textContent = formatNum(count) + ' / ' + formatNum(shot.hits);
    timer.textContent = localizeDigits((ms / 1000).toFixed(2) + ' / ' + (duration / 1000).toFixed(2) + ' ' + t('film.sec'));
  }
  function pause() {
    playing = false; cancelAnimationFrame(request);
    play.replaceChildren(icon('play'), t('film.play'));
  }
  function tick(now: number) {
    if (!playing || !canvas.isConnected) { pause(); return; }
    ms = Math.min(duration, ms + Math.min(100, now - last) * speeds[speed]);
    last = now; draw();
    if (ms >= duration) pause(); else request = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    if (playing) { pause(); return; }
    if (ms >= duration) ms = 0;
    playing = true; last = performance.now();
    play.replaceChildren(icon('pause'), t('hud.pause'));
    request = requestAnimationFrame(tick);
  };
  // Stop the clock before the native range control seeks, even if its value is already at the edge.
  range.onpointerdown = pause;
  range.onkeydown = e => {
    if (!['Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown'].includes(e.key)) return;
    pause();
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      ms = e.key === 'Home' ? 0 : duration;
      draw();
    }
  };
  range.oninput = () => { pause(); ms = Number(range.value); draw(); };
  rate.onclick = () => { speed = (speed + 1) % speeds.length; speedLabel(); };
  draw();
  return h('div', { class: 'film' }, canvas,
    h('div', { class: 'film-controls' },
      h('b', {}, CORE_MAP[shot.core]?.name ?? ''), h('small', {}, ARENA_MAP[shot.arena]?.name ?? ''),
      h('div', { class: 'film-score' }, hits, h('small', {}, t('film.hits'))),
      h('small', { class: 'film-key' }, t('film.legend')),
      range, timer, h('div', { class: 'film-buttons' }, play, rate)));
}
