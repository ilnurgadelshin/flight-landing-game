// Westhaven's trees near the eye, leafy like the Alps' (js/alps/forest.js): a core with its stem and clumps of leaves about it,
// for those that farther off are one picture each (west-hills.js: ridges, valley woods, hedges and bushes) and for the older
// stands (woodland.js). The pictures shrink away where the leafy ones have grown.
// And the shade of the woods on the ground: drawn once from above for a sun (js/alps/shade.js), laid over the land as a sheet.
import * as THREE from 'three';
import { leafyTrees, NEAR } from '../alps/forest.js';
import { Shade } from '../alps/shade.js';
import { makeRng } from '../physics/atmosphere.js';
import { TERRAIN } from '../physics/terrain.js';
import { sceneryGroundHeight } from './scenery-ground.js';
import { createWorkSlices } from './work-slices.js';

/** The stretch where a flight comes low: only there are trees kept to be found by their place (m from the airport's middle). */
export const LOW = { x: 8900, z: 1450 };
/** What the pictures' shaders read: is the eye low enough for leafy trees, and how far out these reach (m). */
export const leafy = { shown: { value: 0 }, far: { value: 0 } };
/** In a vertex shader: how much of a tree's picture there is, by where it stands. */
export const LEAFY_GLSL = `uniform float uLeafyShown, uLeafyFar;
  float pictured(vec3 at) { return mix(1., smoothstep(uLeafyFar * .74, uLeafyFar * .83, distance(at.xz, cameraPosition.xz)), uLeafyShown * step(abs(at.x), ${LOW.x}.) * step(abs(at.z), ${LOW.z}.)); }`;
export const leafyUniforms = { uLeafyShown: leafy.shown, uLeafyFar: leafy.far };

/** Those trees as the leafy ones want them. `parts`: squares of js/alps/woods.js; `stands`: { x, z, w, h, row } of woodland.js; `needles(row)`: is that kind a conifer? */
export function gather(parts, stands, needles, ground, rng = makeRng(3307)) {
  const list = [], near = new Map(), byte = (v) => Math.max(0, Math.min(255, Math.round(v))), add = (x, y, z, kind, w, h, light, green) => { if (Math.abs(x) > LOW.x || Math.abs(z) > LOW.z) return; const key = `${Math.floor(x / NEAR)}:${Math.floor(z / NEAR)}`; if (!near.has(key)) near.set(key, []); near.get(key).push(list.length); list.push([x, y, z, kind, w, h, light, green]); };
  for (const p of parts) for (let k = 0; k < p.n; k++) add(p.x + p.place[k * 4] * 0.1, p.y + p.place[k * 4 + 1] * 0.1, p.z + p.place[k * 4 + 2] * 0.1, p.place[k * 4 + 3] > 0 ? 0 : 1, p.tree[k * 4] / 12, p.tree[k * 4 + 1] / 5, 1.02 + 0.42 * p.tree[k * 4 + 2] / 255, 0.62 + 0.38 * rng());
  for (const t of stands) add(t.x, ground(t.x, t.z) - 0.3, t.z, needles(t.row) ? 0 : 1, needles(t.row) ? Math.min(t.w, t.h * 0.46) : t.w, t.h, 1.0 + 0.34 * rng(), 0.35 + 0.55 * rng());
  const place = new Float32Array(list.length * 4), tree = new Uint8Array(list.length * 4), kinds = new Uint8Array(list.length), turn = () => { let t = rng() * 6.283; for (let k = 0; k < 6 && Math.abs((t * 5.31) % 1 - 0.46) > 0.22; k++) t = rng() * 6.283; return t; };       // (js/alps/forest.js takes a crown's hue from its turn: few golden or bluish ones here)
  list.forEach((t, i) => { place.set([t[0], t[1], t[2], turn()], i * 4); tree.set([byte(t[4] * 10), byte(t[5] * 5), byte(t[6] * 127.5), byte(t[7] * 255)], i * 4); kinds[i] = t[3]; });
  return { count: list.length, near, place, tree, kinds };
}

export async function addLeafyTrees(world) {
  if (world.quality !== 'high' || !world.hillWoods || !world.houseLight) return null; const phone = world.lowDetail, rest = createWorkSlices().checkpoint(); if (rest) await rest;
  const ground = (x, z) => sceneryGroundHeight(x, z, world.groundLowDetail), parts = world.hillWoods.parts.map(({ mesh, x, y, z, n }) => ({ x, y, z, n, place: mesh.geometry.attributes.place.array, tree: mesh.geometry.attributes.tree.array }));
  const { count, near, place, tree, kinds } = gather(parts, world.woodlandTrees || [], (row) => /pine|fir/.test(world.woodlandSpecies?.[row] || ''), ground), group = new THREE.Group(); group.name = 'Leafy trees about the eye';
  const { fine, choose } = leafyTrees(group, { light: world.houseLight.light, low: phone, smooth: true, reach: phone ? 260 : 420, most: phone ? 1300 : 4000, closest: phone ? 0 : 220, ground, near, place, tree, kinds, ...leafy });
  world.scene.add(group); world.leafyTrees = { group, count, fine, update: choose, /** (simple graphics from here on: the pictures again) */ drop() { group.visible = false; leafy.shown.value = 0; this.update = () => {}; } }; return world.leafyTrees;
}

/** The shade of the pictured trees (woodland.js has its own) on the land beside the approach, and in the town of theirs and the houses' (country.js). */
export function addWoodShade(world) {
  if (!world.hillWoods) return null; const { country } = world, sheets = [sheet(world, new Shade(world.lowDetail || world.quality === 'low' ? [2048, 1024] : [4096, 2048]))]; if (country) sheets.push(sheet(world, country.shade, country.light));
  const cast = () => { for (const s of sheets) s.cast(); };
  world.woodShade = { mesh: sheets[0].mesh, sheets, cast, count: sheets[0].count }; cast(); return world.woodShade;
}
/** One stretch's: along the land's own triangles, darker where the wood is dense. `light`: the uniforms of its houses, which read the same maps. */
function sheet(world, shade, light = null) {
  const low = world.groundLowDetail, step = low ? 156.25 : 62.5, area = shade.area, ground = (x, z) => sceneryGroundHeight(x, z, low);
  for (const p of world.hillWoods.parts) { const place = p.mesh.geometry.attributes.place.array, tree = p.mesh.geometry.attributes.tree.array; for (let k = 0; k < p.n; k++) { const tall = tree[k * 4 + 1] / 5; shade.tree(p.x + place[k * 4] * 0.1, p.z + place[k * 4 + 2] * 0.1, tree[k * 4] / 12 * 0.86, tall < 4.5 ? tall * 0.6 : tall); } }          // (a bush's lies at its foot)
  const lay = shade.lay(ground), at = [], index = [], x0 = Math.ceil((area.x - area.w / 2) / step), x1 = Math.floor((area.x + area.w / 2) / step), z0 = Math.ceil((area.z - area.d / 2) / step), z1 = Math.floor((area.z + area.d / 2) / step), w = x1 - x0 + 1; shade.finish();
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) at.push(i * step, TERRAIN.heightAt(i * step, j * step) - 0.05, j * step);
  // (each square halved as the land's: from its south-west to its north-east corner)
  for (let j = 0; j < z1 - z0; j++) for (let i = 0; i < x1 - x0; i++) { const a = j * w + i, b = a + w; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals();
  const uniforms = { uShade: { value: null }, uLay: { value: lay }, uDark: { value: 0 } }, material = new THREE.MeshBasicMaterial({ color: 0x0b1210, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.onBeforeCompile = (sh, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer); Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLand; uniform sampler2D uShade, uLay; uniform float uDark;').replace('#include <map_fragment>', `
      vec2 q = (vLand - vec2(${area.x}., ${area.z}.)) / vec2(${area.w}., ${area.d}.); vec4 lay = texture2D(uLay, q + .5); float reaches = texture2D(uShade, vec2(q.x + .5, .5 - q.y)).g * 64., edge = 1. - smoothstep(.46, .495, max(abs(q.x), abs(q.y)));
      float fallen = smoothstep(.6, 3.5, reaches), dense = clamp(lay.g * .55, 0., 1.); diffuseColor.a = edge * (1. - (1. - uDark * fallen) * (1. - .30 * dense)); if (diffuseColor.a < .01) discard;`);
  };
  material.customProgramCacheKey = () => `wood-shade-${area.x}`; const mesh = new THREE.Mesh(g, material); mesh.name = 'Shade of the woods'; mesh.renderOrder = 10; world.scene.add(mesh);       // (after the land)
  if (light) { light.uLay.value = lay; light.uLayOn.value = 1; }
  const cast = () => { const day = !world.night; if (day) uniforms.uShade.value = shade.render(world.renderer, world.lightDir); if (light) { light.uShade.value = uniforms.uShade.value; light.uShades.value = day ? (world.hasDeck ? 0.1 : 0.85) : 0; } uniforms.uDark.value = day ? (world.hasDeck || world.baseOvercast > 0.5 ? 0.06 : world.tod === 'dusk' ? 0.34 : 0.46) : 0; };
  return { mesh, cast, count: shade.casters };
}
