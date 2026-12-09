/**
 * 2D Falling Petals Overlay (#petals) matching the Lilac Arbor specification:
 * - Teardrop bezier petal with tip notch
 * - 5 exact deep -> light colour gradients across 4 pre-rendered blur levels (0, 1.5, 4, 8px)
 * - Depth parallax away from cursor + radial gust outward on arrow-button hover
 */

interface Petal {
  x: number;
  y: number;
  z: number;
  size: number;
  speed: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  angle: number;
  spin: number;
  flip: number;
  flipSpeed: number;
  colorIdx: number;
  blurIdx: number;
  vx: number;
  vy: number;
}

const PETAL_GRADIENTS: Array<[string, string]> = [
  ['#c93a7c', '#ffc2de'],
  ['#d8466e', '#ffd0d9'],
  ['#7c4ad0', '#e0cbff'],
  ['#e2804a', '#ffdcb4'],
  ['#b0378f', '#ffb3e0'],
];

const BLUR_LEVELS = [0, 1.5, 4, 8];

function createPetalSprites(): HTMLCanvasElement[][] {
  const spriteSize = 64;
  const pad = 20;
  const full = spriteSize + pad * 2;
  const cx = full / 2;
  const cy = full / 2;
  const s = spriteSize * 0.86;

  return PETAL_GRADIENTS.map(([deep, light]) =>
    BLUR_LEVELS.map((blurPx) => {
      const c = document.createElement('canvas');
      c.width = full;
      c.height = full;
      const ctx = c.getContext('2d')!;

      if (blurPx > 0) {
        ctx.filter = `blur(${blurPx}px)`;
      }

      ctx.save();
      ctx.translate(cx, cy);

      const grad = ctx.createLinearGradient(0, -s * 0.48, 0, s * 0.48);
      grad.addColorStop(0, light);
      grad.addColorStop(1, deep);
      ctx.fillStyle = grad;

      // Teardrop with delicate tip notch: lineTo(0, -0.38s) between ±0.04s, -0.44s
      ctx.beginPath();
      ctx.moveTo(0, s * 0.46);
      ctx.bezierCurveTo(s * 0.36, s * 0.24, s * 0.36, -s * 0.26, s * 0.04, -s * 0.44);
      ctx.lineTo(0, -s * 0.38);
      ctx.lineTo(-s * 0.04, -s * 0.44);
      ctx.bezierCurveTo(-s * 0.36, -s * 0.26, -s * 0.36, s * 0.24, 0, s * 0.46);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      return c;
    })
  );
}

export class PetalsOverlayController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sprites: HTMLCanvasElement[][];
  private petals: Petal[] = [];
  private width = 0;
  private height = 0;
  private targetMouseX = 0.5;
  private targetMouseY = 0.5;
  private smoothMouseX = 0.5;
  private smoothMouseY = 0.5;
  private gustTarget = 0;
  private gust = 0;
  private scrollWind = 0;
  private layerAlpha = 0;
  private uiVisible = false;
  private paused = false;
  private ambientMode = false;
  private reducedMotion = false;
  private rafId = 0;
  private lastTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.sprites = createPetalSprites();
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private spawnPetal(randomY: boolean): Petal {
    const z = Math.random();
    const size = 9 + z * z * 44;
    const blurIdx = z > 0.88 ? 3 : z > 0.72 ? 2 : z < 0.12 ? 1 : 0;

    return {
      x: Math.random() * this.width,
      y: randomY ? Math.random() * this.height : -(60 + Math.random() * 270),
      z,
      size,
      speed: 18 + z * 46 + Math.random() * 10,
      swayAmp: 14 + Math.random() * 30,
      swayFreq: 0.5 + Math.random() * 0.9,
      swayPhase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6,
      flip: Math.random() * Math.PI * 2,
      flipSpeed: 1.2 + Math.random() * 2.2,
      colorIdx: Math.floor(Math.random() * PETAL_GRADIENTS.length),
      blurIdx,
      vx: 0,
      vy: 0,
    };
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const desiredCount = Math.max(30, Math.min(80, Math.round((w * h) / 18000)));
    while (this.petals.length < desiredCount) {
      this.petals.push(this.spawnPetal(true));
    }
    if (this.petals.length > desiredCount) {
      this.petals.length = desiredCount;
    }
  }

  public setPointer(normX: number, normY: number): void {
    this.targetMouseX = normX;
    this.targetMouseY = normY;
  }

  public setGust(active: boolean): void {
    this.gustTarget = active ? 1 : 0;
  }

  public addScrollWind(deltaY: number): void {
    this.scrollWind = Math.max(-2.2, Math.min(2.2, this.scrollWind + deltaY * 0.0045));
  }

  public setUiVisible(visible: boolean): void {
    this.uiVisible = visible;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public setAmbientMode(active: boolean): void {
    this.ambientMode = active;
    if (active) {
      this.gustTarget = 0;
    }
  }

  private loop = (now: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.paused) return;

    // Fade in once UI is shown
    if (this.uiVisible && this.layerAlpha < 1) {
      this.layerAlpha = Math.min(1, this.layerAlpha + dt * 1.2);
    }

    const mouseLerp = Math.min(1, dt * 3);
    this.smoothMouseX += (this.targetMouseX - this.smoothMouseX) * mouseLerp;
    this.smoothMouseY += (this.targetMouseY - this.smoothMouseY) * mouseLerp;

    const gustLerp = Math.min(1, dt * 2.5);
    this.gust += (this.gustTarget - this.gust) * gustLerp;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    if (this.layerAlpha <= 0.005) return;

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const motionScale = (this.reducedMotion ? 0.25 : 1) * (this.ambientMode ? 0.55 : 1);

    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];

      // Gust outward from screen center while hovering #go
      if (this.gust > 0.01) {
        const dx = p.x - cx;
        const dy = p.y - cy;
        const len = Math.hypot(dx, dy) || 1;
        const depthScale = 0.35 + p.z * 0.95;
        p.vx += (dx / len) * 260 * depthScale * this.gust * dt;
        p.vy += (dy / len) * 160 * depthScale * this.gust * dt;
      }

      // Damping on gust velocity
      const damp = Math.exp(-2.8 * dt);
      p.vx *= damp;
      p.vy *= damp;

      const fallMult = 1 + this.gust * 0.6 + Math.abs(this.scrollWind) * 0.45;
      p.swayPhase += p.swayFreq * dt * motionScale;
      p.angle += (p.spin + this.scrollWind * 0.8) * dt * motionScale;
      p.flip += p.flipSpeed * dt * motionScale;

      const scrollDepthBoost = this.scrollWind * (45 + p.z * 110);
      p.y += (p.speed * fallMult * motionScale + p.vy + scrollDepthBoost * 0.55) * dt;
      p.x += (Math.cos(p.swayPhase) * p.swayAmp * 0.65 * motionScale + p.vx + scrollDepthBoost * 0.18 * (p.x > cx ? 1 : -1)) * dt;

      // Cursor repel parallax
      const parallaxMult = this.ambientMode ? 0.28 : 1;
      const drawX = p.x - (this.smoothMouseX - 0.5) * 60 * (0.2 + p.z) * parallaxMult;
      const drawY = p.y - (this.smoothMouseY - 0.5) * 34 * (0.2 + p.z) * parallaxMult;

      // Recycle if outside bounds
      if (
        p.y > this.height + 90 ||
        p.x < -160 ||
        p.x > this.width + 160
      ) {
        const respawned = this.spawnPetal(false);
        this.petals[i] = respawned;
        continue;
      }

      const cosFlip = Math.abs(Math.cos(p.flip));
      const scaleX = 0.25 + 0.75 * cosFlip;
      const ambientFade = this.ambientMode ? 0.58 : 1;
      const alpha = (0.6 + p.z * 0.4) * (0.55 + 0.45 * cosFlip) * this.layerAlpha * ambientFade;
      const sprite = this.sprites[p.colorIdx][p.blurIdx];

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(drawX, drawY);
      ctx.rotate(p.angle);
      ctx.scale(scaleX, 1);
      const drawDim = p.size * 1.62;
      ctx.drawImage(sprite, -drawDim * 0.5, -drawDim * 0.5, drawDim, drawDim);
      ctx.restore();
    }

    // Smoothly decay scroll wind impulse
    this.scrollWind *= Math.exp(-4.2 * dt);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
  }
}
