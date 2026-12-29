import * as THREE from 'three';
import { tryLoadGlbPet } from '../gltfPetLoader';
import { createBichonFurMaps } from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface DogHandles {
  root: THREE.Group;
  pet: () => void;
  setVisible: (visible: boolean) => void;
  update: (t: number, dt: number, reducedMotion: boolean) => void;
  dispose: () => void;
}

/** Adorable fluffy cloud-white Bichon Frise puppy (auto-upgrades to `/models/dog.glb` if present) */
export function buildDog(b: StudioBuilder, onModelSwap?: () => void): DogHandles {
  const furMaps = createBichonFurMaps();
  b.trackTexture(furMaps.map);
  b.trackTexture(furMaps.bumpMap);

  const woolMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: furMaps.map,
      bumpMap: furMaps.bumpMap,
      bumpScale: 0.044,
      roughness: 0.95,
    }),
  );
  const softCreamMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xf7f1e7,
      map: furMaps.map,
      bumpMap: furMaps.bumpMap,
      bumpScale: 0.038,
      roughness: 0.95,
    }),
  );
  const eyeBlackMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0x171514,
      roughness: 0.08,
      metalness: 0.15,
    }),
  );
  const catchlightMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.85,
      roughness: 0.1,
    }),
  );

  const zoneGroup = b.getZoneGroup('dog');
  const root = new THREE.Group();
  // Sits happily beside the sleeping ginger cat on the right side of the plush rug
  root.position.set(1.04, 0.155, 1.56);
  root.rotation.y = -0.28;
  zoneGroup.add(root);

  b.addContactShadow(0, 0.005, 0.02, 1.05, 1.0, 0.52, root);

  const sphereGeo = b.trackGeometry(new THREE.SphereGeometry(0.5, 26, 20));
  const addPuff = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material = woolMat,
  ) => {
    const m = new THREE.Mesh(sphereGeo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.zone = 'dog';
    parent.add(m);
    b.interactiveMeshes.push(m);
    return m;
  };

  // Procedural fallback group (automatically swapped out when `/models/dog.glb` is present)
  const proceduralGroup = new THREE.Group();
  root.add(proceduralGroup);

  const glbSlot = new THREE.Group();
  root.add(glbSlot);

  const abort = new AbortController();
  void tryLoadGlbPet({
    url: '/models/dog.glb',
    targetSize: 0.96,
    rotationY: 0,
    zone: 'dog',
    builder: b,
    signal: abort.signal,
  }).then((model) => {
    if (!model || abort.signal.aborted) return;
    proceduralGroup.visible = false;
    glbSlot.add(model);
    onModelSwap?.();
  });

  // =========================================================================
  // 1. Plump Fluffy Seated Bichon Body & Paws
  // =========================================================================
  const bodyGroup = new THREE.Group();
  proceduralGroup.add(bodyGroup);

  // Rounded upright sitting torso + fluffy chest ruff
  addPuff(bodyGroup, 0, 0.28, -0.04, 0.56, 0.54, 0.58);
  addPuff(bodyGroup, 0, 0.36, 0.13, 0.42, 0.36, 0.34);
  // Seated back haunches
  addPuff(bodyGroup, -0.18, 0.18, -0.1, 0.32, 0.3, 0.34, softCreamMat);
  addPuff(bodyGroup, 0.18, 0.18, -0.1, 0.32, 0.3, 0.34, softCreamMat);
  // Fluffy back paws peeking out at sides
  addPuff(bodyGroup, -0.22, 0.08, 0.05, 0.18, 0.14, 0.22);
  addPuff(bodyGroup, 0.22, 0.08, 0.05, 0.18, 0.14, 0.22);
  // Cute stubby fluffy front legs & round paws
  for (const s of [-1, 1]) {
    addPuff(bodyGroup, s * 0.13, 0.17, 0.21, 0.17, 0.28, 0.17);
    addPuff(bodyGroup, s * 0.13, 0.068, 0.25, 0.17, 0.12, 0.2);
  }

  // Olive-sage fabric collar matching the studio aesthetic + tiny gleaming brass bell!
  const collarGeo = b.trackGeometry(new THREE.TorusGeometry(0.21, 0.032, 10, 24));
  const collarMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: PALETTE.olive, roughness: 0.78 }),
  );
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.rotation.x = Math.PI / 2 + 0.18;
  collar.position.set(0, 0.48, 0.05);
  collar.userData.zone = 'dog';
  bodyGroup.add(collar);
  b.interactiveMeshes.push(collar);

  const bell = b.add(0, 0.44, 0.26, 0.085, 0.085, 0.085, PALETTE.brass, {
    type: 'ball',
    parent: bodyGroup,
    zone: 'dog',
    roughness: 0.22,
    metalness: 0.85,
  });
  bell.castShadow = false;

  // =========================================================================
  // 2. Signature Fluffy Round "Cotton-Ball" Bichon Frise Head!
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.7, 0.08);
  proceduralGroup.add(headGroup);

  // Smooth integrated powder-puff sphere (clean cloud silhouette, zero lumpy ear-horns!)
  addPuff(headGroup, 0, 0.02, 0, 0.58, 0.5, 0.52);
  addPuff(headGroup, 0, 0.11, -0.01, 0.48, 0.36, 0.44);
  addPuff(headGroup, -0.17, -0.04, 0.04, 0.32, 0.3, 0.32);
  addPuff(headGroup, 0.17, -0.04, 0.04, 0.32, 0.3, 0.32);
  addPuff(headGroup, 0, -0.13, 0.07, 0.32, 0.22, 0.28);
  addPuff(headGroup, 0, -0.045, 0.21, 0.22, 0.18, 0.18);

  // Low-set soft drooping Bichon ears tucked gracefully along cheeks (not sticking up!)
  for (const s of [-1, 1]) {
    const ear = addPuff(headGroup, s * 0.24, -0.06, -0.01, 0.18, 0.28, 0.2, softCreamMat);
    ear.rotation.z = s * 0.12;
  }

  // Cute puppy proportions: slightly larger soulful dark eyes set comfortably below midline
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(sphereGeo, eyeBlackMat);
    eye.position.set(s * 0.11, -0.005, 0.245);
    eye.scale.set(0.095, 0.098, 0.07);
    eye.userData.zone = 'dog';
    headGroup.add(eye);

    const speck = new THREE.Mesh(sphereGeo, catchlightMat);
    speck.position.set(s * 0.11 + 0.018, 0.016, 0.282);
    speck.scale.set(0.026, 0.026, 0.018);
    headGroup.add(speck);
  }

  // Glossy black button nose centered right between the eyes
  const nose = new THREE.Mesh(sphereGeo, eyeBlackMat);
  nose.position.set(0, -0.042, 0.3);
  nose.scale.set(0.088, 0.068, 0.06);
  nose.userData.zone = 'dog';
  headGroup.add(nose);

  // Tiny warm pink smile peek
  b.add(0, -0.105, 0.272, 0.058, 0.045, 0.03, 0xe88b84, {
    type: 'ball',
    parent: headGroup,
    zone: 'dog',
    roughness: 0.55,
    castShadow: false,
  });

  // =========================================================================
  // 3. Fluffy Curved Plume Tail Curling Joyfully Over Back
  // =========================================================================
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.26, -0.28);
  proceduralGroup.add(tailPivot);

  addPuff(tailPivot, 0, 0.06, -0.08, 0.2, 0.22, 0.2);
  addPuff(tailPivot, 0, 0.19, -0.14, 0.23, 0.24, 0.23);
  addPuff(tailPivot, 0, 0.31, -0.09, 0.22, 0.21, 0.22);

  // Floating happy golden/peach celebration orbs when petted
  const hearts: Array<{ mesh: THREE.Mesh; offsetX: number; offsetZ: number; delay: number }> = [];
  for (let i = 0; i < 3; i++) {
    const h = b.add(
      -0.22 + i * 0.22,
      1.08,
      0.08 + (i % 2) * 0.14,
      0.11,
      0.11,
      0.11,
      i === 1 ? 0xffcb74 : 0xf48b7b,
      {
        type: 'ball',
        parent: root,
        emissive: i === 1 ? 0xffb347 : 0xe8645a,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0,
        castShadow: false,
        receiveShadow: false,
        uniqueMaterial: true,
      },
    );
    h.visible = false;
    hearts.push({
      mesh: h,
      offsetX: -0.22 + i * 0.22,
      offsetZ: 0.08 + (i % 2) * 0.14,
      delay: i * 0.13,
    });
  }

  let petTimer = 0;

  return {
    root,
    pet() {
      petTimer = 1.9;
    },
    setVisible(visible: boolean) {
      zoneGroup.visible = visible;
    },
    update(t: number, dt: number, reducedMotion: boolean) {
      if (!zoneGroup.visible) return;
      if (petTimer > 0) {
        petTimer = Math.max(0, petTimer - dt);
      }
      if (reducedMotion) {
        root.position.y = 0.155;
        bodyGroup.scale.set(1, 1, 1);
        headGroup.rotation.set(0, 0, 0);
        tailPivot.rotation.z = 0;
        hearts.forEach(({ mesh }) => {
          mesh.visible = false;
        });
        return;
      }

      const breath = Math.sin(t * 2.6 + 1.1);
      const excite = petTimer > 0 ? Math.min(1, petTimer / 0.45) : 0;

      const hop = petTimer > 0 ? Math.abs(Math.sin(t * 11)) * 0.09 * excite : 0;
      root.position.y = 0.155 + hop;

      if (glbSlot.children.length > 0) {
        glbSlot.scale.set(1 + breath * 0.014, 1 + breath * 0.026, 1 + breath * 0.014);
        glbSlot.rotation.y = excite * Math.sin(t * 8) * 0.12;
      } else {
        bodyGroup.scale.set(1 + breath * 0.014, 1 + breath * 0.025, 1 + breath * 0.014);
        headGroup.position.y = 0.7 + breath * 0.008 + excite * 0.03;
        headGroup.rotation.z =
          Math.sin(t * 0.75) * 0.075 + excite * Math.sin(t * 7.5) * 0.18;
        headGroup.rotation.x = -excite * 0.12;

        const wagFreq = excite > 0 ? 15 : 3.2;
        const wagAmp = excite > 0 ? 0.34 : 0.09;
        tailPivot.rotation.z = Math.sin(t * wagFreq) * wagAmp;
      }

      const elapsed = 1.9 - petTimer;
      for (const item of hearts) {
        const local = elapsed - item.delay;
        if (petTimer > 0 && local > 0 && local < 1.35) {
          const p = local / 1.35;
          item.mesh.visible = true;
          item.mesh.position.set(
            item.offsetX + Math.sin(p * 6) * 0.07,
            1.02 + p * 0.72,
            item.offsetZ,
          );
          const s = 0.11 * (0.7 + Math.sin(p * Math.PI) * 0.5);
          item.mesh.scale.set(s, s, s);
          (item.mesh.material as THREE.MeshStandardMaterial).opacity = Math.sin(p * Math.PI) * 0.92;
        } else {
          item.mesh.visible = false;
        }
      }
    },
    dispose() {
      abort.abort();
    },
  };
}
