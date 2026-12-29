import * as THREE from 'three';
import type { DeskHandles } from './objects/buildDeskArea';
import type { FurnitureHandles } from './objects/buildFurniture';
import type { WindowVistaHandles } from './objects/buildRoomShell';
import type { TimePhase, WeatherKind } from './types';

interface PhasePreset {
  sunColor: THREE.Color;
  sunIntensity: number;
  sunPos: THREE.Vector3;
  windowBounceColor: THREE.Color;
  windowBounceIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  lampIntensity: number;
  lampDomeEmissive: number;
  lampHaloOpacity: number;
  pcIntensity: number;
  pcHaloOpacity: number;
  codeCubeIntensity: number;
  codeHaloOpacity: number;
  screenEmissive: number;
  monitorGlow: number;
  skyColor: THREE.Color;
  skyEmissive: THREE.Color;
  skyEmissiveIntensity: number;
  cityGlow: number;
  envIntensity: number;
}

const PRESETS: Record<TimePhase, PhasePreset> = {
  day: {
    sunColor: new THREE.Color(0xffe0a8),
    sunIntensity: 4.5,
    // Warm golden angle right outside left Venetian blinds -> casts clear bars on back wall & left floor!
    sunPos: new THREE.Vector3(-10.8, 5.1, 2.55),
    windowBounceColor: new THREE.Color(0xffe6b8),
    windowBounceIntensity: 2.2,
    fillColor: new THREE.Color(0xffe6d2),
    fillIntensity: 0.44,
    hemiSky: new THREE.Color(0xfff5e8),
    hemiGround: new THREE.Color(0xe3b495),
    hemiIntensity: 0.96,
    lampIntensity: 3.1,
    lampDomeEmissive: 0.85,
    lampHaloOpacity: 0.42,
    pcIntensity: 1.85,
    pcHaloOpacity: 0.34,
    codeCubeIntensity: 1.65,
    codeHaloOpacity: 0.42,
    screenEmissive: 0.36,
    monitorGlow: 0.25,
    skyColor: new THREE.Color(0xfff8e6),
    skyEmissive: new THREE.Color(0xffe7b2),
    skyEmissiveIntensity: 1.25,
    cityGlow: 0.0,
    envIntensity: 0.36,
  },
  sunset: {
    sunColor: new THREE.Color(0xff9b54),
    sunIntensity: 4.2,
    sunPos: new THREE.Vector3(-11.4, 3.85, 2.8),
    windowBounceColor: new THREE.Color(0xffb478),
    windowBounceIntensity: 2.4,
    fillColor: new THREE.Color(0xffc9aa),
    fillIntensity: 0.36,
    hemiSky: new THREE.Color(0xffceb0),
    hemiGround: new THREE.Color(0x9b645c),
    hemiIntensity: 0.8,
    lampIntensity: 5.2,
    lampDomeEmissive: 1.28,
    lampHaloOpacity: 0.56,
    pcIntensity: 2.2,
    pcHaloOpacity: 0.46,
    codeCubeIntensity: 2.35,
    codeHaloOpacity: 0.54,
    screenEmissive: 0.56,
    monitorGlow: 0.62,
    skyColor: new THREE.Color(0xf8a774),
    skyEmissive: new THREE.Color(0xe07446),
    skyEmissiveIntensity: 1.15,
    cityGlow: 0.72,
    envIntensity: 0.28,
  },
  night: {
    sunColor: new THREE.Color(0x7ca2e8),
    sunIntensity: 0.88,
    sunPos: new THREE.Vector3(-9.5, 7.6, 2.8),
    windowBounceColor: new THREE.Color(0x5575b5),
    windowBounceIntensity: 0.85,
    fillColor: new THREE.Color(0x455a85),
    fillIntensity: 0.26,
    hemiSky: new THREE.Color(0x40547c),
    hemiGround: new THREE.Color(0x272336),
    hemiIntensity: 0.6,
    lampIntensity: 8.2,
    lampDomeEmissive: 1.78,
    lampHaloOpacity: 0.72,
    pcIntensity: 2.9,
    pcHaloOpacity: 0.58,
    codeCubeIntensity: 3.1,
    codeHaloOpacity: 0.68,
    screenEmissive: 0.88,
    monitorGlow: 1.3,
    skyColor: new THREE.Color(0x182542),
    skyEmissive: new THREE.Color(0x101c38),
    skyEmissiveIntensity: 0.35,
    cityGlow: 1.55,
    envIntensity: 0.14,
  },
};

export const PHASE_BACKGROUNDS: Record<TimePhase, string> = {
  day: 'radial-gradient(ellipse at 50% 42%, #fbe2d1 0%, #f4ccb7 62%, #e9b9a1 100%)',
  sunset: 'radial-gradient(ellipse at 50% 38%, #f8d1b8 0%, #dd9a7e 64%, #ba7669 100%)',
  night: 'radial-gradient(ellipse at 50% 40%, #232d48 0%, #161d31 64%, #0f1422 100%)',
};

export class EnvironmentController {
  readonly sunLight: THREE.DirectionalLight;
  readonly windowBounceLight: THREE.PointLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  private readonly scene: THREE.Scene;
  private readonly vista: WindowVistaHandles;
  private readonly desk: DeskHandles;
  private readonly furniture: FurnitureHandles;

  private phase: TimePhase = 'day';
  private weather: WeatherKind = 'clear';
  private audioPlaying = false;
  private currentCityGlow = 0;

  constructor(
    scene: THREE.Scene,
    vista: WindowVistaHandles,
    desk: DeskHandles,
    furniture: FurnitureHandles,
    isLowQuality: boolean,
  ) {
    this.scene = scene;
    this.vista = vista;
    this.desk = desk;
    this.furniture = furniture;

    this.sunLight = new THREE.DirectionalLight(0xffe0a8, 4.5);
    this.sunLight.position.set(-10.8, 5.1, 2.55);
    this.sunLight.castShadow = true;
    const shadowSize = isLowQuality ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sunLight.shadow.camera, {
      left: -6.2,
      right: 6.2,
      top: 6.2,
      bottom: -6.2,
      near: 2,
      far: 24,
    });
    this.sunLight.shadow.normalBias = 0.014;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.radius = 1.25;

    // Warm golden sunlit bounce spilling inward from the bright left window
    this.windowBounceLight = new THREE.PointLight(0xffe6b8, 2.2, 6.2, 1.5);
    this.windowBounceLight.position.set(-3.35, 2.75, 0.05);

    this.fillLight = new THREE.DirectionalLight(0xffe6d2, 0.44);
    this.fillLight.position.set(7.5, 6.5, 8.5);

    this.hemiLight = new THREE.HemisphereLight(0xfff5e8, 0xe3b495, 0.96);
    scene.add(this.sunLight, this.windowBounceLight, this.fillLight, this.hemiLight);
  }

  setPhase(next: TimePhase, immediate = false) {
    this.phase = next;
    const p = PRESETS[next];
    this.vista.sunMesh.visible = next !== 'night';
    this.vista.moonMesh.visible = next === 'night';
    for (const star of this.vista.starMeshes) {
      star.visible = next === 'night';
    }
    const showCity = next !== 'day';
    for (const mat of this.vista.cityWindowMats) {
      mat.visible = showCity;
    }

    if (immediate) {
      this.sunLight.color.copy(p.sunColor);
      this.sunLight.intensity = p.sunIntensity;
      this.sunLight.position.copy(p.sunPos);
      this.windowBounceLight.color.copy(p.windowBounceColor);
      this.windowBounceLight.intensity = p.windowBounceIntensity;
      this.fillLight.color.copy(p.fillColor);
      this.fillLight.intensity = p.fillIntensity;
      this.hemiLight.color.copy(p.hemiSky);
      this.hemiLight.groundColor.copy(p.hemiGround);
      this.hemiLight.intensity = p.hemiIntensity;
      this.desk.lampLight.intensity = p.lampIntensity;
      this.desk.lampDomeMat.emissiveIntensity = p.lampDomeEmissive;
      this.desk.lampHalo.material.opacity = p.lampHaloOpacity;
      this.desk.pcGlowLight.intensity = p.pcIntensity;
      this.desk.pcHalo.material.opacity = p.pcHaloOpacity;
      this.furniture.codeCubeLight.intensity = p.codeCubeIntensity;
      this.furniture.codeCubeHalo.material.opacity = p.codeHaloOpacity;
      this.desk.portfolioMat.emissiveIntensity = p.screenEmissive;
      this.desk.codeMat.emissiveIntensity = p.screenEmissive + 0.06;
      this.desk.monitorGlowLight.intensity = p.monitorGlow;
      this.vista.skyMat.color.copy(p.skyColor);
      this.vista.skyMat.emissive.copy(p.skyEmissive);
      this.vista.skyMat.emissiveIntensity = p.skyEmissiveIntensity;
      this.currentCityGlow = p.cityGlow;
      this.scene.environmentIntensity = p.envIntensity;
      for (const mat of this.vista.cityWindowMats) {
        mat.emissiveIntensity = p.cityGlow;
      }
    }
  }

  setWeather(next: WeatherKind) {
    this.weather = next;
    this.vista.rainGroup.visible = next === 'rain';
    this.vista.snowGroup.visible = next === 'snow';
    this.vista.cloudGroup.visible = true;
  }

  setAudioPlaying(playing: boolean) {
    this.audioPlaying = playing;
    if (!playing) {
      for (const ring of this.desk.speakerWaves) {
        (ring.material as THREE.MeshStandardMaterial).opacity = 0;
      }
    }
  }

  update(t: number, dt: number, reducedMotion: boolean): boolean {
    const p = PRESETS[this.phase];
    const lerpFactor = Math.min(1, dt * 3.4);
    const weatherDim = this.weather === 'rain' ? 0.7 : this.weather === 'snow' ? 0.84 : 1.0;

    const prevSunX = this.sunLight.position.x;
    const prevSunY = this.sunLight.position.y;
    const prevSunZ = this.sunLight.position.z;

    this.sunLight.color.lerp(p.sunColor, lerpFactor);
    this.sunLight.intensity = THREE.MathUtils.lerp(
      this.sunLight.intensity,
      p.sunIntensity * weatherDim,
      lerpFactor,
    );
    this.sunLight.position.lerp(p.sunPos, lerpFactor);

    this.windowBounceLight.color.lerp(p.windowBounceColor, lerpFactor);
    this.windowBounceLight.intensity = THREE.MathUtils.lerp(
      this.windowBounceLight.intensity,
      p.windowBounceIntensity * weatherDim,
      lerpFactor,
    );

    this.fillLight.color.lerp(p.fillColor, lerpFactor);
    this.fillLight.intensity = THREE.MathUtils.lerp(
      this.fillLight.intensity,
      p.fillIntensity,
      lerpFactor,
    );

    this.hemiLight.color.lerp(p.hemiSky, lerpFactor);
    this.hemiLight.groundColor.lerp(p.hemiGround, lerpFactor);
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      p.hemiIntensity * (this.weather === 'rain' ? 0.86 : 1),
      lerpFactor,
    );

    this.scene.environmentIntensity = THREE.MathUtils.lerp(
      this.scene.environmentIntensity,
      p.envIntensity,
      lerpFactor,
    );

    const pulse = reducedMotion ? 0 : Math.sin(t * 2.1) * 0.1;
    this.desk.lampLight.intensity = THREE.MathUtils.lerp(
      this.desk.lampLight.intensity,
      p.lampIntensity + pulse,
      lerpFactor,
    );
    this.desk.lampDomeMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.desk.lampDomeMat.emissiveIntensity,
      p.lampDomeEmissive,
      lerpFactor,
    );
    this.desk.lampHalo.material.opacity = THREE.MathUtils.lerp(
      this.desk.lampHalo.material.opacity,
      p.lampHaloOpacity + pulse * 0.15,
      lerpFactor,
    );

    this.desk.pcGlowLight.intensity = THREE.MathUtils.lerp(
      this.desk.pcGlowLight.intensity,
      p.pcIntensity + pulse * 0.5,
      lerpFactor,
    );
    this.desk.pcHalo.material.opacity = THREE.MathUtils.lerp(
      this.desk.pcHalo.material.opacity,
      p.pcHaloOpacity,
      lerpFactor,
    );
    this.desk.pcInnerMat.emissiveIntensity = 1.0 + (this.phase === 'night' ? 0.55 : 0) + pulse * 0.3;

    this.furniture.codeCubeLight.intensity = THREE.MathUtils.lerp(
      this.furniture.codeCubeLight.intensity,
      p.codeCubeIntensity + pulse * 0.6,
      lerpFactor,
    );
    this.furniture.codeCubeHalo.material.opacity = THREE.MathUtils.lerp(
      this.furniture.codeCubeHalo.material.opacity,
      p.codeHaloOpacity,
      lerpFactor,
    );
    this.furniture.codeCubeMat.emissiveIntensity =
      (this.phase === 'night' ? 1.65 : 1.15) + pulse * 0.3;

    const scr = THREE.MathUtils.lerp(
      this.desk.portfolioMat.emissiveIntensity,
      p.screenEmissive,
      lerpFactor,
    );
    this.desk.portfolioMat.emissiveIntensity = scr;
    this.desk.codeMat.emissiveIntensity = scr + 0.06;
    this.desk.monitorGlowLight.intensity = THREE.MathUtils.lerp(
      this.desk.monitorGlowLight.intensity,
      p.monitorGlow,
      lerpFactor,
    );

    this.vista.skyMat.color.lerp(p.skyColor, lerpFactor);
    this.vista.skyMat.emissive.lerp(p.skyEmissive, lerpFactor);
    this.vista.skyMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.vista.skyMat.emissiveIntensity,
      p.skyEmissiveIntensity,
      lerpFactor,
    );

    this.currentCityGlow = THREE.MathUtils.lerp(this.currentCityGlow, p.cityGlow, lerpFactor);
    for (const mat of this.vista.cityWindowMats) {
      mat.emissiveIntensity = this.currentCityGlow;
    }

    if (!reducedMotion) {
      if (this.phase === 'night') {
        this.vista.starMeshes.forEach((star, i) => {
          const mat = star.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.8 + Math.sin(t * 2.5 + i * 1.7) * 0.55;
        });
      }

      for (const c of this.vista.clouds) {
        c.mesh.position.z += c.speed * dt * (this.weather === 'clear' ? 1 : 1.5);
        if (c.mesh.position.z > 1.78) c.mesh.position.z = -1.78;
        c.mesh.position.y = c.baseY + Math.sin(t * 0.7 + c.phase) * 0.03;
      }

      if (this.weather === 'rain') {
        for (const drop of this.vista.rainDrops) {
          drop.mesh.position.y -= drop.speed * dt;
          drop.mesh.position.z -= drop.speed * 0.14 * dt;
          if (drop.mesh.position.y < 1.32) {
            drop.mesh.position.y = 4.44;
            drop.mesh.position.z = -1.88 + ((drop.mesh.position.z + 5.7) % 3.74);
          }
        }
      }

      if (this.weather === 'snow') {
        for (const flake of this.vista.snowFlakes) {
          flake.mesh.position.y -= flake.speed * dt;
          flake.mesh.position.z += Math.sin(t * 1.5 + flake.phase) * flake.drift * dt;
          if (flake.mesh.position.y < 1.32) {
            flake.mesh.position.y = 4.44;
          }
          if (flake.mesh.position.z < -1.9) flake.mesh.position.z = 1.84;
          if (flake.mesh.position.z > 1.86) flake.mesh.position.z = -1.88;
        }
      }

      for (const puff of this.desk.steamPuffs) {
        const cycle = (t * 0.42 + puff.phase) % 1;
        puff.mesh.position.set(
          puff.baseX + Math.sin(cycle * Math.PI * 2 + puff.phase) * 0.045,
          puff.baseY + cycle * 0.56,
          puff.baseZ + Math.cos(cycle * Math.PI * 2 + puff.phase) * 0.035,
        );
        const s = 0.065 + cycle * 0.11;
        puff.mesh.scale.set(s, s, s);
        (puff.mesh.material as THREE.MeshStandardMaterial).opacity =
          Math.sin(cycle * Math.PI) * (this.phase === 'night' ? 0.2 : 0.28);
      }

      if (this.audioPlaying) {
        this.desk.speakerWaves.forEach((ring, i) => {
          const cycle = (t * 0.72 + i * 0.5) % 1;
          ring.position.y = 0.9 + cycle * 0.44;
          const sc = 0.55 + cycle * 1.1;
          ring.scale.set(sc, sc, sc);
          (ring.material as THREE.MeshStandardMaterial).opacity = Math.sin(cycle * Math.PI) * 0.65;
        });
      }
    }

    return (
      Math.abs(this.sunLight.position.x - prevSunX) +
        Math.abs(this.sunLight.position.y - prevSunY) +
        Math.abs(this.sunLight.position.z - prevSunZ) >
      0.015
    );
  }

  dispose() {
    this.sunLight.shadow.dispose();
  }
}
