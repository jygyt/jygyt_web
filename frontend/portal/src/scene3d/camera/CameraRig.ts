import * as THREE from 'three';
import { STUDIO_ZONES, type StudioZone } from '../types';

// Low-angle telephoto perspective (~28deg FOV) matching the cinematic 3/4 mockup framing
const DEFAULT_AZIMUTH = 0.44;
const DEFAULT_ELEVATION = 0.43;
const DEFAULT_TARGET = new THREE.Vector3(-0.08, 2.15, -0.32);
const DEFAULT_ZOOM = 1.0;
const BASE_DISTANCE = 17.6;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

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
    this.camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.5, 80);
    this.applyCameraTransform();
  }

  resize(width: number, height: number) {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.camera.aspect = this.viewportWidth / this.viewportHeight;
    this.applyCameraTransform();
  }

  beginDrag() {
    this.isDragging = true;
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  endDrag(_nx?: number, _ny?: number) {
    this.isDragging = false;
    // Lock target to current smoothed angle upon release so there is zero trailing drift or rebound
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  /** Called on pointerleave / window blur / focus return so camera stays 100% still */
  freezeAtCurrent() {
    this.isDragging = false;
    this.targetAzimuth = this.currentAzimuth;
    this.targetElevation = this.currentElevation;
  }

  setOrbitAbsolute(azimuth: number, elevation?: number) {
    this.targetAzimuth = THREE.MathUtils.clamp(azimuth, 0.14, 1.12);
    if (typeof elevation === 'number') {
      this.targetElevation = THREE.MathUtils.clamp(elevation, 0.24, 0.66);
    }
  }

  getTargetAzimuth(): number {
    return this.targetAzimuth;
  }

  getTargetElevation(): number {
    return this.targetElevation;
  }

  adjustZoom(delta: number) {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.82, 1.9);
  }

  setZoomAbsolute(zoom: number) {
    this.targetZoom = THREE.MathUtils.clamp(zoom, 0.82, 1.9);
  }

  getTargetZoom(): number {
    return this.targetZoom;
  }

  setPointerNdc(_nx: number, _ny: number) {
    // Passive hover camera drift intentionally disabled so camera stays rock-solid
    // after dragging, releasing, leaving the canvas, or returning window focus.
  }

  focusZone(zone: StudioZone | null) {
    this.focusedZone = zone;
    if (!zone) {
      this.targetLookAt.copy(DEFAULT_TARGET);
      this.targetElevation = DEFAULT_ELEVATION;
      this.targetZoom = DEFAULT_ZOOM;
      return;
    }
    const spec = STUDIO_ZONES[zone].focus;
    this.targetLookAt.set(spec.target[0], spec.target[1], spec.target[2]);
    this.targetAzimuth = spec.azimuth * 0.82;
    this.targetElevation = 0.34;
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
    const portraitScale = aspect < 1.15 ? 1.18 / Math.max(0.48, aspect) : 1.0;
    const dist = (BASE_DISTANCE * portraitScale) / this.currentZoom;

    const horiz = dist * Math.cos(this.currentElevation);
    const vert = dist * Math.sin(this.currentElevation);

    this.camera.position.set(
      this.currentLookAt.x + horiz * Math.sin(this.currentAzimuth),
      this.currentLookAt.y + vert,
      this.currentLookAt.z + horiz * Math.cos(this.currentAzimuth),
    );
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateProjectionMatrix();
    // Ensure matrixWorld & matrixWorldInverse are fresh immediately for 0-lag 3D->2D callout projection
    this.camera.updateMatrixWorld(true);
  }
}
