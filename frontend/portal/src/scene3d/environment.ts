import * as THREE from 'three';
import type { DeskHandles } from './objects/buildDeskArea';
import type { FurnitureHandles } from './objects/buildFurniture';
import type { WindowVistaHandles } from './objects/buildRoomShell';
import type { TimePhase, WeatherKind } from './types';

interface PhasePreset {
  sunColor: THREE.Color;
  sunIntensity: number;
  sunPos: THREE.Vector3;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  lampIntensity: number;
  bulbEmissive: number;
  screenEmissive: number;
  monitorGlow: number;
  skyColor: THREE.Color;
  skyEmissive: THREE.Color;
  hillTintA: THREE.Color;
  hillTintB: THREE.Color;
  cityGlow: number;
  sunY: number;
}

const PRESETS: Record<TimePhase, PhasePreset> = {
  day: {
    sunColor: new THREE.Color(0xffe5be),
    sunIntensity: 2.35,
    sunPos: new THREE.Vector3(4.2, 9.2, 5.2),
    hemiSky: new THREE.Color(0xfff9f1),
    hemiGround: new THREE.Color(0xffd7be),
    hemiIntensity: 1.72,
    lampIntensity: 2.4,
    bulbEmissive: 0.72,
    screenEmissive: 0.34,
    monitorGlow: 0.25,
    skyColor: new THREE.Color(0x90d5e8),
    skyEmissive: new THREE.Color(0x41687a),
    hillTintA: new THREE.Color(0x6f9a83),
    hillTintB: new THREE.Color(0x8bc08e),
    cityGlow: 0.0,
    sunY: 3.86,
  },
  sunset: {
    sunColor: new THREE.Color(0xff9d66),
    sunIntensity: 2.05,
    sunPos: new THREE.Vector3(-2.6, 6.2, 6.5),
    hemiSky: new THREE.Color(0xffd0b0),
    hemiGround: new THREE.Color(0x996566),
    hemiIntensity: 1.28,
    lampIntensity: 5.8,
    bulbEmissive: 1.35,
    screenEmissive: 0.56,
    monitorGlow: 0.65,
    skyColor: new THREE.Color(0xf0936d),
    skyEmissive: new THREE.Color(0x87433f),
    hillTintA: new THREE.Color(0x6a6e66),
    hillTintB: new THREE.Color(0x877b68),
    cityGlow: 0.58,
    sunY: 2.92,
  },
  night: {
    sunColor: new THREE.Color(0x88b0f0),
    sunIntensity: 0.82,
    sunPos: new THREE.Vector3(-4.2, 8.6, 4.4),
    hemiSky: new THREE.Color(0x485f8c),
    hemiGround: new THREE.Color(0x2d2a3d),
    hemiIntensity: 0.78,
    lampIntensity: 8.6,
    bulbEmissive: 1.85,
    screenEmissive: 0.88,
    monitorGlow: 1.35,
    skyColor: new THREE.Color(0x162442),
    skyEmissive: new THREE.Color(0x0c1730),
    hillTintA: new THREE.Color(0x2b3e49),
    hillTintB: new THREE.Color(0x364d54),
    cityGlow: 1.45,
    sunY: 2.2,
  },
};

export const PHASE_BACKGROUNDS: Record<TimePhase, string> = {
  day: 'radial-gradient(ellipse at 48% 36%, #fff9ea 0%, #f4ddbf 68%, #e8c7a3 100%)',
  sunset: 'radial-gradient(ellipse at 48% 34%, #fce4cb 0%, #e4a988 66%, #bf7f72 100%)',
  night: 'radial-gradient(ellipse at 48% 36%, #24304c 0%, #171f33 64%, #0f1422 100%)',
};

export class EnvironmentController {
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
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
    this.vista = vista;
    this.desk = desk;
    this.furniture = furniture;

    this.sunLight = new THREE.DirectionalLight(0xffe5be, 2.35);
    this.sunLight.position.set(4.2, 9.2, 5.2);
    this.sunLight.castShadow = true;
    const shadowSize = isLowQuality ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sunLight.shadow.camera, {
      left: -7.2,
      right: 7.2,
      top: 7.2,
      bottom: -7.2,
      near: 1,
      far: 26,
    });
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.bias = -0.0004;

    this.hemiLight = new THREE.HemisphereLight(0xfff9f1, 0xffd7be, 1.72);
    scene.add(this.sunLight, this.hemiLight);
  }

  setPhase(next: TimePhase, immediate = false) {
    this.phase = next;
    const p = PRESETS[next];
    this.vista.sunMesh.visible = next !== 'night';
    this.vista.moonMesh.visible = next === 'night';
    for (const star of this.vista.starMeshes) {
      star.visible = next === 'night';
    }

    if (immediate) {
      this.sunLight.color.copy(p.sunColor);
      this.sunLight.intensity = p.sunIntensity;
      this.sunLight.position.copy(p.sunPos);
      this.hemiLight.color.copy(p.hemiSky);
      this.hemiLight.groundColor.copy(p.hemiGround);
      this.hemiLight.intensity = p.hemiIntensity;
      this.desk.lampLight.intensity = p.lampIntensity;
      this.desk.lampBulbMat.emissiveIntensity = p.bulbEmissive;
      this.desk.lampShadeMat.emissiveIntensity = next === 'night' ? 0.58 : next === 'sunset' ? 0.34 : 0.1;
      this.desk.mainScreenMat.emissiveIntensity = p.screenEmissive;
      this.desk.sideScreenMat.emissiveIntensity = p.screenEmissive;
      this.desk.phoneScreenMat.emissiveIntensity = p.screenEmissive + 0.08;
      this.furniture.laptopScreenMat.emissiveIntensity = p.screenEmissive + 0.05;
      this.desk.monitorGlowLight.intensity = p.monitorGlow;
      this.vista.skyMat.color.copy(p.skyColor);
      this.vista.skyMat.emissive.copy(p.skyEmissive);
      this.vista.sunMesh.position.y = p.sunY;
      this.currentCityGlow = p.cityGlow;
      this.applyHillAndCityColors(p, 1);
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
    this.desk.speakerLedMat.emissiveIntensity = playing ? 1.45 : 0.15;
    if (!playing) {
      for (const ring of this.desk.speakerWaves) {
        (ring.material as THREE.MeshStandardMaterial).opacity = 0;
      }
    }
  }

  private applyHillAndCityColors(p: PhasePreset, alpha: number) {
    this.vista.hillMeshes.forEach((mesh, idx) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.color.lerp(idx % 2 === 0 ? p.hillTintA : p.hillTintB, alpha);
    });
    for (const mat of this.vista.cityWindowMats) {
      mat.emissiveIntensity = this.currentCityGlow;
    }
  }

  /**
   * Returns true if the directional shadow-casting light moved noticeably and shadowMap should refresh.
   */
  update(t: number, dt: number, reducedMotion: boolean): boolean {
    const p = PRESETS[this.phase];
    const lerpFactor = Math.min(1, dt * 3.4);

    // Rain / snow overcast subtly softens sun intensity
    const weatherDim = this.weather === 'rain' ? 0.78 : this.weather === 'snow' ? 0.88 : 1.0;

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

    this.hemiLight.color.lerp(p.hemiSky, lerpFactor);
    this.hemiLight.groundColor.lerp(p.hemiGround, lerpFactor);
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      p.hemiIntensity * (this.weather === 'rain' ? 0.86 : 1),
      lerpFactor,
    );

    const lampFlicker = reducedMotion ? 0 : Math.sin(t * 2.6) * 0.14;
    this.desk.lampLight.intensity = THREE.MathUtils.lerp(
      this.desk.lampLight.intensity,
      p.lampIntensity + lampFlicker,
      lerpFactor,
    );
    this.desk.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.desk.lampBulbMat.emissiveIntensity,
      p.bulbEmissive,
      lerpFactor,
    );
    this.desk.lampShadeMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.desk.lampShadeMat.emissiveIntensity,
      this.phase === 'night' ? 0.58 : this.phase === 'sunset' ? 0.34 : 0.1,
      lerpFactor,
    );

    const scr = THREE.MathUtils.lerp(
      this.desk.mainScreenMat.emissiveIntensity,
      p.screenEmissive,
      lerpFactor,
    );
    this.desk.mainScreenMat.emissiveIntensity = scr;
    this.desk.sideScreenMat.emissiveIntensity = scr;
    this.desk.phoneScreenMat.emissiveIntensity = scr + 0.08;
    this.furniture.laptopScreenMat.emissiveIntensity = scr + 0.05;
    this.desk.monitorGlowLight.intensity = THREE.MathUtils.lerp(
      this.desk.monitorGlowLight.intensity,
      p.monitorGlow,
      lerpFactor,
    );

    this.vista.skyMat.color.lerp(p.skyColor, lerpFactor);
    this.vista.skyMat.emissive.lerp(p.skyEmissive, lerpFactor);
    this.vista.sunMesh.position.y = THREE.MathUtils.lerp(
      this.vista.sunMesh.position.y,
      p.sunY,
      lerpFactor,
    );
    this.currentCityGlow = THREE.MathUtils.lerp(this.currentCityGlow, p.cityGlow, lerpFactor);
    this.applyHillAndCityColors(p, lerpFactor);

    // Subtle keyboard accent pulse
    this.desk.keyboardLedMat.emissiveIntensity =
      (this.phase === 'night' ? 1.15 : 0.55) + (reducedMotion ? 0 : Math.sin(t * 1.8) * 0.15);

    if (!reducedMotion) {
      // Twinkling stars at night
      if (this.phase === 'night') {
        this.vista.starMeshes.forEach((star, i) => {
          const mat = star.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.75 + Math.sin(t * 2.4 + i * 1.7) * 0.55;
        });
      }

      // Drifting clouds inside the window bounds (z ∈ [0.22, 2.32])
      for (const c of this.vista.clouds) {
        c.mesh.position.z += c.speed * dt * (this.weather === 'clear' ? 1 : 1.55);
        if (c.mesh.position.z > 2.36) c.mesh.position.z = 0.16;
        c.mesh.position.y = c.baseY + Math.sin(t * 0.7 + c.phase) * 0.03;
      }

      // Rain particles inside window bounds
      if (this.weather === 'rain') {
        for (const drop of this.vista.rainDrops) {
          drop.mesh.position.y -= drop.speed * dt;
          drop.mesh.position.z -= drop.speed * 0.12 * dt;
          if (drop.mesh.position.y < 1.72) {
            drop.mesh.position.y = 4.24;
            drop.mesh.position.z = 0.08 + ((drop.mesh.position.z + 2.7) % 2.44);
          }
        }
      }

      // Snow particles inside window bounds
      if (this.weather === 'snow') {
        for (const flake of this.vista.snowFlakes) {
          flake.mesh.position.y -= flake.speed * dt;
          flake.mesh.position.z += Math.sin(t * 1.5 + flake.phase) * flake.drift * dt;
          if (flake.mesh.position.y < 1.72) {
            flake.mesh.position.y = 4.24;
          }
          if (flake.mesh.position.z < 0.05) flake.mesh.position.z = 2.48;
          if (flake.mesh.position.z > 2.49) flake.mesh.position.z = 0.06;
        }
      }

      // Gentle rising steam puffs above coffee mug
      for (const puff of this.furniture.steamPuffs) {
        const cycle = (t * 0.42 + puff.phase) % 1;
        puff.mesh.position.set(
          puff.baseX + Math.sin(cycle * Math.PI * 2 + puff.phase) * 0.06,
          puff.baseY + cycle * 0.68,
          puff.baseZ + Math.cos(cycle * Math.PI * 2 + puff.phase) * 0.04,
        );
        const s = 0.08 + cycle * 0.14;
        puff.mesh.scale.set(s, s, s);
        (puff.mesh.material as THREE.MeshStandardMaterial).opacity =
          Math.sin(cycle * Math.PI) * (this.phase === 'night' ? 0.22 : 0.34);
      }

      // Animated sound wave rings above Bluetooth speaker when audio plays
      if (this.audioPlaying) {
        this.desk.speakerWaves.forEach((ring, i) => {
          const cycle = (t * 0.72 + i * 0.5) % 1;
          ring.position.y = 0.48 + cycle * 0.46;
          const sc = 0.6 + cycle * 1.15;
          ring.scale.set(sc, sc, sc);
          (ring.material as THREE.MeshStandardMaterial).opacity = Math.sin(cycle * Math.PI) * 0.62;
        });
      }
    }

    const sunMoved =
      Math.abs(this.sunLight.position.x - prevSunX) +
        Math.abs(this.sunLight.position.y - prevSunY) +
        Math.abs(this.sunLight.position.z - prevSunZ) >
      0.015;
    return sunMoved;
  }

  dispose() {
    this.sunLight.shadow.dispose();
  }
}
