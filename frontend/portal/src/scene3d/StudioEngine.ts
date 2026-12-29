import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { StudioAudio } from './audio';
import { CameraRig } from './camera/CameraRig';
import { EnvironmentController } from './environment';
import { buildCat, type CatHandles } from './objects/buildCat';
import { buildDeskArea, type DeskHandles } from './objects/buildDeskArea';
import { buildDog, type DogHandles } from './objects/buildDog';
import { buildFurniture, type FurnitureHandles } from './objects/buildFurniture';
import { buildRoomShell } from './objects/buildRoomShell';
import { StudioBuilder } from './objects/builder';
import { createCodeMonitorTexture, createPortfolioMonitorTexture } from './textures';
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

const LIFT_AMOUNTS: Partial<Record<StudioZone, number>> = {
  monitor: 0.05,
  laptop: 0.045,
  phone: 0.05,
  card: 0.055,
  speaker: 0.055,
  keyboard: 0.045,
  cat: 0.03,
  dog: 0.035,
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
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly builder: StudioBuilder;
  private readonly rig: CameraRig;
  private readonly env: EnvironmentController;
  private readonly desk: DeskHandles;
  private readonly furniture: FurnitureHandles;
  private readonly cat: CatHandles;
  private readonly dog: DogHandles;
  private readonly audio: StudioAudio;
  private readonly callbacks: StudioCallbacks;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();

  private readonly quality: QualityTier;
  private readonly reducedMotion: boolean;
  private readonly observer: ResizeObserver;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private paused = false;
  private disposed = false;

  private timeMode: TimeMode = 'auto';
  private activePhase: TimePhase = resolveTimePhase('auto');
  private phaseCheckTimer = 0;
  private hoveredZone: StudioZone | null = null;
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
    const dprCap = this.quality === 'high' ? 1.85 : 1.3;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.36;
    roomEnv.dispose();
    pmrem.dispose();

    this.builder = new StudioBuilder(this.scene);
    this.rig = new CameraRig();
    this.audio = new StudioAudio();

    const isLow = this.quality === 'low';
    const vista = buildRoomShell(this.builder, isLow);
    this.desk = buildDeskArea(this.builder, initialData, isLow);
    this.furniture = buildFurniture(this.builder);
    const refreshShadows = () => {
      if (!this.disposed) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    };
    this.cat = buildCat(this.builder, refreshShadows);
    this.dog = buildDog(this.builder, refreshShadows);

    this.env = new EnvironmentController(
      this.scene,
      vista,
      this.desk,
      this.furniture,
      isLow,
    );
    this.env.setPhase(this.activePhase, true);
    this.env.setWeather('clear');

    this.observer = new ResizeObserver(() => this.handleResize());
    this.observer.observe(canvas);
    this.handleResize();

    this.bindEvents();
    this.startLoop();
  }

  getQualityTier(): QualityTier {
    return this.quality;
  }

  setTimeMode(mode: TimeMode) {
    this.timeMode = mode;
    const nextPhase = resolveTimePhase(mode);
    if (nextPhase !== this.activePhase) {
      this.activePhase = nextPhase;
      this.env.setPhase(nextPhase);
      this.renderer.shadowMap.needsUpdate = true;
      this.callbacks.onPhaseChange?.(nextPhase);
    }
  }

  setWeather(weather: WeatherKind) {
    this.env.setWeather(weather);
    this.audio.setWeather(weather);
  }

  setAudioEnabled(enabled: boolean): boolean {
    const actual = this.audio.setEnabled(enabled);
    this.env.setAudioPlaying(actual);
    return actual;
  }

  setCatVisible(visible: boolean) {
    this.cat.setVisible(visible);
    this.dog.setVisible(visible);
    this.renderer.shadowMap.needsUpdate = true;
  }

  petCat() {
    this.cat.pet();
    this.audio.playPurr();
  }

  petDog() {
    this.dog.pet();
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
    createPortfolioMonitorTexture(data, this.desk.portfolioTex);
    createCodeMonitorTexture(data, this.desk.codeTex);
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

  private pickZone(clientX: number, clientY: number): StudioZone | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(this.ndc, this.rig.camera);
    const hits = this.raycaster.intersectObjects(this.builder.interactiveMeshes, false);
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
      if (z) return z;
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

  private getPointerNdc(e: PointerEvent): [number, number] | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return [
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      ((e.clientY - rect.top) / rect.height) * 2 - 1,
    ];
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
        const factor = dist / this.pinchStartDist;
        this.rig.setZoomAbsolute(this.pinchStartZoom * factor);
        return;
      }

      if (this.dragPointerId === e.pointerId) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.hypot(dx, dy) > 5) {
          this.dragMoved = true;
        }
        // Pure direct orbit without parallax interference -> zero rebound when released!
        this.rig.setOrbitAbsolute(
          this.dragOriginAzimuth - dx * 0.0052,
          this.dragOriginElevation + dy * 0.0026,
        );
      }
      return;
    }

    // Idle hover: gentle relative parallax + raycast hover tooltip
    if (e.pointerType !== 'touch') {
      const ndc = this.getPointerNdc(e);
      if (ndc) {
        this.rig.setPointerNdc(ndc[0], ndc[1]);
      }
      const hit = this.pickZone(e.clientX, e.clientY);
      this.hoveredZone = hit;
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      this.emitHoverTooltip(hit);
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
      const ndc = this.getPointerNdc(e);
      this.rig.endDrag(ndc?.[0], ndc?.[1]);
    }

    if (wasSingleClick) {
      const hit = this.pickZone(e.clientX, e.clientY);
      if (hit) {
        this.audio.playClick();
        this.callbacks.onSelectZone(hit);
      } else if (this.rig.getFocusedZone()) {
        this.rig.focusZone(null);
      }
    }

    this.canvas.style.cursor = this.hoveredZone ? 'pointer' : 'grab';
  };

  private onPointerLeave = () => {
    this.hoveredZone = null;
    this.emitHoverTooltip(null);
    // Freeze camera right where it is when mouse leaves so returning focus never swings the view
    if (this.activePointers.size === 0) {
      this.rig.freezeAtCurrent();
    }
  };

  private onWindowBlur = () => {
    this.activePointers.clear();
    this.dragPointerId = null;
    this.pinchStartDist = 0;
    this.hoveredZone = null;
    this.emitHoverTooltip(null);
    this.rig.freezeAtCurrent();
    this.canvas.style.cursor = 'grab';
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = -Math.sign(e.deltaY) * 0.09;
    this.rig.adjustZoom(delta);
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
          this.env.setPhase(resolved);
          this.renderer.shadowMap.needsUpdate = true;
          this.callbacks.onPhaseChange?.(resolved);
        }
      }
    }

    const liftLerp = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
    this.builder.zoneGroups.forEach((group, zone) => {
      const lift = LIFT_AMOUNTS[zone];
      if (!lift) return;
      const active = this.hoveredZone === zone && this.activePointers.size === 0;
      const targetY = active ? lift : 0;
      group.position.y = THREE.MathUtils.lerp(group.position.y, targetY, liftLerp);
    });

    const sunMoved = this.env.update(this.elapsed, dt, this.reducedMotion);
    if (sunMoved) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.cat.update(this.elapsed, dt, this.reducedMotion);
    this.dog.update(this.elapsed, dt, this.reducedMotion);
    this.rig.update(dt, this.reducedMotion);
    this.emitCallouts();

    if (this.hoveredZone) {
      this.emitHoverTooltip(this.hoveredZone);
    }

    this.renderer.render(this.scene, this.rig.camera);
  };

  dispose() {
    this.disposed = true;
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

    this.cat.dispose();
    this.dog.dispose();
    this.audio.dispose();
    this.env.dispose();
    this.envRenderTarget.dispose();
    this.builder.dispose();
    this.renderer.dispose();
  }
}
