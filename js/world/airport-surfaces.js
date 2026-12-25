// What the airport's buildings are made of, drawn by where a wall stands (metres, no pictures to load): cladding with its joints,
// ribbed sheet, door leaves, concrete with the marks of its formwork, slats; and what weather does to them. Each face carries the
// number of its skin. The light of a clear sky in the shade is calmed for the whole airport: it is not as blue as the sky itself,
// as walls, ground and hills send light back too.
import * as THREE from 'three';

export const SKIN = { PLAIN: 0, CLADDING: 1, SHEET: 2, LEAF: 3, CONCRETE: 4, HAZARD: 5, INSIDE: 6, LAMP: 7, SLATS: 8, SEAMS: 9 };
/** 0 by day, 1 at night: the lamps in the open hangar. */
export const inside = { value: 0.35 };

/** Into any material of the airport, once: the shade without the blue of a screen. */
export function calmShade(sh) {
  // (the light that comes in, not what the surface makes of it: a yellow tractor stays yellow)
  sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
    #if !defined(CALM_SHADE) && defined(RE_IndirectDiffuse) && defined(RE_IndirectSpecular)
    #define CALM_SHADE
    { const vec3 eye_ = vec3(.2126, .7152, .0722); iblIrradiance = mix(vec3(.97, 1., 1.06) * dot(iblIrradiance, eye_), iblIrradiance, .22); irradiance = mix(vec3(dot(irradiance, eye_)), irradiance, .45); }
    #endif`);
}

const GLSL = `
  flat varying float vSkin; varying vec3 vWall; varying vec3 vWallN; uniform float uInside;
  float wallHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float wallNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(wallHash(i), wallHash(i + vec2(1., 0.)), f.x), mix(wallHash(i + vec2(0., 1.)), wallHash(i + 1.), f.x), f.y); }
  // a joint every so many metres, so wide; thinner than a pixel it gets fainter instead
  float joint(float at, float every, float wide, float pixel) { float d = abs(fract(at / every + .5) - .5) * every; return (1. - smoothstep(wide * .5, wide * .5 + pixel, d)) * min(1., wide / max(pixel, 1e-4) + .12); }`;
/** The walls' materials. */
export function dressWalls(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, renderer) => {
    before.call(material, sh, renderer); sh.uniforms.uInside = inside;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float skin; flat varying float vSkin; varying vec3 vWall; varying vec3 vWallN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkin = skin; vWall = (modelMatrix * vec4(position, 1.)).xyz; vWallN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int skin_ = int(vSkin + .5); vec3 side_ = vec3(0.), an_ = abs(vWallN); bool level_ = an_.y > .62; float tilt_ = 0.;
        float u_ = level_ ? (an_.x > an_.z ? vWall.z : vWall.x) : an_.x > an_.z ? vWall.z : vWall.x, v_ = level_ ? (an_.x > an_.z ? vWall.x : vWall.z) : vWall.y, du_ = fwidth(u_), dv_ = fwidth(v_), tone_ = 1.;
        side_ = an_.x > an_.z ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
        if (skin_ == ${SKIN.CLADDING}) { tone_ = .94 + .10 * wallHash(floor(vec2(u_ / 3., v_ / 1.2))); tone_ *= 1. - .58 * max(joint(u_, 3., .035, du_), joint(v_, 1.2, .035, dv_)); }
        else if (skin_ == ${SKIN.SHEET} || skin_ == ${SKIN.LEAF} || skin_ == ${SKIN.SLATS}) {
          bool slats = skin_ == ${SKIN.SLATS}; float every = slats ? .16 : skin_ == ${SKIN.LEAF} ? .8 : .36, q = (slats ? v_ : u_) / every, pixel = (slats ? dv_ : du_) / every, s = fract(q), clear = 1. - smoothstep(.12, .45, pixel);
          tilt_ = (smoothstep(.18, .24, s) - smoothstep(.36, .42, s) - smoothstep(.68, .74, s) + smoothstep(.86, .92, s)) * clear * .75; if (slats) side_ = vec3(0., 1., 0.);
          tone_ = 1. - .16 * smoothstep(.24, .38, s) * (1. - smoothstep(.70, .86, s)) * clear; tone_ *= .97 + .05 * wallHash(vec2(floor(u_ / 5.4), floor(v_ / 6.)));
          if (!slats) tone_ *= 1. - .45 * joint(v_, skin_ == ${SKIN.LEAF} ? 3.5 : 6., skin_ == ${SKIN.LEAF} ? .10 : .04, dv_);
        } else if (skin_ == ${SKIN.CONCRETE}) {
          tone_ = .93 + .10 * wallHash(floor(vec2(u_ / 2.4, v_ / 1.25))) + .10 * (wallNoise(vec2(u_, v_) * .9) - .5); tone_ *= 1. - .34 * max(joint(u_, 2.4, .022, du_), joint(v_, 1.25, .022, dv_));
          vec2 tie = vec2(abs(fract(u_ / 1.2) - .5) * 1.2, abs(fract(v_ / 1.25) - .5) * 1.25); tone_ *= 1. - .35 * (1. - smoothstep(.025, .04 + du_, length(tie))) * (1. - smoothstep(.02, .08, du_));
        } else if (skin_ == ${SKIN.HAZARD}) { float w = fract((u_ + v_) / .9), e = (du_ + dv_) / .9; diffuseColor.rgb = mix(vec3(.60, .40, .035), vec3(.022), smoothstep(.5 - e, .5 + e, w) * (1. - smoothstep(1. - e, 1., w))); }
        else if (skin_ == ${SKIN.SEAMS}) tone_ = (1. - .30 * joint(u_, .62, .05, du_)) * (.95 + .08 * wallHash(vec2(floor(u_ / .62), floor(v_ / 14.))));
        if (skin_ > 0 && skin_ != ${SKIN.INSIDE} && skin_ != ${SKIN.LAMP} && skin_ != ${SKIN.HAZARD}) {
          // rain has run down it, and splashed up from the ground
          tone_ *= 1. - (level_ ? .10 : .17) * smoothstep(.42, .92, wallNoise(vec2(u_ * 1.5, v_ * (level_ ? .12 : .06) + 7.)) * .7 + .3 * wallNoise(vec2(u_ * 5.1, v_ * .11)));
          tone_ *= .95 + .10 * wallNoise(vec2(u_, v_) * .19 + 3.); if (!level_) tone_ *= mix(.70, 1., smoothstep(-.1, 1.5, v_ + .5 * wallNoise(vec2(u_ * .8, 1.))));
        }
        // in the open hangar: lighter towards its doors
        if (skin_ == ${SKIN.INSIDE}) tone_ = (.12 + .62 * exp(-max(vWall.z - 264., 0.) / 15.)) * (1. - .22 * max(joint(u_, 6., .10, du_), joint(v_, 4., .10, dv_))) * (.94 + .10 * wallHash(floor(vec2(u_ / 6., v_ / 4.))));
        diffuseColor.rgb *= tone_;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if (tilt_ != 0.) normal = normalize(normal + (viewMatrix * vec4(side_ * tilt_, 0.)).xyz);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n if (skin_ == ${SKIN.INSIDE}) { reflectedLight.directDiffuse *= .0; reflectedLight.directSpecular *= .0; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n if (skin_ == ${SKIN.LAMP}) totalEmissiveRadiance += vec3(1., .95, .84) * (.35 + 1.1 * uInside); if (skin_ == ${SKIN.INSIDE}) totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .92, .78) * uInside * 1.6;`);
  };
  material.customProgramCacheKey = () => `${key}|walls-v1`; return material;
}

/** The shade at the foot of walls: strips on the ground, dark at the wall and gone after `reach` metres. `edges`: [x0, z0, x1, z1, reach, strength], the reach to the left of the way. */
export function footShade(edges) {
  const at = [], colour = [], index = []; for (const [x0, z0, x1, z1, reach, dark] of edges) {
    const l = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / l, nz = -(x1 - x0) / l, i = at.length / 3;
    for (const [f, a] of [[0, dark], [0.3, dark * 0.42], [1, 0]]) for (const [x, z] of [[x0, z0], [x1, z1]]) { at.push(x + nx * reach * f, 0.026, z + nz * reach * f); colour.push(0, 0, 0, a); }
    for (const k of [0, 2]) index.push(i + k, i + k + 1, i + k + 2, i + k + 1, i + k + 3, i + k + 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 4)); g.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2)); g.setIndex(index);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.name = 'Shade at the walls'; m.renderOrder = 2; return m;
}
