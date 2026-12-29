import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  createBookSpineTexture,
  createCodeCubeTexture,
  createFabricWeaveMaps,
  createKnitPoufMaps,
  createMountainArtTexture,
  createPlushRugMaps,
  createTimberMaps,
} from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface FurnitureHandles {
  codeCubeLight: THREE.PointLight;
  codeCubeMat: THREE.MeshStandardMaterial;
  codeCubeHalo: THREE.Sprite;
}

/** Creates a plump pinched-corner pillow BufferGeometry (much more natural than a rigid box!) */
function createPlumpPillowGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 28, 22);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i) * 2; // -1..1
    const ny = pos.getY(i) * 2;
    const nz = pos.getZ(i) * 2;
    // Square out the corners slightly while keeping soft puffed pillow belly & tapered seams
    const sx = Math.sign(nx) * Math.pow(Math.abs(nx), 0.72) * (w / 2);
    const sy = Math.sign(ny) * Math.pow(Math.abs(ny), 0.72) * (h / 2);
    const edgePinch = Math.max(0.18, 1 - 0.55 * (nx * nx * ny * ny));
    const sz = nz * (d / 2) * edgePinch;
    pos.setXYZ(i, sx, sy, sz);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildFurniture(b: StudioBuilder): FurnitureHandles {
  const oakShelf = createTimberMaps('#b97e50', '#774725');
  b.trackTexture(oakShelf.map);
  b.trackTexture(oakShelf.bumpMap);
  b.trackTexture(oakShelf.roughnessMap);

  const rugMaps = createPlushRugMaps();
  b.trackTexture(rugMaps.map);
  b.trackTexture(rugMaps.bumpMap);

  const knitMaps = createKnitPoufMaps();
  b.trackTexture(knitMaps.map);
  b.trackTexture(knitMaps.bumpMap);

  const meshFabric = createFabricWeaveMaps('#aba08d', '#6b6050');
  b.trackTexture(meshFabric.map);
  b.trackTexture(meshFabric.bumpMap);

  const oliveFabric = createFabricWeaveMaps('#768356', '#4a5435');
  b.trackTexture(oliveFabric.map);
  b.trackTexture(oliveFabric.bumpMap);

  const artTex = b.trackTexture(createMountainArtTexture());
  const cubeTex = b.trackTexture(createCodeCubeTexture());

  const bookTextures = [
    b.trackTexture(createBookSpineTexture('#ece2d0', '#8d806c')),
    b.trackTexture(createBookSpineTexture('#7d895d', '#ece2d0')),
    b.trackTexture(createBookSpineTexture('#d5cab3', '#6b7552')),
    b.trackTexture(createBookSpineTexture('#636e49', '#e2d6bc')),
    b.trackTexture(createBookSpineTexture('#c7b79a', '#5b6345')),
    b.trackTexture(createBookSpineTexture('#f4ecde', '#968770')),
  ];

  // =========================================================================
  // 1. Fluffy Cream Rectangular Shag Rug with Olive Geometric Border + Bump
  // =========================================================================
  b.addContactShadow(0.14, 0.094, 1.48, 3.85, 2.75, 0.42);
  b.add(0.14, 0.12, 1.48, 3.5, 0.068, 2.38, 0xffffff, {
    map: rugMaps.map,
    bumpMap: rugMaps.bumpMap,
    bumpScale: 0.045,
    roughness: 0.96,
    castShadow: false,
    receiveShadow: true,
  });

  // =========================================================================
  // 2. Designer Curved Hollow-Frame Ergonomic Mesh Office Chair
  // =========================================================================
  const chair = new THREE.Group();
  chair.position.set(-1.26, 0.09, -0.66);
  chair.rotation.y = 0.62;
  b.scene.add(chair);

  b.addContactShadow(0, 0.008, 0, 1.38, 1.38, 0.54, chair);

  // Hydraulic center column & sleek 5-star tapered cream caster base
  b.add(0, 0.3, 0, 0.1, 0.48, 0.1, PALETTE.charcoal, { type: 'cyl', parent: chair, roughness: 0.4 });
  b.add(0, 0.15, 0, 0.16, 0.12, 0.16, PALETTE.linen, { type: 'cyl', parent: chair, roughness: 0.42 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.17, 0),
      new THREE.Vector3(Math.sin(a) * 0.28, 0.12, Math.cos(a) * 0.28),
      new THREE.Vector3(Math.sin(a) * 0.54, 0.09, Math.cos(a) * 0.54),
    ]);
    const legMesh = new THREE.Mesh(
      b.trackGeometry(new THREE.TubeGeometry(legCurve, 8, 0.032, 7, false)),
      b.trackMaterial(new THREE.MeshStandardMaterial({ color: PALETTE.linen, roughness: 0.42 })),
    );
    legMesh.castShadow = true;
    chair.add(legMesh);

    // Caster wheel
    b.add(Math.sin(a) * 0.54, 0.045, Math.cos(a) * 0.54, 0.09, 0.09, 0.09, PALETTE.charcoal, {
      type: 'ball',
      parent: chair,
      roughness: 0.48,
    });
  }

  // Sculpted cream seat shell + plush olive fabric seat cushion
  b.add(0, 0.58, -0.02, 0.94, 0.08, 0.88, PALETTE.linen, { parent: chair, roughness: 0.44 });
  b.add(0, 0.65, -0.02, 0.88, 0.1, 0.82, 0xffffff, {
    map: oliveFabric.map,
    bumpMap: oliveFabric.bumpMap,
    bumpScale: 0.018,
    parent: chair,
    roughness: 0.88,
  });

  // Curved hollow ergonomic backrest outer perimeter built cleanly with closed CatmullRomCurve3 TubeGeometry!
  const frameCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.34, 0.64, 0.36),
      new THREE.Vector3(-0.42, 1.1, 0.4),
      new THREE.Vector3(-0.37, 1.56, 0.46),
      new THREE.Vector3(0.0, 1.65, 0.48),
      new THREE.Vector3(0.37, 1.56, 0.46),
      new THREE.Vector3(0.42, 1.1, 0.4),
      new THREE.Vector3(0.34, 0.64, 0.36),
      new THREE.Vector3(0.0, 0.6, 0.34),
    ],
    true,
  );
  const frameMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: PALETTE.linen, roughness: 0.42 }),
  );
  const frameTube = new THREE.Mesh(
    b.trackGeometry(new THREE.TubeGeometry(frameCurve, 42, 0.044, 10, true)),
    frameMat,
  );
  frameTube.castShadow = true;
  chair.add(frameTube);

  // Curved woven mesh panel stretched inside the hollow ergonomic frame!
  const meshGeo = b.trackGeometry(new THREE.PlaneGeometry(0.74, 0.94, 8, 12));
  const mPos = meshGeo.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const mx = mPos.getX(i);
    const my = mPos.getY(i);
    // Gentle lumbar S-curve + side wrap matching the outer tubular frame
    const mz = -mx * mx * 0.22 + Math.sin((my + 0.47) * 2.8) * 0.045;
    mPos.setZ(i, mz);
  }
  meshGeo.computeVertexNormals();
  const backMesh = new THREE.Mesh(
    meshGeo,
    b.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: meshFabric.map,
        bumpMap: meshFabric.bumpMap,
        bumpScale: 0.025,
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
    ),
  );
  backMesh.position.set(0, 1.14, 0.42);
  backMesh.rotation.x = -0.11;
  backMesh.castShadow = true;
  chair.add(backMesh);

  // Curved spine bridge connecting seat pan to lower lumbar frame
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.56, 0.04),
    new THREE.Vector3(0, 0.56, 0.34),
    new THREE.Vector3(0, 0.88, 0.42),
  ]);
  const spineMesh = new THREE.Mesh(
    b.trackGeometry(new THREE.TubeGeometry(spineCurve, 14, 0.045, 8, false)),
    frameMat,
  );
  spineMesh.castShadow = true;
  chair.add(spineMesh);

  // Sleek sweeping curved armrests on both sides
  for (const s of [-1, 1]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.45, 0.6, 0.14),
      new THREE.Vector3(s * 0.5, 0.84, 0.12),
      new THREE.Vector3(s * 0.49, 0.87, -0.26),
    ]);
    const armMesh = new THREE.Mesh(
      b.trackGeometry(new THREE.TubeGeometry(armCurve, 14, 0.036, 8, false)),
      frameMat,
    );
    armMesh.castShadow = true;
    chair.add(armMesh);
  }

  // =========================================================================
  // 3. Floating Back Wall Shelf: Cascading Pothos + Wooden Bot + Olive Boxes
  // =========================================================================
  b.add(-0.62, 3.68, -2.79, 2.98, 0.1, 0.56, 0xffffff, {
    map: oakShelf.map,
    bumpMap: oakShelf.bumpMap,
    bumpScale: 0.014,
    roughness: 0.56,
  });

  // Lush heart-leaf pothos spilling organically over back-left corner
  b.add(-1.82, 3.86, -2.78, 0.34, 0.3, 0.34, PALETTE.walnut, { type: 'cyl' });
  b.addTrailingVine(-1.82, 4.02, -2.72, 1.18, 1.18);

  // Detailed wooden blocky pixel-robot figurine
  const bot = new THREE.Group();
  bot.position.set(-0.76, 3.73, -2.76);
  b.scene.add(bot);
  b.addContactShadow(0, 0.005, 0, 0.42, 0.34, 0.35, bot);
  b.add(0, 0.48, 0, 0.33, 0.28, 0.26, 0xdcb48c, { parent: bot, roughness: 0.65 });
  for (const dx of [-0.11, 0.11]) {
    b.add(dx, 0.64, 0, 0.07, 0.07, 0.07, 0xdcb48c, { parent: bot });
    b.add(dx * 0.6, 0.49, 0.135, 0.042, 0.042, 0.02, PALETTE.walnutDark, {
      parent: bot,
      castShadow: false,
    });
  }
  b.add(0, 0.22, 0, 0.24, 0.24, 0.2, 0xcfa379, { parent: bot });
  for (const dx of [-0.07, 0.07]) {
    b.add(dx, 0.06, 0, 0.075, 0.12, 0.1, 0xc2956b, { parent: bot });
  }
  for (const dx of [-0.16, 0.16]) {
    b.add(dx, 0.22, 0.02, 0.07, 0.18, 0.08, 0xdcb48c, { parent: bot });
  }

  // Two Matte Olive-Green Lidded Storage Boxes (`zone = 'laptop'` — anchored by `↓ 软件下载`)
  const laptopGroup = b.getZoneGroup('laptop');
  for (const [bx, bw, bh] of [
    [-0.14, 0.56, 0.38],
    [0.48, 0.58, 0.42],
  ]) {
    b.addContactShadow(bx, 3.735, -2.74, bw + 0.12, 0.52, 0.38, laptopGroup);
    b.add(bx, 3.73 + bh / 2, -2.74, bw, bh, 0.44, PALETTE.olive, {
      parent: laptopGroup,
      zone: 'laptop',
      roughness: 0.74,
    });
    b.add(bx, 3.73 + bh + 0.025, -2.74, bw + 0.04, 0.065, 0.48, PALETTE.oliveSoft, {
      parent: laptopGroup,
      zone: 'laptop',
      roughness: 0.7,
    });
    b.add(bx, 3.73 + bh * 0.62, -2.51, 0.14, 0.036, 0.02, PALETTE.oliveDark, {
      parent: laptopGroup,
      zone: 'laptop',
      castShadow: false,
    });
  }

  // =========================================================================
  // 4. White-Matted Framed Misty Mountain Watercolor (`zone = 'frame'`)
  // =========================================================================
  const frameGroup = b.getZoneGroup('frame');
  b.add(1.48, 3.46, -3.04, 0.98, 1.3, 0.07, PALETTE.oak, {
    parent: frameGroup,
    zone: 'frame',
    roughness: 0.62,
  });
  const artGeo = b.trackGeometry(new THREE.PlaneGeometry(0.88, 1.2));
  const artMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.7 }),
  );
  const artMesh = new THREE.Mesh(artGeo, artMat);
  artMesh.position.set(1.48, 3.46, -3.0);
  artMesh.userData.zone = 'frame';
  frameGroup.add(artMesh);
  b.interactiveMeshes.push(artMesh);

  // =========================================================================
  // 5. Built-In Recessed Right-Side Bookshelf Bay (`zone = 'bookshelf'`)
  // =========================================================================
  const shelfGroup = b.getZoneGroup('bookshelf');
  b.add(2.38, 2.54, -2.56, 0.15, 4.94, 1.46, 0xffffff, {
    map: oakShelf.map,
    bumpMap: oakShelf.bumpMap,
    bumpScale: 0.015,
    parent: shelfGroup,
    zone: 'bookshelf',
    roughness: 0.56,
  });
  b.add(3.2, 2.54, -3.14, 1.62, 4.94, 0.12, PALETTE.walnut, {
    parent: shelfGroup,
    zone: 'bookshelf',
    roughness: 0.72,
  });
  // Lower cabinet door
  b.add(3.2, 0.56, -2.02, 1.54, 0.94, 0.1, 0xffffff, {
    map: oakShelf.map,
    bumpMap: oakShelf.bumpMap,
    parent: shelfGroup,
    zone: 'bookshelf',
    roughness: 0.58,
  });

  const shelfYs = [1.06, 1.94, 2.84, 3.78];
  for (const sy of shelfYs) {
    b.add(3.2, sy, -2.56, 1.6, 0.1, 1.32, 0xffffff, {
      map: oakShelf.map,
      bumpMap: oakShelf.bumpMap,
      parent: shelfGroup,
      zone: 'bookshelf',
      roughness: 0.58,
    });
  }

  // Shelf 3 (y = 2.84): Row of banded spine books (anchored by `🧭 资源导航`)
  for (let k = 0; k < 8; k++) {
    const h = 0.52 + ((k * 3) % 4) * 0.068;
    const w = 0.13 + (k % 3) * 0.025;
    const bk = b.add(2.58 + k * 0.178, 2.89 + h / 2, -2.44, w, h, 0.58, 0xffffff, {
      map: bookTextures[k % bookTextures.length],
      parent: shelfGroup,
      zone: 'bookshelf',
      roughness: 0.76,
    });
    if (k === 7) {
      bk.rotation.z = 0.12;
      bk.position.x -= 0.03;
    }
  }

  // Shelf 2 (y = 1.94): Books + Warm Glowing Rounded `</>` Cube Night-Light (`zone = 'phone'`) + Mini Succulent
  for (let k = 0; k < 3; k++) {
    const h = 0.54 + (k % 2) * 0.07;
    b.add(2.58 + k * 0.175, 1.99 + h / 2, -2.44, 0.15, h, 0.58, 0xffffff, {
      map: bookTextures[(k + 1) % bookTextures.length],
      parent: shelfGroup,
      zone: 'bookshelf',
      roughness: 0.76,
    });
  }

  const phoneGroup = b.getZoneGroup('phone');
  const codeCubeMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: cubeTex,
      emissiveMap: cubeTex,
      emissive: new THREE.Color(0xffca72),
      emissiveIntensity: 1.2,
      roughness: 0.3,
    }),
  );
  const cubeGeo = b.trackGeometry(new RoundedBoxGeometry(0.44, 0.44, 0.44, 3, 0.06));
  const codeCube = new THREE.Mesh(cubeGeo, codeCubeMat);
  codeCube.position.set(3.26, 2.21, -2.32);
  codeCube.castShadow = true;
  codeCube.userData.zone = 'phone';
  phoneGroup.add(codeCube);
  b.interactiveMeshes.push(codeCube);

  const codeCubeLight = new THREE.PointLight(0xffb852, 1.65, 2.5, 1.9);
  codeCubeLight.position.set(3.26, 2.24, -2.02);
  b.scene.add(codeCubeLight);
  const codeCubeHalo = b.addGlowHalo(3.26, 2.22, -2.14, 1.15, 0.42);

  // Tiny potted succulent beside the `</>` cube
  b.add(3.72, 2.11, -2.38, 0.22, 0.22, 0.22, PALETTE.cream, {
    type: 'cyl',
    parent: shelfGroup,
    zone: 'bookshelf',
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const petal = b.add(
      3.72 + Math.cos(a) * 0.06,
      2.26,
      -2.38 + Math.sin(a) * 0.06,
      0.08,
      0.13,
      0.06,
      PALETTE.leafMid,
      { type: 'ball', parent: shelfGroup, zone: 'bookshelf' },
    );
    petal.rotation.set(0.4, a, 0);
  }

  // Shelf 1 (y = 1.06): Books + Cream storage box
  for (let k = 0; k < 4; k++) {
    const h = 0.5 + (k % 3) * 0.05;
    b.add(2.58 + k * 0.17, 1.11 + h / 2, -2.44, 0.145, h, 0.56, 0xffffff, {
      map: bookTextures[(k + 2) % bookTextures.length],
      parent: shelfGroup,
      zone: 'bookshelf',
      roughness: 0.76,
    });
  }
  b.add(3.52, 1.32, -2.36, 0.62, 0.38, 0.52, PALETTE.linen, {
    parent: shelfGroup,
    zone: 'bookshelf',
    roughness: 0.8,
  });

  // Top Bay (y = 3.78): Lush heart-leaf ivy draping over bookshelf!
  b.add(3.06, 3.96, -2.54, 0.42, 0.34, 0.42, PALETTE.walnut, {
    type: 'cyl',
    parent: shelfGroup,
    zone: 'bookshelf',
  });
  b.addTrailingVine(3.08, 4.14, -2.38, 1.18, 1.08, shelfGroup, 'bookshelf');

  // =========================================================================
  // 6. Sculptural Chunky-Knit Cream Pouf + Plump Pinched Olive Throw Pillow
  // =========================================================================
  b.addContactShadow(2.54, 0.095, 1.06, 2.05, 2.05, 0.58);

  // Subtle top button-dimpled round pouf geometry
  const poufGeo = b.trackGeometry(new THREE.SphereGeometry(0.8, 36, 24));
  const pPos = poufGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const px = pPos.getX(i);
    const py = pPos.getY(i);
    const pz = pPos.getZ(i);
    const r = Math.hypot(px, pz);
    // Slight flattened seat bottom + gentle top center knit dimple
    const flatY = py < -0.45 ? -0.45 + (py + 0.45) * 0.25 : py;
    const dimple = py > 0.35 ? Math.exp(-r * r * 6) * 0.09 : 0;
    pPos.setXYZ(i, px * 1.06, (flatY - dimple) * 0.62, pz * 1.06);
  }
  poufGeo.computeVertexNormals();
  const poufMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: knitMaps.map,
      bumpMap: knitMaps.bumpMap,
      bumpScale: 0.058,
      roughness: 0.94,
    }),
  );
  const pouf = new THREE.Mesh(poufGeo, poufMat);
  pouf.position.set(2.54, 0.44, 1.06);
  pouf.castShadow = true;
  pouf.receiveShadow = true;
  b.scene.add(pouf);

  // Plump pinched-corner olive fabric throw pillow nestled naturally on top-back of pouf!
  const pillowGeo = b.trackGeometry(createPlumpPillowGeometry(0.98, 0.86, 0.34));
  const pillowMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: oliveFabric.map,
      bumpMap: oliveFabric.bumpMap,
      bumpScale: 0.025,
      roughness: 0.94,
    }),
  );
  const pillow = new THREE.Mesh(pillowGeo, pillowMat);
  pillow.position.set(2.68, 0.9, 0.72);
  pillow.rotation.set(-0.4, -0.5, -0.14);
  pillow.castShadow = true;
  pillow.receiveShadow = true;
  b.scene.add(pillow);

  return {
    codeCubeLight,
    codeCubeMat,
    codeCubeHalo,
  };
}
