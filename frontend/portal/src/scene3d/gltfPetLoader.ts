import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { StudioBuilder } from './objects/builder';
import type { StudioZone } from './types';

export interface LoadGlbPetOptions {
  url: string;
  targetSize: number;
  rotationY?: number;
  zone: StudioZone;
  builder: StudioBuilder;
  signal?: AbortSignal;
}

/**
 * Safely attempts to load an optional user-supplied binary `.glb` pet model (e.g. `/models/cat.glb`).
 * Verifies the binary `"glTF"` magic bytes first so SPA HTML fallbacks or missing files never log errors.
 * Automatically normalizes scale, centers XZ, grounds `min.y = 0`, enables shadows, and wires click-zone hit testing.
 */
export async function tryLoadGlbPet(opts: LoadGlbPetOptions): Promise<THREE.Group | null> {
  try {
    const res = await fetch(opts.url, { signal: opts.signal });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength < 12) return null;

    // Check binary glTF 2.0 header magic "glTF" (0x67 0x6C 0x54 0x46)
    const header = new Uint8Array(buffer, 0, 4);
    if (header[0] !== 0x67 || header[1] !== 0x6c || header[2] !== 0x54 || header[3] !== 0x46) {
      return null;
    }

    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer, '', resolve, reject);
    });

    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    if (box.isEmpty()) return null;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = opts.targetSize / maxDim;

    const wrapper = new THREE.Group();
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    if (opts.rotationY) {
      wrapper.rotation.y = opts.rotationY;
    }

    model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.zone = opts.zone;
        opts.builder.interactiveMeshes.push(mesh);
        if (mesh.geometry) opts.builder.trackGeometry(mesh.geometry);
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => opts.builder.trackMaterial(m));
        } else if (mesh.material) {
          opts.builder.trackMaterial(mesh.material);
        }
      }
    });

    wrapper.add(model);
    return wrapper;
  } catch {
    return null;
  }
}
