import * as THREE from 'three';

// Capture the room from the sun once. Sampling this depth map lets the
// slats and leaves block direct light without re-rendering it every frame.
export class StudioLight {
  readonly strength = { value: 1 };
  readonly lamp = { value: 0 };
  private readonly projection = new THREE.Matrix4();
  private readonly target: THREE.WebGLRenderTarget;

  constructor(low: boolean) {
    const size = low ? 1024 : 2048;
    this.target = new THREE.WebGLRenderTarget(size, size, {
      depthTexture: new THREE.DepthTexture(size, size),
      generateMipmaps: false,
    });
  }

  capture(renderer: THREE.WebGLRenderer, root: THREE.Object3D) {
    const camera = new THREE.OrthographicCamera(-3.7, 3.7, 3.7, -3.7, 1, 16);
    camera.position.set(-6, 6.57, 1.92);
    camera.lookAt(0, 1.2, 0);
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const depthScene = new THREE.Scene();
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    depthScene.overrideMaterial = depth;
    const garden = root.getObjectByName('zone_window_backdrop');
    const previous = renderer.getRenderTarget();
    depthScene.add(root);
    if (garden) garden.visible = false;
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(depthScene, camera);
    } finally {
      renderer.setRenderTarget(previous);
      depthScene.remove(root);
      if (garden) garden.visible = true;
      depth.dispose();
    }
  }

  bind(material: THREE.MeshBasicMaterial) {
    material.onBeforeCompile = shader => {
      shader.uniforms.sunDepth = { value: this.target.depthTexture };
      shader.uniforms.sunMatrix = { value: this.projection };
      shader.uniforms.sunStrength = this.strength;
      shader.uniforms.lampStrength = this.lamp;
      shader.vertexShader = `
        varying vec3 studioPosition;
        ${shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          studioPosition = (modelMatrix * vec4(position,1.)).xyz;
        `)}
      `;
      shader.fragmentShader = `
        varying vec3 studioPosition;
        uniform mat4 sunMatrix;
        uniform sampler2D sunDepth;
        uniform float sunStrength;
        uniform float lampStrength;
        ${shader.fragmentShader.replace('#include <opaque_fragment>', `
          // The window is at x=-2.18. Restrict the sun to rays through the opening.
          float travel = studioPosition.x + 2.18;
          vec2 pane = studioPosition.yz + travel * vec2(.895, .32);
          float edge = min(min(pane.x-.90,2.65-pane.x), min(pane.y+1.38,1.75-pane.y));
          float sun = sunStrength * smoothstep(-.03,.045,edge) * smoothstep(-.16,.0,travel);
          vec3 face = normalize(cross(dFdx(studioPosition),dFdy(studioPosition)));
          if (lampStrength > .001) {
            vec3 lamp = studioPosition - vec3(.84,1.18,-.89);
            vec3 lantern = studioPosition - vec3(1.89,1.25,-1.54);
            float table = exp(-3.1 * dot(lamp,lamp)) * smoothstep(.66,.81,studioPosition.y);
            float shelf = exp(-9. * dot(lantern,lantern));
            outgoingLight += (.065 + sqrt(max(outgoingLight,vec3(0.)))) * vec3(1.,.45,.13)
              * lampStrength * (1.5 * table + .72 * shelf);
          }
          if (sun > .001) {
            vec3 uvz = (sunMatrix * vec4(studioPosition, 1.)).xyz * .5 + .5;
            float lit = 0.;
            float radius = .00052 + max(0.,travel) * .00055;
            for (int j=-1; j<=1; j++) {
              for (int i=-1; i<=1; i++) {
                float blocker = texture2D(sunDepth,uvz.xy + vec2(float(i),float(j))*radius).x;
                lit += smoothstep(-.00068,.0001,blocker - uvz.z + .00068);
              }
            }
            float cosine = abs(dot(face, normalize(vec3(-1.,.895,.32))));
            vec3 bounce = (.055 + sqrt(max(outgoingLight,vec3(0.)))) * vec3(1.10,.67,.29);
            outgoingLight += bounce * sun * (lit / 9.) * (.27 + .86 * cosine);
          }
          #include <opaque_fragment>
        `)}
      `;
    };
  }

  dispose() {
    this.target.dispose();
  }
}
