// The apron's floodlight masts: where they stand, and their light on what is around them at night. A light of
// three.js would cost every surface of the world; this one is a few terms in the materials near the terminal.
import * as THREE from 'three';
import { calmShade, inside } from './airport-surfaces.js';

/** Masts between the stands, along the service road (m). */
export const MASTS = [-560, -400, -240, -80, 80, 240, 400, 560], MAST_Z = 406.8, MAST_HEIGHT = 18;
/** 0 by day, 1 at night: World.applyScenario. */
export const flood = { value: 0 };

const GLSL = /* glsl */`
  uniform float uFlood, uHall; varying vec3 vFloodAt;
  // the two masts next to the place, each a soft pool, warm-white; from above, so walls get half of it
  vec3 floodlight(vec3 up) {
    // the open hangar's own lamps: on what stands in it, and out through its doors on to the apron
    float hall_ = abs(vFloodAt.x - 810.); if (vFloodAt.y < 23. && (vFloodAt.z > 266. ? hall_ < 44.6 && vFloodAt.z < 334.6 : hall_ < (vFloodAt.z > 263. ? 24. : 60.) && vFloodAt.z > 215.)) {
      float out_ = max(264. - vFloodAt.z, 0.), side = max(hall_ - 24. - out_ * .45, 0.);
      return vec3(1., .92, .78) * (.35 + .65 * max(up.y, 0.) + .2 * max(-up.z, 0.)) * uHall * uHall * (out_ > 0. ? .85 * exp(-out_ / 13.) * exp(-side / (2. + out_ * .3)) : 1.25);
    }
    if (uFlood <= 0. || abs(vFloodAt.x) > 660. || abs(vFloodAt.z - ${MAST_Z.toFixed(1)}) > 120. || vFloodAt.y > 22.) return vec3(0.);
    float place = mod(vFloodAt.x + 640., 160.) - 80., sum = 0.;
    for (int i = 0; i < 2; i++) {
      vec3 to = vec3(i == 0 ? -place : (place > 0. ? 160. : -160.) - place, ${MAST_HEIGHT.toFixed(1)} - vFloodAt.y, ${MAST_Z.toFixed(1)} - vFloodAt.z);
      float d2 = dot(to, to); vec3 dir = to / sqrt(d2);
      sum += (.35 + .65 * max(dot(up, dir), 0.)) * 1900. / (d2 + 300.);
    }
    return vec3(1., .86, .66) * sum * uFlood * (1. - smoothstep(560., 660., abs(vFloodAt.x))) * (1. - smoothstep(70., 120., abs(vFloodAt.z - ${MAST_Z.toFixed(1)}))) * (1. - smoothstep(12., 22., vFloodAt.y));       // (to nothing, not to an edge)
  }`;

/** Let the masts light this material (once). */
export function floodlit(material) {
  if (!material || material.userData.floodlit || !material.isMeshStandardMaterial) return material;
  material.userData.floodlit = true;
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    previous.call(material, sh, r); sh.uniforms.uFlood = flood; sh.uniforms.uHall = inside; calmShade(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFloodAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 floodAt = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          floodAt = instanceMatrix * floodAt;
        #endif
        vFloodAt = (modelMatrix * floodAt).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * floodlight(inverseTransformDirection(normal, viewMatrix));');
  };
  material.customProgramCacheKey = () => `${key}|flood`;
  material.needsUpdate = true; return material;
}
/** Every standard material of an object. */
export const floodlitAll = (root) => root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) floodlit(m); });
