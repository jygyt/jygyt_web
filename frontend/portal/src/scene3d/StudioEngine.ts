import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { StudioLight } from './studioLight';
import { StudioWeather } from './StudioWeather';
import { createFibers } from './fibers';
import { StudioAudio } from './audio';
import { CameraRig } from './camera/CameraRig';
import {
  createCodeMonitorTexture,
  createPortfolioMonitorTexture,
  createWarmGlowTexture,
} from './textures';
import {
  STUDIO_CALLOUT_PINS,
  STUDIO_ZONES,
  resolveTimePhase,
  type HoverInfo,
  type ProjectedCallout,
  type QualityTier,
  type StudioCallbacks,
  type StudioLiveData,
  type StudioZone,
  type TimeMode,
  type TimePhase,
  type WeatherKind,
} from './types';

const ZONE_NAME_PREFIXES: Array<[string, StudioZone]> = [
  ['zone_monitor', 'monitor'],
  ['zone_laptop', 'laptop'],
  ['zone_bookshelf', 'bookshelf'],
  ['zone_phone', 'phone'],
  ['zone_frame', 'frame'],
  ['zone_card', 'card'],
  ['zone_window', 'window'],
  ['zone_speaker', 'speaker'],
  ['zone_keyboard', 'keyboard'],
  ['zone_cat', 'cat'],
  ['zone_dog', 'dog'],
];

interface MoverGroup {
  zone: StudioZone;
  items: Array<{ obj: THREE.Object3D; baseY: number; baseZ: number }>;
  liftY: number;
  pullZ: number;
}

const LIFT_AMOUNTS: Partial<Record<StudioZone, { y: number; z: number }>> = {
  monitor: { y: 0.025, z: 0 },
  laptop: { y: 0.026, z: 0 },
  bookshelf: { y: 0.012, z: 0.055 }, // Single book slides gently forward out of shelf!
  phone: { y: 0.026, z: 0 },
  frame: { y: 0.016, z: 0 },
  card: { y: 0.028, z: 0 },
  speaker: { y: 0.03, z: 0 },
  keyboard: { y: 0.022, z: 0 },
  cat: { y: 0.018, z: 0 },
  dog: { y: 0.022, z: 0 },
};

const PHASE_ROOM_TINTS: Record<TimePhase, THREE.Color> = {
  day: new THREE.Color(0xffffff),
  sunset: new THREE.Color(0xffd2b3),
  night: new THREE.Color(0x7481a1),
};

const PHASE_WINDOW_TINTS: Record<TimePhase, THREE.Color> = {
  day: new THREE.Color(0xffffff),
  sunset: new THREE.Color(0xffa675),
  night: new THREE.Color(0x344c73),
};

function detectQualityTier(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const cores = navigator.hardwareConcurrency ?? 8;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  if (reduced || cores <= 4 || mem <= 4) return 'low';
  return 'high';
}

export class StudioEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly rig: CameraRig;
  private readonly audio: StudioAudio;
  private readonly callbacks: StudioCallbacks;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();

  private readonly quality: QualityTier;
  private readonly reducedMotion: boolean;
  private readonly observer: ResizeObserver;
  private readonly loadAbort = new AbortController();

  private readonly portfolioTex: THREE.CanvasTexture;
  private readonly sun: StudioLight;
  private readonly weather: StudioWeather;
  private readonly roomTint = new THREE.Color();
  private readonly modelTextures = new Set<THREE.Texture>();
  private readonly codeTex: THREE.CanvasTexture;
  private readonly warmGlowTex: THREE.CanvasTexture;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  private readonly interactiveMeshes: THREE.Object3D[] = [];
  private readonly moverGroups = new Map<string, MoverGroup>();
  private readonly roomTintMats: THREE.MeshBasicMaterial[] = [];
  private windowBackdropMat: THREE.MeshBasicMaterial | null = null;

  private readonly glowHalos: THREE.Sprite[] = [];
  private readonly steamPuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  private readonly speakerWaves: THREE.Mesh[] = [];
  private readonly starMeshes: THREE.Mesh[] = [];
  private readonly petHearts: Array<{ mesh: THREE.Mesh; ox: number; oy: number; oz: number; delay: number }> = [];

  private catObj: THREE.Object3D | null = null;
  private dogObj: THREE.Object3D | null = null;
  private catBaseY = 0;
  private dogHead: THREE.Object3D | null = null;
  private dogTail: THREE.Object3D | null = null;
  private catPetTimer = 0;
  private dogPetTimer = 0;
  private heartOrigin = new THREE.Vector3(0, 0, 0);
  private heartTimer = 0;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private paused = false;
  private disposed = false;

  private timeMode: TimeMode = 'auto';
  private activePhase: TimePhase = resolveTimePhase('auto');
  private audioPlaying = false;
  private catVisible = true;
  private phaseCheckTimer = 0;
  private hoveredZone: StudioZone | null = null;
  private hoveredMoverKey: string | null = null;
  private lastHoverPayload: HoverInfo | null = null;
  private lastCalloutsHash = '';

  private activePointers = new Map<number, { x: number; y: number }>();
  private dragPointerId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragOriginAzimuth = 0;
  private dragOriginElevation = 0;
  private dragMoved = false;
  private pinchStartDist = 0;
  private pinchStartZoom = 1;

  constructor(
    canvas: HTMLCanvasElement,
    initialData: StudioLiveData,
    callbacks: StudioCallbacks,
  ) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.quality = detectQualityTier();
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: this.quality === 'high',
      powerPreference: 'high-performance',
    });
    const dprCap = this.quality === 'high' ? 2.0 : 1.35;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Baked Cycles AgX sRGB atlases must NOT be double tone-mapped!
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    this.rig = new CameraRig();
    this.weather = new StudioWeather(this.scene, this.quality === 'low', this.reducedMotion);
    this.sun = new StudioLight(this.quality === 'low');
    this.audio = new StudioAudio();

    this.portfolioTex = createPortfolioMonitorTexture(initialData);
    this.codeTex = createCodeMonitorTexture(initialData);
    this.warmGlowTex = createWarmGlowTexture('rgba(255,244,205,0.85)', 'rgba(255,186,92,0.34)');

    this.buildDynamicFxLayers();
    void this.loadBakedStudioGlb();

    this.observer = new ResizeObserver(() => this.handleResize());
    this.observer.observe(canvas);
    this.handleResize();

    this.bindEvents();
    this.startLoop();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.ownedMats.push(m);
    return m;
  }

  private addMoverItem(moverKey: string, zone: StudioZone, obj: THREE.Object3D) {
    const spec = LIFT_AMOUNTS[zone];
    if (!spec) return;
    obj.userData.moverKey = moverKey;
    let group = this.moverGroups.get(moverKey);
    if (!group) {
      group = { zone, items: [], liftY: spec.y, pullZ: spec.z };
      this.moverGroups.set(moverKey, group);
    }
    if (!group.items.some((item) => item.obj === obj)) {
      group.items.push({ obj, baseY: obj.position.y, baseZ: obj.position.z });
    }
  }

  // Anchor the contact shadow and light through the blinds to the floor.
  // The footprint follows the walnut base during rotation and zoom.
  private addFloorShadow() {
    const material = this.trackMat(new THREE.ShaderMaterial({
      uniforms: { sunlight: this.sun.strength },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 floorPosition;
        void main() {
          floorPosition = vec2(position.x, -position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 floorPosition;
        uniform float sunlight;
        float edgeDistance(vec2 p) {
          return length(max(abs(p) - vec2(2.45, 1.98), vec2(0.0)));
        }
        void main() {
          vec2 p = floorPosition;
          float contact = edgeDistance(p);
          float castDistance = edgeDistance(p - vec2(0.27, 0.0));
          float shade = 0.34 * exp(-18.0 * contact) + 0.29 * exp(-2.8 * castDistance);
          float window = smoothstep(1.96, 2.4, p.y) * (1.0 - smoothstep(2.5, 3.6, p.y));
          float slats = smoothstep(-0.45, 0.92, cos(19.0 * (p.y - p.x * 0.55)));
          float left = window * slats * exp(-9.0 * pow(abs(p.x + 1.36), 2.0));
          vec2 offset = p - vec2(3.14, 0.55);
          float right = exp(-13.0 * offset.x * offset.x - 24.0 * offset.y * offset.y);
          float light = (left * 0.46 + right * slats * 0.52) * sunlight;
          float alpha = shade * (1.0 - light) + light;
          vec3 tint = mix(vec3(0.15, 0.045, 0.022), vec3(0.34, 0.135, 0.06), sunlight);
          gl_FragColor = vec4(mix(tint, vec3(1.0, 0.94, 0.73), light / max(0.0001, alpha)), alpha);
        }
      `,
    }));
    const plane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(10, 9)), material);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(0.04, -0.188, -0.02);
    plane.renderOrder = -1;
    this.scene.add(plane);
  }

  private buildDynamicFxLayers() {
    const isLow = this.quality === 'low';

    // Warm additive glow halos for mushroom lamp, PC amber interior, and `</>` bookshelf cube
    const haloSpecs: Array<[number, number, number, number]> = [
      [0.84, 1.28, -0.89, 0.81], // Mushroom glass lamp dome
      [-1.89, 0.30, -0.045, 0.62], // PC tower amber glass
      [1.90, 1.25, -1.54, 0.65], // Glowing `</>` bookshelf cube
    ];
    for (const [x, y, z, s] of haloSpecs) {
      const mat = this.trackMat(
        new THREE.SpriteMaterial({
          map: this.warmGlowTex,
          transparent: true,
          opacity: 0.25,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const sp = new THREE.Sprite(mat);
      sp.position.set(x, y, z);
      sp.scale.set(s, s, 1);
      this.scene.add(sp);
      this.glowHalos.push(sp);
    }

    // Gentle rising coffee steam above ceramic mug ([0.58, 1.04, -0.7])
    const puffGeo = this.trackGeo(new THREE.SphereGeometry(0.5, 12, 10));
    const puffCount = isLow ? 3 : 5;
    for (let i = 0; i < puffCount; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfff8ee,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.position.set(0.58, 1.04 + i * 0.07, -0.7);
      this.scene.add(mesh);
      this.steamPuffs.push({ mesh, baseX: 0.58, baseY: 1.04, baseZ: -0.7, phase: i * 1.25 });
    }

    // Subtle floating sound rings above headphones ([-1.92, 1.28, -0.34]) when audio is enabled
    const ringGeo = this.trackGeo(new THREE.TorusGeometry(0.11, 0.008, 8, 24));
    for (let i = 0; i < 2; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffd27a,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(-1.92, 1.3 + i * 0.1, -0.34);
      this.scene.add(ring);
      this.speakerWaves.push(ring);
    }

    // Night twinkling stars inside the left window cutout (x = -2.24, y ∈ [0.85, 1.55], z ∈ [-1.15, +1.15])
    const starGeo = this.trackGeo(new THREE.SphereGeometry(0.022, 8, 8));
    const starCoords: Array<[number, number]> = [
      [1.36, -0.82],
      [1.18, -0.35],
      [1.42, 0.25],
      [1.22, 0.78],
      [0.98, 0.94],
      [1.46, -0.58],
      [1.06, 0.48],
      [1.32, -0.05],
    ];
    for (const [sy, sz] of starCoords) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({ color: 0xfff8dc, transparent: true, opacity: 0.9 }),
      );
      const star = new THREE.Mesh(starGeo, mat);
      star.position.set(-2.24, sy, sz);
      star.visible = false;
      this.scene.add(star);
      this.starMeshes.push(star);
    }

    // Floating hearts when petting the cat or dog
    const heartGeo = this.trackGeo(new THREE.SphereGeometry(0.036, 12, 10));
    for (let i = 0; i < 3; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xffcb74 : 0xf48272,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const h = new THREE.Mesh(heartGeo, mat);
      h.visible = false;
      this.scene.add(h);
      this.petHearts.push({
        mesh: h,
        ox: -0.14 + i * 0.14,
        oy: 0.42,
        oz: (i % 2) * 0.08,
        delay: i * 0.13,
      });
    }
  }

  private async loadBakedStudioGlb() {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync('/models/studio.glb?v=puppy-1', (evt) => {
        if (!this.disposed && evt.total > 0) {
          this.callbacks.onLoadProgress?.(Math.min(0.96, evt.loaded / evt.total));
        }
      });
      if (this.disposed || this.loadAbort.signal.aborted) return;

      const root = gltf.scene;
      this.sun.capture(this.renderer, root);
      this.scene.add(root);
      this.addFloorShadow();

      const textiles: THREE.Mesh[] = [];
      const seenTintMats = new Set<THREE.Material>();

      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const name = mesh.name || '';

        // Convert baked glTF materials cleanly to MeshBasicMaterial so Cycles sRGB colors render 1:1
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        // Blender may export a baked texture as emission or as an unlit base color.
        const baked = srcMat as THREE.MeshStandardMaterial;
        const srcMap = baked.map ?? baked.emissiveMap ?? null;
        if (srcMap) {
          srcMap.colorSpace = THREE.SRGBColorSpace;
          srcMap.anisotropy = 8;
        }

        this.ownedGeos.push(mesh.geometry);
        if (srcMap) this.modelTextures.add(srcMap);
        if (srcMap && (name === 'zone_monitor_left_screen' || name === 'zone_monitor_right_screen')) {
          const left = name === 'zone_monitor_left_screen';
          const live = left ? this.portfolioTex : this.codeTex;
          const material = this.trackMat(new THREE.MeshBasicMaterial({
            map: live, toneMapped: false,
          }));
          mesh.material = material;
          mesh.userData.zone = 'monitor';
          this.interactiveMeshes.push(mesh);
          this.addMoverItem(left ? 'zone_monitor_left' : 'zone_monitor_right', 'monitor', mesh);
          return;
        }

        const isGlow =
          name === 'Glow_Lamp' ||
          name === 'Glow_PC' ||
          name === 'zone_phone' ||
          srcMat?.name === 'Mat_Lights';
        const isWindowBg = name === 'zone_window_backdrop';

        if (isWindowBg) {
          const m = this.trackMat(
            new THREE.MeshBasicMaterial({ map: srcMap, side: THREE.DoubleSide, toneMapped: false }),
          );
          mesh.material = m;
          this.windowBackdropMat = m;
          this.weather.bindWindow(m);
        } else if (isGlow) {
          const m = this.trackMat(new THREE.MeshBasicMaterial({ map: srcMap, side: THREE.DoubleSide, toneMapped: false }));
          mesh.material = m;
        } else if (srcMat) {
          // Reuse one MeshBasicMaterial per original baked atlas material for fast batching & Day/Sunset/Night tinting
          let basic = (srcMat.userData as { _bakedBasic?: THREE.MeshBasicMaterial })._bakedBasic;
          if (!basic) {
            basic = this.trackMat(new THREE.MeshBasicMaterial({ map: srcMap, side: THREE.DoubleSide, toneMapped: false }));
            (srcMat.userData as { _bakedBasic?: THREE.MeshBasicMaterial })._bakedBasic = basic;
          }
          mesh.material = basic;
          if (!seenTintMats.has(basic)) {
            this.sun.bind(basic);
            seenTintMats.add(basic);
            this.roomTintMats.push(basic);
          }
        }

        if (name === 'zone_cat' || name === 'Shag_Rug' ||
            name === 'zone_dog' || name === 'zone_dog_head' || name === 'zone_dog_tail') {
          textiles.push(mesh);
        }

        // 2. Wire interactive hit-testing zones & per-item hover movers (each book/box/monitor moves independently!)
        if (name === 'Glow_PC' || name === 'zone_laptop_pc') {
          mesh.userData.zone = 'laptop';
          this.interactiveMeshes.push(mesh);
          return;
        }
        for (const [prefix, zone] of ZONE_NAME_PREFIXES) {
          if (name === prefix || name.startsWith(`${prefix}_`)) {
            mesh.userData.zone = zone;
            this.interactiveMeshes.push(mesh);
            if (zone !== 'window' && zone !== 'cat' && zone !== 'dog') {
              // Each book (`zone_bookshelf_book_XX`), olive box (`zone_laptop_0/1`), or monitor (`zone_monitor_left/right`) has its own moverKey!
              this.addMoverItem(name, zone, mesh);
            }
            if (zone === 'cat' && name === 'zone_cat') {
              this.catObj = mesh;
              this.catBaseY = mesh.position.y;
              mesh.visible = this.catVisible;
            }
            if (zone === 'dog' && name === 'zone_dog') {
              this.dogObj = mesh;
            }
            break;
          }
        }
      });

      // The lightmap export keeps four independent pivots. Reparent only
      // after traversal, preserving their world transforms and hit targets.
      if (this.dogObj) {
        this.dogHead = root.getObjectByName('zone_dog_head') ?? null;
        this.dogTail = root.getObjectByName('zone_dog_tail') ?? null;
        const face = root.getObjectByName('zone_dog_face');
        if (this.dogHead) {
          this.dogObj.attach(this.dogHead);
          if (face) this.dogHead.attach(face);
        }
        if (this.dogTail) this.dogObj.attach(this.dogTail);
      }

      for (const surface of textiles) {
        const fibers = createFibers(surface, this.quality === 'low');
        this.trackGeo(fibers.geometry);
        this.roomTintMats.push(this.trackMat(fibers.material));
        this.sun.bind(fibers.material);
        surface.add(fibers);
      }
      this.applyPhaseImmediate(this.activePhase);
      this.callbacks.onLoadProgress?.(1);
      this.emitCallouts(true);
      this.renderer.render(this.scene, this.rig.camera);
    } catch {
      if (!this.disposed) this.callbacks.onLoadError?.();
    }
  }

  private applyPhaseImmediate(phase: TimePhase) {
    this.sun.strength.value = phase === 'night' ? 0 : phase === 'sunset' ? .78 : 1;
    this.sun.lamp.value = phase === 'night' ? 1 : phase === 'sunset' ? .38 : 0;
    const roomTint = PHASE_ROOM_TINTS[phase];
    for (const m of this.roomTintMats) {
      m.color.copy(roomTint);
    }
    if (this.windowBackdropMat) {
      this.windowBackdropMat.color.copy(PHASE_WINDOW_TINTS[phase]);
    }
    const haloOp = phase === 'night' ? 0.62 : phase === 'sunset' ? 0.32 : 0.045;
    for (const sp of this.glowHalos) {
      sp.material.opacity = haloOp;
    }
  }

  getQualityTier(): QualityTier {
    return this.quality;
  }

  setTimeMode(mode: TimeMode) {
    this.timeMode = mode;
    const nextPhase = resolveTimePhase(mode);
    if (nextPhase !== this.activePhase) {
      this.activePhase = nextPhase;
      this.callbacks.onPhaseChange?.(nextPhase);
    }
  }

  setWeather(weather: WeatherKind) {
    this.weather.setWeather(weather);
    this.audio.setWeather(weather);
  }

  setAudioEnabled(enabled: boolean): boolean {
    const actual = this.audio.setEnabled(enabled);
    this.audioPlaying = actual;
    if (!actual) {
      for (const ring of this.speakerWaves) {
        (ring.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }
    return actual;
  }

  setCatVisible(visible: boolean) {
    this.catVisible = visible;
    if (this.catObj) this.catObj.visible = visible;
  }

  petCat() {
    this.catPetTimer = 1.8;
    this.heartOrigin.set(1.16, 0.32, 0.46);
    this.heartTimer = 1.6;
    this.audio.playPurr();
  }

  petDog() {
    if (!this.dogObj) return;
    this.dogPetTimer = 1.8;
    (this.dogHead ?? this.dogObj).getWorldPosition(this.heartOrigin);
    this.heartOrigin.y += .19;
    this.heartTimer = 1.6;
    this.audio.playPuppyChime();
  }

  focusZone(zone: StudioZone | null) {
    this.rig.focusZone(zone);
    if (zone) {
      this.audio.playFocus();
    }
  }

  resetView() {
    this.rig.resetView();
    this.audio.playClick();
  }

  updateLiveData(data: StudioLiveData) {
    createPortfolioMonitorTexture(data, this.portfolioTex);
    createCodeMonitorTexture(data, this.codeTex);
  }

  private handleResize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    this.weather.resize(w, h);
    this.emitCallouts(true);
    this.renderer.render(this.scene, this.rig.camera);
  }

  private emitCallouts(force = false) {
    if (!this.callbacks.onCalloutsUpdate) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    const compactScale = Math.min(w / 1672, h / 941);
    const projected: ProjectedCallout[] = [];
    let hash = '';

    for (const [index, pin] of STUDIO_CALLOUT_PINS.entries()) {
      this.tempVec.set(pin.anchor3d[0], pin.anchor3d[1], pin.anchor3d[2]);
      this.tempVec.project(this.rig.camera);
      const ax = (this.tempVec.x * 0.5 + 0.5) * w;
      const ay = (-this.tempVec.y * 0.5 + 0.5) * h;
      // Distribute the three labels above the model on narrow touch screens.
      const margin = w >= 1024 ? 92 : 60;
      const px = w < 590
        ? (index + 0.5) * w / 3
        : THREE.MathUtils.clamp(ax + pin.offsetPx[0] * compactScale, margin, w - margin);
      const py = w < 590
        ? Math.max(96, h / 2 - w * 0.36 - (index === 1 ? 40 : 0))
        : THREE.MathUtils.clamp(ay + pin.offsetPx[1] * compactScale, 92, h - 110);
      projected.push({
        id: pin.id,
        label: pin.label,
        icon: pin.icon,
        anchorX: ax,
        anchorY: ay,
        pillX: px,
        pillY: py,
      });
      hash += `${ax.toFixed(1)},${ay.toFixed(1)}|`;
    }

    if (force || hash !== this.lastCalloutsHash) {
      this.lastCalloutsHash = hash;
      this.callbacks.onCalloutsUpdate(projected);
    }
  }

  private pickHit(clientX: number, clientY: number): { zone: StudioZone; moverKey: string | null } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(this.ndc, this.rig.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      let visible = true;
      while (cur) {
        if (!cur.visible) {
          visible = false;
          break;
        }
        cur = cur.parent;
      }
      if (!visible) continue;
      const z = hit.object.userData.zone as StudioZone | undefined;
      if (z) {
        return { zone: z, moverKey: (hit.object.userData.moverKey as string | undefined) ?? null };
      }
    }
    return null;
  }

  private emitHoverTooltip(zone: StudioZone | null) {
    if (!zone) {
      if (this.lastHoverPayload !== null) {
        this.lastHoverPayload = null;
        this.callbacks.onHoverChange(null);
      }
      return;
    }
    const def = STUDIO_ZONES[zone];
    this.tempVec.set(def.tooltipAnchor[0], def.tooltipAnchor[1], def.tooltipAnchor[2]);
    this.tempVec.project(this.rig.camera);
    const x = (this.tempVec.x * 0.5 + 0.5) * this.canvas.clientWidth;
    const y = (-this.tempVec.y * 0.5 + 0.5) * this.canvas.clientHeight;
    const prev = this.lastHoverPayload;
    if (
      !prev ||
      prev.zone !== zone ||
      Math.abs(prev.x - x) > 1.2 ||
      Math.abs(prev.y - y) > 1.2
    ) {
      const next: HoverInfo = { zone, label: def.label, hint: def.hint, x, y };
      this.lastHoverPayload = next;
      this.callbacks.onHoverChange(next);
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.rig.beginDrag();
      this.dragPointerId = e.pointerId;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragOriginAzimuth = this.rig.getTargetAzimuth();
      this.dragOriginElevation = this.rig.getTargetElevation();
      this.dragMoved = false;
      this.canvas.style.cursor = 'grabbing';
    } else if (this.activePointers.size === 2) {
      this.dragMoved = true;
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.pinchStartZoom = this.rig.getTargetZoom();
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2 && this.pinchStartDist > 0) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.rig.setZoomAbsolute(this.pinchStartZoom * (dist / this.pinchStartDist));
        return;
      }

      if (this.dragPointerId === e.pointerId) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.hypot(dx, dy) > 5) {
          this.dragMoved = true;
        }
        this.rig.setOrbitAbsolute(
          this.dragOriginAzimuth - dx * 0.0052,
          this.dragOriginElevation + dy * 0.0026,
        );
      }
      return;
    }

    if (e.pointerType !== 'touch') {
      const hit = this.pickHit(e.clientX, e.clientY);
      this.hoveredZone = hit?.zone ?? null;
      this.hoveredMoverKey = hit?.moverKey ?? null;
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      this.emitHoverTooltip(this.hoveredZone);
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const wasSingleClick = this.dragPointerId === e.pointerId && !this.dragMoved;
    this.activePointers.delete(e.pointerId);
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
    }
    if (this.activePointers.size < 2) {
      this.pinchStartDist = 0;
    }
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    if (this.activePointers.size === 0) {
      this.rig.endDrag();
    }

    if (wasSingleClick) {
      const hit = this.pickHit(e.clientX, e.clientY);
      if (hit) {
        this.audio.playClick();
        this.callbacks.onSelectZone(hit.zone);
      } else if (this.rig.getFocusedZone()) {
        this.rig.focusZone(null);
      }
    }

    this.canvas.style.cursor = this.hoveredZone ? 'pointer' : 'grab';
  };

  private onPointerLeave = () => {
    this.hoveredZone = null;
    this.hoveredMoverKey = null;
    this.emitHoverTooltip(null);
    if (this.activePointers.size === 0) {
      this.rig.freezeAtCurrent();
    }
  };

  private onWindowBlur = () => {
    this.activePointers.clear();
    this.dragPointerId = null;
    this.pinchStartDist = 0;
    this.hoveredZone = null;
    this.hoveredMoverKey = null;
    this.emitHoverTooltip(null);
    this.rig.freezeAtCurrent();
    this.canvas.style.cursor = 'grab';
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.rig.adjustZoom(-Math.sign(e.deltaY) * 0.09);
  };

  private onVisibilityChange = () => {
    this.paused = document.visibilityState === 'hidden';
    if (this.paused) {
      this.onWindowBlur();
    } else if (!this.disposed && this.rafId === null) {
      this.rig.freezeAtCurrent();
      this.lastTime = performance.now();
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private bindEvents() {
    this.canvas.style.cursor = 'grab';
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private startLoop() {
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.disposed || this.paused) {
      this.rafId = null;
      return;
    }
    this.rafId = window.requestAnimationFrame(this.tick);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    if (this.timeMode === 'auto') {
      this.phaseCheckTimer += dt;
      if (this.phaseCheckTimer >= 30) {
        this.phaseCheckTimer = 0;
        const resolved = resolveTimePhase('auto');
        if (resolved !== this.activePhase) {
          this.activePhase = resolved;
          this.callbacks.onPhaseChange?.(resolved);
        }
      }
    }

    // Smooth Day / Sunset / Night color grading on baked Cycles room & window
    this.weather.update(dt, this.activePhase);
    const { rain, snow } = this.weather;
    const clear = Math.max(0, 1 - rain - snow);
    const tintLerp = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 4);
    const night = this.activePhase === 'night';
    const sunPower = night ? 0 : clear * (this.activePhase === 'sunset' ? .78 : 1);
    this.sun.strength.value = THREE.MathUtils.lerp(this.sun.strength.value, sunPower, tintLerp);
    const lamplight = night ? 1 : (this.activePhase === 'sunset' ? .38 : 0) + .38 * rain + .23 * snow;
    this.sun.lamp.value = THREE.MathUtils.lerp(this.sun.lamp.value, lamplight, tintLerp);
    const tint = this.roomTint.setRGB(1 - .43 * rain - .19 * snow, 1 - .24 * rain, 1 + .18 * rain + .30 * snow);
    tint.multiply(PHASE_ROOM_TINTS[this.activePhase]);
    for (const material of this.roomTintMats) material.color.lerp(tint, tintLerp);
    if (this.windowBackdropMat) {
      this.windowBackdropMat.color.lerp(PHASE_WINDOW_TINTS[this.activePhase], tintLerp);
    }
    this.starMeshes.forEach((star, i) => {
      star.visible = night && clear > .01;
      if (star.visible) {
        const flicker = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.5 + i * 1.7) * .36;
        (star.material as THREE.MeshBasicMaterial).opacity = clear * (.6 + flicker);
      }
    });
    const targetHalo = night ? .62 : (this.activePhase === 'sunset' ? .32 : .06) + .24 * rain + .16 * snow;
    const pulse = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.1) * 0.04;
    for (const sp of this.glowHalos) {
      sp.material.opacity = THREE.MathUtils.lerp(sp.material.opacity, targetHalo + pulse, tintLerp);
    }

    // Per-item hover animation: only the exact hovered book slides out, or single monitor/box lifts!
    const liftLerp = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
    this.moverGroups.forEach((group, key) => {
      const active = this.hoveredMoverKey === key && this.activePointers.size === 0;
      for (const { obj, baseY, baseZ } of group.items) {
        obj.position.y = THREE.MathUtils.lerp(obj.position.y, baseY + (active ? group.liftY : 0), liftLerp);
        obj.position.z = THREE.MathUtils.lerp(obj.position.z, baseZ + (active ? group.pullZ : 0), liftLerp);
      }
    });

    // Keep the paws planted while the head and tail react to petting.
    if (this.catPetTimer > 0) this.catPetTimer = Math.max(0, this.catPetTimer - dt);
    if (this.dogPetTimer > 0) this.dogPetTimer = Math.max(0, this.dogPetTimer - dt);
    if (this.heartTimer > 0) this.heartTimer = Math.max(0, this.heartTimer - dt);

    if (!this.reducedMotion) {
      if (this.catObj && this.catObj.visible) {
        const b = Math.sin(this.elapsed * 2.1);
        const ex = this.catPetTimer > 0 ? Math.min(1, this.catPetTimer / 0.45) : 0;
        this.catObj.scale.set(1 + b * 0.004, 1 + b * 0.012 + ex * 0.06, 1 + b * 0.004);
        const hoverY = this.hoveredZone === 'cat' && this.activePointers.size === 0 ? 0.018 : 0;
        this.catObj.position.y = THREE.MathUtils.lerp(this.catObj.position.y, this.catBaseY + hoverY, liftLerp);
      }

      if (this.dogObj && this.dogObj.visible) {
        const t = 1.8 - this.dogPetTimer;
        const joy = THREE.MathUtils.smoothstep(t, 0, .2) * THREE.MathUtils.smoothstep(this.dogPetTimer, 0, .55);
        const watching = this.hoveredZone === 'dog' && this.activePointers.size === 0;
        this.dogObj.scale.y = 1 + .008 * Math.sin(this.elapsed * 2.6);
        if (this.dogHead) {
          const tilt = (watching ? -.095 : 0) + joy * .29;
          this.dogHead.rotation.z = THREE.MathUtils.lerp(this.dogHead.rotation.z, tilt, liftLerp);
          this.dogHead.rotation.x = -.08 * joy * Math.sin(t * 9);
          this.dogHead.rotation.y = .034 * Math.sin(this.elapsed * 1.4);
        }
        if (this.dogTail) {
          this.dogTail.rotation.y = .10 * Math.sin(this.elapsed * 3.6) + joy * .69 * Math.sin(t * 17);
        }
      }

      // Floating celebration hearts above whichever pet was petted
      const elapsedH = 1.6 - this.heartTimer;
      for (const item of this.petHearts) {
        const local = elapsedH - item.delay;
        if (this.heartTimer > 0 && local > 0 && local < 1.15) {
          const p = local / 1.15;
          item.mesh.visible = true;
          item.mesh.position.set(
            this.heartOrigin.x + item.ox + Math.sin(p * 6) * 0.04,
            this.heartOrigin.y + item.oy + p * 0.48,
            this.heartOrigin.z + item.oz,
          );
          const sc = 0.8 + Math.sin(p * Math.PI) * 0.5;
          item.mesh.scale.setScalar(sc);
          (item.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.92;
        } else {
          item.mesh.visible = false;
        }
      }

      // Coffee steam
      for (const puff of this.steamPuffs) {
        const cycle = (this.elapsed * 0.42 + puff.phase) % 1;
        puff.mesh.position.set(
          puff.baseX + Math.sin(cycle * Math.PI * 2 + puff.phase) * 0.025,
          puff.baseY + cycle * 0.32,
          puff.baseZ + Math.cos(cycle * Math.PI * 2 + puff.phase) * 0.02,
        );
        const s = 0.04 + cycle * 0.07;
        puff.mesh.scale.set(s, s, s);
        (puff.mesh.material as THREE.MeshBasicMaterial).opacity =
          Math.sin(cycle * Math.PI) * (this.activePhase === 'night' ? 0.16 : 0.075);
      }

      // Headphone sound waves
      if (this.audioPlaying) {
        this.speakerWaves.forEach((ring, i) => {
          const cycle = (this.elapsed * 0.72 + i * 0.5) % 1;
          ring.position.y = 1.28 + cycle * 0.28;
          const sc = 0.65 + cycle * 1.1;
          ring.scale.set(sc, sc, sc);
          (ring.material as THREE.MeshBasicMaterial).opacity = Math.sin(cycle * Math.PI) * 0.65;
        });
      }

    }

    this.rig.update(dt, this.reducedMotion);
    this.emitCallouts();

    if (this.hoveredZone) {
      this.emitHoverTooltip(this.hoveredZone);
    }

    this.renderer.render(this.scene, this.rig.camera);
  };

  dispose() {
    this.disposed = true;
    this.loadAbort.abort();
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.observer.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);

    this.weather.dispose();
    this.sun.dispose();
    this.audio.dispose();
    this.modelTextures.forEach((tex) => tex.dispose());
    this.portfolioTex.dispose();
    this.codeTex.dispose();
    this.warmGlowTex.dispose();
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}
