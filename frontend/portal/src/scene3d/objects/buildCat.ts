import * as THREE from 'three';
import { tryLoadGlbPet } from '../gltfPetLoader';
import { createCatFaceTexture, createTabbyFurMaps } from '../textures';
import { PALETTE, type StudioBuilder } from './builder';

export interface CatHandles {
  root: THREE.Group;
  pet: () => void;
  setVisible: (visible: boolean) => void;
  update: (t: number, dt: number, reducedMotion: boolean) => void;
  dispose: () => void;
}

export function buildCat(b: StudioBuilder, onModelSwap?: () => void): CatHandles {
  const furMaps = createTabbyFurMaps();
  b.trackTexture(furMaps.map);
  b.trackTexture(furMaps.bumpMap);
  const faceTex = b.trackTexture(createCatFaceTexture());

  const bodyMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: furMaps.map,
      bumpMap: furMaps.bumpMap,
      bumpScale: 0.018,
      roughness: 0.92,
    }),
  );
  const headMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: faceTex,
      bumpMap: furMaps.bumpMap,
      bumpScale: 0.012,
      roughness: 0.9,
    }),
  );
  const creamMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xfbf2e5,
      roughness: 0.94,
    }),
  );

  const zoneGroup = b.getZoneGroup('cat');
  const root = new THREE.Group();
  // Positioned cozily on the left-center of the olive-bordered plush rug, facing 3/4 toward the camera
  root.position.set(-0.24, 0.155, 1.54);
  root.rotation.y = 0.28;
  zoneGroup.add(root);

  b.addContactShadow(0.0, 0.005, 0.04, 1.48, 1.15, 0.54, root);

  const sphereGeo = b.trackGeometry(new THREE.SphereGeometry(0.5, 28, 22));

  // Procedural fallback group (automatically hidden if user provides `/models/cat.glb`)
  const proceduralGroup = new THREE.Group();
  root.add(proceduralGroup);

  const glbSlot = new THREE.Group();
  root.add(glbSlot);

  const abort = new AbortController();
  void tryLoadGlbPet({
    url: '/models/cat.glb',
    targetSize: 1.18,
    rotationY: 0,
    zone: 'cat',
    builder: b,
    signal: abort.signal,
  }).then((model) => {
    if (!model || abort.signal.aborted) return;
    proceduralGroup.visible = false;
    glbSlot.add(model);
    onModelSwap?.();
  });

  // Smooth curled sleeping loaf body
  const bodyGroup = new THREE.Group();
  proceduralGroup.add(bodyGroup);

  const torso = new THREE.Mesh(sphereGeo, bodyMat);
  torso.scale.set(1.16, 0.52, 0.84);
  torso.position.set(-0.08, 0.22, -0.06);
  torso.rotation.y = -0.18;
  torso.castShadow = true;
  torso.receiveShadow = true;
  torso.userData.zone = 'cat';
  bodyGroup.add(torso);
  b.interactiveMeshes.push(torso);

  // Soft tucked rear haunch rounding out the curled loaf silhouette
  const haunch = new THREE.Mesh(sphereGeo, bodyMat);
  haunch.scale.set(0.76, 0.44, 0.72);
  haunch.position.set(-0.36, 0.2, 0.04);
  haunch.castShadow = true;
  haunch.userData.zone = 'cat';
  bodyGroup.add(haunch);
  b.interactiveMeshes.push(haunch);

  // Cozy cream chest fluff
  const chest = new THREE.Mesh(sphereGeo, creamMat);
  chest.scale.set(0.46, 0.3, 0.42);
  chest.position.set(0.24, 0.16, 0.18);
  chest.userData.zone = 'cat';
  bodyGroup.add(chest);
  b.interactiveMeshes.push(chest);

  // Sculpted sleeping head turned gently toward viewer (+Z) resting comfortably on tucked white paws
  const headGroup = new THREE.Group();
  headGroup.position.set(0.32, 0.25, 0.22);
  headGroup.rotation.set(0.14, 0.18, -0.06);
  proceduralGroup.add(headGroup);

  const head = new THREE.Mesh(sphereGeo, headMat);
  head.scale.set(0.6, 0.5, 0.56);
  head.castShadow = true;
  head.receiveShadow = true;
  head.userData.zone = 'cat';
  headGroup.add(head);
  b.interactiveMeshes.push(head);

  // Soft flattened triangular cat ears (natural rounded silhouette, not spiky cones)
  const earShape = new THREE.Shape();
  earShape.moveTo(-0.11, 0);
  earShape.quadraticCurveTo(-0.08, 0.19, 0, 0.22);
  earShape.quadraticCurveTo(0.08, 0.19, 0.11, 0);
  earShape.closePath();
  const earGeo = b.trackGeometry(
    new THREE.ExtrudeGeometry(earShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    }),
  );
  const earMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: PALETTE.fur, roughness: 0.9 }),
  );
  const innerEarMat = b.trackMaterial(
    new THREE.MeshStandardMaterial({ color: 0xedb0a0, roughness: 0.92 }),
  );

  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const eg = new THREE.Group();
    eg.position.set(s * 0.16, 0.17, -0.01);
    eg.rotation.set(-0.08, s * 0.24, -s * 0.32);
    headGroup.add(eg);

    const outerEar = new THREE.Mesh(earGeo, earMat);
    outerEar.position.set(0, 0, -0.02);
    outerEar.castShadow = true;
    outerEar.userData.zone = 'cat';
    eg.add(outerEar);
    b.interactiveMeshes.push(outerEar);

    const innerEar = new THREE.Mesh(earGeo, innerEarMat);
    innerEar.scale.set(0.62, 0.62, 0.35);
    innerEar.position.set(0, 0.02, 0.026);
    innerEar.userData.zone = 'cat';
    eg.add(innerEar);

    ears.push(eg);
  }

  // Two cute tucked cream front paws resting neatly under chin
  for (const s of [-1, 1]) {
    const paw = new THREE.Mesh(sphereGeo, creamMat);
    paw.scale.set(0.22, 0.12, 0.22);
    paw.position.set(0.32 + s * 0.12, 0.068, 0.44);
    paw.castShadow = true;
    paw.userData.zone = 'cat';
    proceduralGroup.add(paw);
    b.interactiveMeshes.push(paw);
  }

  // Smooth curled striped tabby tail wrapping snugly around the front flank
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.56, 0.11, 0.04);
  proceduralGroup.add(tailPivot);

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.03, 0),
    new THREE.Vector3(-0.04, 0.0, 0.24),
    new THREE.Vector3(0.2, -0.01, 0.36),
    new THREE.Vector3(0.52, -0.01, 0.32),
  ]);
  const tailMesh = new THREE.Mesh(
    b.trackGeometry(new THREE.TubeGeometry(tailCurve, 20, 0.078, 10, false)),
    bodyMat,
  );
  tailMesh.castShadow = true;
  tailMesh.userData.zone = 'cat';
  tailPivot.add(tailMesh);
  b.interactiveMeshes.push(tailMesh);

  const tailTip = new THREE.Mesh(sphereGeo, creamMat);
  tailTip.scale.set(0.16, 0.14, 0.16);
  tailTip.position.set(0.54, -0.01, 0.32);
  tailTip.userData.zone = 'cat';
  tailPivot.add(tailTip);
  b.interactiveMeshes.push(tailTip);

  // Floating happy warm hearts/sparkles when petted
  const hearts: Array<{ mesh: THREE.Mesh; offsetX: number; offsetZ: number; delay: number }> = [];
  for (let i = 0; i < 3; i++) {
    const h = b.add(
      -0.12 + i * 0.26,
      0.75,
      0.14 + (i % 2) * 0.14,
      0.11,
      0.11,
      0.11,
      i === 1 ? 0xffc773 : 0xf27d72,
      {
        type: 'ball',
        parent: root,
        emissive: i === 1 ? 0xffb347 : 0xe85f5c,
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0,
        castShadow: false,
        receiveShadow: false,
        uniqueMaterial: true,
      },
    );
    h.visible = false;
    hearts.push({ mesh: h, offsetX: -0.12 + i * 0.26, offsetZ: 0.14 + (i % 2) * 0.14, delay: i * 0.14 });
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
        bodyGroup.scale.set(1, 1, 1);
        headGroup.rotation.set(0.14, 0.18, -0.06);
        tailPivot.rotation.y = 0;
        hearts.forEach(({ mesh }) => {
          mesh.visible = false;
        });
        return;
      }

      const breath = Math.sin(t * 2.0);
      const excite = petTimer > 0 ? Math.min(1, petTimer / 0.5) : 0;

      if (glbSlot.children.length > 0) {
        glbSlot.scale.set(1 + breath * 0.015, 1 + breath * 0.032 + excite * 0.055, 1 + breath * 0.015);
      } else {
        bodyGroup.scale.set(
          1 + breath * 0.015 + excite * Math.sin(t * 9) * 0.018,
          1 + breath * 0.032 + excite * 0.05,
          1 + breath * 0.015,
        );

        headGroup.position.y = 0.25 + excite * 0.065 + breath * 0.008;
        headGroup.rotation.z = -0.06 + excite * Math.sin(t * 6.5) * 0.1;
        headGroup.rotation.x = 0.14 - excite * 0.16;

        const twitch = Math.sin(t * 0.85) > 0.96 ? Math.sin(t * 28) * 0.14 : 0;
        ears[0].rotation.z = 0.32 + twitch + excite * 0.08;
        ears[1].rotation.z = -0.32 - excite * 0.08;

        const tailFreq = excite > 0 ? 7.2 : 1.4;
        const tailAmp = excite > 0 ? 0.18 : 0.05;
        tailPivot.rotation.y = Math.sin(t * tailFreq) * tailAmp;
      }

      const elapsed = 1.9 - petTimer;
      for (const item of hearts) {
        const local = elapsed - item.delay;
        if (petTimer > 0 && local > 0 && local < 1.35) {
          const p = local / 1.35;
          item.mesh.visible = true;
          item.mesh.position.set(
            item.offsetX + Math.sin(p * 6) * 0.06,
            0.68 + p * 0.72,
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
