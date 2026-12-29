import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createContactShadowTexture, createLeafTexture, createWarmGlowTexture } from '../textures';
import type { StudioZone } from '../types';

export const PALETTE = {
  oak: 0xc98b5b,
  oakWarm: 0xd89d6b,
  walnut: 0xa46c43,
  walnutDark: 0x6c4328,
  plaster: 0xf4dec9,
  plasterSide: 0xeed2b8,
  cream: 0xf6ecdc,
  linen: 0xebe0ce,
  olive: 0x64704a,
  oliveSoft: 0x7b885c,
  oliveDark: 0x485235,
  brass: 0xcfa55c,
  charcoal: 0x26292e,
  slate: 0x3b4048,
  leafDeep: 0x527337,
  leafMid: 0x6f9249,
  leafBright: 0x92b45d,
  fur: 0xdc7d3c,
  furLight: 0xf2ba84,
  furStripe: 0x9f491b,
} as const;

export interface ItemOptions {
  type?: 'box' | 'ball' | 'cyl' | 'cone';
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  roughnessMap?: THREE.Texture;
  castShadow?: boolean;
  receiveShadow?: boolean;
  parent?: THREE.Object3D;
  zone?: StudioZone | null;
  transparent?: boolean;
  opacity?: number;
  uniqueMaterial?: boolean;
}

/** Creates a curved organic fiddle/heart leaf BufferGeometry (not a flat ball!) */
function createSculptedLeafGeometry(kind: 'fiddle' | 'heart'): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  if (kind === 'fiddle') {
    // Authentic violin/fiddle-leaf fig blade silhouette
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.2, 0.08, 0.24, 0.26, 0.16, 0.44);
    shape.bezierCurveTo(0.3, 0.62, 0.34, 0.88, 0.14, 0.99);
    shape.bezierCurveTo(0.05, 1.03, -0.05, 1.03, -0.14, 0.99);
    shape.bezierCurveTo(-0.34, 0.88, -0.3, 0.62, -0.16, 0.44);
    shape.bezierCurveTo(-0.24, 0.26, -0.2, 0.08, 0, 0);
  } else {
    // Heart-shaped pothos / ivy leaf
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.28, 0.02, 0.38, 0.34, 0.26, 0.64);
    shape.bezierCurveTo(0.16, 0.84, 0.06, 0.96, 0, 1.02);
    shape.bezierCurveTo(-0.06, 0.96, -0.16, 0.84, -0.26, 0.64);
    shape.bezierCurveTo(-0.38, 0.34, -0.28, 0.02, 0, 0);
  }

  const geo = new THREE.ShapeGeometry(shape, 10);
  // Gently bend the blade along Y & cup across X so light catches realistic leaf curvature!
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const arch = Math.sin(y * Math.PI) * 0.12 - y * y * 0.14;
    const cup = Math.abs(x) * 0.14;
    pos.setZ(i, arch + cup);
  }
  geo.computeVertexNormals();
  return geo;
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

  private readonly contactShadowGeo: THREE.PlaneGeometry;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly warmGlowTex: THREE.CanvasTexture;
  private readonly leafTex: THREE.CanvasTexture;
  private readonly fiddleLeafGeo: THREE.BufferGeometry;
  private readonly heartLeafGeo: THREE.BufferGeometry;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const shadowTex = this.trackTexture(createContactShadowTexture());
    this.contactShadowGeo = this.trackGeometry(new THREE.PlaneGeometry(1, 1));
    this.contactShadowMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.warmGlowTex = this.trackTexture(
      createWarmGlowTexture('rgba(255,244,205,0.85)', 'rgba(255,186,92,0.34)'),
    );
    this.leafTex = this.trackTexture(createLeafTexture());
    this.fiddleLeafGeo = this.trackGeometry(createSculptedLeafGeometry('fiddle'));
    this.heartLeafGeo = this.trackGeometry(createSculptedLeafGeometry('heart'));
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

  /** Soft grounded contact AO decal placed slightly above floor/desk surfaces */
  addContactShadow(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    opacity = 0.7,
    parent?: THREE.Object3D,
  ) {
    const mat =
      opacity === 0.7
        ? this.contactShadowMat
        : this.trackMaterial(
            new THREE.MeshBasicMaterial({
              map: this.contactShadowMat.map,
              transparent: true,
              opacity,
              depthWrite: false,
            }),
          );
    const mesh = new THREE.Mesh(this.contactShadowGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(w, d, 1);
    mesh.renderOrder = 1;
    (parent ?? this.scene).add(mesh);
    return mesh;
  }

  /** Soft additive golden halation sprite for warm lamps, PC tower, and glowing cube */
  addGlowHalo(x: number, y: number, z: number, scale: number, opacity = 0.45): THREE.Sprite {
    const mat = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: this.warmGlowTex,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(scale, scale, 1);
    this.scene.add(sprite);
    return sprite;
  }

  private getGeometry(type: 'box' | 'ball' | 'cyl' | 'cone', w: number, h: number, d: number) {
    const key =
      type === 'box' ? `box:${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}` : type;
    let geo = this.sharedGeos.get(key);
    if (!geo) {
      if (type === 'box') {
        const radius = Math.min(0.055, w / 3.2, h / 3.2, d / 3.2);
        geo = new RoundedBoxGeometry(w, h, d, 3, radius);
      } else if (type === 'ball') {
        geo = new THREE.SphereGeometry(0.5, 26, 20);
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
    const roughness = opts.roughness ?? 0.8;
    const metalness = opts.metalness ?? 0.04;
    const emissive = opts.emissive ?? 0x000000;
    const emissiveIntensity = opts.emissiveIntensity ?? 1;
    const needsUnique =
      opts.uniqueMaterial ||
      Boolean(opts.map) ||
      Boolean(opts.bumpMap) ||
      Boolean(opts.roughnessMap) ||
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
        bumpMap: opts.bumpMap,
        bumpScale: opts.bumpScale ?? 0.02,
        roughnessMap: opts.roughnessMap,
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

  /** Lush trailing pothos / ivy with real curved heart-shaped veined leaves & slender stems */
  addTrailingVine(
    x: number,
    y: number,
    z: number,
    drapeDepth: number,
    spread: number,
    parent?: THREE.Object3D,
    zone?: StudioZone | null,
  ) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const targetParent = parent ?? (zone ? this.getZoneGroup(zone) : this.scene);
    targetParent.add(group);

    const leafMats = [PALETTE.leafDeep, PALETTE.leafMid, PALETTE.leafBright].map((c) =>
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: c,
          map: this.leafTex,
          roughness: 0.45,
          metalness: 0.04,
          side: THREE.DoubleSide,
        }),
      ),
    );
    const stemMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x455c30, roughness: 0.78 }),
    );

    // Rich bushy crown of heart-shaped leaves
    for (let i = 0; i < 24; i++) {
      const a = i * 2.39;
      const r = 0.08 + (i % 5) * 0.1 * spread;
      const leaf = new THREE.Mesh(this.heartLeafGeo, leafMats[i % 3]);
      const sc = 0.24 + (i % 3) * 0.06;
      leaf.scale.set(sc, sc, sc);
      leaf.position.set(Math.cos(a) * r, 0.04 + (i % 4) * 0.1, Math.sin(a) * r * 0.72);
      leaf.rotation.set(0.75 + (i % 3) * 0.22, a, (i % 2 === 0 ? 1 : -1) * 0.3);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      if (zone) {
        leaf.userData.zone = zone;
        this.interactiveMeshes.push(leaf);
      }
      group.add(leaf);
    }

    // 4 organic curved draping vine tendrils with leaves along each curve
    for (let strand = 0; strand < 4; strand++) {
      const sx = (strand - 1.5) * 0.22 * spread;
      const sz = 0.18 + (strand % 2) * 0.08;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.4, 0.12, 0.04),
        new THREE.Vector3(sx * 0.85, -drapeDepth * 0.25, sz + 0.06),
        new THREE.Vector3(sx + Math.sin(strand * 1.7) * 0.12, -drapeDepth * 0.62, sz + 0.02),
        new THREE.Vector3(sx - Math.cos(strand * 1.3) * 0.08, -drapeDepth, sz + 0.08),
      ]);
      const tube = new THREE.Mesh(
        this.trackGeometry(new THREE.TubeGeometry(curve, 12, 0.014, 5, false)),
        stemMat,
      );
      group.add(tube);

      const leafSteps = 7;
      for (let s = 1; s <= leafSteps; s++) {
        const pt = curve.getPoint(s / leafSteps);
        const leaf = new THREE.Mesh(this.heartLeafGeo, leafMats[(s + strand) % 3]);
        const sc = (0.26 - (s / leafSteps) * 0.07) * (0.9 + (s % 2) * 0.18);
        leaf.scale.set(sc, sc, sc);
        leaf.position.copy(pt);
        leaf.rotation.set(1.35 + (s % 2) * 0.35, (s % 2 === 0 ? 1 : -1) * 0.65 + strand * 0.3, 0.25);
        leaf.castShadow = true;
        if (zone) {
          leaf.userData.zone = zone;
          this.interactiveMeshes.push(leaf);
        }
        group.add(leaf);
      }
    }
    return group;
  }

  /** Tall sculptural Fiddle-Leaf Fig tree with curved branches & glossy fiddle-shaped leaves */
  addFiddleLeafFig(x: number, y: number, z: number, potTex: THREE.Texture) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    this.scene.add(group);

    this.addContactShadow(0, 0.008, 0, 1.25, 1.25, 0.52, group);

    // Sleek 4-legged mid-century oak plant stand
    for (const dx of [-0.28, 0.28]) {
      for (const dz of [-0.28, 0.28]) {
        this.add(dx, 0.4, dz, 0.062, 0.8, 0.062, PALETTE.oak, { parent: group, roughness: 0.62 });
      }
    }
    this.add(0, 0.46, 0, 0.6, 0.055, 0.055, PALETTE.oak, { parent: group });
    this.add(0, 0.46, 0, 0.055, 0.055, 0.6, PALETTE.oak, { parent: group });

    // Tall speckled cream ceramic cylinder pot
    this.add(0, 0.86, 0, 0.72, 0.72, 0.72, 0xffffff, {
      type: 'cyl',
      map: potTex,
      parent: group,
      roughness: 0.68,
    });
    this.add(0, 1.21, 0, 0.64, 0.04, 0.64, 0x452d1e, {
      type: 'cyl',
      parent: group,
      castShadow: false,
    });

    // Organic curved woody trunk & secondary branches via TubeGeometry
    const barkMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.85 }),
    );
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.18, 0),
      new THREE.Vector3(-0.04, 1.65, 0.03),
      new THREE.Vector3(0.05, 2.22, -0.02),
      new THREE.Vector3(-0.02, 2.75, 0.04),
    ]);
    const branchLeft = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, 1.72, 0.02),
      new THREE.Vector3(-0.26, 2.08, 0.14),
      new THREE.Vector3(-0.44, 2.42, 0.2),
    ]);
    const branchRight = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.03, 1.92, -0.01),
      new THREE.Vector3(0.28, 2.24, -0.1),
      new THREE.Vector3(0.46, 2.52, -0.12),
    ]);
    for (const [curve, rad] of [
      [trunkCurve, 0.04],
      [branchLeft, 0.026],
      [branchRight, 0.024],
    ] as const) {
      const m = new THREE.Mesh(
        this.trackGeometry(new THREE.TubeGeometry(curve, 14, rad, 7, false)),
        barkMat,
      );
      m.castShadow = true;
      group.add(m);
    }

    // 18 broad waxy fiddle-shaped curved leaves filling the left-front corner richly!
    const leafMats = [PALETTE.leafDeep, PALETTE.leafMid, PALETTE.leafBright].map((c) =>
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: c,
          map: this.leafTex,
          roughness: 0.36,
          metalness: 0.06,
          side: THREE.DoubleSide,
        }),
      ),
    );

    const leafSpecs: Array<[number, number, number, number, number, number]> = [
      // [x, y, z, scale, pitch, yaw]
      [0.0, 2.76, 0.04, 0.72, 0.55, 0.2],
      [0.08, 2.66, -0.06, 0.78, 0.85, 2.4],
      [-0.08, 2.62, 0.08, 0.76, 0.9, -1.2],
      [0.18, 2.52, 0.14, 0.82, 1.05, 0.7],
      [-0.22, 2.46, 0.18, 0.84, 1.12, -0.6],
      [0.36, 2.48, -0.1, 0.86, 1.1, 1.55],
      [-0.4, 2.38, 0.16, 0.84, 1.15, -1.75],
      [0.14, 2.32, -0.22, 0.78, 1.05, 2.9],
      [-0.16, 2.26, -0.18, 0.76, 1.1, -2.5],
      [0.32, 2.22, 0.16, 0.82, 1.2, 0.95],
      [-0.32, 2.16, 0.24, 0.8, 1.22, -0.95],
      [0.42, 2.12, -0.04, 0.78, 1.26, 1.85],
      [-0.42, 2.04, -0.08, 0.76, 1.25, -2.1],
      [0.06, 2.02, 0.28, 0.78, 1.24, 0.12],
      [0.24, 1.88, 0.2, 0.74, 1.32, 0.72],
      [-0.24, 1.84, 0.18, 0.74, 1.34, -0.78],
      [0.28, 1.76, -0.18, 0.7, 1.35, 2.35],
      [-0.22, 1.72, -0.16, 0.68, 1.35, -2.45],
    ];
    leafSpecs.forEach(([lx, ly, lz, sc, pitch, yaw], idx) => {
      const leaf = new THREE.Mesh(this.fiddleLeafGeo, leafMats[idx % 3]);
      leaf.position.set(lx, ly, lz);
      leaf.scale.set(sc, sc, sc);
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = yaw;
      leaf.rotation.x = pitch;
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      group.add(leaf);
    });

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
