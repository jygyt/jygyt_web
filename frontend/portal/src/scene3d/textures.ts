import * as THREE from 'three';
import type { StudioLiveData } from './types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeat?: [number, number],
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

export interface WoodMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** Rich satin-finished honey-oak plank floor with grain bump + roughness variation */
export function createWoodFloorMaps(): WoodMaps {
  const [cCol, ctx] = makeCanvas(1024, 1024);
  const [cBump, bCtx] = makeCanvas(1024, 1024);
  const [cRough, rCtx] = makeCanvas(1024, 1024);

  const plankCount = 11;
  const plankH = 1024 / plankCount;
  const shades = ['#c88856', '#d19463', '#bf7e4d', '#d59a69', '#c58654', '#ce905e'];

  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 0, 1024, 1024);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, 1024, 1024);

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    ctx.fillStyle = shades[p % shades.length];
    ctx.fillRect(0, y0, 1024, plankH);

    // Per-plank subtle roughness variation so sunlit planks gleam realistically
    const rVal = 96 + (p % 4) * 14;
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(0, y0, 1024, plankH);

    // Organic curved cathedral wood grain
    for (let g = 0; g < 22; g++) {
      const gy = y0 + (g / 22) * plankH;
      const alpha = 0.055 + (g % 5) * 0.02;
      ctx.strokeStyle = g % 3 === 0 ? '#6e3c1b' : '#965c32';
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1 + (g % 3) * 0.7;

      bCtx.strokeStyle = g % 2 === 0 ? '#6c6c6c' : '#a0a0a0';
      bCtx.globalAlpha = 0.18;
      bCtx.lineWidth = 1.2;

      ctx.beginPath();
      bCtx.beginPath();
      ctx.moveTo(0, gy);
      bCtx.moveTo(0, gy);
      for (let x = 0; x <= 1024; x += 48) {
        const wave = Math.sin(x * 0.0085 + p * 1.9 + g * 0.5) * 4.2;
        ctx.lineTo(x, gy + wave);
        bCtx.lineTo(x, gy + wave);
      }
      ctx.stroke();
      bCtx.stroke();
    }
    ctx.globalAlpha = 1;
    bCtx.globalAlpha = 1;

    // Staggered vertical plank butt-joint
    const jointX = ((p * 379 + 160) % 780) + 110;
    ctx.fillStyle = 'rgba(72,38,18,0.38)';
    ctx.fillRect(jointX, y0, 2.5, plankH);
    bCtx.fillStyle = '#2a2a2a';
    bCtx.fillRect(jointX, y0, 3, plankH);

    // Deep bevel seam between planks
    ctx.fillStyle = 'rgba(70,37,17,0.42)';
    ctx.fillRect(0, y0, 1024, 3);
    bCtx.fillStyle = '#222222';
    bCtx.fillRect(0, y0, 1024, 3.5);
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fillRect(0, y0, 1024, 3.5);
  }

  return {
    map: finalizeTexture(cCol, undefined, true),
    bumpMap: finalizeTexture(cBump, undefined, false),
    roughnessMap: finalizeTexture(cRough, undefined, false),
  };
}

/** Smooth handcrafted walnut / honey-oak timber with bump map */
export function createTimberMaps(baseHex: string, grainHex: string): WoodMaps {
  const [cCol, ctx] = makeCanvas(512, 512);
  const [cBump, bCtx] = makeCanvas(512, 512);
  const [cRough, rCtx] = makeCanvas(512, 512);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#767676';
  rCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 64; i++) {
    const y0 = (i / 64) * 512;
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.06 + (i % 5) * 0.022;
    ctx.lineWidth = 1 + (i % 3) * 0.8;

    bCtx.strokeStyle = i % 2 === 0 ? '#686868' : '#9a9a9a';
    bCtx.globalAlpha = 0.2;
    bCtx.lineWidth = 1.2;

    rCtx.strokeStyle = i % 2 === 0 ? '#666666' : '#8a8a8a';
    rCtx.globalAlpha = 0.16;
    rCtx.lineWidth = 1.5;

    ctx.beginPath();
    bCtx.beginPath();
    rCtx.beginPath();
    ctx.moveTo(0, y0);
    bCtx.moveTo(0, y0);
    rCtx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.65) * 5.2;
      ctx.lineTo(x, y0 + wave);
      bCtx.lineTo(x, y0 + wave);
      rCtx.lineTo(x, y0 + wave);
    }
    ctx.stroke();
    bCtx.stroke();
    rCtx.stroke();
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  return {
    map: finalizeTexture(cCol, undefined, true),
    bumpMap: finalizeTexture(cBump, undefined, false),
    roughnessMap: finalizeTexture(cRough, undefined, false),
  };
}

/** Warm matte plaster wall with soft baked corner & ceiling AO for Cycles-like depth */
export function createPlasterWallTexture(
  baseHex: string,
  shadowHex: string,
  aoSide: 'left' | 'right',
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle fine plaster tooth
  for (let i = 0; i < 1200; i++) {
    const x = (i * 197) % 512;
    const y = (i * 263) % 512;
    ctx.fillStyle = i % 2 === 0 ? shadowHex : '#fffdf8';
    ctx.globalAlpha = 0.03;
    ctx.fillRect(x, y, 2 + (i % 3), 2 + (i % 3));
  }
  ctx.globalAlpha = 1;

  // Soft baked bottom floor-crease AO
  const bottomAo = ctx.createLinearGradient(0, 512, 0, 390);
  bottomAo.addColorStop(0, 'rgba(118, 76, 50, 0.28)');
  bottomAo.addColorStop(1, 'rgba(118, 76, 50, 0)');
  ctx.fillStyle = bottomAo;
  ctx.fillRect(0, 390, 512, 122);

  // Soft top cornice shadow
  const topAo = ctx.createLinearGradient(0, 0, 0, 72);
  topAo.addColorStop(0, 'rgba(118, 76, 50, 0.16)');
  topAo.addColorStop(1, 'rgba(118, 76, 50, 0)');
  ctx.fillStyle = topAo;
  ctx.fillRect(0, 0, 512, 72);

  // Inner corner crease AO
  if (aoSide === 'left') {
    const g = ctx.createLinearGradient(0, 0, 118, 0);
    g.addColorStop(0, 'rgba(112, 72, 48, 0.24)');
    g.addColorStop(1, 'rgba(112, 72, 48, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 118, 512);
  } else {
    const g = ctx.createLinearGradient(512, 0, 400, 0);
    g.addColorStop(0, 'rgba(112, 72, 48, 0.22)');
    g.addColorStop(1, 'rgba(112, 72, 48, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(400, 0, 112, 512);
  }

  return finalizeTexture(canvas);
}

/** Fluffy cream wool-pile shag rug with olive geometric stepped border + bump map */
export function createPlushRugMaps(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [cCol, ctx] = makeCanvas(512, 384);
  const [cBump, bCtx] = makeCanvas(512, 384);

  ctx.fillStyle = '#f2e6d5';
  ctx.fillRect(0, 0, 512, 384);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, 512, 384);

  // Olive-sage geometric inset border & stepped corner motifs
  ctx.strokeStyle = '#788558';
  ctx.lineWidth = 24;
  ctx.strokeRect(50, 44, 412, 296);

  ctx.fillStyle = '#788558';
  for (const [cx, cy] of [
    [50, 44],
    [418, 44],
    [50, 298],
    [418, 298],
  ]) {
    ctx.fillRect(cx, cy, 44, 42);
  }
  ctx.fillStyle = '#f2e6d5';
  for (const [cx, cy] of [
    [50, 44],
    [418, 44],
    [50, 298],
    [418, 298],
  ]) {
    ctx.fillRect(cx + 13, cy + 13, 18, 16);
  }

  // Dense shaggy wool pile strokes across both color & bump maps!
  for (let i = 0; i < 6200; i++) {
    const x = (i * 173 + (i % 19) * 17) % 512;
    const y = (i * 131 + (i % 23) * 13) % 384;
    const len = 4 + (i % 5);
    const ang = ((i % 9) - 4) * 0.25;

    ctx.strokeStyle = i % 3 === 0 ? '#fffaf1' : i % 3 === 1 ? '#dcc8ae' : '#cbb498';
    ctx.globalAlpha = 0.26;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();

    bCtx.strokeStyle = i % 2 === 0 ? '#d8d8d8' : '#3a3a3a';
    bCtx.globalAlpha = 0.45;
    bCtx.lineWidth = 2.2;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  return {
    map: finalizeTexture(cCol, undefined, true),
    bumpMap: finalizeTexture(cBump, undefined, false),
  };
}

/** Chunky braided cable-knit cream pouf color + deep sculptural bump map */
export function createKnitPoufMaps(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [cCol, ctx] = makeCanvas(512, 256);
  const [cBump, bCtx] = makeCanvas(512, 256);

  ctx.fillStyle = '#d5bfa6';
  ctx.fillRect(0, 0, 512, 256);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, 512, 256);

  const cols = 22;
  const rows = 11;
  const cw = 512 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    // Taper stitch contrast softly near sphere poles (top & bottom rows) to prevent radial UV pinching
    const poleFactor = Math.sin(((r + 0.5) / rows) * Math.PI);
    if (poleFactor < 0.34) continue;
    for (let c = 0; c < cols; c++) {
      const x = c * cw + (r % 2) * (cw * 0.48);
      const y = r * rh;

      ctx.globalAlpha = Math.min(1, poleFactor * 1.35);
      // Deep stitch pocket shadow
      ctx.fillStyle = '#a98e72';
      ctx.beginPath();
      ctx.ellipse(x + cw * 0.52, y + rh * 0.64, cw * 0.44, rh * 0.36, 0.28, 0, Math.PI * 2);
      ctx.fill();

      // Plump bright wool yarn loop
      ctx.fillStyle = '#f2e5d4';
      ctx.beginPath();
      ctx.ellipse(x + cw * 0.46, y + rh * 0.45, cw * 0.41, rh * 0.33, -0.24, 0, Math.PI * 2);
      ctx.fill();

      bCtx.globalAlpha = Math.min(1, poleFactor * 1.35);
      const bg = bCtx.createRadialGradient(
        x + cw * 0.46,
        y + rh * 0.45,
        1,
        x + cw * 0.46,
        y + rh * 0.45,
        cw * 0.46,
      );
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.7, '#999999');
      bg.addColorStop(1, '#262626');
      bCtx.fillStyle = bg;
      bCtx.beginPath();
      bCtx.ellipse(x + cw * 0.46, y + rh * 0.45, cw * 0.44, rh * 0.36, -0.24, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;
  // Soft knitted cream center rosette at top cap
  ctx.fillStyle = '#ebe0cf';
  ctx.fillRect(0, 0, 512, rh * 1.5);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, 512, rh * 1.5);

  return {
    map: finalizeTexture(cCol, [2, 1], true),
    bumpMap: finalizeTexture(cBump, [2, 1], false),
  };
}

/** Soft creamy-ginger tabby fur coat texture without harsh croissant-like rings */
export function createTabbyFurMaps(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [cCol, ctx] = makeCanvas(512, 512);
  const [cBump, bCtx] = makeCanvas(512, 512);

  // Soft sunlit warm ginger-peach coat gradient
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#d98445');
  g.addColorStop(0.42, '#e89d5e');
  g.addColorStop(0.72, '#f3c694');
  g.addColorStop(1, '#fcf3e6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);

  // Very soft, subtle feathered caramel tabby markings (low contrast, organic)
  for (let s = 0; s < 6; s++) {
    const x0 = 42 + s * 82;
    const sg = ctx.createLinearGradient(x0 - 24, 0, x0 + 24, 0);
    sg.addColorStop(0, 'rgba(176, 94, 42, 0)');
    sg.addColorStop(0.5, 'rgba(176, 94, 42, 0.24)');
    sg.addColorStop(1, 'rgba(176, 94, 42, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x0 - 24, 30, 48, 220);
  }

  // Fine velvety fur grain strokes
  for (let i = 0; i < 3800; i++) {
    const x = (i * 193) % 512;
    const y = (i * 137) % 512;
    ctx.strokeStyle = i % 3 === 0 ? '#fce6cb' : i % 3 === 1 ? '#cb7538' : '#eca76a';
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 5, y + 2);
    ctx.stroke();

    bCtx.strokeStyle = i % 2 === 0 ? '#b2b2b2' : '#5e5e5e';
    bCtx.globalAlpha = 0.26;
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + 5, y + 2);
    bCtx.stroke();
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  return {
    map: finalizeTexture(cCol, undefined, true),
    bumpMap: finalizeTexture(cBump, undefined, false),
  };
}

/** Cute sleeping ginger tabby face texture (painted onto sphere front u≈0.25) */
export function createCatFaceTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);

  // Soft warm ginger tabby coat base
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#ce6b28');
  grad.addColorStop(0.56, '#e58e49');
  grad.addColorStop(0.84, '#f8e6d1');
  grad.addColorStop(1, '#fcf4e8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // SphereGeometry front (+Z) sits at u = 0.25 -> x = 128
  const fx = 128;
  const fy = 132;

  // Soft white lower muzzle & cheek blaze
  ctx.fillStyle = '#fbf2e6';
  ctx.beginPath();
  ctx.ellipse(fx, fy + 28, 44, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(fx - 20, fy + 16, 26, 20, -0.15, 0, Math.PI * 2);
  ctx.ellipse(fx + 20, fy + 16, 26, 20, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Subtle ginger tabby "M" stripes on forehead
  ctx.strokeStyle = '#9c4518';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.65;
  for (const dx of [-18, 0, 18]) {
    ctx.beginPath();
    ctx.moveTo(fx + dx, fy - 56);
    ctx.quadraticCurveTo(fx + dx * 0.7, fy - 34, fx + dx * 0.85, fy - 18);
    ctx.stroke();
  }
  // Cheek tabby lines
  for (const s of [-1, 1]) {
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(fx + s * 42, fy + 2);
    ctx.lineTo(fx + s * 66, fy - 4);
    ctx.moveTo(fx + s * 44, fy + 14);
    ctx.lineTo(fx + s * 68, fy + 12);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Soft rosy cheek blush
  ctx.fillStyle = 'rgba(235, 134, 114, 0.32)';
  ctx.beginPath();
  ctx.ellipse(fx - 34, fy + 10, 13, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(fx + 34, fy + 10, 13, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Peaceful curved sleeping closed eyes (gentle happy downward smile-arcs!)
  ctx.strokeStyle = '#4a2b1a';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(fx + s * 22, fy - 2, 11, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  // Tiny soft pink triangle nose
  ctx.fillStyle = '#d97a6c';
  ctx.beginPath();
  ctx.moveTo(fx - 8, fy + 10);
  ctx.lineTo(fx + 8, fy + 10);
  ctx.lineTo(fx, fy + 19);
  ctx.closePath();
  ctx.fill();

  // Tiny peaceful ":3" cat mouth
  ctx.strokeStyle = '#6c4230';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(fx - 6, fy + 22, 6, 0.05 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(fx + 6, fy + 22, 6, 0.15 * Math.PI, 0.95 * Math.PI);
  ctx.stroke();

  return finalizeTexture(canvas);
}

/** Fluffy cloud-white curly wool texture + soft bump map for the Bichon Frise puppy */
export function createBichonFurMaps(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [cCol, ctx] = makeCanvas(512, 512);
  const [cBump, bCtx] = makeCanvas(512, 512);

  ctx.fillStyle = '#fbf8f2';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#6c6c6c';
  bCtx.fillRect(0, 0, 512, 512);

  // Soft curly wool cloud puffs across color and bump maps
  for (let i = 0; i < 950; i++) {
    const x = (i * 197 + (i % 17) * 19) % 512;
    const y = (i * 149 + (i % 23) * 13) % 512;
    const r = 8 + (i % 6) * 2.5;

    ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#f2ece1' : '#e8dfd1';
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bg = bCtx.createRadialGradient(x, y, 1, x, y, r);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.7, '#a8a8a8');
    bg.addColorStop(1, '#444444');
    bCtx.fillStyle = bg;
    bCtx.globalAlpha = 0.55;
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  return {
    map: finalizeTexture(cCol, [2, 2], true),
    bumpMap: finalizeTexture(cBump, [2, 2], false),
  };
}

/** Realistic waxy veined fiddle-leaf fig blade texture */
export function createLeafTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#5a783d');
  g.addColorStop(0.5, '#4c6a33');
  g.addColorStop(1, '#395226');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Central midrib & lateral veins
  ctx.strokeStyle = 'rgba(182, 206, 128, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 8);
  ctx.lineTo(128, 248);
  ctx.stroke();

  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const y = 36 + i * 34;
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(80, y - 10, 28, y - 24);
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(176, y - 10, 228, y - 24);
    ctx.stroke();
  }
  return finalizeTexture(canvas);
}

/** Soft linen woven mesh texture for the ergonomic chair backrest & olive throw pillow */
export function createFabricWeaveMaps(baseHex: string, darkHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [cCol, ctx] = makeCanvas(256, 256);
  const [cBump, bCtx] = makeCanvas(256, 256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 6) {
    for (let x = 0; x < 256; x += 6) {
      const alt = ((x + y) / 6) % 2 === 0;
      ctx.fillStyle = alt ? darkHex : 'rgba(255,255,255,0.12)';
      ctx.globalAlpha = alt ? 0.18 : 0.14;
      ctx.fillRect(x, y, 4, 2);
      ctx.fillRect(x + 2, y + 3, 2, 3);

      bCtx.fillStyle = alt ? '#c2c2c2' : '#4a4a4a';
      bCtx.fillRect(x, y, 4, 2);
    }
  }
  ctx.globalAlpha = 1;
  return {
    map: finalizeTexture(cCol, [3, 3], true),
    bumpMap: finalizeTexture(cBump, [3, 3], false),
  };
}

/** Soft book spine texture with tasteful horizontal foil bands & title lines */
export function createBookSpineTexture(coverHex: string, bandHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.fillStyle = coverHex;
  ctx.fillRect(0, 0, 128, 256);

  // Subtle spine edge shading
  const edge = ctx.createLinearGradient(0, 0, 128, 0);
  edge.addColorStop(0, 'rgba(0,0,0,0.22)');
  edge.addColorStop(0.18, 'rgba(255,255,255,0.08)');
  edge.addColorStop(0.82, 'rgba(255,255,255,0.04)');
  edge.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 128, 256);

  // Decorative spine bands
  ctx.fillStyle = bandHex;
  ctx.globalAlpha = 0.65;
  ctx.fillRect(14, 34, 100, 10);
  ctx.fillRect(14, 52, 100, 4);
  ctx.fillRect(28, 96, 72, 6);
  ctx.fillRect(36, 114, 56, 4);
  ctx.fillRect(14, 212, 100, 8);
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas);
}

/** Soft radial warm-brown contact AO shadow texture for grounded realism under every prop */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(56, 29, 14, 0.56)');
  g.addColorStop(0.55, 'rgba(56, 29, 14, 0.24)');
  g.addColorStop(1, 'rgba(56, 29, 14, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(canvas);
}

/** Soft warm additive glow sprite texture for lamp, PC tower, and `</>` cube halation */
export function createWarmGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.35, midHex);
  g.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(canvas);
}

/** Speckled cream ceramic pot texture for the fiddle-leaf fig planter */
export function createCeramicPotTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#ece2d3';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 820; i++) {
    const x = (i * 97) % 256;
    const y = (i * 157) % 256;
    ctx.fillStyle = i % 3 === 0 ? '#8c765d' : '#c2ae95';
    ctx.globalAlpha = 0.48;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas);
}

/** Left Monitor: Crisp light-mode portfolio gallery matching the reference image */
export function createPortfolioMonitorTexture(
  data: StudioLiveData,
  existing?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const canvas = (existing?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f5f0e8';
  ctx.fillRect(0, 0, 800, 480);

  // Dark slim left sidebar
  ctx.fillStyle = '#292d32';
  ctx.fillRect(0, 0, 134, 480);
  ['#e57a6b', '#e5b869', '#7aa978'].forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(26 + i * 20, 28, 5.5, 0, Math.PI * 2);
    ctx.fill();
  });
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i === 0 ? '#849664' : 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(20, 68 + i * 38, 94, 16, 6);
    ctx.fill();
  }

  ctx.fillStyle = '#48413a';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText((data.siteTitle || 'YUNZAI').slice(0, 18), 162, 54);
  ctx.fillStyle = '#8e8275';
  ctx.font = '500 14px system-ui, sans-serif';
  ctx.fillText(`作品 ${data.sitesCount}  ·  软件 ${data.softwareCount}`, 588, 52);

  const titles = [
    ...data.featuredTitles,
    ...data.softwareNames,
    '3D 数字工作室',
    '开源效率工具',
    '云端知识库',
    '极简桌面助手',
    '技术博客专栏',
    '精选开发导航',
  ];
  const cardSky = [
    ['#d9d2c5', '#7e8971'],
    ['#e5d7c4', '#6d7b63'],
    ['#cfd5cf', '#5b6c5a'],
    ['#e2d2c0', '#87745e'],
    ['#d5ddd6', '#5a7365'],
    ['#e7ddd0', '#798463'],
  ];

  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = row * 3 + col;
      const x = 160 + col * 206;
      const y = 84 + row * 184;

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(x, y, 188, 164, 12);
      ctx.fill();

      const [topC, hillC] = cardSky[idx % cardSky.length];
      const g = ctx.createLinearGradient(x, y, x, y + 106);
      g.addColorStop(0, topC);
      g.addColorStop(1, '#f4ecdf');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x + 8, y + 8, 172, 102, 8);
      ctx.fill();

      ctx.fillStyle = hillC;
      ctx.globalAlpha = 0.62;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 110);
      ctx.lineTo(x + 62, y + 58);
      ctx.lineTo(x + 116, y + 80);
      ctx.lineTo(x + 154, y + 50);
      ctx.lineTo(x + 180, y + 110);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = '#474038';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText((titles[idx] || '精选项目').slice(0, 10), x + 12, y + 135);
      ctx.fillStyle = '#a09588';
      ctx.fillRect(x + 12, y + 146, 92, 5);
    }
  }

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  return finalizeTexture(canvas);
}

/** Right Monitor: Dark IDE code editor + 3D isometric cube viewport matching the mockup */
export function createCodeMonitorTexture(
  data: StudioLiveData,
  existing?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const canvas = (existing?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e242d';
  ctx.fillRect(0, 0, 800, 480);

  ctx.fillStyle = '#272f3b';
  ctx.fillRect(0, 0, 800, 42);
  ['#e57a6b', '#e5b869', '#7aa978'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(26 + i * 20, 21, 5.5, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#9aa8b8';
  ctx.font = '500 14px monospace';
  ctx.fillText('studio-scene.ts — Three.js', 98, 26);

  const codeCols = ['#94b7d6', '#e6b87c', '#9ec79b', '#d8a6b5', '#b7c4d1'];
  for (let i = 0; i < 15; i++) {
    ctx.fillStyle = '#4a5566';
    ctx.font = '500 13px monospace';
    ctx.fillText(String(i + 1).padStart(2, '0'), 18, 76 + i * 26);

    const indent = (i % 4) * 18;
    const len1 = 56 + ((i * 37) % 110);
    const len2 = 42 + ((i * 53) % 100);
    ctx.fillStyle = codeCols[i % codeCols.length];
    ctx.beginPath();
    ctx.roundRect(52 + indent, 66 + i * 26, len1, 8, 4);
    ctx.fill();
    ctx.fillStyle = codeCols[(i + 2) % codeCols.length];
    ctx.beginPath();
    ctx.roundRect(60 + indent + len1, 66 + i * 26, len2, 8, 4);
    ctx.fill();
  }

  ctx.fillStyle = '#262e39';
  ctx.beginPath();
  ctx.roundRect(482, 62, 294, 392, 16);
  ctx.fill();

  const cx = 629;
  const cy = 240;
  const r = 68;
  const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 108);
  glow.addColorStop(0, 'rgba(244, 213, 165, 0.24)');
  glow.addColorStop(1, 'rgba(244, 213, 165, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.moveTo(cx, cy + 92);
  ctx.lineTo(cx + 78, cy + 52);
  ctx.lineTo(cx, cy + 16);
  ctx.lineTo(cx - 78, cy + 52);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ede4d6';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.86, cy - r * 0.5);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx - r * 0.86, cy - r * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#bcc3cd';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.86, cy - r * 0.5);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.86, cy + r * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#8e97a4';
  ctx.beginPath();
  ctx.moveTo(cx + r * 0.86, cy - r * 0.5);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx + r * 0.86, cy + r * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#a4b2c2';
  ctx.font = '600 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`downloads: ${data.totalDownloads}`, cx, 412);
  ctx.textAlign = 'left';

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  return finalizeTexture(canvas);
}

/** Framed misty mountain landscape watercolor with cream gallery mat border */
export function createMountainArtTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(360, 480);
  // Wide warm off-white museum mat board
  ctx.fillStyle = '#f3ece0';
  ctx.fillRect(0, 0, 360, 480);

  // Inner recessed artwork opening
  const padX = 28;
  const padY = 32;
  const aw = 360 - padX * 2;
  const ah = 480 - padY * 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(padX, padY, aw, ah);
  ctx.clip();

  const sky = ctx.createLinearGradient(0, padY, 0, padY + ah);
  sky.addColorStop(0, '#ebe0cc');
  sky.addColorStop(0.55, '#dfcbb0');
  sky.addColorStop(1, '#c3ae90');
  ctx.fillStyle = sky;
  ctx.fillRect(padX, padY, aw, ah);

  const mist = ctx.createRadialGradient(180, 210, 12, 180, 210, 145);
  mist.addColorStop(0, 'rgba(255, 246, 228, 0.78)');
  mist.addColorStop(1, 'rgba(255, 246, 228, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(padX, padY, aw, ah);

  ctx.fillStyle = '#b4aa97';
  ctx.beginPath();
  ctx.moveTo(padX, padY + 300);
  ctx.lineTo(padX + 68, padY + 190);
  ctx.lineTo(padX + 140, padY + 232);
  ctx.lineTo(padX + 220, padY + 145);
  ctx.lineTo(padX + aw, padY + 225);
  ctx.lineTo(padX + aw, padY + ah);
  ctx.lineTo(padX, padY + ah);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#899075';
  ctx.beginPath();
  ctx.moveTo(padX, padY + 336);
  ctx.lineTo(padX + 95, padY + 230);
  ctx.lineTo(padX + 174, padY + 282);
  ctx.lineTo(padX + 258, padY + 220);
  ctx.lineTo(padX + aw, padY + 275);
  ctx.lineTo(padX + aw, padY + ah);
  ctx.lineTo(padX, padY + ah);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#5a6448';
  ctx.beginPath();
  ctx.moveTo(padX, padY + 368);
  for (let x = padX; x <= padX + aw; x += 12) {
    const peak = padY + 332 + Math.sin(x * 0.09) * 16 - (x % 24 === 0 ? 18 : 0);
    ctx.lineTo(x, peak);
  }
  ctx.lineTo(padX + aw, padY + ah);
  ctx.lineTo(padX, padY + ah);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle recessed inner mat shadow
  ctx.strokeStyle = 'rgba(92, 65, 44, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, padY, aw, ah);

  return finalizeTexture(canvas);
}

/** Glowing warm `</>` frosted code cube lamp texture */
export function createCodeCubeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 154);
  g.addColorStop(0, '#fff9e6');
  g.addColorStop(0.62, '#ffe1a6');
  g.addColorStop(1, '#efb562');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#6c4928';
  ctx.font = '700 84px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('</>', 128, 134);
  return finalizeTexture(canvas);
}

/** Luminous sunlit golden tree-canopy bokeh backdrop outside the Venetian blinds window */
export function createWindowFoliageTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#fff8df');
  grad.addColorStop(0.45, '#ffe2a6');
  grad.addColorStop(0.8, '#d4c27f');
  grad.addColorStop(1, '#8c995b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft golden-hour sunlit foliage bokeh
  const palette = ['#fffbe0', '#ffe399', '#e8c468', '#a8b064', '#6d8247'];
  for (let i = 0; i < 110; i++) {
    const x = (i * 137) % 512;
    const y = 70 + ((i * 89) % 430);
    const r = 16 + (i % 6) * 14;
    ctx.fillStyle = palette[i % palette.length];
    ctx.globalAlpha = 0.48;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas);
}
