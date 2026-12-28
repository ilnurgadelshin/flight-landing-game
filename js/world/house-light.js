// Westhaven's houses: the scans of plaster, boards and tiles, and the light by where a wall stands, both as in the Alps
// (js/alps/surfaces.js, js/alps/shade.js: the shadows of houses and trees drawn once from above, over the same stretch of the
// approach to runway 27). On the ground there the shadows are building-shadows.js' and woodland-shadows.js'.
import * as THREE from 'three';
import { lightCity, Shade } from '../alps/shade.js';
import { loadSurfaces, surface, SURFACE, SURFACE_GLSL } from '../alps/surfaces.js';
import { sceneryGroundHeight } from './scenery-ground.js';

/** Also for the older houses (approach-buildings.js), as country.js has one for its town. */
export const houseLight = { uShade: { value: null }, uShades: { value: 0 }, uLay: { value: null }, uLayOn: { value: 0 }, uClose: { value: null }, uCloseOn: { value: 0 } }, light = houseLight;
/** What the scans add: to a wall its patches and what the rain has left, to tiles their rows and age, to sheet metal its streaks. */
const KIND = {
  wall: `vec3 old = surfaceOf(${SURFACE.PLASTER}., at / 7., wide / 7.); float run = surfaceOf(${SURFACE.PLASTER}., vec2(at.x / 3.1, at.y / 46.), wide / 3.1).g; diffuseColor.rgb *= mix(vec3(1.), old * old * old, .8) * (1. - .30 * clamp((1.02 - run) * 7., 0., 1.));`,
  roof: `float fired = step(1.16, diffuseColor.r / max(diffuseColor.b, .001)), moss = surfaceOf(${SURFACE.PLASTER}., vec2(at.x / 5.5, at.y / 17.), wide / 5.5).g; diffuseColor.rgb *= mix(vec3(1.), surfaceOf(mix(${SURFACE.SLATE}., ${SURFACE.CLAY}., fired), at / 2.9, wide / 2.9), .85) * mix(1., moss * moss * moss, .8);`,
  metal: `float rain = surfaceOf(${SURFACE.PLASTER}., vec2(at.x / 2.3, at.y / 21.), wide / 2.3).g, worn = surfaceOf(${SURFACE.PLASTER}., at / 13., wide / 13.).g; diffuseColor.rgb *= rain * rain * rain * worn * worn;`,
  bare: '',
};
/** Into one of the houses' materials, before it is first drawn. */
export function dress(material, kind) {
  material.onBeforeCompile = (sh, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer); Object.assign(sh.uniforms, surface);
    if (KIND[kind]) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${SURFACE_GLSL}`).replace('#include <color_fragment>', `#include <color_fragment>
      { // metres along the face and up it (its way in steps, or the places of a wall far from the middle of the world would waver)
        vec3 n = floor((vec4(normalize(vNormal), 0.) * viewMatrix).xyz * 256. + .5) / 256., along = normalize(vec3(-n.z, 0., n.x) + vec3(1e-5, 0., 0.)); vec2 at = vec2(dot(vCity, along), dot(vCity, cross(n, along))); float wide = max(length(dFdx(at)), length(dFdy(at)));
        ${KIND[kind]} }`);
    lightCity(sh, light, 0);
  };
  material.customProgramCacheKey = () => `house-${kind}`; return material;
}

/** The shadows on them: `buildings` as in approach-buildings.json, `trees` { x, z, w, h }. */
export async function lightHouses(world, buildings, trees) {
  loadSurfaces().catch((error) => world.assetErrors.push(String(error)));
  const shade = new Shade([2048, 1024]); for (const b of buildings) { const ring = b.outline.map(([x, z]) => [b.x + x, b.z + z]); shade.add(ring, b.height, THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(...p)), [])); } for (const t of trees) shade.tree(t.x, t.z, t.w * 0.8, t.h);
  light.uLay.value = shade.lay((x, z) => sceneryGroundHeight(x, z, world.groundLowDetail)); shade.finish(); light.uLayOn.value = 1;
  const cast = () => { const day = !world.night; if (day) light.uShade.value = shade.render(world.renderer, world.lightDir); light.uShades.value = day ? (world.hasDeck ? 0.1 : 0.5) : 0; };       // (trees, most of them: half of the sun comes through)
  world.houseLight = { shade, light, cast }; cast();
}
