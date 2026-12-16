import { H, W } from '../sim/types';

/** The grade is static. Bake it into the deck on Balanced and overlay it on High. */
export class PostFx {
  private grade: HTMLCanvasElement | null = null;
  private grain: CanvasPattern | null = null;

  reset(): void {
    this.grade = this.grain = null;
  }

  /** Vignette, cool shadows and a warm center: one cached overlay over the playfield. */
  finish(ctx: CanvasRenderingContext2D, animate = true, grain = true): void {
    if (!this.grade) {
      if (typeof document === 'undefined') return;
      this.grade = buildGrade();
    }
    ctx.drawImage(this.grade, 0, 0, W, H);
    // Film grain at device resolution, re-seeded every frame unless motion is reduced.
    if (!grain) return;
    this.grain ??= ctx.createPattern(buildGrain(), 'repeat');
    if (this.grain) {
      const ox = animate ? Math.floor(Math.random() * 128) : 0, oy = animate ? Math.floor(Math.random() * 128) : 0;
      if (typeof DOMMatrix !== 'undefined') this.grain.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = this.grain;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
    }
  }
}

function buildGrain(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random();
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v > .5 ? 255 : 0;
    img.data[i + 3] = Math.round(Math.abs(v - .5) * 2 * 11);
  }
  g.putImageData(img, 0, 0);
  return c;
}

function buildGrade(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W / 2; c.height = H / 2;
  const g = c.getContext('2d')!;
  g.scale(.5, .5);
  const vignette = g.createRadialGradient(W / 2, H * .46, H * .2, W / 2, H * .5, H * .72);
  vignette.addColorStop(0, '#00000000');
  vignette.addColorStop(.62, '#02040a22');
  vignette.addColorStop(1, '#010208a8');
  g.fillStyle = vignette; g.fillRect(0, 0, W, H);
  // A faint top-down key light: the field reads as lit from above the enemy spawn.
  const key = g.createLinearGradient(0, 0, 0, H);
  key.addColorStop(0, '#9fd8ff08'); key.addColorStop(.45, '#00000000'); key.addColorStop(1, '#00000018');
  g.fillStyle = key; g.fillRect(0, 0, W, H);
  return c;
}
