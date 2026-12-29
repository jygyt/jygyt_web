import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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
  night: new THREE.Color(0x526085),
};

const PHASE_WINDOW_TINTS: Record<TimePhase, THREE.Color> = {
  day: new THREE.Color(0xffffff),
  sunset: new THREE.Color(0xffa675),
  night: new THREE.Color(0x162442),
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
  private readonly rainGroup = new THREE.Group();
  private readonly rainDrops: Array<{ mesh: THREE.Mesh; speed: number }> = [];
  private readonly snowGroup = new THREE.Group();
  private readonly snowFlakes: Array<{ mesh: THREE.Mesh; speed: number; drift: number; phase: number }> = [];
  private readonly petHearts: Array<{ mesh: THREE.Mesh; ox: number; oy: number; oz: number; delay: number }> = [];

  private catObj: THREE.Object3D | null = null;
  private dogObj: THREE.Object3D | null = null;
  private catBaseY = 0;
  private dogBaseY = 0;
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
  private weather: WeatherKind = 'clear';
  private audioPlaying = false;
  private petsVisible = true;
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

  private buildDynamicFxLayers() {
    const isLow = this.quality === 'low';

    // Warm additive glow halos for mushroom lamp, PC amber interior, and `</>` bookshelf cube
    const haloSpecs: Array<[number, number, number, number]> = [
      [0.78, 1.24, -1.24, 0.78], // Mushroom glass lamp dome
      [-1.34, 0.30, -0.82, 0.62], // PC tower amber glass
      [1.86, 1.25, -1.32, 0.65], // Glowing `</>` bookshelf cube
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

    // Gentle rising coffee steam above ceramic mug ([0.52, 0.99, -0.97])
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
      mesh.position.set(0.52, 1.02 + i * 0.07, -0.97);
      this.scene.add(mesh);
      this.steamPuffs.push({ mesh, baseX: 0.52, baseY: 1.0, baseZ: -0.97, phase: i * 1.25 });
    }

    // Subtle floating sound rings above headphones ([-1.46, 1.28, -1.12]) when audio is enabled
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
      ring.position.set(-1.46, 1.3 + i * 0.1, -1.12);
      this.scene.add(ring);
      this.speakerWaves.push(ring);
    }

    // Night twinkling stars inside the left window cutout (x = -2.42, y ∈ [0.85, 1.55], z ∈ [-1.15, +1.15])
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
      star.position.set(-2.42, sy, sz);
      star.visible = false;
      this.scene.add(star);
      this.starMeshes.push(star);
    }

    // Window rain streaks
    this.rainGroup.visible = false;
    this.scene.add(this.rainGroup);
    const rainGeo = this.trackGeo(new THREE.BoxGeometry(0.01, 0.14, 0.01));
    const rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.75 }),
    );
    const rainCount = isLow ? 18 : 34;
    for (let i = 0; i < rainCount; i++) {
      const drop = new THREE.Mesh(rainGeo, rainMat);
      drop.position.set(-2.36, 0.78 + ((i * 0.29) % 1.6), -1.12 + ((i * 0.37) % 2.24));
      drop.rotation.x = 0.15;
      this.rainGroup.add(drop);
      this.rainDrops.push({ mesh: drop, speed: 2.1 + (i % 5) * 0.3 });
    }

    // Window snowflakes
    this.snowGroup.visible = false;
    this.scene.add(this.snowGroup);
    const snowGeo = this.trackGeo(new THREE.SphereGeometry(0.02, 8, 8));
    const snowMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }),
    );
    const snowCount = isLow ? 20 : 38;
    for (let i = 0; i < snowCount; i++) {
      const flake = new THREE.Mesh(snowGeo, snowMat);
      flake.position.set(-2.36, 0.78 + ((i * 0.31) % 1.6), -1.12 + ((i * 0.27) % 2.24));
      this.snowGroup.add(flake);
      this.snowFlakes.push({
        mesh: flake,
        speed: 0.42 + (i % 4) * 0.12,
        drift: 0.14 + (i % 3) * 0.05,
        phase: i * 0.85,
      });
    }

    // Floating warm heart/sparkle beads when petting Cat or 旺财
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
      const gltf = await loader.loadAsync('/models/studio.glb', (evt) => {
        if (evt.total > 0) {
          this.callbacks.onLoadProgress?.(Math.min(1, evt.loaded / evt.total));
        }
      });
      if (this.disposed || this.loadAbort.signal.aborted) return;

      const root = gltf.scene;
      this.scene.add(root);

      const seenTintMats = new Set<THREE.Material>();

      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const name = mesh.name || '';

        // 1. Bind live dynamic CanvasTextures onto each monitor screen & pair with its own left/right chassis!
        if (name === 'zone_monitor_left_screen') {
          const mat = this.trackMat(
            new THREE.MeshBasicMaterial({ map: this.portfolioTex, toneMapped: false }),
          );
          mesh.material = mat;
          mesh.userData.zone = 'monitor';
          this.interactiveMeshes.push(mesh);
          this.addMoverItem('zone_monitor_left', 'monitor', mesh);
          return;
        }
        if (name === 'zone_monitor_right_screen') {
          const mat = this.trackMat(
            new THREE.MeshBasicMaterial({ map: this.codeTex, toneMapped: false }),
          );
          mesh.material = mat;
          mesh.userData.zone = 'monitor';
          this.interactiveMeshes.push(mesh);
          this.addMoverItem('zone_monitor_right', 'monitor', mesh);
          return;
        }

        // Convert baked glTF materials cleanly to MeshBasicMaterial so Cycles sRGB colors render 1:1
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const srcMap = (srcMat as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | undefined)?.map ?? null;
        if (srcMap) {
          srcMap.colorSpace = THREE.SRGBColorSpace;
          srcMap.anisotropy = 8;
        }

        const isGlow =
          name === 'Glow_Lamp' ||
          name === 'Glow_PC' ||
          name === 'zone_phone' ||
          srcMat?.name === 'Mat_Baked_Glow';
        const isWindowBg =
          name === 'zone_window_backdrop' || srcMat?.name === 'Mat_Window_Foliage';

        if (isWindowBg) {
          const m = this.trackMat(
            new THREE.MeshBasicMaterial({ map: srcMap, side: THREE.DoubleSide, toneMapped: false }),
          );
          mesh.material = m;
          this.windowBackdropMat = m;
        } else if (isGlow) {
          const m = this.trackMat(new THREE.MeshBasicMaterial({ map: srcMap, toneMapped: false }));
          mesh.material = m;
        } else if (srcMat) {
          // Reuse one MeshBasicMaterial per original baked atlas material for fast batching & Day/Sunset/Night tinting
          let basic = (srcMat.userData as { _bakedBasic?: THREE.MeshBasicMaterial })._bakedBasic;
          if (!basic) {
            basic = this.trackMat(new THREE.MeshBasicMaterial({ map: srcMap, toneMapped: false }));
            (srcMat.userData as { _bakedBasic?: THREE.MeshBasicMaterial })._bakedBasic = basic;
          }
          mesh.material = basic;
          if (!seenTintMats.has(basic)) {
            seenTintMats.add(basic);
            this.roomTintMats.push(basic);
          }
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
              mesh.visible = this.petsVisible;
            }
            if (zone === 'dog' && name === 'zone_dog') {
              this.dogObj = mesh;
              this.dogBaseY = mesh.position.y;
              mesh.visible = this.petsVisible;
            }
            break;
          }
        }
      });

      this.applyPhaseImmediate(this.activePhase);
      this.callbacks.onLoadProgress?.(1);
      this.emitCallouts(true);
      this.renderer.render(this.scene, this.rig.camera);
    } catch {
      // If studio.glb fails to load, keep rendering safely without throwing
    }
  }

  private applyPhaseImmediate(phase: TimePhase) {
    const roomTint = PHASE_ROOM_TINTS[phase];
    for (const m of this.roomTintMats) {
      m.color.copy(roomTint);
    }
    if (this.windowBackdropMat) {
      this.windowBackdropMat.color.copy(PHASE_WINDOW_TINTS[phase]);
    }
    const showStars = phase === 'night';
    for (const st of this.starMeshes) {
      st.visible = showStars;
    }
    const haloOp = phase === 'night' ? 0.62 : phase === 'sunset' ? 0.42 : 0.24;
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
      for (const st of this.starMeshes) {
        st.visible = nextPhase === 'night';
      }
      this.callbacks.onPhaseChange?.(nextPhase);
    }
  }

  setWeather(weather: WeatherKind) {
    this.weather = weather;
    this.rainGroup.visible = weather === 'rain';
    this.snowGroup.visible = weather === 'snow';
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
    this.petsVisible = visible;
    if (this.catObj) this.catObj.visible = visible;
    if (this.dogObj) this.dogObj.visible = visible;
  }

  petCat() {
    this.catPetTimer = 1.8;
    this.heartOrigin.set(-0.28, 0.16, 0.82);
    this.heartTimer = 1.6;
    this.audio.playPurr();
  }

  petDog() {
    this.dogPetTimer = 1.8;
    this.heartOrigin.set(0.52, 0.28, 0.82);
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
    this.emitCallouts(true);
    this.renderer.render(this.scene, this.rig.camera);
  }

  private emitCallouts(force = false) {
    if (!this.callbacks.onCalloutsUpdate) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    const compactScale = w < 640 ? 0.62 : 1;
    const projected: ProjectedCallout[] = [];
    let hash = '';

    for (const pin of STUDIO_CALLOUT_PINS) {
      this.tempVec.set(pin.anchor3d[0], pin.anchor3d[1], pin.anchor3d[2]);
      this.tempVec.project(this.rig.camera);
      const ax = (this.tempVec.x * 0.5 + 0.5) * w;
      const ay = (-this.tempVec.y * 0.5 + 0.5) * h;
      const px = THREE.MathUtils.clamp(ax + pin.offsetPx[0] * compactScale, 76, w - 76);
      const py = THREE.MathUtils.clamp(ay + pin.offsetPx[1] * compactScale, 82, h - 110);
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
          for (const st of this.starMeshes) {
            st.visible = resolved === 'night';
          }
          this.callbacks.onPhaseChange?.(resolved);
        }
      }
    }

    // Smooth Day / Sunset / Night color grading on baked Cycles room & window
    const tintLerp = Math.min(1, dt * 3.5);
    const targetRoomTint = PHASE_ROOM_TINTS[this.activePhase];
    for (const m of this.roomTintMats) {
      m.color.lerp(targetRoomTint, tintLerp);
    }
    if (this.windowBackdropMat) {
      this.windowBackdropMat.color.lerp(PHASE_WINDOW_TINTS[this.activePhase], tintLerp);
    }
    const targetHalo = this.activePhase === 'night' ? 0.62 : this.activePhase === 'sunset' ? 0.42 : 0.24;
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

    // Living pet animations (breathing + joyful hop/wiggle on click!)
    if (this.catPetTimer > 0) this.catPetTimer = Math.max(0, this.catPetTimer - dt);
    if (this.dogPetTimer > 0) this.dogPetTimer = Math.max(0, this.dogPetTimer - dt);
    if (this.heartTimer > 0) this.heartTimer = Math.max(0, this.heartTimer - dt);

    if (!this.reducedMotion) {
      if (this.catObj && this.catObj.visible) {
        const b = Math.sin(this.elapsed * 2.1);
        const ex = this.catPetTimer > 0 ? Math.min(1, this.catPetTimer / 0.45) : 0;
        this.catObj.scale.set(1 + b * 0.015, 1 + b * 0.032 + ex * 0.06, 1 + b * 0.015);
        const hoverY = this.hoveredZone === 'cat' && this.activePointers.size === 0 ? 0.018 : 0;
        this.catObj.position.y = THREE.MathUtils.lerp(this.catObj.position.y, this.catBaseY + hoverY, liftLerp);
      }

      if (this.dogObj && this.dogObj.visible) {
        const b = Math.sin(this.elapsed * 2.6 + 1.0);
        const ex = this.dogPetTimer > 0 ? Math.min(1, this.dogPetTimer / 0.45) : 0;
        const hop = this.dogPetTimer > 0 ? Math.abs(Math.sin(this.elapsed * 11)) * 0.065 * ex : 0;
        const hoverY = this.hoveredZone === 'dog' && this.activePointers.size === 0 ? 0.022 : 0;
        this.dogObj.position.y = this.dogBaseY + hop + hoverY;
        this.dogObj.scale.set(1 + b * 0.012, 1 + b * 0.024, 1 + b * 0.012);
        this.dogObj.rotation.y = Math.sin(this.elapsed * (ex > 0 ? 9.5 : 1.4)) * (ex > 0 ? 0.14 : 0.025);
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
          Math.sin(cycle * Math.PI) * (this.activePhase === 'night' ? 0.16 : 0.24);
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

      // Stars twinkle at night
      if (this.activePhase === 'night') {
        this.starMeshes.forEach((st, i) => {
          (st.material as THREE.MeshBasicMaterial).opacity =
            0.55 + Math.sin(this.elapsed * 2.5 + i * 1.7) * 0.4;
        });
      }

      // Rain / Snow inside window aperture
      if (this.weather === 'rain') {
        for (const drop of this.rainDrops) {
          drop.mesh.position.y -= drop.speed * dt;
          drop.mesh.position.z -= drop.speed * 0.12 * dt;
          if (drop.mesh.position.y < 0.72) {
            drop.mesh.position.y = 2.42;
            drop.mesh.position.z = -1.12 + ((drop.mesh.position.z + 3.4) % 2.24);
          }
        }
      }
      if (this.weather === 'snow') {
        for (const flake of this.snowFlakes) {
          flake.mesh.position.y -= flake.speed * dt;
          flake.mesh.position.z += Math.sin(this.elapsed * 1.5 + flake.phase) * flake.drift * dt;
          if (flake.mesh.position.y < 0.72) flake.mesh.position.y = 2.42;
          if (flake.mesh.position.z < -1.14) flake.mesh.position.z = 1.12;
          if (flake.mesh.position.z > 1.14) flake.mesh.position.z = -1.12;
        }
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

    this.audio.dispose();
    this.portfolioTex.dispose();
    this.codeTex.dispose();
    this.warmGlowTex.dispose();
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}
