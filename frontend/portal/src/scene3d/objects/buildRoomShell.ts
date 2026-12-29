import * as THREE from 'three';
import {
  createCeramicPotTexture,
  createPlasterWallTexture,
  createTimberMaps,
  createWindowFoliageTexture,
  createWoodFloorMaps,
} from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface WindowVistaHandles {
  skyMat: THREE.MeshStandardMaterial;
  sunMesh: THREE.Mesh;
  moonMesh: THREE.Mesh;
  starMeshes: THREE.Mesh[];
  cityWindowMats: THREE.MeshStandardMaterial[];
  cloudGroup: THREE.Group;
  clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number; phase: number }>;
  rainGroup: THREE.Group;
  rainDrops: Array<{ mesh: THREE.Mesh; speed: number }>;
  snowGroup: THREE.Group;
  snowFlakes: Array<{ mesh: THREE.Mesh; speed: number; drift: number; phase: number }>;
}

/** Creates a 2D rounded rectangle THREE.Shape centered at (0, 0) */
function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

export function buildRoomShell(b: StudioBuilder, isLowQuality: boolean): WindowVistaHandles {
  const floorMaps = createWoodFloorMaps();
  b.trackTexture(floorMaps.map);
  b.trackTexture(floorMaps.bumpMap);
  b.trackTexture(floorMaps.roughnessMap);

  const walnutMaps = createTimberMaps('#a66c42', '#64381a');
  b.trackTexture(walnutMaps.map);
  b.trackTexture(walnutMaps.bumpMap);
  b.trackTexture(walnutMaps.roughnessMap);
  // Tile timber texture nicely on extruded UV coordinates
  [walnutMaps.map, walnutMaps.bumpMap, walnutMaps.roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(0.24, 0.24);
  });

  const backWallTex = b.trackTexture(createPlasterWallTexture('#f5e0cc', '#cfa888', 'left'));
  const sideWallTex = b.trackTexture(createPlasterWallTexture('#efd3ba', '#c49774', 'right'));
  const potTex = b.trackTexture(createCeramicPotTexture());
  const foliageTex = b.trackTexture(createWindowFoliageTexture());

  const walnutMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: walnutMaps.map,
      bumpMap: walnutMaps.bumpMap,
      bumpScale: 0.018,
      roughnessMap: walnutMaps.roughnessMap,
      roughness: 0.54,
      metalness: 0.04,
    }),
  );

  // =========================================================================
  // 1. Seamless Curved-Corner Handcrafted Walnut Diorama Tray & Arch Frame
  // =========================================================================
  // Solid curved-corner base tray (radius 0.58 on all 4 corners, smooth beveled edges!)
  const trayShape = roundedRectShape(8.46, 6.62, 0.58);
  const trayGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(trayShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.055,
      bevelSegments: 4,
      curveSegments: 16,
    }),
  );
  const trayMesh = new THREE.Mesh(trayGeo, walnutMat);
  trayMesh.rotation.x = Math.PI / 2;
  trayMesh.position.set(0, 0.06, -0.09);
  trayMesh.castShadow = true;
  trayMesh.receiveShadow = true;
  b.scene.add(trayMesh);

  // Raised curved outer floor-lip rim wrapping seamlessly around the diorama edge
  const rimOuter = roundedRectShape(8.46, 6.62, 0.58);
  const rimHole = roundedRectShape(7.98, 6.14, 0.34);
  rimOuter.holes.push(rimHole);
  const rimGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(rimOuter, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 3,
      curveSegments: 16,
    }),
  );
  const rimMesh = new THREE.Mesh(rimGeo, walnutMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.set(0, 0.22, -0.09);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  b.scene.add(rimMesh);

  // Satin-varnished honey-oak wood plank floor (top surface at y = 0.09)
  const floorShape = roundedRectShape(8.02, 6.18, 0.34);
  const floorGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(floorShape, { depth: 0.06, bevelEnabled: false, curveSegments: 12 }),
  );
  // Normalize UV coordinates on floor top to [0..1] cleanly
  const fPos = floorGeo.attributes.position;
  const fUv = floorGeo.attributes.uv;
  for (let i = 0; i < fPos.count; i++) {
    fUv.setXY(i, (fPos.getX(i) + 4.01) / 8.02, (fPos.getY(i) + 3.09) / 6.18);
  }
  const floorMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: floorMaps.map,
      bumpMap: floorMaps.bumpMap,
      bumpScale: 0.024,
      roughnessMap: floorMaps.roughnessMap,
      roughness: 0.48,
      metalness: 0.05,
    }),
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = Math.PI / 2;
  floorMesh.position.set(0, 0.09, -0.09);
  floorMesh.receiveShadow = true;
  b.scene.add(floorMesh);

  // =========================================================================
  // 2. Signature Curved Front-Left Arching Walnut Cutaway Frame (ExtrudeGeometry)
  // =========================================================================
  // Extruded along X from x = -4.24 to x = -3.96: big smooth R=0.64 rounded top-front-left arch!
  // Shape coordinates: sx = -z (so front z=+3.20 is sx=-3.20, back z=-3.36 is sx=+3.36), sy = y
  const leftArch = new THREE.Shape();
  leftArch.moveTo(-3.2, 0.04);
  leftArch.lineTo(-3.2, 4.44);
  leftArch.quadraticCurveTo(-3.2, 5.14, -2.5, 5.14); // Big signature curved Scandinavian top-left arch!
  leftArch.lineTo(3.38, 5.14);
  leftArch.lineTo(3.38, 0.04);
  leftArch.lineTo(-3.2, 0.04);

  // True hollow rectangular window aperture punched straight through the left arch!
  // z ∈ [-2.12, +1.98] -> sx ∈ [-1.98, +2.12], y ∈ [1.28, 4.54]
  const winHole = new THREE.Path();
  winHole.moveTo(-1.98, 1.28);
  winHole.lineTo(2.12, 1.28);
  winHole.lineTo(2.12, 4.54);
  winHole.lineTo(-1.98, 4.54);
  winHole.closePath();
  leftArch.holes.push(winHole);

  const leftArchGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(leftArch, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.045,
      bevelSegments: 4,
      curveSegments: 18,
    }),
  );
  const leftArchMesh = new THREE.Mesh(leftArchGeo, walnutMat);
  leftArchMesh.rotation.y = Math.PI / 2;
  leftArchMesh.position.set(-4.23, 0, 0);
  leftArchMesh.castShadow = true;
  leftArchMesh.receiveShadow = true;
  b.scene.add(leftArchMesh);

  // Left interior warm plaster wall around the same hollow window opening (x = -3.96)
  const leftPlasterShape = new THREE.Shape();
  leftPlasterShape.moveTo(-2.96, 0.09);
  leftPlasterShape.lineTo(-2.96, 4.42);
  leftPlasterShape.quadraticCurveTo(-2.96, 4.92, -2.46, 4.92);
  leftPlasterShape.lineTo(3.16, 4.92);
  leftPlasterShape.lineTo(3.16, 0.09);
  leftPlasterShape.closePath();
  const winInnerHole = new THREE.Path();
  winInnerHole.moveTo(-1.98, 1.28);
  winInnerHole.lineTo(2.12, 1.28);
  winInnerHole.lineTo(2.12, 4.54);
  winInnerHole.lineTo(-1.98, 4.54);
  winInnerHole.closePath();
  leftPlasterShape.holes.push(winInnerHole);

  const leftPlasterGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(leftPlasterShape, { depth: 0.08, bevelEnabled: false, curveSegments: 12 }),
  );
  const lpPos = leftPlasterGeo.attributes.position;
  const lpUv = leftPlasterGeo.attributes.uv;
  for (let i = 0; i < lpPos.count; i++) {
    lpUv.setXY(i, (lpPos.getX(i) + 3.0) / 6.2, lpPos.getY(i) / 5.0);
  }
  const leftPlasterMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ map: sideWallTex, roughness: 0.88 }),
  );
  const leftPlasterMesh = new THREE.Mesh(leftPlasterGeo, leftPlasterMat);
  leftPlasterMesh.rotation.y = Math.PI / 2;
  leftPlasterMesh.position.set(-4.0, 0, 0);
  leftPlasterMesh.castShadow = true;
  leftPlasterMesh.receiveShadow = true;
  b.scene.add(leftPlasterMesh);

  // Back plaster interior wall (x ∈ [-3.98, +2.38], y ∈ [0.09, 4.92])
  b.add(-0.8, 2.52, -3.14, 6.4, 4.86, 0.14, 0xffffff, {
    map: backWallTex,
    roughness: 0.88,
    castShadow: true,
    receiveShadow: true,
  });

  // Seamless back outer walnut shell + crown beam + right recessed bookshelf outer casing
  const backShell = new THREE.Mesh(
    b.trackGeometry(
      new THREE.ExtrudeGeometry(roundedRectShape(8.46, 5.14, 0.24), {
        depth: 0.2,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 3,
      }),
    ),
    walnutMat,
  );
  backShell.position.set(0, 2.58, -3.4);
  backShell.castShadow = true;
  backShell.receiveShadow = true;
  b.scene.add(backShell);

  // Continuous beveled walnut top cornice across back wall & bookshelf bay
  b.add(0, 5.04, -3.22, 8.46, 0.24, 0.34, 0xffffff, {
    map: walnutMaps.map,
    bumpMap: walnutMaps.bumpMap,
    roughness: 0.56,
  });
  // Right outer walnut enclosure wall of built-in bookshelf (curved front edge)
  b.add(4.08, 2.56, -2.56, 0.24, 5.12, 1.56, 0xffffff, {
    map: walnutMaps.map,
    bumpMap: walnutMaps.bumpMap,
    roughness: 0.56,
  });
  b.add(3.22, 5.04, -2.56, 1.92, 0.24, 1.58, 0xffffff, {
    map: walnutMaps.map,
    bumpMap: walnutMaps.bumpMap,
    roughness: 0.56,
  });

  // Subtle interior oak baseboards
  b.add(-0.82, 0.19, -3.05, 6.32, 0.22, 0.05, PALETTE.oak, { roughness: 0.65 });
  b.add(-3.89, 0.19, -0.05, 0.05, 0.22, 6.0, PALETTE.oak, { roughness: 0.65 });

  // =========================================================================
  // 3. Luminous Venetian Blinds Window Assembly (`zone = 'window'`)
  // =========================================================================
  const winGroup = b.getZoneGroup('window');

  // Deep oak sill & perimeter window casing
  b.add(-3.98, 1.28, -0.07, 0.44, 0.11, 4.24, PALETTE.oak, {
    parent: winGroup,
    zone: 'window',
    roughness: 0.58,
  });
  b.add(-4.04, 4.54, -0.07, 0.32, 0.11, 4.2, PALETTE.walnut, {
    parent: winGroup,
    zone: 'window',
  });
  for (const z of [-2.12, 1.98]) {
    b.add(-4.04, 2.91, z, 0.32, 3.3, 0.11, PALETTE.walnut, {
      parent: winGroup,
      zone: 'window',
    });
  }
  // Center vertical window sash mullion
  b.add(-4.08, 2.91, -0.07, 0.12, 3.22, 0.11, PALETTE.walnutDark, {
    parent: winGroup,
    zone: 'window',
  });

  // 10 crisp warm wooden Venetian blind slats across upper window (y ∈ [2.80, 4.42])
  // Cast clear golden diagonal Venetian blind stripes across the floor & upper back wall!
  for (let i = 0; i < 10; i++) {
    const sy = 4.42 - i * 0.178;
    const slat = b.add(-3.94, sy, -0.07, 0.15, 0.032, 4.02, PALETTE.oakWarm, {
      parent: winGroup,
      zone: 'window',
      roughness: 0.55,
      castShadow: true,
      receiveShadow: true,
    });
    slat.rotation.z = 0.06;
  }
  // Vertical blind ladder cords
  for (const cz of [-1.46, -0.54, 0.46, 1.38]) {
    b.add(-3.9, 3.62, cz, 0.016, 1.78, 0.016, PALETTE.walnutDark, {
      parent: winGroup,
      zone: 'window',
      castShadow: false,
    });
  }

  // Bright luminous exterior golden foliage plane (castShadow=false so sunlight passes freely!)
  const skyGeo = b.trackGeometry(new THREE.PlaneGeometry(4.24, 3.4));
  const skyMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: foliageTex,
      color: new THREE.Color(0xfffaf0),
      emissiveMap: foliageTex,
      emissive: new THREE.Color(0xffe9b8),
      emissiveIntensity: 1.25,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.rotation.y = Math.PI / 2;
  skyMesh.position.set(-4.32, 2.92, -0.07);
  skyMesh.castShadow = false;
  skyMesh.receiveShadow = false;
  skyMesh.userData.zone = 'window';
  winGroup.add(skyMesh);
  b.interactiveMeshes.push(skyMesh);

  // Sun & Crescent Moon
  const sunMesh = b.add(-4.26, 3.32, 0.65, 0.05, 0.56, 0.56, 0xfff8d2, {
    type: 'ball',
    parent: winGroup,
    emissive: 0xffdc7a,
    emissiveIntensity: 1.35,
    castShadow: false,
    receiveShadow: false,
    uniqueMaterial: true,
  });

  const moonMesh = b.add(-4.26, 3.55, 0.85, 0.05, 0.46, 0.46, 0xf2f6ff, {
    type: 'ball',
    parent: winGroup,
    emissive: 0xdbe7ff,
    emissiveIntensity: 1.05,
    castShadow: false,
    receiveShadow: false,
    uniqueMaterial: true,
  });
  moonMesh.visible = false;

  // Night stars
  const starMeshes: THREE.Mesh[] = [];
  const starCoords: Array<[number, number]> = [
    [2.44, -1.58],
    [2.16, -0.82],
    [2.58, 0.25],
    [2.32, 1.38],
    [1.9, 1.65],
    [2.64, -1.16],
    [2.04, 0.84],
    [2.5, -0.35],
  ];
  for (const [sy, sz] of starCoords) {
    const star = b.add(-4.25, sy, sz, 0.04, 0.068, 0.068, 0xfff8dc, {
      type: 'ball',
      parent: winGroup,
      emissive: 0xfff5c0,
      emissiveIntensity: 1.35,
      castShadow: false,
      receiveShadow: false,
      uniqueMaterial: true,
    });
    star.visible = false;
    starMeshes.push(star);
  }

  // City night lights
  const cityWindowMats: THREE.MeshStandardMaterial[] = [];
  const cityPositions: Array<[number, number]> = [
    [1.56, -1.68],
    [1.82, -1.52],
    [1.54, -1.14],
    [1.76, -0.74],
    [1.52, -0.42],
    [1.88, 0.28],
    [1.62, 0.56],
    [1.94, 0.94],
    [1.58, 1.24],
    [1.84, 1.58],
    [1.48, 1.72],
    [1.72, -1.3],
  ];
  for (const [wy, wz] of cityPositions) {
    const lit = b.add(-4.23, wy, wz, 0.025, 0.088, 0.075, 0xffdd88, {
      parent: winGroup,
      emissive: 0xffc454,
      emissiveIntensity: 0,
      castShadow: false,
      receiveShadow: false,
      uniqueMaterial: true,
    });
    lit.visible = false;
    cityWindowMats.push(lit.material as THREE.MeshStandardMaterial);
  }

  // Clouds
  const cloudGroup = new THREE.Group();
  winGroup.add(cloudGroup);
  const clouds: WindowVistaHandles['clouds'] = [];
  const cloudSpecs: Array<[number, number, number, number]> = [
    [2.32, -1.1, 0.14, 0.92],
    [2.54, 0.65, 0.11, 0.8],
  ];
  for (let i = 0; i < cloudSpecs.length; i++) {
    const [cy, cz, speed, s] = cloudSpecs[i];
    const cg = new THREE.Group();
    cg.position.set(-4.2, cy, cz);
    b.add(0, 0, 0, 0.05, 0.2 * s, 0.44 * s, 0xfffaf2, {
      type: 'ball',
      parent: cg,
      castShadow: false,
      receiveShadow: false,
      transparent: true,
      opacity: 0.68,
    });
    b.add(0, 0.06 * s, 0.15 * s, 0.05, 0.15 * s, 0.26 * s, 0xfffaf2, {
      type: 'ball',
      parent: cg,
      castShadow: false,
      receiveShadow: false,
      transparent: true,
      opacity: 0.68,
    });
    cloudGroup.add(cg);
    clouds.push({ mesh: cg, speed, baseY: cy, phase: i * 1.8 });
  }

  // Rain streaks
  const rainGroup = new THREE.Group();
  rainGroup.visible = false;
  winGroup.add(rainGroup);
  const rainDrops: WindowVistaHandles['rainDrops'] = [];
  const rainCount = isLowQuality ? 20 : 40;
  for (let i = 0; i < rainCount; i++) {
    const drop = b.add(
      -4.14,
      1.38 + ((i * 0.43) % 3.05),
      -1.92 + ((i * 0.51) % 3.74),
      0.018,
      0.24,
      0.018,
      0xcfeaff,
      {
        parent: rainGroup,
        transparent: true,
        opacity: 0.78,
        emissive: 0x9bd2ff,
        emissiveIntensity: 0.5,
        castShadow: false,
        receiveShadow: false,
      },
    );
    drop.rotation.x = 0.15;
    rainDrops.push({ mesh: drop, speed: 3.1 + (i % 5) * 0.42 });
  }

  // Snowflakes
  const snowGroup = new THREE.Group();
  snowGroup.visible = false;
  winGroup.add(snowGroup);
  const snowFlakes: WindowVistaHandles['snowFlakes'] = [];
  const snowCount = isLowQuality ? 24 : 44;
  for (let i = 0; i < snowCount; i++) {
    const sz = 0.046 + (i % 3) * 0.018;
    const flake = b.add(
      -4.14,
      1.38 + ((i * 0.57) % 3.05),
      -1.92 + ((i * 0.37) % 3.74),
      0.025,
      sz,
      sz,
      0xffffff,
      {
        type: 'ball',
        parent: snowGroup,
        transparent: true,
        opacity: 0.94,
        emissive: 0xe6f2ff,
        emissiveIntensity: 0.55,
        castShadow: false,
        receiveShadow: false,
      },
    );
    snowFlakes.push({
      mesh: flake,
      speed: 0.56 + (i % 4) * 0.16,
      drift: 0.18 + (i % 3) * 0.06,
      phase: i * 0.85,
    });
  }

  // =========================================================================
  // 4. Sculpted Tall Fiddle-Leaf Fig Tree on Wooden Stand (Front-Left Corner)
  // =========================================================================
  b.addFiddleLeafFig(-3.2, 0.09, 1.88, potTex);

  return {
    skyMat,
    sunMesh,
    moonMesh,
    starMeshes,
    cityWindowMats,
    cloudGroup,
    clouds,
    rainGroup,
    rainDrops,
    snowGroup,
    snowFlakes,
  };
}
