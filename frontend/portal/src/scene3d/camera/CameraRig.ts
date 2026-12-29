import * as THREE from 'three';
import { STUDIO_ZONES, type StudioZone } from '../types';

const DEFAULT_AZIMUTH = 0.7;
const DEFAULT_TARGET = new THREE.Vector3(0, 2.08, 0);
const DEFAULT_ZOOM = 1.0;
const ORBIT_RADIUS = 14.5;
const ORBIT_HEIGHT = 11.8;

export class CameraRig {
  readonly camera: THREE.OrthographicCamera;

  private targetAzimuth = DEFAULT_AZIMUTH;
  private currentAzimuth = DEFAULT_AZIMUTH;

  private targetZoom = DEFAULT_ZOOM;
  private currentZoom = DEFAULT_ZOOM;

  private targetLookAt = DEFAULT_TARGET.clone();
  private currentLookAt = DEFAULT_TARGET.clone();

  private parallaxX = 0;
  private parallaxY = 0;
  private currentParallaxX = 0;
  private currentParallaxY = 0;

  private focusedZone: StudioZone | null = null;
  private viewportWidth = 1;
  private viewportHeight = 1;

  constructor() {
    this.camera = new THREE.OrthographicCamera(-6, 6, 5, -5, 0.1, 65);
    this.applyCameraTransform();
  }

  resize(width: number, height: number) {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.applyCameraTransform();
  }

  setOrbitDelta(deltaRadians: number) {
    this.targetAzimuth = THREE.MathUtils.clamp(this.targetAzimuth + deltaRadians, 0.2, 1.34);
  }

  setOrbitAbsolute(azimuth: number) {
    this.targetAzimuth = THREE.MathUtils.clamp(azimuth, 0.2, 1.34);
  }

  getTargetAzimuth(): number {
    return this.targetAzimuth;
  }

  adjustZoom(delta: number) {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.85, 1.9);
  }

  setZoomAbsolute(zoom: number) {
    this.targetZoom = THREE.MathUtils.clamp(zoom, 0.85, 1.9);
  }

  getTargetZoom(): number {
    return this.targetZoom;
  }

  setPointerNdc(nx: number, ny: number) {
    this.parallaxX = THREE.MathUtils.clamp(nx, -1, 1);
    this.parallaxY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  focusZone(zone: StudioZone | null) {
    this.focusedZone = zone;
    if (!zone) {
      this.targetLookAt.copy(DEFAULT_TARGET);
      this.targetZoom = DEFAULT_ZOOM;
      return;
    }
    const spec = STUDIO_ZONES[zone].focus;
    this.targetLookAt.set(spec.target[0], spec.target[1], spec.target[2]);
    this.targetAzimuth = spec.azimuth;
    this.targetZoom = spec.zoom;
  }

  resetView() {
    this.focusedZone = null;
    this.targetAzimuth = DEFAULT_AZIMUTH;
    this.targetLookAt.copy(DEFAULT_TARGET);
    this.targetZoom = DEFAULT_ZOOM;
  }

  getFocusedZone(): StudioZone | null {
    return this.focusedZone;
  }

  update(dt: number, reducedMotion: boolean) {
    const smooth = reducedMotion ? 1 : 1 - Math.exp(-dt * 6.5);
    this.currentAzimuth = THREE.MathUtils.lerp(this.currentAzimuth, this.targetAzimuth, smooth);
    this.currentZoom = THREE.MathUtils.lerp(this.currentZoom, this.targetZoom, smooth);
    this.currentLookAt.lerp(this.targetLookAt, smooth);

    const pSmooth = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.2);
    const pScale = reducedMotion || this.focusedZone ? 0 : 1;
    this.currentParallaxX = THREE.MathUtils.lerp(
      this.currentParallaxX,
      this.parallaxX * pScale,
      pSmooth,
    );
    this.currentParallaxY = THREE.MathUtils.lerp(
      this.currentParallaxY,
      this.parallaxY * pScale,
      pSmooth,
    );

    this.applyCameraTransform();
  }

  private applyCameraTransform() {
    const ratio = this.viewportWidth / this.viewportHeight;
    const baseHalf = Math.max(6.95, 5.95 / ratio);
    const half = baseHalf / this.currentZoom;

    this.camera.left = -half * ratio;
    this.camera.right = half * ratio;
    this.camera.top = half;
    this.camera.bottom = -half;

    // Gentle vertical offset in default full view so room sits cleanly above dock
    if (!this.focusedZone) {
      const yShift = half * 0.06;
      this.camera.top -= yShift;
      this.camera.bottom -= yShift;
    }

    const angle = this.currentAzimuth + this.currentParallaxX * 0.042;
    const heightOffset = this.currentParallaxY * 0.24;

    this.camera.position.set(
      this.currentLookAt.x + ORBIT_RADIUS * Math.sin(angle),
      this.currentLookAt.y + ORBIT_HEIGHT - DEFAULT_TARGET.y + heightOffset,
      this.currentLookAt.z + ORBIT_RADIUS * Math.cos(angle),
    );
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateProjectionMatrix();
  }
}
