import * as THREE from 'three';

// A small painted landscape in the glass's own coordinates. The two seasons
// use the same seed, so the ridge and cottages stay put as weather changes.
export function createLandscape(snow: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 896;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;
  let seed = 621;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const sky = ctx.createLinearGradient(0, 0, 0, 370);
  sky.addColorStop(0, snow ? '#739abc' : '#56758b');
  sky.addColorStop(0.78, snow ? '#e7f2f8' : '#c7d6d5');
  sky.addColorStop(1, snow ? '#ffebd4' : '#eee1ca');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 896, 480);

  function pine(x: number, y: number, height: number, tone: string) {
    const width = height * (.17 + random() * .09);
    ctx.fillStyle = tone;
    ctx.fillRect(x - height * 0.012, y - height, height * 0.024, height);
    const layers = height < 50 ? 5 : 15;
    for (let i = 0; i < layers; i++) {
      const t = (i + 1) / layers;
      const v = y - height * (1 - 0.91 * t);
      const w = width * (0.11 + t) * (0.76 + random() * 0.34);
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x, v - height * (layers === 5 ? .29 : .14));
      for (let j = -5; j <= 5; j++) {
        ctx.lineTo(x + w * j / 5, v + height * (Math.abs(j) * 0.012 - random() * 0.058));
      }
      ctx.fill();
      if (snow && height >= 50) {
        // A separate sequence keeps the silhouettes aligned during a thaw.
        for (let j = -4; j <= 4; j++) {
          const a = j / 5;
          const drift = Math.sin(x * 4.2 + i * 7.1 + j * 1.56);
          if (drift < -.76) continue;
          const top = v + height * (.092 * Math.abs(a) - .087 + drift * .018);
          ctx.fillStyle = j <= 0 ? 'rgba(217,235,250,.78)' : 'rgba(183,207,229,.74)';
          ctx.beginPath();
          ctx.ellipse(x + a * w, top, w * .24, height * (.023 + .008 * drift),
            a * .77, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  const tones = snow ? ['#c5d9e9', '#a1bccf', '#7695af', '#526e88'] :
    ['#a1babc', '#809c9e', '#4e747b', '#30535a'];
  tones.forEach((tone, i) => {
    const ridge = (x: number) => 245 + i * 52 + 31 * Math.sin(0.012 * x + 3 * i)
      + 18 * Math.cos(0.021 * x + i) + 4 * Math.cos(x * 0.095);
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(0, 480);
    for (let x = 0; x <= 896; x += 2) ctx.lineTo(x, ridge(x) + random() * 3);
    ctx.lineTo(896, 480);
    ctx.fill();
    for (let x = -20; x < 920; x += 4 + i * 1.6) {
      pine(x, ridge(x) + 6, (4 + i * i * 8) * (0.34 + random()), tone);
    }
    const mist = ctx.createLinearGradient(0, 180 + i * 52, 0, 313 + i * 52);
    mist.addColorStop(0, 'rgba(225,238,248,0)');
    mist.addColorStop(1, 'rgba(225,238,248,.38)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 160, 896, 320);
  });

  ctx.fillStyle = snow ? '#d4e4f2' : '#476366';
  ctx.beginPath();
  ctx.moveTo(0, 480);
  ctx.bezierCurveTo(130, 350, 720, 430, 896, 393);
  ctx.lineTo(896, 480);
  ctx.fill();
  for (const [x, y, size] of [[165, 417, 0.8], [610, 420, 0.72], [690, 413, 1.22]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.fillStyle = '#644b43';
    ctx.fillRect(-25, -32, 50, 33);
    ctx.fillStyle = '#453836';
    ctx.fillRect(-25, -30, 18, 31);
    ctx.fillRect(10, -61, 7, 18);
    ctx.fillRect(-28, -30, 56, 4);
    ctx.fillStyle = snow ? '#f1f7fe' : '#384654';
    ctx.beginPath();
    ctx.moveTo(-33, -29);
    ctx.lineTo(-7, -54);
    ctx.lineTo(16, -53);
    ctx.lineTo(34, -29);
    ctx.fill();
    ctx.fillStyle = snow ? '#bdcede' : '#27343c';
    ctx.beginPath();
    ctx.moveTo(-33, -29);
    ctx.lineTo(-7, -54);
    ctx.lineTo(2, -29);
    ctx.fill();
    ctx.shadowColor = '#ffaf58';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffe2a0';
    for (const dx of [-17, 0, 12]) ctx.fillRect(dx, -21, 7, 12);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#9c693a';
    for (const dx of [-17, 0, 12]) ctx.fillRect(dx, -17, 7, 1.5);
    const pool = ctx.createRadialGradient(5, 3, 1, 5, 3, 34);
    pool.addColorStop(0, 'rgba(255,205,130,.58)');
    pool.addColorStop(1, 'rgba(255,189,112,0)');
    ctx.fillStyle = pool;
    ctx.scale(1, .36);
    ctx.fillRect(-30, 2, 70, 36);
    ctx.restore();
  }
  for (const x of [6, 48, 116, 328, 377, 420, 537, 776, 849, 895]) {
    pine(x, 486, 94 + random() * 118, snow ? '#516783' : '#253f46');
  }
  // A narrow layer of snow resting along the sill.
  if (snow) {
    ctx.fillStyle = '#f4fbff';
    ctx.beginPath();
    ctx.moveTo(0, 480);
    for (let x = 0; x <= 896; x++) {
      ctx.lineTo(x, 454 + 4 * Math.cos(x / 23) + 2 * Math.sin(x / 8) + random() * 2);
    }
    ctx.lineTo(896, 480);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
