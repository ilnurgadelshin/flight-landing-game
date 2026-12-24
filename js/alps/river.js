// The Inn: which way it flows and how deep it is (tools/alps/river.py: river.bin.gz), and its water in the ground's material
// (land.js): streaks and ripples that drift down the river and follow its bends, dark green in the middle, stony and white
// here and there by the banks; and in it, seen as flat as a pilot sees it, not the sky but the mountains and woods behind.
import * as THREE from 'three';
import { gunzip } from './heights.js';

/** The map: its corner, its cells of 10 m. */
export const FLOW = { x: -3000, z: -2500, nx: 1200, nz: 500, step: 10 };
export async function flowTexture() {
  const b = await gunzip('river.bin.gz'), n = FLOW.nx * FLOW.nz, data = new Uint8Array(n * 2); if (b.length !== n * 2) throw new Error('Not a map of the river'); for (let i = 0; i < n; i++) { data[i * 2] = b[i]; data[i * 2 + 1] = b[n + i]; }
  const t = new THREE.DataTexture(data, FLOW.nx, FLOW.nz, THREE.RGFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export const RIVER_PARS = `
uniform sampler2D uFlow; uniform float uFlowOn; vec2 ripple_ = vec2(0.); float deepness = 1.;
// The water's skin at a place: the bumps of wild.js's picture, drawn out along the current. x, y: how it leans, z: how high it is
vec3 skinAt(vec2 p, vec2 way) { vec3 s = vec3(0.); for (int i = -1; i < 2; i++) s += wildAt((p + way * float(i) * 4.6) / 58., groundDx / 58., groundDy / 58.).gbr; return s / 3. - vec3(.5, .5, .42); }`;
/** The colour: `land` where there is `water`. */
export const RIVER_GLSL = `
      if (water > .01) {
        vec2 at = (vGroundXZ - vec2(${FLOW.x}., ${FLOW.z}.)) / vec2(${FLOW.nx * FLOW.step}., ${FLOW.nz * FLOW.step}.), flow = vec2(.6, 0.); if (uFlowOn > .5 && at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1.) flow = texture2D(uFlow, at).rg * 2. - 1.;
        deepness = min(1., length(flow)); vec2 way = flow / max(deepness, .04), run = way * (4.5 + 5.5 * deepness);
        // (two pictures that drift for four seconds each and take turns)
        float a = fract(uTime * .25), b = fract(uTime * .25 + .5); vec3 skin = mix(skinAt(vGroundXZ - run * a, way), skinAt(vGroundXZ - run * b + 23., way), abs(2. * a - 1.));
        float fine = 1. - smoothstep(60., 420., far); if (fine > .01) skin.xy += (wildAt((vGroundXZ - way * uTime * 1.9) / 13., groundDx / 13., groundDy / 13.).gb - .5) * .5 * fine;
        ripple_ = skin.xy * mix(1.25, .8, deepness); float shoal = 1. - smoothstep(.10, .62, deepness), white = smoothstep(.02, .20, skin.z + skin.x * .3) * shoal;
        vec3 body = mix(vec3(.052, .086, .068), vec3(.112, .138, .104), shoal) * (1. + .9 * skin.z); body = mix(body, land, .30 * shoal) + vec3(.16, .17, .165) * white * white;
        land = mix(land, body * mix(1., cast_, .6), water);
      }`;
/** Its normal, over that of the land. */
export const RIVER_NORMAL = `
      if (water > .01) { vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz); normal = normalize(mix(normal, normalize(up + (viewMatrix * vec4(ripple_.x, 0., ripple_.y, 0.)).xyz * .34), water)); }`;
/** What it mirrors: high in the north and south the mountains, low along the valley its banks; above them the sky. */
export const RIVER_MIRROR = `
      if (water > .01) {
        vec3 to = (vec4(reflect(-geometryViewDir, geometryNormal), 0.) * viewMatrix).xyz; float side = to.z / max(length(to.xz), .001), about = atan(to.z, to.x);
        float ridge = mix(.10, side < 0. ? .40 : .25, smoothstep(.2, .8, abs(side))) + .030 * sin(about * 7.) + .018 * sin(about * 17. + 1.), hill = 1. - smoothstep(ridge - .05, ridge + .04, to.y);
        vec3 lit = iblIrradiance * RECIPROCAL_PI;
        #if NUM_DIR_LIGHTS > 0
          lit += directionalLights[0].color * RECIPROCAL_PI * .45;
        #endif
        radiance = mix(radiance, lit * mix(mix(vec3(.050, .078, .040), vec3(.13, .16, .17), smoothstep(.02, ridge, to.y)), vec3(.34, .39, .46), .75 * uSnow), hill * .92 * water);
      }`;
