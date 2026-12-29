// The world's finished picture (the better graphics): the glow of what is really bright, the tones, the grade. All in one
// step from the frame to the screen. As three passes the glow was drawn back into the frame with its four samples to a
// pixel: a phone's graphics chip then loads all of them again and works the picture out a second time.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GRADE_GLSL } from './sky.js';

/** The glow alone, left in `picture` for the finish. */
export class Glow extends UnrealBloomPass {
  constructor(...args) {
    super(...args); const quad = this._fsQuad, draw = quad.render.bind(quad);
    quad.render = (renderer) => { if (quad.material !== this.blendMaterial) draw(renderer); };
  }
  get picture() { return this.renderTargetsHorizontal[0].texture; }
}

export class Finish extends Pass {
  /** @param glow a Glow, drawn before this while it is enabled @param grade a uniform's value: contrast and colour (gradeWorld) @param target () => where to, null: the screen */
  constructor(glow, grade, target = () => null) {
    super(); this.glow = glow; this.target = target; this.needsSwap = false;
    this.uniforms = { tDiffuse: { value: null }, tGlow: { value: null }, uGlow: { value: 1 }, toneMappingExposure: { value: 1 }, uGrade: { value: grade } };
    this.material = new THREE.RawShaderMaterial({ name: 'Finished picture', depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: this.uniforms,
      vertexShader: 'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `precision highp float; uniform sampler2D tDiffuse, tGlow; uniform float uGlow; uniform vec2 uGrade; varying vec2 vUv;
        #include <tonemapping_pars_fragment>
        #include <colorspace_pars_fragment>
        ${GRADE_GLSL}
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb; if (uGlow > 0.) c += texture2D(tGlow, vUv).rgb;
          gl_FragColor = vec4(gradeWorld(sRGBTransferOETF(vec4(ACESFilmicToneMapping(c), 1.)).rgb, uGrade), 1.);       // (opaque: smoothed edges of the world leave other values)
        }` });
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms, on = this.glow.enabled; u.tDiffuse.value = readBuffer.texture; u.tGlow.value = on ? this.glow.picture : null; u.uGlow.value = on ? 1 : 0; u.toneMappingExposure.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(this.target()); this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}
