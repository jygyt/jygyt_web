import * as THREE from 'three';
import { createPlasterWallTexture, createWoodPlankTexture } from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface WindowVistaHandles {
  skyMat: THREE.MeshStandardMaterial;
  sunMesh: THREE.Mesh;
  moonMesh: THREE.Mesh;
  starMeshes: THREE.Mesh[];
  cityWindowMats: THREE.MeshStandardMaterial[];
  hillMeshes: THREE.Mesh[];
  cloudGroup: THREE.Group;
  clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number; phase: number }>;
  rainGroup: THREE.Group;
  rainDrops: Array<{ mesh: THREE.Mesh; speed: number }>;
  snowGroup: THREE.Group;
  snowFlakes: Array<{ mesh: THREE.Mesh; speed: number; drift: number; phase: number }>;
}

export function buildRoomShell(b: StudioBuilder, isLowQuality: boolean): WindowVistaHandles {
  const floorTexA = b.trackTexture(createWoodPlankTexture('#dea775', '#a97044'));
  const floorTexB = b.trackTexture(createWoodPlankTexture('#e6b280', '#b2794c'));
  const floorTexC = b.trackTexture(createWoodPlankTexture('#e9bc8c', '#b78152'));
  const floorTextures = [floorTexA, floorTexB, floorTexC];

  const backWallTex = b.trackTexture(createPlasterWallTexture('#ffe0b4', '#e5ba84'));
  const sideWallTex = b.trackTexture(createPlasterWallTexture('#f5cda0', '#d9a774'));

  // Raised walnut plinth base
  b.add(0, -0.26, 0, 8.38, 0.48, 6.78, PALETTE.dark, { roughness: 0.88 });

  // Warm wooden floor planks
  for (let i = 0; i < 13; i++) {
    b.add(0, 0, i * 0.5 - 3, 8.12, 0.13, 0.492, 0xffffff, {
      map: floorTextures[i % 3],
      roughness: 0.78,
      castShadow: false,
    });
  }

  // Two cutaway plaster walls
  b.add(0, 2.48, -3.24, 8.34, 5.04, 0.2, 0xffffff, {
    map: backWallTex,
    roughness: 0.92,
    castShadow: false,
  });
  b.add(-4.04, 2.48, 0, 0.2, 5.04, 6.68, 0xffffff, {
    map: sideWallTex,
    roughness: 0.92,
    castShadow: false,
  });

  // Architectural baseboards & oak corner trims
  b.add(0, 0.21, -3.11, 8.14, 0.28, 0.08, PALETTE.oak, { roughness: 0.82 });
  b.add(-3.91, 0.21, 0, 0.08, 0.28, 6.5, PALETTE.oak, { roughness: 0.82 });

  for (const x of [-4.02, 4.04]) {
    b.add(x, 2.49, -3.17, 0.18, 5.08, 0.26, PALETTE.oak);
  }
  b.add(-4.02, 2.49, 3.24, 0.24, 5.08, 0.18, PALETTE.oak);
  b.add(0, 5.03, -3.22, 8.42, 0.15, 0.28, PALETTE.oak);
  b.add(-4.02, 5.03, 0, 0.28, 0.15, 6.76, PALETTE.oak);

  // Interactive Window Assembly (`zone = 'window'`)
  const winGroup = b.getZoneGroup('window');
  b.add(-3.91, 3.0, 1.27, 0.16, 3.04, 3.12, PALETTE.dark, {
    parent: winGroup,
    zone: 'window',
  });

  const skyMesh = b.add(-3.82, 3.0, 1.27, 0.06, 2.8, 2.86, 0x90d5e8, {
    parent: winGroup,
    zone: 'window',
    emissive: 0x3b6578,
    emissiveIntensity: 0.65,
    castShadow: false,
    receiveShadow: false,
    uniqueMaterial: true,
  });
  const skyMat = skyMesh.material as THREE.MeshStandardMaterial;

  // Sun & Crescent Moon inside window vista
  const sunMesh = b.add(-3.75, 3.84, 1.88, 0.08, 0.54, 0.54, 0xffef99, {
    type: 'ball',
    parent: winGroup,
    zone: 'window',
    emissive: 0xffc65c,
    emissiveIntensity: 0.7,
    castShadow: false,
    receiveShadow: false,
    uniqueMaterial: true,
  });

  const moonMesh = b.add(-3.75, 3.92, 0.68, 0.08, 0.44, 0.44, 0xf2f6ff, {
    type: 'ball',
    parent: winGroup,
    zone: 'window',
    emissive: 0xdbe7ff,
    emissiveIntensity: 0.9,
    castShadow: false,
    receiveShadow: false,
    uniqueMaterial: true,
  });
  moonMesh.visible = false;

  // Twinkling stars for night mode
  const starMeshes: THREE.Mesh[] = [];
  const starCoords: Array<[number, number]> = [
    [4.12, 0.25],
    [3.92, 1.32],
    [4.18, 2.02],
    [3.66, 2.28],
    [3.48, 0.92],
    [4.02, 2.42],
    [3.74, 0.14],
    [3.52, 1.72],
  ];
  for (const [sy, sz] of starCoords) {
    const star = b.add(-3.76, sy, sz, 0.05, 0.065, 0.065, 0xfff8dc, {
      type: 'ball',
      parent: winGroup,
      emissive: 0xfff5c0,
      emissiveIntensity: 1.2,
      castShadow: false,
      receiveShadow: false,
      uniqueMaterial: true,
    });
    star.visible = false;
    starMeshes.push(star);
  }

  // Distant rolling hills
  const hillMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const hill = b.add(
      -3.74,
      2.06,
      0.22 + i * 0.68,
      0.12,
      0.92 + (i % 2) * 0.5,
      0.96,
      i % 2 === 0 ? 0x6f9a83 : 0x8bc08e,
      {
        type: 'ball',
        parent: winGroup,
        zone: 'window',
        castShadow: false,
        receiveShadow: false,
        uniqueMaterial: true,
      },
    );
    hillMeshes.push(hill);
  }

  // Cozy distant city skyline silhouettes + warm glowing evening windows
  const cityWindowMats: THREE.MeshStandardMaterial[] = [];
  const skylineSpecs: Array<[number, number, number]> = [
    [0.14, 0.95, 0.36],
    [0.58, 1.26, 0.34],
    [1.04, 0.88, 0.38],
    [1.54, 1.38, 0.4],
    [2.02, 1.05, 0.34],
    [2.42, 0.82, 0.32],
  ];
  for (const [bz, bh, bd] of skylineSpecs) {
    b.add(-3.73, 1.66 + bh / 2, bz, 0.06, bh, bd, 0x45586d, {
      parent: winGroup,
      zone: 'window',
      castShadow: false,
      receiveShadow: false,
    });
    const rows = Math.max(2, Math.floor(bh * 3.1));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < 2; c++) {
        if ((r + c + Math.round(bz * 10)) % 3 === 0) continue;
        const lit = b.add(
          -3.695,
          1.84 + r * 0.24,
          bz - bd * 0.22 + c * bd * 0.44,
          0.025,
          0.09,
          0.075,
          0xffda85,
          {
            parent: winGroup,
            emissive: 0xffc65c,
            emissiveIntensity: 0,
            castShadow: false,
            receiveShadow: false,
            uniqueMaterial: true,
          },
        );
        cityWindowMats.push(lit.material as THREE.MeshStandardMaterial);
      }
    }
  }

  // Drifting stylized clouds inside the window vista
  const cloudGroup = new THREE.Group();
  winGroup.add(cloudGroup);
  const clouds: WindowVistaHandles['clouds'] = [];
  const cloudSpecs: Array<[number, number, number, number]> = [
    [3.56, 0.55, 0.14, 1.0],
    [3.98, 1.62, 0.11, 0.85],
    [3.3, 2.08, 0.16, 0.78],
  ];
  for (let i = 0; i < cloudSpecs.length; i++) {
    const [cy, cz, speed, s] = cloudSpecs[i];
    const cg = new THREE.Group();
    cg.position.set(-3.72, cy, cz);
    b.add(0, 0, 0, 0.06, 0.22 * s, 0.46 * s, 0xfffaf2, {
      type: 'ball',
      parent: cg,
      castShadow: false,
      receiveShadow: false,
      emissive: 0x3b4858,
      emissiveIntensity: 0.18,
    });
    b.add(0, 0.07 * s, -0.14 * s, 0.06, 0.18 * s, 0.28 * s, 0xfffaf2, {
      type: 'ball',
      parent: cg,
      castShadow: false,
      receiveShadow: false,
      emissive: 0x3b4858,
      emissiveIntensity: 0.18,
    });
    b.add(0, 0.05 * s, 0.15 * s, 0.06, 0.16 * s, 0.25 * s, 0xfffaf2, {
      type: 'ball',
      parent: cg,
      castShadow: false,
      receiveShadow: false,
      emissive: 0x3b4858,
      emissiveIntensity: 0.18,
    });
    cloudGroup.add(cg);
    clouds.push({ mesh: cg, speed, baseY: cy, phase: i * 1.9 });
  }

  // Rain streak particles inside the window pane
  const rainGroup = new THREE.Group();
  rainGroup.visible = false;
  winGroup.add(rainGroup);
  const rainDrops: WindowVistaHandles['rainDrops'] = [];
  const rainCount = isLowQuality ? 18 : 34;
  for (let i = 0; i < rainCount; i++) {
    const drop = b.add(
      -3.685,
      1.75 + ((i * 0.37) % 2.45),
      0.04 + ((i * 0.41) % 2.46),
      0.02,
      0.24,
      0.02,
      0xc7e7ff,
      {
        parent: rainGroup,
        transparent: true,
        opacity: 0.72,
        emissive: 0x8cc8f5,
        emissiveIntensity: 0.45,
        castShadow: false,
        receiveShadow: false,
      },
    );
    drop.rotation.x = 0.14;
    rainDrops.push({ mesh: drop, speed: 3.0 + (i % 5) * 0.45 });
  }

  // Snowflakes inside the window pane
  const snowGroup = new THREE.Group();
  snowGroup.visible = false;
  winGroup.add(snowGroup);
  const snowFlakes: WindowVistaHandles['snowFlakes'] = [];
  const snowCount = isLowQuality ? 20 : 38;
  for (let i = 0; i < snowCount; i++) {
    const sz = 0.045 + (i % 3) * 0.018;
    const flake = b.add(
      -3.68,
      1.75 + ((i * 0.53) % 2.45),
      0.06 + ((i * 0.31) % 2.42),
      0.03,
      sz,
      sz,
      0xffffff,
      {
        type: 'ball',
        parent: snowGroup,
        transparent: true,
        opacity: 0.9,
        emissive: 0xdceeff,
        emissiveIntensity: 0.5,
        castShadow: false,
        receiveShadow: false,
      },
    );
    snowFlakes.push({
      mesh: flake,
      speed: 0.58 + (i % 4) * 0.18,
      drift: 0.16 + (i % 3) * 0.06,
      phase: i * 0.85,
    });
  }

  // Window mullions & deep oak sill
  for (const z of [-0.15, 1.27, 2.69]) {
    b.add(-3.61, 3.0, z, 0.14, 2.98, 0.095, PALETTE.ivory, {
      parent: winGroup,
      zone: 'window',
    });
  }
  for (const y of [1.58, 3.18, 4.42]) {
    b.add(-3.61, y, 1.27, 0.14, 0.1, 3.02, PALETTE.ivory, {
      parent: winGroup,
      zone: 'window',
    });
  }
  b.add(-3.64, 1.54, 1.27, 0.62, 0.13, 3.28, PALETTE.oak, {
    parent: winGroup,
    zone: 'window',
  });

  // Plants by window
  b.addPlant(-3.54, 1.6, 2.34, 0.44);
  b.addPlant(-3.16, 0.065, 2.18, 1.32);

  return {
    skyMat,
    sunMesh,
    moonMesh,
    starMeshes,
    cityWindowMats,
    hillMeshes,
    cloudGroup,
    clouds,
    rainGroup,
    rainDrops,
    snowGroup,
    snowFlakes,
  };
}
