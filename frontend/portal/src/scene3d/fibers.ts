import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

// Strands sample the exact UV at their root, inheriting the woven pattern,
// tabby markings and baked shadows. They share one draw call per surface.
export function createFibers(surface: THREE.Mesh, low: boolean) {
  const rug = surface.name === 'Shag_Rug';
  const puppy = surface.name.startsWith('zone_dog');
  const head = surface.name === 'zone_dog_head';
  const tail = surface.name === 'zone_dog_tail';
  const budget = puppy ? (head ? 17500 : tail ? 4500 : 21000) : (rug ? 58000 : 29000);
  const count = budget * (low ? .25 : 1);
  const sampler = new MeshSurfaceSampler(surface).build();
  const positions = new Float32Array(count * 9);
  const colors = new Float32Array(count * 9);
  const uvs = new Float32Array(count * 6);
  const root = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const side = new THREE.Vector3();
  const uv = new THREE.Vector2();
  const vertex = new THREE.Vector3();
  const flow = new THREE.Vector3();
  const rand = Math.random;
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    sampler.sample(root, normal, undefined, uv);
    if (normal.y < (rug ? -.05 : -.55)) continue;
    const angle = rand() * Math.PI * 2;
    let length: number;
    if (rug) {
      // Lay the wool down beneath the sleeping cat and vary the tuft angle.
      const distance = Math.hypot((root.x - 1.16) / .48, (root.z - .46) / .33);
      length = (.013 + .026 * rand()) * THREE.MathUtils.smoothstep(distance, .82, 1.14);
      if (length < .001) continue;
      flow.set(.31 * Math.sin(33 * root.z) + .4 * Math.cos(angle), 1, .49 * Math.sin(angle));
    } else if (puppy) {
      // Keep the curls short around the eyes and muzzle. The head faces
      // 0.49 radians to the right of +Z in its own pivot coordinates.
      const face = head && root.x * .47 + root.z * .88 > .121;
      length = (.007 + rand() * .014) * (face ? .38 : tail ? 1.6 : 1);
      flow.copy(normal).multiplyScalar(.83);
      flow.x += .53 * Math.cos(angle) + .24 * Math.sin(119 * root.z);
      flow.z += .53 * Math.sin(angle) + .24 * Math.cos(115 * root.x);
      flow.y += tail ? .43 : -.28;
    } else {
      // The face and front paws need a much shorter coat than the spine.
      const short = root.x < -.18 || root.y < .065;
      length = (short ? .006 : .018) * (.48 + rand() * .8);
      flow.set(short ? -.32 : .86, -.32, .16).addScaledVector(normal, .54);
      flow.x += Math.cos(angle) * .29;
      flow.z += Math.sin(angle) * .34;
    }
    flow.addScaledVector(normal, Math.max(0, .32 - flow.dot(normal))).normalize();
    tip.copy(root).addScaledVector(flow, length);
    const width = (rug ? .0036 : .00185) * (.61 + rand() * .65) * (low ? 1.28 : 1);
    side.set(Math.sin(angle), .17, Math.cos(angle)).cross(flow).normalize().multiplyScalar(width);
    const brightness = .7 + rand() * .72;
    for (let k = 0; k < 3; k++) {
      if (k === 2) vertex.copy(tip);
      else vertex.copy(root).addScaledVector(side, k === 0 ? -1 : 1);
      vertex.toArray(positions, cursor * 3);
      uv.toArray(uvs, cursor * 2);
      const shade = brightness * (k === 2 ? 1.52 : .64);
      colors.fill(shade, cursor * 3, cursor * 3 + 3);
      cursor++;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, cursor * 3), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs.subarray(0, cursor * 2), 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors.subarray(0, cursor * 3), 3));
  const material = new THREE.MeshBasicMaterial({
    map: (surface.material as THREE.MeshBasicMaterial).map,
    vertexColors: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const fibers = new THREE.Mesh(geometry, material);
  fibers.name = rug ? 'Wool' : 'Coat';
  return fibers;
}
