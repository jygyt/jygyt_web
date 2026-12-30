import * as THREE from 'three';
import type { TimePhase, WeatherKind } from './types';
import { createLandscape } from './landscape';

const glass = /* glsl */ `
  varying vec2 pane;
  uniform sampler2D rainyView, snowyView;
  uniform float rain, snow, clockTime, night;

  vec2 beadSeed(vec2 cell) {
    vec3 p = fract(cell.xyx * vec3(.1031, .1030, .0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.xx + p.yz) * p.zy);
  }

  // XY refracts the scenery; Z is the highlight on the water meniscus.
  vec3 glassDrops(vec2 pos, float speed) {
    float column = beadSeed(vec2(floor(pos.x), 0.)).y;
    float t = clockTime * (.48 + column * 1.24);
    pos.y += (t + .48 * sin(t * 1.8 + column * 12.)) * speed;
    vec2 id = floor(pos);
    vec2 h = beadSeed(id);
    vec2 q = fract(pos) - .5;
    q -= .45 * (h - .5);
    q.y *= speed > 0.0 ? .68 : .91;
    float size = .06 + .103 * h.y;
    float r = length(q) / size;
    float mask = (1.0 - smoothstep(.76, 1.12, r)) * smoothstep(.12, .39, h.x);
    float glint = 1.0 - smoothstep(.03, .53, length(q / size - vec2(-.28, .34)));
    float trail = speed > 0.0 ? (1.0 - smoothstep(.018, .051, abs(q.x)))
                  * smoothstep(.0, .06, q.y) * (1.0 - smoothstep(.08, .30, q.y)) : 0.0;
    return vec3(q * mask, (glint * 1.1 - .125) * mask + trail * .10);
  }
`;

const view = /* glsl */ `
  #include <map_fragment>
  if (rain + snow > .001) {
    vec2 p = clamp(pane, 0., 1.);
    vec3 drops = vec3(0.);
    if (rain > .001) {
      drops = glassDrops(p * vec2(36., 19.), 0.)
            + glassDrops(p * vec2(18., 9.), .165);
    }
    vec3 mist = texture2D(rainyView, p + .18 * drops.xy).rgb;
    vec3 frost = texture2D(snowyView, p).rgb;
    vec3 garden = mist * rain + frost * snow;
    float rim = min(min(p.x, 1.0-p.x), min(p.y, 1.0-p.y));
    garden += vec3(.22, .28, .32) * (1.0-smoothstep(.0,.09,rim)) * (snow + .35*rain);
    // Keep distant cottage windows amber after sunset.
    float warm = smoothstep(.21, .55, garden.r - garden.b);
    diffuseColor.rgb = diffuseColor.rgb * max(0., 1. - snow - rain)
      + garden * mix(diffuse, vec3(1.,.74,.40), warm * night);
    diffuseColor.rgb *= 1. + min(0.,drops.z) * rain * 2.6;
    diffuseColor.rgb += max(0.,drops.z) * rain * mix(.55,.14,night);
  }
`;

// One batch per weather type. The first instances fall behind the sill,
// the rest occupy the far plane and are occluded by the entire room.
function precipitation(snow: boolean, low: boolean, uniforms: Record<string, THREE.IUniform>) {
  const paneCount = low ? 90 : 185;
  const count = paneCount + (low ? 165 : 440);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex([0, 1, 2, 2, 3, 0]);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(
    [-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3,
  ));
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // Independent density rank avoids a gap at the top of small viewports on load.
    seeds.set([Math.random(), Math.random(), Math.random(), i < paneCount ? 1 : -Math.random()], 4 * i);
  }
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    uniforms, defines: snow ? { FLAKES: 1 } : {},
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform vec2 viewport;
      uniform float clockTime;
      varying vec2 q;
      varying float opacity, depth;
      void main() {
        depth = seed.z * seed.z;
        q = position.xy;
        bool pane = seed.w > .5;
        float t = clockTime * (pane ? 1. : .58);
        float wind = sin(.7*t) + .46 * sin(.31*t);
        float phase = seed.x * 48.0;
        vec2 center;
        vec2 corner;
        #ifdef FLAKES
          float speed = .066 + depth * .154 + .045 * seed.x;
          center = vec2(seed.x + .018 * sin(t * 1.4 + phase) + .016 * wind
            + .009 * sin(t * 2.47 + seed.y * 18.), seed.y - t * speed);
          corner = q * (1.06 + depth * 4.1) * (.90 + .10 * sin(t * 3. + phase));
          opacity = .6 + depth * .4;
        #else
          float speed = .62 + depth * .83 + .22 * seed.x;
          center = vec2(seed.x - speed * .09 * t + .012 * wind, seed.y - t * speed);
          corner = q * vec2(.62 + .50 * depth, 4. + depth * 10.);
          corner.x += corner.y * (.15 - .045 * cos(t * .7));
          opacity = .32 + depth * .5;
        #endif
        center = fract(center);
        opacity *= smoothstep(.0,.045,min(center.y,1.-center.y));
        if (pane) {
          // The glass is at x=-2.288. Keep all four corners directly on its
          // inner face, so even long streaks cannot cut through the trim.
          vec2 point = mix(vec2(1.66,.96), vec2(-1.30,2.58), center);
          point += vec2(-corner.x * .0075, corner.y * .0062);
          gl_Position = projectionMatrix * viewMatrix * vec4(-2.285,point.y,point.x,1.);
        } else {
          // Match motion and count to the CSS viewport, including on phones.
          opacity *= step(-seed.w, clamp(viewport.x * viewport.y / 990000., .36, 1.)) * .84;
          gl_Position = vec4((center * 2. - 1.) * 1.06 + 2. * corner / viewport, .9999, 1.);
        }
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 q;
      varying float opacity, depth;
      uniform float rain, snow;
      void main() {
        #ifdef FLAKES
          float r = length(q);
          float softness = smoothstep(.56,1.,depth);
          float core = 1. - smoothstep(.28 - .20 * softness,.70 + .26 * softness,r);
          gl_FragColor = vec4(.98,.995,1., core * opacity * snow);
        #else
          float line = (1. - smoothstep(.0,1.,abs(q.x))) * (1. - smoothstep(.36,1.,abs(q.y)));
          gl_FragColor = vec4(.85,.94,1., line * opacity * rain);
        #endif
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.visible = false;
  return mesh;
}

export class StudioWeather {
  private readonly uniforms = {
    clockTime: { value: 0 }, rain: { value: 0 }, snow: { value: 0 }, night: { value: 0 },
    viewport: { value: new THREE.Vector2(1, 1) },
  };
  private readonly rainLayer;
  private readonly snowLayer;
  private readonly rainyView = createLandscape(false);
  private readonly snowyView = createLandscape(true);
  private target: WeatherKind = 'clear';

  constructor(scene: THREE.Scene, low: boolean, private readonly reducedMotion: boolean) {
    this.rainLayer = precipitation(false, low, this.uniforms);
    this.snowLayer = precipitation(true, low, this.uniforms);
    scene.add(this.rainLayer, this.snowLayer);
  }

  bindWindow(material: THREE.MeshBasicMaterial) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms, {
        rainyView: { value: this.rainyView }, snowyView: { value: this.snowyView },
      });
      shader.vertexShader = 'varying vec2 pane;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 world = (modelMatrix * vec4(position, 1.)).xyz;
        pane = vec2((1.754 - world.z) / 3.271, (world.y - .901) / 1.758);`,
      );
      shader.fragmentShader = glass + shader.fragmentShader.replace('#include <map_fragment>', view);
    };
  }

  resize(width: number, height: number) {
    this.uniforms.viewport.value.set(width, height);
  }

  setWeather(weather: WeatherKind) {
    this.target = weather;
  }

  update(dt: number, phase: TimePhase) {
    const { clockTime, rain, snow, night } = this.uniforms;
    if (!this.reducedMotion) clockTime.value += dt;
    const ease = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
    night.value += ((phase === 'night' ? 1 : 0) - night.value) * ease;
    rain.value += ((this.target === 'rain' ? 1 : 0) - rain.value) * ease;
    snow.value += ((this.target === 'snow' ? 1 : 0) - snow.value) * ease;
    this.rainLayer.visible = rain.value > .001;
    this.snowLayer.visible = snow.value > .001;
  }

  get rain() { return this.uniforms.rain.value; }
  get snow() { return this.uniforms.snow.value; }

  dispose() {
    this.rainyView.dispose();
    this.snowyView.dispose();
    for (const layer of [this.rainLayer, this.snowLayer]) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
