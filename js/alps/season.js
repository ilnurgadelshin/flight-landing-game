// Winter in the Alps: one uniform for everything that snow lies on. A material asks for it with `lieSnow` inside its own
// onBeforeCompile; the airport's buildings, which are other modules', get it from `dressForWinter`.
import * as THREE from 'three';

/** 0 in summer, 1 in winter (World.applyScenario). */
export const snow = { value: 0 };
export const SNOW = 'vec3(.70, .75, .82)';

/** Snow on whatever faces up: none below `from`, all of it above `to` (the upward part of the normal). */
export function lieSnow(sh, from = 0.42, to = 0.72, most = 0.94) {
  sh.uniforms.uSnow = snow;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow;')
    .replace('#include <lights_physical_fragment>', `if (uSnow > .01) { float lies = uSnow * ${most.toFixed(3)} * smoothstep(${from.toFixed(3)}, ${to.toFixed(3)}, (vec4(normal, 0.) * viewMatrix).y); diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW}, lies); roughnessFactor = mix(roughnessFactor, .95, lies); metalnessFactor *= 1. - lies; }\n#include <lights_physical_fragment>`);
}
/** The same on a finished material, before it is first compiled. */
export function snowOn(material, from, to, most) {
  if (!material.isMeshStandardMaterial || material.userData.snow) return; material.userData.snow = true;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function (sh, renderer) { before.call(this, sh, renderer); lieSnow(sh, from, to, most); }; material.customProgramCacheKey = () => `${key}-snow`;
}
/** Roofs and canopies of the airport. */
export function dressForWinter(world) {
  world.airportArchitecture.root.traverse((o) => { for (const m of [].concat(o.material || [])) snowOn(m, 0.55, 0.85); });
}
