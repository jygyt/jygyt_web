import * as THREE from 'three';
import type { StudioLiveData } from './types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(canvas: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

export function createWoodPlankTexture(baseHex: string, grainHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 128);

  // Organic wood grain lines
  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 28; i++) {
    ctx.globalAlpha = 0.08 + (i % 4) * 0.03;
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    const y0 = (i / 28) * 128;
    ctx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 64) {
      const wave = Math.sin(x * 0.015 + i * 0.9) * 3.5;
      ctx.lineTo(x, y0 + wave);
    }
    ctx.stroke();
  }
  // Subtle edge vignette
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = grainHex;
  ctx.fillRect(0, 0, 512, 3);
  ctx.fillRect(0, 125, 512, 3);
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas);
}

export function createPlasterWallTexture(baseHex: string, tintHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = (i * 97) % 256;
    const y = (i * 151) % 256;
    const r = 1 + (i % 4);
    ctx.fillStyle = i % 2 === 0 ? tintHex : '#ffffff';
    ctx.globalAlpha = 0.04;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, [2, 2]);
}

export function createRugTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 384);
  const cx = 256;
  const cy = 192;
  const rings: Array<[number, number, string]> = [
    [252, 188, '#b54f36'],
    [232, 172, '#ffefd2'],
    [216, 160, '#df9a61'],
    [194, 142, '#ecc392'],
    [156, 114, '#f3d3a8'],
  ];
  ctx.clearRect(0, 0, 512, 384);
  for (const [rx, ry, color] of rings) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle braided stitches
  ctx.strokeStyle = 'rgba(115, 70, 52, 0.14)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 6]);
  for (let i = 0; i < 10; i++) {
    const scale = 0.25 + i * 0.078;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 240 * scale, 178 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  return finalizeTexture(canvas);
}

export function createMainMonitorTexture(
  data: StudioLiveData,
  existing?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const canvas = (existing?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;

  // Warm dark editor background
  const grad = ctx.createLinearGradient(0, 0, 640, 360);
  grad.addColorStop(0, '#1e2c3a');
  grad.addColorStop(1, '#16202b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 360);

  // Window chrome bar
  ctx.fillStyle = '#253546';
  ctx.fillRect(0, 0, 640, 36);
  const dots = ['#ef6f6c', '#f5c26b', '#7bc993'];
  dots.forEach((c, idx) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(24 + idx * 20, 18, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#dce8f2';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.fillText((data.siteTitle || '我的数字工作室').slice(0, 24), 92, 23);

  // Left pane: code lines
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.fillRect(16, 52, 270, 290);
  const codePalette = ['#ffae75', '#89d9ba', '#ffdb94', '#9ec5fe', '#f3a6b8'];
  for (let i = 0; i < 11; i++) {
    const indent = (i % 3) * 18;
    const w = 68 + ((i * 47) % 130);
    ctx.fillStyle = codePalette[i % codePalette.length];
    ctx.beginPath();
    ctx.roundRect(32 + indent, 70 + i * 24, w, 10, 5);
    ctx.fill();
  }

  // Right pane: live works & software showcase cards
  ctx.fillStyle = '#9db5c9';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(
    `作品 ${data.sitesCount}  ·  软件 ${data.softwareCount}  ·  下载 ${data.totalDownloads}`,
    306,
    68,
  );

  const cards = [
    ...data.featuredTitles.slice(0, 2).map((t) => ({ tag: '精选作品', title: t, accent: '#7bc993' })),
    ...data.softwareNames.slice(0, 2).map((t) => ({ tag: '软件发布', title: t, accent: '#ffae75' })),
  ].slice(0, 4);

  const fallbackCards = [
    { tag: '精选作品', title: '个人数字工作室', accent: '#7bc993' },
    { tag: '精选作品', title: '开源项目与工具', accent: '#9ec5fe' },
    { tag: '软件发布', title: '跨平台客户端', accent: '#ffae75' },
    { tag: '资源导航', title: '开发者知识库', accent: '#ffdb94' },
  ];

  const items = cards.length > 0 ? cards : fallbackCards;
  items.forEach((item, idx) => {
    const y = 84 + idx * 65;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.roundRect(304, y, 316, 54, 10);
    ctx.fill();

    ctx.fillStyle = item.accent;
    ctx.beginPath();
    ctx.roundRect(316, y + 12, 6, 30, 3);
    ctx.fill();

    ctx.fillStyle = '#f2f7fb';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(item.title.slice(0, 18), 334, y + 29);

    ctx.fillStyle = '#8fa7bc';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillText(item.tag, 334, y + 46);
  });

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  return finalizeTexture(canvas);
}

export function createSideMonitorTexture(
  data: StudioLiveData,
  existing?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const canvas = (existing?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#182430';
  ctx.fillRect(0, 0, 256, 384);

  ctx.fillStyle = '#243444';
  ctx.fillRect(0, 0, 256, 34);
  ctx.fillStyle = '#89d9ba';
  ctx.font = '600 13px monospace';
  ctx.fillText('~/studio $ status', 14, 22);

  const lines = [
    { c: '#89d9ba', t: '● ONLINE  2D + 3D' },
    { c: '#ffdb94', t: `sites:    ${data.sitesCount}` },
    { c: '#ffae75', t: `releases: ${data.softwareCount}` },
    { c: '#9ec5fe', t: `downloads:${data.totalDownloads}` },
    { c: '#8ea6bc', t: '----------------' },
    { c: '#dce8f2', t: '> three.js ready' },
    { c: '#dce8f2', t: '> sync: rust api' },
    { c: '#89d9ba', t: '> fps: 60 smooth' },
  ];
  ctx.font = '500 14px monospace';
  lines.forEach((l, i) => {
    ctx.fillStyle = l.c;
    ctx.fillText(l.t, 16, 68 + i * 28);
  });

  // Mini bar chart at bottom
  const bars = [42, 68, 55, 84, 72, 95, 63];
  bars.forEach((bh, i) => {
    ctx.fillStyle = i === 5 ? '#ffae75' : '#58a88b';
    ctx.beginPath();
    ctx.roundRect(18 + i * 32, 360 - bh, 20, bh, 5);
    ctx.fill();
  });

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  return finalizeTexture(canvas);
}

export function createLaptopScreenTexture(
  softwareCount: number,
  existing?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const canvas = (existing?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 250;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 400, 250);
  grad.addColorStop(0, '#4f9f9d');
  grad.addColorStop(1, '#366f7a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 400, 250);

  // Subtle highlight circle
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.arc(200, 108, 56, 0, Math.PI * 2);
  ctx.fill();

  // Crisp download arrow
  ctx.fillStyle = '#fff5e4';
  ctx.beginPath();
  ctx.roundRect(189, 72, 22, 52, 8);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(166, 114);
  ctx.lineTo(234, 114);
  ctx.lineTo(200, 148);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fff9ee';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('软件下载中心', 200, 198);
  ctx.fillStyle = 'rgba(255,249,238,0.85)';
  ctx.font = '500 14px system-ui, sans-serif';
  ctx.fillText(softwareCount > 0 ? `${softwareCount} 款可下载应用` : '点击浏览全部发布', 200, 224);
  ctx.textAlign = 'left';

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  return finalizeTexture(canvas);
}

export function createPhoneScreenTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(160, 280);
  const grad = ctx.createLinearGradient(0, 0, 160, 280);
  grad.addColorStop(0, '#2a3c4f');
  grad.addColorStop(1, '#1c2938');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 160, 280);

  // Dynamic island
  ctx.fillStyle = '#0e151d';
  ctx.beginPath();
  ctx.roundRect(54, 12, 52, 12, 6);
  ctx.fill();

  // Time
  ctx.fillStyle = '#fff5e4';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APP', 80, 62);
  ctx.textAlign = 'left';

  // App icon grid
  const iconColors = ['#7bc993', '#ffae75', '#76b5e5', '#e98973', '#d4a3f5', '#f5c26b'];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      ctx.fillStyle = iconColors[r * 3 + c];
      ctx.beginPath();
      ctx.roundRect(22 + c * 42, 92 + r * 48, 32, 32, 9);
      ctx.fill();
    }
  }
  // Bottom dock pill
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(20, 218, 120, 42, 14);
  ctx.fill();
  return finalizeTexture(canvas);
}

export function createGithubWallTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(384, 200);
  ctx.fillStyle = '#fff4df';
  ctx.fillRect(0, 0, 384, 200);

  ctx.fillStyle = '#5c4234';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('GITHUB CONTRIBUTIONS', 22, 36);

  const greens = ['#e6decb', '#b8ddc2', '#7cc493', '#499e6a', '#2c6e49'];
  const cols = 18;
  const rows = 6;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const hash = (c * 13 + r * 7 + ((c * r) % 5)) % 11;
      const level = hash < 3 ? 0 : hash < 5 ? 1 : hash < 8 ? 2 : hash < 10 ? 3 : 4;
      ctx.fillStyle = greens[level];
      ctx.beginPath();
      ctx.roundRect(22 + c * 19, 54 + r * 20, 14, 14, 3);
      ctx.fill();
    }
  }
  return finalizeTexture(canvas);
}

export function createArtFrameTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(384, 240);
  // Warm sunset paper
  const grad = ctx.createLinearGradient(0, 0, 0, 240);
  grad.addColorStop(0, '#fff3db');
  grad.addColorStop(1, '#f7d8b0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 384, 240);

  // Terracotta sun
  ctx.fillStyle = '#cb6847';
  ctx.beginPath();
  ctx.arc(258, 92, 44, 0, Math.PI * 2);
  ctx.fill();

  // Layered sage hills
  ctx.fillStyle = '#6f977f';
  ctx.beginPath();
  ctx.ellipse(270, 224, 190, 92, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#476b56';
  ctx.beginPath();
  ctx.ellipse(122, 232, 185, 86, 0, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas);
}

export function createBusinessCardTexture(siteTitle: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 152);
  ctx.fillStyle = '#fff9ec';
  ctx.fillRect(0, 0, 256, 152);

  ctx.fillStyle = '#5a7056';
  ctx.fillRect(0, 0, 14, 152);

  ctx.fillStyle = '#4d3529';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText((siteTitle || 'STUDIO').slice(0, 12), 32, 54);

  ctx.fillStyle = '#8d6e5c';
  ctx.font = '600 13px monospace';
  ctx.fillText('ABOUT & CONTACT', 32, 82);

  ctx.fillStyle = '#d8b794';
  ctx.fillRect(32, 102, 140, 6);
  ctx.fillRect(32, 118, 96, 6);
  return finalizeTexture(canvas);
}
