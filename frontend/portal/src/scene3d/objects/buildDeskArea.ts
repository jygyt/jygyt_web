import * as THREE from 'three';
import {
  createBusinessCardTexture,
  createMainMonitorTexture,
  createPhoneScreenTexture,
  createSideMonitorTexture,
} from '../textures';
import type { StudioLiveData } from '../types';
import { PALETTE, type StudioBuilder } from './builder';

export interface DeskHandles {
  mainScreenTex: THREE.CanvasTexture;
  sideScreenTex: THREE.CanvasTexture;
  mainScreenMat: THREE.MeshStandardMaterial;
  sideScreenMat: THREE.MeshStandardMaterial;
  phoneScreenMat: THREE.MeshStandardMaterial;
  lampLight: THREE.PointLight;
  lampBulbMat: THREE.MeshStandardMaterial;
  lampShadeMat: THREE.MeshStandardMaterial;
  monitorGlowLight: THREE.PointLight;
  speakerLedMat: THREE.MeshStandardMaterial;
  speakerWaves: THREE.Mesh[];
  keyboardLedMat: THREE.MeshStandardMaterial;
}

export function buildDeskArea(b: StudioBuilder, initialData: StudioLiveData): DeskHandles {
  // Solid oak desk frame & left drawer unit (non-interactive structural base)
  b.add(-0.94, 1.5, -1.99, 5.14, 0.18, 1.84, PALETTE.oak, { roughness: 0.78 });
  for (const x of [-3.22, 1.32]) {
    for (const z of [-2.62, -1.36]) {
      b.add(x, 0.75, z, 0.18, 1.44, 0.18, PALETTE.dark);
    }
  }
  b.add(-2.72, 0.75, -1.98, 1.12, 1.38, 1.42, PALETTE.dark);
  for (let i = 0; i < 3; i++) {
    b.add(-2.72, 0.34 + i * 0.42, -1.24, 1.0, 0.36, 0.09, PALETTE.oak);
    b.add(-2.72, 0.34 + i * 0.42, -1.17, 0.34, 0.05, 0.055, PALETTE.brass, {
      roughness: 0.35,
      metalness: 0.55,
    });
  }

  // Felt desk mat
  b.add(-0.92, 1.605, -1.52, 2.28, 0.025, 0.86, 0x43544e, {
    roughness: 0.94,
    castShadow: false,
  });

  // Monitor riser shelf
  b.add(-1.38, 1.66, -2.44, 3.16, 0.11, 0.62, PALETTE.dark, { roughness: 0.82 });

  // Small desk succulent (left back corner)
  b.addPlant(-3.16, 1.59, -2.26, 0.56);

  // =========================================================================
  // 1. Dual Monitors (`zone = 'monitor'`)
  // =========================================================================
  const monitorGroup = b.getZoneGroup('monitor');
  const mainScreenTex = b.trackTexture(createMainMonitorTexture(initialData));
  const sideScreenTex = b.trackTexture(createSideMonitorTexture(initialData));

  // Main wide landscape display
  b.add(-0.78, 1.75, -2.48, 0.84, 0.07, 0.42, PALETTE.ink, {
    parent: monitorGroup,
    zone: 'monitor',
    roughness: 0.5,
    metalness: 0.25,
  });
  b.add(-0.78, 2.02, -2.52, 0.18, 0.62, 0.18, PALETTE.ink, {
    parent: monitorGroup,
    zone: 'monitor',
    roughness: 0.5,
    metalness: 0.25,
  });
  b.add(-0.78, 2.68, -2.48, 2.42, 1.46, 0.16, PALETTE.ink, {
    parent: monitorGroup,
    zone: 'monitor',
    roughness: 0.45,
    metalness: 0.2,
  });
  const mainScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(2.26, 1.28));
  const mainScreenMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: mainScreenTex,
      emissiveMap: mainScreenTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.08,
    }),
  );
  const mainScreen = new THREE.Mesh(mainScreenGeo, mainScreenMat);
  mainScreen.position.set(-0.78, 2.68, -2.392);
  mainScreen.userData.zone = 'monitor';
  monitorGroup.add(mainScreen);
  b.interactiveMeshes.push(mainScreen);

  // Portrait secondary vertical monitor (left angled)
  const sidePivot = new THREE.Group();
  sidePivot.position.set(-2.36, 1.72, -2.34);
  sidePivot.rotation.y = 0.24;
  monitorGroup.add(sidePivot);

  b.add(0, 0.03, 0, 0.48, 0.06, 0.34, PALETTE.ink, {
    parent: sidePivot,
    zone: 'monitor',
    roughness: 0.5,
    metalness: 0.25,
  });
  b.add(0, 0.34, -0.04, 0.13, 0.62, 0.13, PALETTE.ink, {
    parent: sidePivot,
    zone: 'monitor',
    roughness: 0.5,
    metalness: 0.25,
  });
  b.add(0, 0.94, 0, 0.92, 1.38, 0.14, PALETTE.ink, {
    parent: sidePivot,
    zone: 'monitor',
    roughness: 0.45,
    metalness: 0.2,
  });
  const sideScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(0.79, 1.22));
  const sideScreenMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: sideScreenTex,
      emissiveMap: sideScreenTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.32,
      roughness: 0.22,
      metalness: 0.08,
    }),
  );
  const sideScreen = new THREE.Mesh(sideScreenGeo, sideScreenMat);
  sideScreen.position.set(0, 0.94, 0.075);
  sideScreen.userData.zone = 'monitor';
  sidePivot.add(sideScreen);
  b.interactiveMeshes.push(sideScreen);

  const monitorGlowLight = new THREE.PointLight(0x9ecaff, 0.25, 3.2);
  monitorGlowLight.position.set(-1.1, 2.55, -1.9);
  b.scene.add(monitorGlowLight);

  // =========================================================================
  // 2. Mechanical Keyboard & Mouse (`zone = 'keyboard'`)
  // =========================================================================
  const kbGroup = b.getZoneGroup('keyboard');
  b.add(-1.14, 1.66, -1.54, 1.56, 0.085, 0.58, PALETTE.dark, {
    parent: kbGroup,
    zone: 'keyboard',
    roughness: 0.72,
  });
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      if (row === 3 && col >= 3 && col <= 6) continue; // spacebar area
      const keyColor =
        row === 0 && col === 0
          ? PALETTE.clay
          : row === 2 && col === 9
            ? PALETTE.sage
            : col === 0 || col === 9
              ? 0xe8d5b9
              : PALETTE.ivory;
      b.add(-1.79 + col * 0.144, 1.725, -1.73 + row * 0.125, 0.124, 0.055, 0.105, keyColor, {
        parent: kbGroup,
        zone: 'keyboard',
        roughness: 0.75,
      });
    }
  }
  // Sculpted spacebar
  b.add(-1.14, 1.725, -1.355, 0.56, 0.055, 0.105, PALETTE.ivory, {
    parent: kbGroup,
    zone: 'keyboard',
    roughness: 0.75,
  });
  // Keyboard accent LED strip
  const kbLed = b.add(-1.14, 1.665, -1.835, 1.3, 0.025, 0.025, 0x89d9ba, {
    parent: kbGroup,
    zone: 'keyboard',
    emissive: 0x5fd4a7,
    emissiveIntensity: 0.65,
    uniqueMaterial: true,
    castShadow: false,
  });
  const keyboardLedMat = kbLed.material as THREE.MeshStandardMaterial;

  // Ergonomic mouse next to keyboard
  b.add(-0.08, 1.68, -1.52, 0.25, 0.15, 0.37, PALETTE.ivory, {
    type: 'ball',
    parent: kbGroup,
    zone: 'keyboard',
    roughness: 0.55,
  });
  b.add(-0.08, 1.745, -1.61, 0.035, 0.04, 0.08, PALETTE.dark, {
    parent: kbGroup,
    zone: 'keyboard',
  });

  // =========================================================================
  // 3. Smartphone on Stand (`zone = 'phone'`)
  // =========================================================================
  const phoneGroup = b.getZoneGroup('phone');
  const phonePivot = new THREE.Group();
  phonePivot.position.set(0.42, 1.59, -1.62);
  phonePivot.rotation.y = -0.24;
  phoneGroup.add(phonePivot);

  b.add(0, 0.03, 0.02, 0.32, 0.05, 0.32, 0x9aa4ae, {
    parent: phonePivot,
    zone: 'phone',
    roughness: 0.38,
    metalness: 0.5,
  });
  const phoneBody = b.add(0, 0.34, -0.02, 0.34, 0.62, 0.055, PALETTE.ink, {
    parent: phonePivot,
    zone: 'phone',
    roughness: 0.35,
    metalness: 0.35,
  });
  phoneBody.rotation.x = -0.24;

  const phoneTex = b.trackTexture(createPhoneScreenTexture());
  const phoneScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(0.285, 0.54));
  const phoneScreenMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: phoneTex,
      emissiveMap: phoneTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.4,
      roughness: 0.2,
    }),
  );
  const phoneScreen = new THREE.Mesh(phoneScreenGeo, phoneScreenMat);
  phoneScreen.position.set(0, 0.34, 0.01);
  phoneScreen.rotation.x = -0.24;
  phoneScreen.userData.zone = 'phone';
  phonePivot.add(phoneScreen);
  b.interactiveMeshes.push(phoneScreen);

  // =========================================================================
  // 4. Desktop Business Card Holder (`zone = 'card'`)
  // =========================================================================
  const cardGroup = b.getZoneGroup('card');
  const cardPivot = new THREE.Group();
  cardPivot.position.set(-2.36, 1.59, -1.44);
  cardPivot.rotation.y = 0.28;
  cardGroup.add(cardPivot);

  b.add(0, 0.06, 0, 0.56, 0.11, 0.24, PALETTE.walnut, {
    parent: cardPivot,
    zone: 'card',
  });
  const cardTex = b.trackTexture(createBusinessCardTexture(initialData.siteTitle));
  const cardMesh = b.add(0, 0.22, -0.01, 0.48, 0.29, 0.025, 0xffffff, {
    parent: cardPivot,
    zone: 'card',
    map: cardTex,
    roughness: 0.7,
  });
  cardMesh.rotation.x = -0.22;
  // Extra stacked card behind
  const cardBack = b.add(0.02, 0.21, -0.05, 0.48, 0.29, 0.022, PALETTE.cream, {
    parent: cardPivot,
    zone: 'card',
  });
  cardBack.rotation.x = -0.22;

  // =========================================================================
  // 5. Retro Bluetooth Speaker (`zone = 'speaker'`)
  // =========================================================================
  const speakerGroup = b.getZoneGroup('speaker');
  const spkPivot = new THREE.Group();
  spkPivot.position.set(1.06, 1.59, -1.56);
  spkPivot.rotation.y = -0.3;
  speakerGroup.add(spkPivot);

  b.add(0, 0.22, 0, 0.62, 0.42, 0.34, PALETTE.walnut, {
    parent: spkPivot,
    zone: 'speaker',
    roughness: 0.76,
  });
  // Woven grille face
  b.add(0, 0.22, 0.165, 0.52, 0.31, 0.03, 0xd8c3a5, {
    parent: spkPivot,
    zone: 'speaker',
    roughness: 0.92,
  });
  // Speaker driver rings
  for (const dx of [-0.13, 0.13]) {
    const woofer = b.add(dx, 0.22, 0.185, 0.16, 0.025, 0.16, PALETTE.ink, {
      type: 'cyl',
      parent: spkPivot,
      zone: 'speaker',
      roughness: 0.65,
    });
    woofer.rotation.x = Math.PI / 2;
  }
  // Brass volume knob & power LED on top
  b.add(0.18, 0.45, 0, 0.12, 0.06, 0.12, PALETTE.brass, {
    type: 'cyl',
    parent: spkPivot,
    zone: 'speaker',
    roughness: 0.3,
    metalness: 0.65,
  });
  const spkLed = b.add(-0.18, 0.44, 0.08, 0.055, 0.04, 0.055, 0x89d9ba, {
    type: 'ball',
    parent: spkPivot,
    zone: 'speaker',
    emissive: 0x62d4a4,
    emissiveIntensity: 0.15,
    uniqueMaterial: true,
    castShadow: false,
  });
  const speakerLedMat = spkLed.material as THREE.MeshStandardMaterial;

  // Floating subtle sound rings above speaker (visible when audio plays)
  const speakerWaves: THREE.Mesh[] = [];
  const ringGeo = b.trackGeometry(new THREE.TorusGeometry(0.16, 0.016, 8, 24));
  for (let i = 0; i < 2; i++) {
    const ringMat = b.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffd584,
        emissive: 0xffb84d,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.56 + i * 0.18, 0);
    spkPivot.add(ring);
    speakerWaves.push(ring);
  }

  // =========================================================================
  // 6. Warm Terracotta Desk Lamp (decorative + dynamic lighting)
  // =========================================================================
  b.add(1.08, 1.635, -2.44, 0.52, 0.09, 0.52, PALETTE.dark, { type: 'cyl' });
  b.add(1.08, 2.18, -2.44, 0.07, 1.08, 0.07, PALETTE.dark);
  const shade = b.add(1.08, 2.86, -2.44, 0.86, 0.8, 0.86, PALETTE.clay, {
    type: 'cone',
    roughness: 0.72,
    emissive: 0xa8431b,
    emissiveIntensity: 0.12,
    uniqueMaterial: true,
  });
  const lampShadeMat = shade.material as THREE.MeshStandardMaterial;
  const bulb = b.add(1.08, 2.48, -2.44, 0.42, 0.2, 0.42, 0xffdf78, {
    type: 'ball',
    emissive: 0xffb838,
    emissiveIntensity: 0.9,
    uniqueMaterial: true,
    castShadow: false,
  });
  const lampBulbMat = bulb.material as THREE.MeshStandardMaterial;

  const lampLight = new THREE.PointLight(0xffa436, 3.2, 4.6, 1.6);
  lampLight.position.set(1.08, 2.34, -2.38);
  b.scene.add(lampLight);

  return {
    mainScreenTex,
    sideScreenTex,
    mainScreenMat,
    sideScreenMat,
    phoneScreenMat,
    lampLight,
    lampBulbMat,
    lampShadeMat,
    monitorGlowLight,
    speakerLedMat,
    speakerWaves,
    keyboardLedMat,
  };
}
