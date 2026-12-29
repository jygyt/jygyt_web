import * as THREE from 'three';
import {
  createArtFrameTexture,
  createGithubWallTexture,
  createLaptopScreenTexture,
  createRugTexture,
} from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface FurnitureHandles {
  laptopScreenTex: THREE.CanvasTexture;
  laptopScreenMat: THREE.MeshStandardMaterial;
  steamPuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }>;
}

export function buildFurniture(
  b: StudioBuilder,
  softwareCount: number,
  isLowQuality: boolean,
): FurnitureHandles {
  // =========================================================================
  // 1. Braided Woven Rug
  // =========================================================================
  const rugTex = b.trackTexture(createRugTexture());
  const rugGeo = b.trackGeometry(new THREE.CylinderGeometry(2.6, 2.6, 0.045, 48));
  const rugMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: rugTex,
      roughness: 0.95,
      transparent: true,
    }),
  );
  const rugMesh = new THREE.Mesh(rugGeo, rugMat);
  rugMesh.scale.set(1.04, 1, 0.76);
  rugMesh.position.set(0.28, 0.09, 1.05);
  rugMesh.receiveShadow = true;
  b.scene.add(rugMesh);

  // =========================================================================
  // 2. Sage Studio Chair
  // =========================================================================
  for (const x of [-1.48, -0.52]) {
    for (const z of [-0.79, 0.12]) {
      b.add(x, 0.5, z, 0.095, 0.88, 0.095, PALETTE.dark);
    }
  }
  b.add(-1.0, 0.96, -0.34, 1.38, 0.27, 1.28, PALETTE.sage, { roughness: 0.9 });
  b.add(-1.0, 1.49, 0.24, 1.4, 1.12, 0.22, PALETTE.sage, { roughness: 0.9 });
  b.add(-1.0, 1.56, 0.37, 1.06, 0.12, 0.06, PALETTE.sageDark, { roughness: 0.86 });
  // Subtle armrests
  for (const x of [-1.66, -0.34]) {
    b.add(x, 1.24, -0.26, 0.11, 0.1, 0.84, PALETTE.dark);
    b.add(x, 1.1, -0.58, 0.08, 0.28, 0.08, PALETTE.dark);
  }

  // =========================================================================
  // 3. Five-Tier Bookshelf (`zone = 'bookshelf'`)
  // =========================================================================
  const shelfGroup = b.getZoneGroup('bookshelf');
  for (const x of [1.94, 3.79]) {
    b.add(x, 1.99, -2.54, 0.14, 3.92, 1.06, PALETTE.dark, {
      parent: shelfGroup,
      zone: 'bookshelf',
    });
  }
  const bookPalette = [PALETTE.sage, PALETTE.clay, PALETTE.ivory, PALETTE.ink, 0xe6ab4a, 0x5c89a6];
  for (let tier = 0; tier < 5; tier++) {
    const y = 0.2 + tier * 0.89;
    b.add(2.86, y, -2.54, 1.84, 0.13, 1.04, PALETTE.oak, {
      parent: shelfGroup,
      zone: 'bookshelf',
    });
    if (tier === 4) break;
    for (let k = 0; k < 7; k++) {
      const h = 0.46 + ((k * 3 + tier) % 5) * 0.072;
      const bx = 2.16 + k * 0.224;
      const book = b.add(
        bx,
        y + 0.07 + h / 2,
        -2.45,
        0.195,
        h,
        0.64,
        bookPalette[(tier * 2 + k) % bookPalette.length],
        { parent: shelfGroup, zone: 'bookshelf', roughness: 0.82 },
      );
      // Give the last book on alternating shelves a casual slight lean
      if (k === 6 && tier % 2 === 1) {
        book.rotation.z = 0.14;
        book.position.x -= 0.04;
      } else {
        b.add(bx, y + 0.22, -2.12, 0.15, 0.032, 0.02, PALETTE.ivory, {
          parent: shelfGroup,
          zone: 'bookshelf',
          castShadow: false,
        });
      }
    }
  }
  b.addPlant(2.68, 3.84, -2.5, 0.72, shelfGroup, 'bookshelf');
  // Ceramic bookend / figurine on top shelf
  b.add(3.38, 4.02, -2.44, 0.28, 0.34, 0.28, PALETTE.ivory, {
    type: 'ball',
    parent: shelfGroup,
    zone: 'bookshelf',
  });

  // =========================================================================
  // 4. Wall Art Frame + GitHub Contributions Wall (`zone = 'frame'`)
  // =========================================================================
  const frameGroup = b.getZoneGroup('frame');
  // Landscape poster frame
  b.add(-1.32, 4.16, -3.07, 1.88, 1.22, 0.12, PALETTE.dark, {
    parent: frameGroup,
    zone: 'frame',
  });
  const artTex = b.trackTexture(createArtFrameTexture());
  const artGeo = b.trackGeometry(new THREE.PlaneGeometry(1.72, 1.06));
  const artMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.72 }),
  );
  const artMesh = new THREE.Mesh(artGeo, artMat);
  artMesh.position.set(-1.32, 4.16, -3.002);
  artMesh.userData.zone = 'frame';
  frameGroup.add(artMesh);
  b.interactiveMeshes.push(artMesh);

  // GitHub Contribution Heatmap Plaque
  b.add(0.56, 4.1, -3.07, 1.56, 0.9, 0.1, PALETTE.dark, {
    parent: frameGroup,
    zone: 'frame',
  });
  const ghTex = b.trackTexture(createGithubWallTexture());
  const ghGeo = b.trackGeometry(new THREE.PlaneGeometry(1.42, 0.76));
  const ghMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ map: ghTex, roughness: 0.65 }),
  );
  const ghMesh = new THREE.Mesh(ghGeo, ghMat);
  ghMesh.position.set(0.56, 4.1, -3.012);
  ghMesh.userData.zone = 'frame';
  frameGroup.add(ghMesh);
  b.interactiveMeshes.push(ghMesh);

  // =========================================================================
  // 5. Low Coffee Table + Open Laptop + Steaming Mug (`zone = 'laptop'`)
  // =========================================================================
  const laptopGroup = b.getZoneGroup('laptop');
  for (const x of [1.74, 3.02]) {
    for (const z of [-0.46, 0.58]) {
      b.add(x, 0.42, z, 0.14, 0.72, 0.14, PALETTE.dark, {
        parent: laptopGroup,
        zone: 'laptop',
      });
    }
  }
  b.add(2.38, 0.8, 0.06, 2.36, 0.17, 1.66, PALETTE.oak, {
    parent: laptopGroup,
    zone: 'laptop',
    roughness: 0.78,
  });

  // Laptop chassis & open lid
  b.add(2.28, 0.93, 0.14, 1.44, 0.085, 0.94, PALETTE.ivory, {
    parent: laptopGroup,
    zone: 'laptop',
    roughness: 0.42,
    metalness: 0.18,
  });
  for (let i = 0; i < 4; i++) {
    b.add(2.28, 0.985, 0.16 - i * 0.1, 1.14, 0.02, 0.064, PALETTE.ink, {
      parent: laptopGroup,
      zone: 'laptop',
    });
  }
  // Trackpad
  b.add(2.28, 0.98, 0.42, 0.42, 0.015, 0.22, 0xe8d9be, {
    parent: laptopGroup,
    zone: 'laptop',
  });

  const lidPivot = new THREE.Group();
  lidPivot.position.set(2.28, 0.96, -0.32);
  lidPivot.rotation.x = -0.14;
  laptopGroup.add(lidPivot);

  b.add(0, 0.48, 0, 1.46, 0.96, 0.085, PALETTE.ink, {
    parent: lidPivot,
    zone: 'laptop',
    roughness: 0.42,
    metalness: 0.22,
  });
  const laptopScreenTex = b.trackTexture(createLaptopScreenTexture(softwareCount));
  const laptopScreenGeo = b.trackGeometry(new THREE.PlaneGeometry(1.33, 0.82));
  const laptopScreenMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: laptopScreenTex,
      emissiveMap: laptopScreenTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.36,
      roughness: 0.22,
    }),
  );
  const laptopScreen = new THREE.Mesh(laptopScreenGeo, laptopScreenMat);
  laptopScreen.position.set(0, 0.48, 0.048);
  laptopScreen.userData.zone = 'laptop';
  lidPivot.add(laptopScreen);
  b.interactiveMeshes.push(laptopScreen);

  // Warm ceramic coffee mug + wooden coaster
  b.add(3.24, 0.9, 0.44, 0.4, 0.03, 0.4, PALETTE.dark, {
    type: 'cyl',
    parent: laptopGroup,
    zone: 'laptop',
  });
  b.add(3.24, 1.09, 0.44, 0.3, 0.36, 0.3, PALETTE.clay, {
    type: 'cyl',
    parent: laptopGroup,
    zone: 'laptop',
    roughness: 0.65,
  });
  b.add(3.24, 1.27, 0.44, 0.24, 0.015, 0.24, 0x3b2418, {
    type: 'cyl',
    parent: laptopGroup,
    zone: 'laptop',
    castShadow: false,
  });

  // Gentle rising coffee steam puffs
  const steamPuffs: FurnitureHandles['steamPuffs'] = [];
  const puffCount = isLowQuality ? 3 : 5;
  for (let i = 0; i < puffCount; i++) {
    const puff = b.add(3.24, 1.38 + i * 0.14, 0.44, 0.12, 0.12, 0.12, 0xfff8ee, {
      type: 'ball',
      transparent: true,
      opacity: 0.36,
      castShadow: false,
      receiveShadow: false,
      uniqueMaterial: true,
    });
    steamPuffs.push({
      mesh: puff,
      baseX: 3.24,
      baseY: 1.34,
      baseZ: 0.44,
      phase: i * 1.25,
    });
  }

  return {
    laptopScreenTex,
    laptopScreenMat,
    steamPuffs,
  };
}
