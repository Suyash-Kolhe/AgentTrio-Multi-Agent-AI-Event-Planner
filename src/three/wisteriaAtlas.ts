import * as THREE from 'three';

const COLS = 8;
const ROWS = 7;
const CELL_SIZE = 128;

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function drawBlossomFloret(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  outerColor: string,
  innerColor: string,
  coreColor: string,
  rotation: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  for (let p = 0; p < 5; p++) {
    ctx.save();
    ctx.rotate((p * Math.PI * 2) / 5);
    const grad = ctx.createRadialGradient(0, -radius * 0.45, radius * 0.08, 0, -radius * 0.45, radius * 0.72);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.65, outerColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, -radius * 0.48, radius * 0.38, radius * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.34);
  core.addColorStop(0, coreColor);
  core.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws an upside-down wisteria raceme (wide crown at bottom y=0.92*size, tapering upward to y=0.08*size)
 * so that when the WebGL canvas is vertically mirrored via scaleY(-1), every raceme hangs wide-at-top and tapers down.
 */
function drawUpsideDownWisteria(
  ctx: CanvasRenderingContext2D,
  size: number,
  deepHex: string,
  midHex: string,
  tipHex: string,
  rand: () => number
) {
  const cx = size * 0.5;
  const stemCurve = (rand() - 0.5) * size * 0.16;

  // Soft vertical luminous aura
  const aura = ctx.createRadialGradient(cx, size * 0.55, size * 0.04, cx, size * 0.55, size * 0.46);
  aura.addColorStop(0, `${midHex}44`);
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, size, size);

  // Subtle wine-plum stem running from bottom (screen top) upward (screen tip)
  ctx.strokeStyle = 'rgba(118, 38, 72, 0.55)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.96);
  ctx.quadraticCurveTo(cx + stemCurve, size * 0.52, cx + stemCurve * 0.45, size * 0.12);
  ctx.stroke();

  // Cascading florets: dense & wide near y=0.88 (screen top), tapering to delicate buds at y=0.10 (screen bottom tip)
  const layers = 26;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1); // 0 = wide crown (bottom of cell), 1 = narrow hanging tip (top of cell)
    const y = size * (0.9 - t * 0.78) + (rand() - 0.5) * 4;
    const widthEnvelope = Math.pow(1 - t, 0.85) * size * 0.34;
    const floretsInRow = Math.max(1, Math.round(1 + (1 - t) * 4.2));

    for (let j = 0; j < floretsInRow; j++) {
      const spread = floretsInRow === 1 ? 0 : (j / (floretsInRow - 1) - 0.5) * 2;
      const spineX = cx + stemCurve * Math.sin(t * Math.PI);
      const x = spineX + spread * widthEnvelope + (rand() - 0.5) * 7;
      const r = size * (0.048 + (1 - t) * 0.052) * (0.82 + rand() * 0.35);

      const grad = ctx.createRadialGradient(x, y - r * 0.15, r * 0.1, x, y, r);
      grad.addColorStop(0, t > 0.55 ? tipHex : midHex);
      grad.addColorStop(0.65, t > 0.35 ? midHex : deepHex);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.78, r * 1.15, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws an upside-down peach grape cluster (stem at bottom of cell y=0.95, tapering upward to y=0.14)
 * so after CSS scaleY(-1) stems sit at top and clusters hang downward.
 */
function drawUpsideDownGrapes(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number
) {
  const cx = size * 0.5;
  // Stem at bottom of cell (top on screen)
  ctx.strokeStyle = 'rgba(112, 62, 40, 0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.96);
  ctx.lineTo(cx + (rand() - 0.5) * 6, size * 0.76);
  ctx.stroke();

  const rows = 9;
  for (let row = 0; row < rows; row++) {
    const t = row / (rows - 1); // 0 = wide shoulder at bottom, 1 = tapered tip at top
    const y = size * (0.84 - t * 0.68);
    const count = Math.max(1, Math.round(5.2 * (1 - t * 0.82)));
    const rowSpread = size * 0.28 * (1 - t * 0.78);

    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
      const x = cx + frac * rowSpread + (rand() - 0.5) * 5;
      const r = size * (0.075 + (1 - t) * 0.028) * (0.88 + rand() * 0.24);

      const grad = ctx.createRadialGradient(x - r * 0.25, y + r * 0.25, r * 0.08, x, y, r);
      grad.addColorStop(0, '#F0BC8A');
      grad.addColorStop(0.48, '#E0925D');
      grad.addColorStop(0.84, '#B8643B');
      grad.addColorStop(1, 'rgba(104, 56, 36, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws a pink & rose blossom spray hanging downward after mirror.
 */
function drawUpsideDownBlossomSpray(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  includeWhite = false
) {
  const cx = size * 0.5;
  ctx.strokeStyle = 'rgba(118, 38, 72, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, size * 0.95);
  ctx.quadraticCurveTo(cx + (rand() - 0.5) * 24, size * 0.55, cx + (rand() - 0.5) * 16, size * 0.14);
  ctx.stroke();

  const count = 9;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = size * (0.86 - t * 0.7);
    const spread = size * (0.34 - t * 0.2);
    const x = cx + (rand() - 0.5) * 2 * spread;
    const r = size * (0.11 + (1 - t) * 0.06) * (0.8 + rand() * 0.35);
    const isLight = includeWhite && rand() > 0.55;
    drawBlossomFloret(
      ctx,
      x,
      y,
      r,
      isLight ? '#D9B6C8' : rand() > 0.45 ? '#E86E9E' : '#C7406B',
      isLight ? '#ECD5E0' : '#F4ACC9',
      '#EAB184',
      rand() * Math.PI * 2
    );
  }
}

/**
 * Draws dim wine/bronze/plum vine leaves (strictly ZERO green).
 */
function drawVineLeafCluster(
  ctx: CanvasRenderingContext2D,
  size: number,
  tintHex: string,
  rand: () => number
) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const leafCount = 6;
  for (let i = 0; i < leafCount; i++) {
    const angle = (i / leafCount) * Math.PI * 2 + (rand() - 0.5) * 0.6;
    const dist = size * (0.12 + rand() * 0.18);
    const x = cx + Math.cos(angle) * dist;
    const y = cy + Math.sin(angle) * dist;
    const rx = size * (0.14 + rand() * 0.08);
    const ry = size * (0.21 + rand() * 0.09);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI * 0.5);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, ry);
    grad.addColorStop(0, `${tintHex}ee`);
    grad.addColorStop(0.7, `${tintHex}99`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx, -ry * 0.45, rx * 0.9, ry * 0.45, 0, ry);
    ctx.bezierCurveTo(-rx * 0.9, ry * 0.45, -rx, -ry * 0.45, 0, -ry);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Procedural warm sparkle (gaussian core of radius 0.1 cell + 0.35 halo at 3.2x radius).
 */
function drawWarmSparkle(ctx: CanvasRenderingContext2D, size: number) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const coreR = size * 0.1;
  const haloR = coreR * 3.2;

  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloR);
  halo.addColorStop(0, 'rgba(240, 194, 150, 0.42)');
  halo.addColorStop(0.45, 'rgba(222, 162, 118, 0.25)');
  halo.addColorStop(1, 'rgba(222, 162, 118, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
  ctx.fill();

  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 1.4);
  core.addColorStop(0, '#F0CCA8');
  core.addColorStop(0.5, '#D99E72');
  core.addColorStop(1, 'rgba(217, 158, 114, 0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, coreR * 1.4, 0, Math.PI * 2);
  ctx.fill();
}

export interface WisteriaSpriteAtlases {
  sheetA: THREE.CanvasTexture;
  sheetB: THREE.CanvasTexture;
  dispose: () => void;
}

export function createWisteriaAtlases(maxAnisotropy: number): WisteriaSpriteAtlases {
  const width = COLS * CELL_SIZE;
  const height = ROWS * CELL_SIZE;

  const canvasA = document.createElement('canvas');
  canvasA.width = width;
  canvasA.height = height;
  const ctxA = canvasA.getContext('2d')!;
  ctxA.clearRect(0, 0, width, height);

  const cellCanvas = document.createElement('canvas');
  cellCanvas.width = CELL_SIZE;
  cellCanvas.height = CELL_SIZE;
  const cellCtx = cellCanvas.getContext('2d')!;

  const canvasB = document.createElement('canvas');
  canvasB.width = width;
  canvasB.height = height;
  const ctxB = canvasB.getContext('2d')!;
  ctxB.clearRect(0, 0, width, height);

  const leafTints = ['#762648', '#703E28', '#4E2860', '#762648', '#5E244E', '#703E28', '#4E2860'];

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const rand = seededRand((row + 1) * 97 + (col + 1) * 313);
      cellCtx.clearRect(0, 0, CELL_SIZE, CELL_SIZE);

      if (row === 0) {
        // Row 0: peach grape bunches alternating with pink blossom sprays
        if (col % 2 === 0) {
          drawUpsideDownGrapes(cellCtx, CELL_SIZE, rand);
        } else {
          drawUpsideDownBlossomSpray(cellCtx, CELL_SIZE, rand, false);
        }
      } else if (row === 1) {
        // Row 1: pink and rose blossom sprays
        drawUpsideDownBlossomSpray(cellCtx, CELL_SIZE, rand, false);
      } else if (row === 2) {
        // Row 2: luminous lilac wisteria racemes (dominant signature colour)
        drawUpsideDownWisteria(cellCtx, CELL_SIZE, '#6E4EC2', '#9474DB', '#CCB6F2', rand);
      } else if (row === 3) {
        // Row 3: pink blossoms alternating with violet wisteria
        if (col % 2 === 0) {
          drawUpsideDownBlossomSpray(cellCtx, CELL_SIZE, rand, false);
        } else {
          drawUpsideDownWisteria(cellCtx, CELL_SIZE, '#5436A8', '#6E4FC4', '#B99EEF', rand);
        }
      } else if (row === 4) {
        // Row 4: mixed sprays (wisteria + soft blush blossoms + warm peach grapes)
        drawUpsideDownWisteria(cellCtx, CELL_SIZE, '#6648BA', '#9070D6', '#C9B2EE', rand);
        if (col % 2 === 0) {
          drawUpsideDownBlossomSpray(cellCtx, CELL_SIZE, rand, true);
        } else {
          drawUpsideDownGrapes(cellCtx, CELL_SIZE, rand);
        }
      } else if (row === 5) {
        // Row 5: 7 wine/bronze/plum vine leaf clusters + 1 warm sparkle cell
        if (col === 7) {
          drawWarmSparkle(cellCtx, CELL_SIZE);
        } else {
          drawVineLeafCluster(cellCtx, CELL_SIZE, leafTints[col], rand);
        }
      } else {
        // Row 6 (ceiling/floor): alternating pink blossom sprays and lilac wisteria
        if (col % 2 === 0) {
          drawUpsideDownBlossomSpray(cellCtx, CELL_SIZE, rand, false);
        } else {
          drawUpsideDownWisteria(cellCtx, CELL_SIZE, '#6E4EC2', '#9474DB', '#CCB6F2', rand);
        }
      }

      const dx = col * CELL_SIZE;
      const dy = row * CELL_SIZE;
      ctxA.drawImage(cellCanvas, dx, dy);

      // Sheet B: horizontally mirrored version of every cell
      ctxB.save();
      ctxB.translate(dx + CELL_SIZE, dy);
      ctxB.scale(-1, 1);
      ctxB.drawImage(cellCanvas, 0, 0);
      ctxB.restore();
    }
  }

  const sheetA = new THREE.CanvasTexture(canvasA);
  sheetA.colorSpace = THREE.SRGBColorSpace;
  sheetA.minFilter = THREE.LinearMipmapLinearFilter;
  sheetA.magFilter = THREE.LinearFilter;
  sheetA.anisotropy = maxAnisotropy;
  sheetA.needsUpdate = true;

  const sheetB = new THREE.CanvasTexture(canvasB);
  sheetB.colorSpace = THREE.SRGBColorSpace;
  sheetB.minFilter = THREE.LinearMipmapLinearFilter;
  sheetB.magFilter = THREE.LinearFilter;
  sheetB.anisotropy = maxAnisotropy;
  sheetB.needsUpdate = true;

  return {
    sheetA,
    sheetB,
    dispose: () => {
      sheetA.dispose();
      sheetB.dispose();
    },
  };
}

export function createSoftDustTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 214, 174, 1)');
  grad.addColorStop(0.35, 'rgba(255, 196, 140, 0.45)');
  grad.addColorStop(1, 'rgba(255, 196, 140, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createGodRayTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const horiz = ctx.createLinearGradient(0, 0, w, 0);
  horiz.addColorStop(0, 'rgba(220, 200, 255, 0)');
  horiz.addColorStop(0.35, 'rgba(220, 200, 255, 0.22)');
  horiz.addColorStop(0.5, 'rgba(255, 216, 168, 0.34)');
  horiz.addColorStop(0.65, 'rgba(220, 200, 255, 0.22)');
  horiz.addColorStop(1, 'rgba(220, 200, 255, 0)');
  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-in';
  const vert = ctx.createLinearGradient(0, 0, 0, h);
  vert.addColorStop(0, 'rgba(255,255,255,0)');
  vert.addColorStop(0.25, 'rgba(255,255,255,1)');
  vert.addColorStop(0.85, 'rgba(255,255,255,0.45)');
  vert.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
