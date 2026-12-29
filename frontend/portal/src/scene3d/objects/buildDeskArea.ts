import * as THREE from 'three';
import {
  createBookSpineTexture,
  createCodeMonitorTexture,
  createPortfolioMonitorTexture,
  createTimberMaps,
} from '../textures';
import type { StudioLiveData } from '../types';
import { PALETTE, type StudioBuilder } from './builder';

export interface DeskHandles {
  portfolioTex: THREE.CanvasTexture;
  codeTex: THREE.CanvasTexture;
  portfolioMat: THREE.MeshStandardMaterial;
  codeMat: THREE.MeshStandardMaterial;
  lampLight: THREE.PointLight;
  lampDomeMat: THREE.MeshStandardMaterial;
  lampHalo: THREE.Sprite;
  pcGlowLight: THREE.PointLight;
  pcInnerMat: THREE.MeshStandardMaterial;
  pcHalo: THREE.Sprite;
  monitorGlowLight: THREE.PointLight;
  speakerWaves: THREE.Mesh[];
  steamPuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }>;
}

export function buildDeskArea(
  b: StudioBuilder,
  initialData: StudioLiveData,
  isLowQuality: boolean,
): DeskHandles {
  const oakTop = createTimberMaps('#d79a65', '#8f582e');
  b.trackTexture(oakTop.map);
  b.trackTexture(oakTop.bumpMap);
  b.trackTexture(oakTop.roughnessMap);

  // =========================================================================
  // 1. Wide Satin Honey-Oak Desk, Glass-Window PC Tower & Olive Drawer Cabinet
  // =========================================================================
  // Main tabletop (top surface = 1.54)
  b.add(-0.56, 1.48, -2.0, 5.44, 0.12, 1.68, 0xffffff, {
    map: oakTop.map,
    bumpMap: oakTop.bumpMap,
    bumpScale: 0.015,
    roughnessMap: oakTop.roughnessMap,
    roughness: 0.44,
    metalness: 0.05,
  });

  // Left metal/walnut frame legs + floor contact shadows
  for (const z of [-2.66, -1.34]) {
    b.add(-3.12, 0.76, z, 0.1, 1.34, 0.1, PALETTE.walnutDark, { roughness: 0.62 });
    b.addContactShadow(-3.12, 0.096, z, 0.36, 0.36, 0.45);
  }
  b.add(-3.12, 1.32, -2.0, 0.08, 0.08, 1.34, PALETTE.walnutDark);

  // Under-desk right: Matte Olive-Green 2-Drawer Cabinet + contact shadow
  b.addContactShadow(1.34, 0.096, -2.0, 1.68, 1.76, 0.56);
  b.add(1.34, 0.76, -2.0, 1.32, 1.34, 1.44, PALETTE.olive, { roughness: 0.74 });
  for (let i = 0; i < 2; i++) {
    const dy = 0.44 + i * 0.62;
    b.add(1.34, dy, -1.26, 1.2, 0.55, 0.055, PALETTE.oliveSoft, { roughness: 0.7 });
    // Sleek recessed horizontal pull groove
    b.add(1.34, dy + 0.13, -1.225, 0.46, 0.04, 0.035, PALETTE.oliveDark);
  }

  // Under-desk left: Tempered-Glass PC Tower with Warm Amber Interior (`zone = 'laptop'`)
  const laptopGroup = b.getZoneGroup('laptop');
  b.addContactShadow(-2.62, 0.096, -2.1, 0.96, 1.28, 0.6);

  // Outer matte charcoal chassis
  b.add(-2.62, 0.64, -2.12, 0.58, 1.1, 0.96, PALETTE.charcoal, {
    parent: laptopGroup,
    zone: 'laptop',
    roughness: 0.45,
    metalness: 0.28,
  });
  // Warm amber interior backlight chamber
  const pcInner = b.add(-2.62, 0.6, -1.66, 0.44, 0.88, 0.05, 0xffc670, {
    parent: laptopGroup,
    zone: 'laptop',
    emissive: 0xff9829,
    emissiveIntensity: 1.05,
    uniqueMaterial: true,
    castShadow: false,
  });
  const pcInnerMat = pcInner.material as THREE.MeshStandardMaterial;

  // Interior GPU bar + circular cooler fan silhouette inside PC
  b.add(-2.62, 0.64, -1.62, 0.38, 0.07, 0.04, 0x2a241e, {
    parent: laptopGroup,
    zone: 'laptop',
    castShadow: false,
  });
  const fanGeo = b.trackGeometry(new THREE.TorusGeometry(0.12, 0.02, 8, 20));
  const fanMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffd280,
      emissive: 0xffa638,
      emissiveIntensity: 0.85,
    }),
  );
  const fan = new THREE.Mesh(fanGeo, fanMat);
  fan.position.set(-2.62, 0.42, -1.615);
  fan.userData.zone = 'laptop';
  laptopGroup.add(fan);
  b.interactiveMeshes.push(fan);

  // Reflective tinted tempered-glass front pane
  const glassGeo = b.trackGeometry(new THREE.PlaneGeometry(0.46, 0.92));
  const glassMat = b.trackMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x3a2e22,
      roughness: 0.08,
      metalness: 0.1,
      transmission: 0.55,
      transparent: true,
      opacity: 0.48,
      reflectivity: 0.85,
    }),
  );
  const glassPane = new THREE.Mesh(glassGeo, glassMat);
  glassPane.position.set(-2.62, 0.6, -1.595);
  glassPane.userData.zone = 'laptop';
  laptopGroup.add(glassPane);
  b.interactiveMeshes.push(glassPane);

  const pcGlowLight = new THREE.PointLight(0xff9b33, 1.85, 2.8, 1.9);
  pcGlowLight.position.set(-2.55, 0.56, -1.36);
  b.scene.add(pcGlowLight);
  const pcHalo = b.addGlowHalo(-2.62, 0.52, -1.54, 1.15, 0.34);

  // =========================================================================
  // 2. Dual Side-by-Side Wide Monitors (`zone = 'monitor'`)
  // =========================================================================
  const monitorGroup = b.getZoneGroup('monitor');
  const portfolioTex = b.trackTexture(createPortfolioMonitorTexture(initialData));
  const codeTex = b.trackTexture(createCodeMonitorTexture(initialData));

  // Left Monitor: Light-Mode Portfolio Gallery
  const leftMonPivot = new THREE.Group();
  leftMonPivot.position.set(-1.38, 1.54, -2.34);
  leftMonPivot.rotation.y = 0.11;
  monitorGroup.add(leftMonPivot);

  b.addContactShadow(0, 0.006, 0, 0.88, 0.62, 0.45, leftMonPivot);
  b.add(0, 0.022, 0, 0.54, 0.044, 0.34, PALETTE.charcoal, {
    parent: leftMonPivot,
    zone: 'monitor',
    roughness: 0.36,
    metalness: 0.4,
  });
  b.add(0, 0.34, -0.06, 0.11, 0.62, 0.09, PALETTE.charcoal, {
    parent: leftMonPivot,
    zone: 'monitor',
    roughness: 0.36,
    metalness: 0.4,
  });
  b.add(0, 0.98, 0, 1.96, 1.18, 0.075, PALETTE.charcoal, {
    parent: leftMonPivot,
    zone: 'monitor',
    roughness: 0.34,
    metalness: 0.25,
  });
  const leftScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(1.86, 1.08));
  const portfolioMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: portfolioTex,
      emissiveMap: portfolioTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.36,
      roughness: 0.15,
      metalness: 0.06,
    }),
  );
  const leftScreen = new THREE.Mesh(leftScreenGeo, portfolioMat);
  leftScreen.position.set(0, 0.98, 0.042);
  leftScreen.userData.zone = 'monitor';
  leftMonPivot.add(leftScreen);
  b.interactiveMeshes.push(leftScreen);

  // Right Monitor: Dark IDE + 3D Cube Viewport
  const rightMonPivot = new THREE.Group();
  rightMonPivot.position.set(0.48, 1.54, -2.36);
  rightMonPivot.rotation.y = -0.13;
  monitorGroup.add(rightMonPivot);

  b.addContactShadow(0, 0.006, 0, 0.88, 0.62, 0.45, rightMonPivot);
  b.add(0, 0.022, 0, 0.54, 0.044, 0.34, PALETTE.charcoal, {
    parent: rightMonPivot,
    zone: 'monitor',
    roughness: 0.36,
    metalness: 0.4,
  });
  b.add(0, 0.34, -0.06, 0.11, 0.62, 0.09, PALETTE.charcoal, {
    parent: rightMonPivot,
    zone: 'monitor',
    roughness: 0.36,
    metalness: 0.4,
  });
  b.add(0, 0.98, 0, 1.96, 1.18, 0.075, PALETTE.charcoal, {
    parent: rightMonPivot,
    zone: 'monitor',
    roughness: 0.34,
    metalness: 0.25,
  });
  const rightScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(1.86, 1.08));
  const codeMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: codeTex,
      emissiveMap: codeTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.42,
      roughness: 0.15,
      metalness: 0.06,
    }),
  );
  const rightScreen = new THREE.Mesh(rightScreenGeo, codeMat);
  rightScreen.position.set(0, 0.98, 0.042);
  rightScreen.userData.zone = 'monitor';
  rightMonPivot.add(rightScreen);
  b.interactiveMeshes.push(rightScreen);

  const monitorGlowLight = new THREE.PointLight(0xd9e8ff, 0.28, 3.2);
  monitorGlowLight.position.set(-0.46, 2.48, -1.82);
  b.scene.add(monitorGlowLight);

  // =========================================================================
  // 3. Olive Felt Desk Mat, Mechanical Keyboard & Mouse (`zone = 'keyboard'`)
  // =========================================================================
  b.add(-0.42, 1.551, -1.6, 2.42, 0.02, 0.78, PALETTE.olive, {
    roughness: 0.94,
    castShadow: false,
  });

  const kbGroup = b.getZoneGroup('keyboard');
  b.addContactShadow(-0.62, 1.564, -1.6, 1.66, 0.68, 0.38, kbGroup);
  b.add(-0.62, 1.598, -1.6, 1.5, 0.072, 0.52, PALETTE.cream, {
    parent: kbGroup,
    zone: 'keyboard',
    roughness: 0.58,
  });
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      if (row === 3 && col >= 3 && col <= 6) continue;
      const isOlive =
        (row === 0 && col === 0) ||
        (row >= 2 && col >= 8) ||
        (row === 3 && col === 9);
      const keyColor = isOlive ? PALETTE.oliveSoft : PALETTE.cream;
      b.add(-1.25 + col * 0.138, 1.652, -1.76 + row * 0.11, 0.118, 0.048, 0.095, keyColor, {
        parent: kbGroup,
        zone: 'keyboard',
        roughness: 0.62,
      });
    }
  }
  b.add(-0.64, 1.652, -1.43, 0.52, 0.048, 0.095, PALETTE.linen, {
    parent: kbGroup,
    zone: 'keyboard',
  });

  b.addContactShadow(0.36, 1.564, -1.58, 0.34, 0.46, 0.35, kbGroup);
  b.add(0.36, 1.612, -1.58, 0.22, 0.125, 0.34, PALETTE.cream, {
    type: 'ball',
    parent: kbGroup,
    zone: 'keyboard',
    roughness: 0.4,
  });

  // =========================================================================
  // 4. Sculpted Cream Over-Ear Headphones on Bent-Wood Stand (`zone = 'speaker'`)
  // =========================================================================
  const speakerGroup = b.getZoneGroup('speaker');
  const hpPivot = new THREE.Group();
  hpPivot.position.set(-2.76, 1.54, -1.84);
  hpPivot.rotation.y = 0.34;
  speakerGroup.add(hpPivot);

  b.addContactShadow(0, 0.006, 0, 0.52, 0.52, 0.42, hpPivot);
  b.add(0, 0.028, 0, 0.34, 0.056, 0.34, PALETTE.walnut, {
    type: 'cyl',
    parent: hpPivot,
    zone: 'speaker',
    roughness: 0.52,
  });
  // Sleek curved bent-wood stand neck via TubeGeometry
  const standCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.04, -0.04),
    new THREE.Vector3(0, 0.42, -0.08),
    new THREE.Vector3(0, 0.78, 0.0),
  ]);
  const standMesh = new THREE.Mesh(
    b.trackGeometry(new THREE.TubeGeometry(standCurve, 14, 0.032, 8, false)),
    b.trackMaterial(new THREE.MeshStandardMaterial({ color: PALETTE.walnut, roughness: 0.5 })),
  );
  standMesh.castShadow = true;
  standMesh.userData.zone = 'speaker';
  hpPivot.add(standMesh);
  b.interactiveMeshes.push(standMesh);

  // Padded headband arch
  const archGeo = b.trackGeometry(new THREE.TorusGeometry(0.24, 0.045, 14, 28, Math.PI));
  const archMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: PALETTE.linen, roughness: 0.48 }),
  );
  const arch = new THREE.Mesh(archGeo, archMat);
  arch.position.set(0, 0.58, 0.02);
  arch.castShadow = true;
  arch.userData.zone = 'speaker';
  hpPivot.add(arch);
  b.interactiveMeshes.push(arch);

  // Metallic yokes + plush oval earcups
  for (const dx of [-0.23, 0.23]) {
    b.add(dx, 0.54, 0.02, 0.04, 0.14, 0.04, PALETTE.brass, {
      type: 'cyl',
      parent: hpPivot,
      zone: 'speaker',
      roughness: 0.3,
      metalness: 0.7,
    });
    const cup = b.add(dx, 0.44, 0.02, 0.14, 0.25, 0.23, PALETTE.linen, {
      type: 'ball',
      parent: hpPivot,
      zone: 'speaker',
      roughness: 0.45,
    });
    cup.rotation.z = dx > 0 ? -0.14 : 0.14;
    b.add(dx * 0.76, 0.44, 0.02, 0.065, 0.21, 0.19, PALETTE.walnutDark, {
      type: 'ball',
      parent: hpPivot,
      zone: 'speaker',
      roughness: 0.88,
    });
  }

  const speakerWaves: THREE.Mesh[] = [];
  const ringGeo = b.trackGeometry(new THREE.TorusGeometry(0.18, 0.014, 8, 24));
  for (let i = 0; i < 2; i++) {
    const ringMat = b.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffd584,
        emissive: 0xffb84d,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.92 + i * 0.16, 0);
    hpPivot.add(ring);
    speakerWaves.push(ring);
  }

  // Wooden pencil cup + pencils
  b.addContactShadow(-2.2, 1.546, -1.78, 0.32, 0.32, 0.38);
  b.add(-2.2, 1.67, -1.78, 0.19, 0.26, 0.19, PALETTE.walnut, { type: 'cyl', roughness: 0.58 });
  for (let i = 0; i < 5; i++) {
    const pencil = b.add(
      -2.2 + (i - 2) * 0.026,
      1.84,
      -1.78 + ((i % 2) - 0.5) * 0.03,
      0.019,
      0.25,
      0.019,
      [PALETTE.oliveSoft, PALETTE.brass, PALETTE.oakWarm, PALETTE.charcoal, 0xd8a378][i],
      { type: 'cyl' },
    );
    pencil.rotation.z = (i - 2) * 0.09;
  }

  // =========================================================================
  // 5. Cream Ceramic Mug + Lathe-Turned Mushroom Brass Lamp (Hero Prop!)
  // =========================================================================
  b.addContactShadow(0.84, 1.546, -1.55, 0.38, 0.38, 0.4);
  b.add(0.84, 1.69, -1.55, 0.24, 0.3, 0.24, PALETTE.cream, {
    type: 'cyl',
    roughness: 0.3,
  });
  b.add(0.84, 1.84, -1.55, 0.19, 0.015, 0.19, 0x452a1b, {
    type: 'cyl',
    castShadow: false,
  });
  const handleGeo = b.trackGeometry(new THREE.TorusGeometry(0.078, 0.019, 8, 16, Math.PI));
  const handleMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.3 }),
  );
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.95, 1.69, -1.55);
  b.scene.add(handle);

  const steamPuffs: DeskHandles['steamPuffs'] = [];
  const puffCount = isLowQuality ? 3 : 5;
  for (let i = 0; i < puffCount; i++) {
    const puff = b.add(0.84, 1.92 + i * 0.12, -1.55, 0.095, 0.095, 0.095, 0xfff8ee, {
      type: 'ball',
      transparent: true,
      opacity: 0.28,
      castShadow: false,
      receiveShadow: false,
      uniqueMaterial: true,
    });
    steamPuffs.push({
      mesh: puff,
      baseX: 0.84,
      baseY: 1.9,
      baseZ: -1.55,
      phase: i * 1.25,
    });
  }

  // Sculpted LatheGeometry Cream Glass Mushroom Dome + Polished Antique Brass Stem
  b.addContactShadow(1.38, 1.546, -2.02, 0.56, 0.56, 0.44);
  b.add(1.38, 1.565, -2.02, 0.3, 0.05, 0.3, PALETTE.brass, {
    type: 'cyl',
    roughness: 0.22,
    metalness: 0.85,
  });
  b.add(1.38, 1.84, -2.02, 0.15, 0.54, 0.15, PALETTE.brass, {
    type: 'cyl',
    roughness: 0.2,
    metalness: 0.86,
  });
  // Smooth bell-curved mushroom dome profile via LatheGeometry
  const domePts = [
    new THREE.Vector2(0.001, 0.42),
    new THREE.Vector2(0.14, 0.41),
    new THREE.Vector2(0.27, 0.34),
    new THREE.Vector2(0.37, 0.22),
    new THREE.Vector2(0.42, 0.08),
    new THREE.Vector2(0.4, 0.0),
    new THREE.Vector2(0.34, 0.0),
  ];
  const domeGeo = b.trackGeometry(new THREE.LatheGeometry(domePts, 32));
  const lampDomeMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xfff6dd,
      emissive: new THREE.Color(0xffc864),
      emissiveIntensity: 0.78,
      roughness: 0.26,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const dome = new THREE.Mesh(domeGeo, lampDomeMat);
  dome.position.set(1.38, 2.04, -2.02);
  dome.castShadow = true;
  b.scene.add(dome);

  const lampLight = new THREE.PointLight(0xffba55, 3.2, 5.5, 1.5);
  lampLight.position.set(1.38, 2.02, -1.92);
  b.scene.add(lampLight);
  const lampHalo = b.addGlowHalo(1.38, 2.18, -1.96, 1.45, 0.42);

  // =========================================================================
  // 6. Neat Stack of Textured Olive & Cream Hardcover Books (`zone = 'card'`)
  // =========================================================================
  const cardGroup = b.getZoneGroup('card');
  b.addContactShadow(1.78, 1.546, -1.52, 0.72, 0.56, 0.42, cardGroup);
  const bookTexA = b.trackTexture(createBookSpineTexture('#67734d', '#e4d5b7'));
  const bookTexB = b.trackTexture(createBookSpineTexture('#7f8c60', '#f0e4ce'));
  const bookTexC = b.trackTexture(createBookSpineTexture('#e7dcc8', '#7a8460'));
  const stackBooks: Array<[number, number, THREE.Texture, number]> = [
    [1.6, 0.105, bookTexA, 0.05],
    [1.705, 0.1, bookTexB, -0.05],
    [1.805, 0.095, bookTexC, 0.09],
  ];
  for (const [by, bh, tex, rot] of stackBooks) {
    const bk = b.add(1.78, by, -1.52, 0.56, bh, 0.42, 0xffffff, {
      map: tex,
      parent: cardGroup,
      zone: 'card',
      roughness: 0.74,
    });
    bk.rotation.y = rot;
  }

  return {
    portfolioTex,
    codeTex,
    portfolioMat,
    codeMat,
    lampLight,
    lampDomeMat,
    lampHalo,
    pcGlowLight,
    pcInnerMat,
    pcHalo,
    monitorGlowLight,
    speakerWaves,
    steamPuffs,
  };
}
