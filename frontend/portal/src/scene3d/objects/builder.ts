import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { StudioZone } from '../types';

export const PALETTE = {
  oak: 0xc58958,
  oakLight: 0xdfa876,
  dark: 0x6f4331,
  walnut: 0x563427,
  ivory: 0xffefd2,
  cream: 0xfff6e5,
  sage: 0x729980,
  sageDark: 0x4b745d,
  clay: 0xcb6847,
  terracotta: 0xd97754,
  ink: 0x2e3846,
  slate: 0x3f4c5e,
  brass: 0xe3b963,
  fur: 0xe68b42,
  furStripe: 0xbc602d,
} as const;

export interface ItemOptions {
  type?: 'box' | 'ball' | 'cyl' | 'cone';
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  castShadow?: boolean;
  receiveShadow?: boolean;
  parent?: THREE.Object3D;
  zone?: StudioZone | null;
  transparent?: boolean;
  opacity?: number;
  uniqueMaterial?: boolean;
}

export class StudioBuilder {
  private readonly sharedGeos = new Map<string, THREE.BufferGeometry>();
  private readonly sharedMats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly extraGeos: THREE.BufferGeometry[] = [];
  private readonly extraMats: THREE.Material[] = [];
  private readonly extraTex: THREE.Texture[] = [];

  readonly zoneGroups = new Map<StudioZone, THREE.Group>();
  readonly interactiveMeshes: THREE.Object3D[] = [];
  readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  trackTexture<T extends THREE.Texture>(tex: T): T {
    this.extraTex.push(tex);
    return tex;
  }

  trackGeometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.extraGeos.push(geo);
    return geo;
  }

  trackMaterial<T extends THREE.Material>(mat: T): T {
    this.extraMats.push(mat);
    return mat;
  }

  getZoneGroup(zone: StudioZone): THREE.Group {
    let g = this.zoneGroups.get(zone);
    if (!g) {
      g = new THREE.Group();
      g.name = `zone:${zone}`;
      g.userData.zone = zone;
      this.zoneGroups.set(zone, g);
      this.scene.add(g);
    }
    return g;
  }

  registerZoneObject(obj: THREE.Object3D, zone: StudioZone) {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.zone = zone;
        if (!this.interactiveMeshes.includes(child)) {
          this.interactiveMeshes.push(child);
        }
      }
    });
  }

  private getGeometry(type: 'box' | 'ball' | 'cyl' | 'cone', w: number, h: number, d: number) {
    const key =
      type === 'box' ? `box:${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}` : type;
    let geo = this.sharedGeos.get(key);
    if (!geo) {
      if (type === 'box') {
        const radius = Math.min(0.052, w / 3.2, h / 3.2, d / 3.2);
        geo = new RoundedBoxGeometry(w, h, d, 2, radius);
      } else if (type === 'ball') {
        geo = new THREE.SphereGeometry(0.5, 22, 16);
      } else if (type === 'cone') {
        geo = new THREE.CylinderGeometry(0.02, 0.5, 1, 28);
      } else {
        geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
      }
      this.sharedGeos.set(key, geo);
    }
    return geo;
  }

  private getMaterial(color: number, opts: ItemOptions): THREE.MeshStandardMaterial {
    const roughness = opts.roughness ?? 0.84;
    const metalness = opts.metalness ?? 0.04;
    const emissive = opts.emissive ?? 0x000000;
    const emissiveIntensity = opts.emissiveIntensity ?? 1;
    const needsUnique =
      opts.uniqueMaterial ||
      Boolean(opts.map) ||
      Boolean(opts.transparent) ||
      emissive !== 0x000000;

    if (needsUnique) {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive,
        emissiveIntensity,
        map: opts.map,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
      });
      this.extraMats.push(mat);
      return mat;
    }

    const key = `${color}:${roughness.toFixed(2)}:${metalness.toFixed(2)}`;
    let mat = this.sharedMats.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.sharedMats.set(key, mat);
    }
    return mat;
  }

  add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    opts: ItemOptions = {},
  ): THREE.Mesh {
    const type = opts.type ?? 'box';
    const geo = this.getGeometry(type, w, h, d);
    const mat = this.getMaterial(color, opts);
    const mesh = new THREE.Mesh(geo, mat);
    if (type !== 'box') {
      mesh.scale.set(w, h, d);
    }
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;

    const targetParent =
      opts.parent ?? (opts.zone ? this.getZoneGroup(opts.zone) : this.scene);
    targetParent.add(mesh);

    if (opts.zone) {
      mesh.userData.zone = opts.zone;
      this.interactiveMeshes.push(mesh);
    }
    return mesh;
  }

  addPlant(
    x: number,
    y: number,
    z: number,
    scale: number,
    parent?: THREE.Object3D,
    zone?: StudioZone | null,
  ) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const targetParent = parent ?? (zone ? this.getZoneGroup(zone) : this.scene);
    targetParent.add(group);

    this.add(0, 0.24 * scale, 0, 0.56 * scale, 0.48 * scale, 0.56 * scale, PALETTE.clay, {
      type: 'cyl',
      parent: group,
      zone,
    });
    this.add(0, 0.47 * scale, 0, 0.64 * scale, 0.12 * scale, 0.64 * scale, 0xe39064, {
      type: 'cyl',
      parent: group,
      zone,
    });
    this.add(0, 0.49 * scale, 0, 0.5 * scale, 0.04 * scale, 0.5 * scale, 0x4b3124, {
      type: 'cyl',
      parent: group,
      zone,
      castShadow: false,
    });

    const leafColors = [PALETTE.sage, 0x44785e, 0x97b867];
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.42;
      const r = 0.29 * scale;
      const leaf = this.add(
        Math.sin(angle) * r,
        (0.84 + (i % 3) * 0.18) * scale,
        Math.cos(angle) * r,
        0.28 * scale,
        (0.9 + (i % 3) * 0.23) * scale,
        0.2 * scale,
        leafColors[i % 3],
        { type: 'ball', parent: group, zone, roughness: 0.78 },
      );
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = angle;
      leaf.rotation.x = 0.66 - (i % 3) * 0.18;
    }
    return group;
  }

  dispose() {
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
    this.extraGeos.forEach((g) => g.dispose());
    this.extraMats.forEach((m) => m.dispose());
    this.extraTex.forEach((t) => t.dispose());
    this.sharedGeos.clear();
    this.sharedMats.clear();
  }
}
