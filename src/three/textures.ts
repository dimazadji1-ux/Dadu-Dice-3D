import * as THREE from 'three';
import type { DiceFinish, TraySurfaceId } from '../types/dice';

export interface SurfaceTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

export interface PipTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function configureColorTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureDataTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

// Normalized pip layouts in [-1, 1] space
const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.5, -0.5],
    [0.5, 0.5],
  ],
  3: [
    [-0.52, -0.52],
    [0, 0],
    [0.52, 0.52],
  ],
  4: [
    [-0.48, -0.48],
    [0.48, -0.48],
    [-0.48, 0.48],
    [0.48, 0.48],
  ],
  5: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0, 0],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  6: [
    [-0.48, -0.56],
    [0.48, -0.56],
    [-0.48, 0],
    [0.48, 0],
    [-0.48, 0.56],
    [0.48, 0.56],
  ],
};

/**
 * Creates recessed transparent pip overlay textures (albedo + bump) for D6 faces.
 * Using transparent overlays lets the rounded bevel cube underneath provide
 * continuous PBR specular highlights and translucent depth.
 */
export function createD6PipTextures(
  value: number,
  finish: DiceFinish,
  anisotropy: number,
): PipTextureSet {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Transparent background for color overlay; white (high surface) for bump
  ctx.clearRect(0, 0, size, size);
  bCtx.fillStyle = '#dcdcdc';
  bCtx.fillRect(0, 0, size, size);

  const pips = PIP_LAYOUTS[value] ?? PIP_LAYOUTS[1];
  const isAccent = value === 1 || (finish.id === 'gading' && value === 6);
  const pipHex = isAccent ? finish.accentPipColor : finish.pipColor;
  const baseRadius = value === 1 ? size * 0.145 : size * 0.105;

  for (const [nx, ny] of pips) {
    const cx = size * 0.5 + nx * size * 0.48;
    const cy = size * 0.5 + ny * size * 0.48;

    // Subtle engraved bevel rim shadow
    const rimGrad = ctx.createRadialGradient(cx, cy, baseRadius * 0.72, cx, cy, baseRadius * 1.16);
    rimGrad.addColorStop(0, 'rgba(0,0,0,0)');
    rimGrad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
    rimGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius * 1.16, 0, Math.PI * 2);
    ctx.fill();

    // Solid concave pip ink with slight inner highlight
    ctx.fillStyle = pipHex;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
    ctx.fill();

    const innerGrad = ctx.createRadialGradient(
      cx - baseRadius * 0.22,
      cy - baseRadius * 0.22,
      baseRadius * 0.05,
      cx,
      cy,
      baseRadius,
    );
    innerGrad.addColorStop(0, 'rgba(255,255,255,0.16)');
    innerGrad.addColorStop(0.65, 'rgba(0,0,0,0)');
    innerGrad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = innerGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
    ctx.fill();

    // Bump concave bowl
    const bumpGrad = bCtx.createRadialGradient(cx, cy, 0, cx, cy, baseRadius * 1.08);
    bumpGrad.addColorStop(0, '#181818');
    bumpGrad.addColorStop(0.75, '#3a3a3a');
    bumpGrad.addColorStop(1, '#dcdcdc');
    bCtx.fillStyle = bumpGrad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, baseRadius * 1.08, 0, Math.PI * 2);
    bCtx.fill();
  }

  return {
    map: configureColorTexture(colorCanvas, anisotropy),
    bumpMap: configureDataTexture(bumpCanvas, anisotropy),
  };
}

/**
 * Generates an inked face numeral texture for polygonal dice faces (D8, D10, D12, D20).
 * Transparent outside the ink so the PBR polyhedron body remains unified.
 */
export function createPolyNumeralTexture(
  label: string,
  finish: DiceFinish,
  isMax: boolean,
  anisotropy: number,
  fontScale = 0.42,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const ink = isMax ? finish.accentPipColor : finish.pipColor;
  const fontSize = Math.round(size * fontScale);
  ctx.font = `700 ${fontSize}px "Bricolage Grotesque", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Soft recessed shadow halo
  ctx.lineWidth = Math.max(4, Math.round(size * 0.025));
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.strokeText(label, size * 0.5, size * 0.52);

  ctx.fillStyle = ink;
  ctx.fillText(label, size * 0.5, size * 0.52);

  // Classic 6 / 9 disambiguation bar
  if (label === '6' || label === '9') {
    const barW = fontSize * 0.48;
    const barH = Math.max(5, Math.round(fontSize * 0.095));
    ctx.fillStyle = ink;
    ctx.fillRect(size * 0.5 - barW * 0.5, size * 0.52 + fontSize * 0.36, barW, barH);
  }

  return configureColorTexture(canvas, anisotropy);
}

/**
 * Generates a 3-vertex numeral overlay for a single D4 triangular face.
 * Each vertex of the equilateral triangle (in UV space) receives the value of that apex.
 */
export function createD4FaceTexture(
  vertexLabels: [string, string, string],
  vertexUVs: [[number, number], [number, number], [number, number]],
  finish: DiceFinish,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = (vertexUVs[0][0] + vertexUVs[1][0] + vertexUVs[2][0]) / 3;
  const cy = (vertexUVs[0][1] + vertexUVs[1][1] + vertexUVs[2][1]) / 3;

  ctx.font = `700 ${Math.round(size * 0.165)}px "Bricolage Grotesque", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < 3; i++) {
    const [vx, vy] = vertexUVs[i];
    // Move slightly inward from vertex toward centroid
    const px = (cx + (vx - cx) * 0.62) * size;
    const py = (1 - (cy + (vy - cy) * 0.62)) * size;
    const angle = Math.atan2((1 - vy) * size - (1 - cy) * size, vx * size - cx * size) + Math.PI * 0.5;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 4;
    ctx.strokeText(vertexLabels[i], 0, 0);
    ctx.fillStyle = vertexLabels[i] === '4' ? finish.accentPipColor : finish.pipColor;
    ctx.fillText(vertexLabels[i], 0, 0);
    ctx.restore();
  }

  return configureColorTexture(canvas, anisotropy);
}

/** Simple deterministic pseudo-random generator for organic wood/stone/felt grain. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Creates procedural PBR textures for the dice tray bed surfaces. */
export function createTraySurfaceTextures(
  surfaceId: TraySurfaceId,
  anisotropy: number,
): SurfaceTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = mulberry32(surfaceId.charCodeAt(0) * 997 + surfaceId.charCodeAt(1) * 131);

  if (surfaceId === 'felt') {
    // Rich forest-green billiard felt using fast direct ImageData pixel buffer
    const img = ctx.createImageData(size, size);
    const bImg = bCtx.createImageData(size, size);
    const d = img.data;
    const bd = bImg.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rand() - 0.5) * 20;
      d[i] = Math.max(0, Math.min(255, 27 + n * 0.7));
      d[i + 1] = Math.max(0, Math.min(255, 67 + n));
      d[i + 2] = Math.max(0, Math.min(255, 50 + n * 0.8));
      d[i + 3] = 255;

      const bv = Math.max(0, Math.min(255, 128 + n * 2.2));
      bd[i] = bv;
      bd[i + 1] = bv;
      bd[i + 2] = bv;
      bd[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
    rCtx.fillStyle = '#efefef';
    rCtx.fillRect(0, 0, size, size);

    // Center subtle brass medallion ring motif
    ctx.save();
    ctx.strokeStyle = 'rgba(200, 157, 76, 0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(200, 157, 76, 0.12)';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.185, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Subtle edge vignette darkening toward tray walls
    const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.15, size / 2, size / 2, size * 0.72);
    vig.addColorStop(0, 'rgba(255,255,255,0.04)');
    vig.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  } else if (surfaceId === 'kulit') {
    // Pebbled saddle-brown full-grain leather with stitched border
    ctx.fillStyle = '#533322';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#9c9c9c';
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 2 + rand() * 3.5;
      const light = rand();
      ctx.fillStyle = light > 0.45 ? `rgba(118, 76, 52, ${rand() * 0.22})` : `rgba(38, 20, 12, ${rand() * 0.28})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      const bv = Math.floor(85 + light * 110);
      bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
      bCtx.fillRect(x - r * 0.5, y - r * 0.5, r, r);
    }

    // Stitched cream border
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 202, 166, 0.48)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.strokeRect(20, 20, size - 40, size - 40);
    ctx.restore();

    const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.72);
    vig.addColorStop(0, 'rgba(255,230,200,0.06)');
    vig.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  } else if (surfaceId === 'kayu') {
    // Warm oak plank flooring with organic wood grain lines
    ctx.fillStyle = '#7A5132';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#7d7d7d';
    rCtx.fillRect(0, 0, size, size);

    const planks = 6;
    const plankH = size / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * plankH;
      const tint = (rand() - 0.5) * 18;
      ctx.fillStyle = `rgb(${124 + tint}, ${82 + tint * 0.65}, ${50 + tint * 0.4})`;
      ctx.fillRect(0, y0, size, plankH);

      for (let g = 0; g < 65; g++) {
        const gy = y0 + rand() * plankH;
        const alpha = 0.08 + rand() * 0.14;
        ctx.strokeStyle = rand() > 0.35 ? `rgba(54, 30, 14, ${alpha})` : `rgba(176, 128, 84, ${alpha * 0.8})`;
        ctx.lineWidth = 1 + rand() * 1.6;
        ctx.beginPath();
        const wave = (rand() - 0.5) * 6;
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + wave, size * 0.66, gy - wave, size, gy + wave * 0.4);
        ctx.stroke();

        const bv = Math.floor(110 + (rand() - 0.5) * 45);
        bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.35)`;
        bCtx.beginPath();
        bCtx.moveTo(0, gy);
        bCtx.lineTo(size, gy);
        bCtx.stroke();
      }

      // Plank seam
      ctx.fillStyle = 'rgba(26, 14, 7, 0.55)';
      ctx.fillRect(0, y0, size, 2);
      bCtx.fillStyle = '#202020';
      bCtx.fillRect(0, y0, size, 2);
    }

    const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.72);
    vig.addColorStop(0, 'rgba(255,240,210,0.06)');
    vig.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  } else {
    // Dark Nero Marquina marble with crisp diagonal mineral veins
    ctx.fillStyle = '#24292E';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#2b2b2b';
    rCtx.fillRect(0, 0, size, size);

    // Cloud mottling
    for (let i = 0; i < 24; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rad = 40 + rand() * 90;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grad.addColorStop(0, rand() > 0.5 ? 'rgba(66,74,84,0.16)' : 'rgba(18,21,24,0.25)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp marble veins
    for (let v = 0; v < 14; v++) {
      let x = rand() * size * 1.2 - size * 0.1;
      let y = rand() * size * 0.3 - size * 0.1;
      const isGold = v % 4 === 0;
      ctx.strokeStyle = isGold
        ? `rgba(204, 174, 114, ${0.2 + rand() * 0.25})`
        : `rgba(220, 224, 230, ${0.14 + rand() * 0.26})`;
      ctx.lineWidth = isGold ? 1.3 : 0.8 + rand() * 1.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 14; s++) {
        x += (rand() - 0.32) * 58;
        y += 22 + rand() * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();

      rCtx.strokeStyle = 'rgba(130, 130, 130, 0.35)';
      rCtx.lineWidth = ctx.lineWidth;
      rCtx.stroke();
    }
  }

  return {
    map: configureColorTexture(colorCanvas, anisotropy),
    bumpMap: configureDataTexture(bumpCanvas, anisotropy),
    roughnessMap: configureDataTexture(roughCanvas, anisotropy),
  };
}

/** Creates deep dark walnut wood texture for the dice tray frame. */
export function createWalnutTexture(anisotropy: number): SurfaceTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const rand = mulberry32(4217);
  ctx.fillStyle = '#3C2518';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 160; i++) {
    const y = rand() * size;
    const isDark = rand() > 0.32;
    ctx.strokeStyle = isDark
      ? `rgba(22, 12, 6, ${0.12 + rand() * 0.25})`
      : `rgba(104, 66, 38, ${0.1 + rand() * 0.18})`;
    ctx.lineWidth = 1 + rand() * 2.8;
    ctx.beginPath();
    const w = (rand() - 0.5) * 14;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + w, size * 0.66, y - w, size, y + w * 0.5);
    ctx.stroke();

    const bv = isDark ? 95 : 145;
    bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.3)`;
    bCtx.lineWidth = ctx.lineWidth;
    bCtx.stroke();
  }

  const map = configureColorTexture(colorCanvas, anisotropy);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  const bumpMap = configureDataTexture(bumpCanvas, anisotropy);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/** Creates a soft radial contact shadow texture placed beneath the tray. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.16, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
