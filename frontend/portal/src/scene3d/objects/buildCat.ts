import * as THREE from 'three';
import { PALETTE, type StudioBuilder } from './builder';

export interface CatHandles {
  root: THREE.Group;
  pet: () => void;
  setVisible: (visible: boolean) => void;
  update: (t: number, dt: number, reducedMotion: boolean) => void;
}

export function buildCat(b: StudioBuilder): CatHandles {
  const zoneGroup = b.getZoneGroup('cat');
  const root = new THREE.Group();
  root.position.set(0.68, 0.11, 1.92);
  zoneGroup.add(root);

  // Breathing body group
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  b.add(0.12, 0.36, 0.02, 1.62, 0.74, 1.08, PALETTE.fur, {
    type: 'ball',
    parent: bodyGroup,
    zone: 'cat',
    roughness: 0.88,
  });
  for (let i = 0; i < 3; i++) {
    b.add(0.11 + i * 0.23, 0.67, 0.05, 0.105, 0.16, 0.48, PALETTE.furStripe, {
      type: 'ball',
      parent: bodyGroup,
      zone: 'cat',
    });
  }

  // Articulated head group
  const headGroup = new THREE.Group();
  headGroup.position.set(-0.46, 0.44, 0.2);
  root.add(headGroup);

  b.add(0, 0, 0, 0.86, 0.78, 0.78, PALETTE.fur, {
    type: 'ball',
    parent: headGroup,
    zone: 'cat',
    roughness: 0.86,
  });

  const ears: THREE.Mesh[] = [];
  for (const d of [-1, 1]) {
    const ear = b.add(d * 0.24, 0.36, -0.01, 0.31, 0.4, 0.28, PALETTE.fur, {
      type: 'cone',
      parent: headGroup,
      zone: 'cat',
    });
    ear.rotation.z = -d * 0.12;
    ears.push(ear);
    // Happy closed eyes
    b.add(d * 0.155, 0.04, 0.36, 0.12, 0.032, 0.04, PALETTE.dark, {
      parent: headGroup,
      zone: 'cat',
    });
    // Rosy cheek blush
    b.add(d * 0.24, -0.04, 0.33, 0.09, 0.055, 0.04, 0xf29f8f, {
      type: 'ball',
      parent: headGroup,
      zone: 'cat',
      castShadow: false,
    });
  }
  // Cute nose
  b.add(0, -0.06, 0.38, 0.105, 0.075, 0.075, PALETTE.dark, {
    type: 'ball',
    parent: headGroup,
    zone: 'cat',
  });

  // Tucked ivory front paws
  for (const d of [-1, 1]) {
    b.add(-0.42 + d * 0.2, 0.15, 0.54, 0.3, 0.19, 0.26, PALETTE.ivory, {
      type: 'ball',
      parent: root,
      zone: 'cat',
    });
  }

  // Articulated wagging tail pivot
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.42, 0.2, 0.44);
  root.add(tailPivot);
  b.add(0.08, 0, 0.02, 1.12, 0.27, 0.33, PALETTE.furStripe, {
    type: 'ball',
    parent: tailPivot,
    zone: 'cat',
  });

  // Floating happy heart/sparkle beads when petted
  const hearts: Array<{ mesh: THREE.Mesh; offsetX: number; offsetZ: number; delay: number }> = [];
  for (let i = 0; i < 3; i++) {
    const h = b.add(
      -0.35 + i * 0.32,
      1.0,
      0.1 + (i % 2) * 0.22,
      0.15,
      0.15,
      0.15,
      i === 1 ? 0xffc773 : 0xf27d72,
      {
        type: 'ball',
        parent: root,
        emissive: i === 1 ? 0xffb347 : 0xe85f5c,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0,
        castShadow: false,
        receiveShadow: false,
        uniqueMaterial: true,
      },
    );
    h.visible = false;
    hearts.push({ mesh: h, offsetX: -0.35 + i * 0.32, offsetZ: 0.1 + (i % 2) * 0.22, delay: i * 0.14 });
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
        headGroup.rotation.set(0, 0, 0);
        tailPivot.rotation.y = 0;
        hearts.forEach(({ mesh }) => {
          mesh.visible = false;
        });
        return;
      }

      // Gentle cozy breathing
      const breath = Math.sin(t * 2.1);
      const excite = petTimer > 0 ? Math.min(1, petTimer / 0.5) : 0;

      bodyGroup.scale.set(
        1 + breath * 0.015 + excite * Math.sin(t * 9) * 0.02,
        1 + breath * 0.032 + excite * 0.05,
        1 + breath * 0.015,
      );

      // Head lifts happily when petted
      headGroup.position.y = 0.44 + excite * 0.07 + breath * 0.01;
      headGroup.rotation.z = excite * Math.sin(t * 6.5) * 0.11;
      headGroup.rotation.x = -excite * 0.14;

      // Occasional cute ear twitch
      const twitch = Math.sin(t * 0.85) > 0.96 ? Math.sin(t * 28) * 0.14 : 0;
      ears[0].rotation.z = 0.12 + twitch + excite * 0.08;
      ears[1].rotation.z = -0.12 - excite * 0.08;

      // Tail swish (faster & livelier when petted)
      const tailFreq = excite > 0 ? 7.5 : 1.5;
      const tailAmp = excite > 0 ? 0.24 : 0.07;
      tailPivot.rotation.y = Math.sin(t * tailFreq) * tailAmp;

      // Floating celebration orbs when petted
      const elapsed = 1.9 - petTimer;
      for (const item of hearts) {
        const local = elapsed - item.delay;
        if (petTimer > 0 && local > 0 && local < 1.35) {
          const p = local / 1.35;
          item.mesh.visible = true;
          item.mesh.position.set(
            item.offsetX + Math.sin(p * 6) * 0.08,
            0.95 + p * 0.82,
            item.offsetZ,
          );
          const s = 0.15 * (0.7 + Math.sin(p * Math.PI) * 0.5);
          item.mesh.scale.set(s, s, s);
          (item.mesh.material as THREE.MeshStandardMaterial).opacity = Math.sin(p * Math.PI) * 0.92;
        } else {
          item.mesh.visible = false;
        }
      }
    },
  };
}
