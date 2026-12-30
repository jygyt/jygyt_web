import * as THREE from 'three';
import { STUDIO_ZONES, type StudioZone } from '../types';

// Match Blender's orthographic camera. One world unit spans 208.57 px at 1672 × 941.
const DEFAULT_AZIMUTH = Math.atan2(115, 174);
const DEFAULT_ELEVATION = Math.asin(0.235);
const DEFAULT_TARGET = new THREE.Vector3(11 / 174, 1.255, 0);
const DEFAULT_ZOOM = 1;
const BASE_DISTANCE = 11;
const PIXELS_PER_UNIT = Math.hypot(174, 115);

export class CameraRig {
  readonly camera: THREE.OrthographicCamera;

  private targetAzimuth = DEFAULT_AZIMUTH;
  private currentAzimuth = DEFAULT_AZIMUTH;

  private targetElevation = DEFAULT_ELEVATION;
  private currentElevation = DEFAULT_ELEVATION;

  private targetZoom = DEFAULT_ZOOM;
  private currentZoom = DEFAULT_ZOOM;

  private targetLookAt = DEFAULT_TARGET.clone();
  private currentLookAt = DEFAULT_TARGET.clone();

  private isDragging = false;
  private focusedZone: StudioZone | null = null;
  private viewportWidth = 1;
  private viewportHeight = 1;

  constructor() {
    this.camera = new THREE.OrthographicCamera(-4, 4, 2.25, -2.25, 0.25, 60);
    this.applyCameraTransform();
  }

  resize(width: number, height: number) {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.applyCameraTransform();
  }

  beginDrag() {
    this.isDragging = true;
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  endDrag(_nx?: number, _ny?: number) {
    this.isDragging = false;
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  freezeAtCurrent() {
    this.isDragging = false;
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  setOrbitAbsolute(azimuth: number, elevation?: number) {
    this.targetAzimuth = THREE.MathUtils.clamp(azimuth, 0.12, 1.08);
    if (typeof elevation === 'number') {
      this.targetElevation = THREE.MathUtils.clamp(elevation, 0.18, 0.58);
    }
  }

  getTargetAzimuth(): number {
    return this.targetAzimuth;
  }

  getTargetElevation(): number {
    return this.targetElevation;
  }

  adjustZoom(delta: number) {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.82, 2.0);
  }

  setZoomAbsolute(zoom: number) {
    this.targetZoom = THREE.MathUtils.clamp(zoom, 0.82, 2.0);
  }

  getTargetZoom(): number {
    return this.targetZoom;
  }

  setPointerNdc(_nx: number, _ny: number) {
    // Passive hover drift disabled so camera never shifts unexpectedly after dragging or refocusing
  }

  focusZone(zone: StudioZone | null) {
    this.focusedZone = zone;
    if (!zone) {
      this.targetAzimuth = DEFAULT_AZIMUTH;
      this.targetLookAt.copy(DEFAULT_TARGET);
      this.targetElevation = DEFAULT_ELEVATION;
      this.targetZoom = DEFAULT_ZOOM;
      return;
    }
    const spec = STUDIO_ZONES[zone].focus;
    this.targetLookAt.set(spec.target[0], spec.target[1], spec.target[2]);
    this.targetAzimuth = spec.azimuth;
    this.targetElevation = 0.25;
    this.targetZoom = spec.zoom;
  }

  resetView() {
    this.focusedZone = null;
    this.targetAzimuth = DEFAULT_AZIMUTH;
    this.targetElevation = DEFAULT_ELEVATION;
    this.targetLookAt.copy(DEFAULT_TARGET);
    this.targetZoom = DEFAULT_ZOOM;
  }

  getFocusedZone(): StudioZone | null {
    return this.focusedZone;
  }

  update(dt: number, reducedMotion: boolean) {
    const rate = this.isDragging ? 18 : 6.8;
    const smooth = reducedMotion ? 1 : 1 - Math.exp(-dt * rate);
    this.currentAzimuth = THREE.MathUtils.lerp(this.currentAzimuth, this.targetAzimuth, smooth);
    this.currentElevation = THREE.MathUtils.lerp(this.currentElevation, this.targetElevation, smooth);
    this.currentZoom = THREE.MathUtils.lerp(this.currentZoom, this.targetZoom, smooth);
    this.currentLookAt.lerp(this.targetLookAt, smooth);

    this.applyCameraTransform();
  }

  private applyCameraTransform() {
    const aspect = this.viewportWidth / this.viewportHeight;
    const height = Math.max(941, Math.min(1672, 1350 + 210 * aspect) / aspect);
    const half = height / (2 * PIXELS_PER_UNIT * this.currentZoom);
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    const dist = BASE_DISTANCE;

    const horiz = dist * Math.cos(this.currentElevation);
    const vert = dist * Math.sin(this.currentElevation);

    this.camera.position.set(
      this.currentLookAt.x + horiz * Math.sin(this.currentAzimuth),
      this.currentLookAt.y + vert,
      this.currentLookAt.z + horiz * Math.cos(this.currentAzimuth),
    );
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }
}
