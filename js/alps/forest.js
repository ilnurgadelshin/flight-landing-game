// The valley's trees. Beside the approach every garden's and avenue's own, found one by one in the laser survey with their
// height and the width of their crown (tools/alps/forest.py: gardens.bin.gz); the mountainsides' woods: woods.js.
// From far a tree is one picture of itself, turned to the eye; near it, a dark core with a stem, and clumps of leaves round it (leaves.js).
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { snow } from './season.js';
import { CITY_GLSL } from './shade.js';
import { broadClumps, CLUMP, cut, leafTexture, spruceClumps, through, wholeTree } from './leaves.js';
import { createWorkSlices } from '../world/work-slices.js';

const CELL = 1000, KIND = { SPRUCE: 0, CROWN: 1 };

/** A spruce one metre high and wide: skirts of drooping branches, one over the other, ragged round the rim. */
function spruce(tiers, sides) {
  const at = [], shade = [], index = [], rng = makeRng(77);
  for (let t = 0; t < tiers; t++) {
    const y0 = 0.04 + t / tiers * 0.80, y1 = t === tiers - 1 ? 1 : y0 + 1.55 / tiers * 0.80, r = 0.5 * (1 - y0 * 0.88), top = at.length / 3; at.push(0, y1, 0); shade.push(1.05);
    for (let k = 0; k < sides; k++) { const a = (k + t * 0.5) / sides * 6.2832, q = r * (k % 2 ? 0.74 : 1.08) * (0.92 + rng() * 0.16); at.push(Math.cos(a) * q, y0 + (k % 2 ? 0.03 : -0.015), Math.sin(a) * q); shade.push(0.46 + 0.36 * y0 + (k % 2 ? -0.10 : 0.06)); }
    for (let k = 0; k < sides; k++) index.push(top, top + 1 + (k + 1) % sides, top + 1 + k);
  }
  return { at, shade, index };
}
/** A crown one metre high and wide, of `lobes` round masses about a middle one, darker below and between them. */
function crown(detail, lobes) {
  const at = [], shade = [], index = [], rng = makeRng(31), ball = (x, y, z, r, tall) => {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, seen = new Map();
    for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), key = `${a.toFixed(3)},${b.toFixed(3)},${c.toFixed(3)}`; let v = seen.get(key); if (v === undefined) { const h = 0.86 + rng() * 0.24; v = at.length / 3; seen.set(key, v); const Y = y + b * r * h * tall; at.push(x + a * r * h, Y, z + c * r * h); shade.push(0.42 + 0.66 * Math.max(0, Math.min(1, Y * 1.1 - 0.1)) + (h - 0.98) * 0.7); } index.push(v); }
    g.dispose();
  };
  { ball(0, 0.60, 0, 0.36, 1.05); for (let k = 0; k < lobes; k++) { const a = k * 2.399 + 0.4, up = 0.34 + 0.44 * ((k * 0.618) % 1), o = 0.27 - Math.abs(up - 0.5) * 0.18; ball(Math.cos(a) * o, up, Math.sin(a) * o, 0.24 + 0.05 * rng(), 0.95); } }
  return { at, shade, index };
}

/** The same with a stem under it. */
function stemmed(shape, r, top) { const v = shape.at.length / 3; for (const y of [-0.04, top]) for (let k = 0; k < 4; k++) { shape.at.push(Math.cos(k * 1.5708) * r, y, Math.sin(k * 1.5708) * r); shape.shade.push(0.3); } for (let k = 0; k < 4; k++) { const q = (k + 1) % 4; shape.index.push(v + k, v + 4 + k, v + q, v + q, v + 4 + k, v + 4 + q); } return shape; }

const VERTEX = `attribute float shade; attribute vec4 place, tree; uniform float uReach; varying vec3 vTint;`;
const TINT = `float light = tree.z * 2., green = tree.w, kin = fract(place.w * 5.31); vec3 broad = mix(vec3(.050, .056, .022), vec3(.030, .054, .017), green) * mix(vec3(1.32, 1.12, .82), vec3(.80, .94, 1.12), kin), needle = mix(vec3(.026, .036, .022), vec3(.019, .036, .017), green); vTint = (uSpruce > .5 ? needle : broad) * light * shade; vTint = mix(vTint, uSpruce > .5 ? mix(vTint, vec3(.60, .65, .72), .22 + .45 * position.y * fract(place.w * 7.)) : vec3(.235, .215, .205) * (.62 + .5 * shade) * mix(1., light, .5), uSnow);`;
/** A bush (what is lower than some 4.5 m) has no stem to stand on: its leaves come down to the ground and into it. y: how far up a tree of one metre. */
export const BUSH = `float bush(float tall) { return 1. - smoothstep(4.2, 5.4, tall); }
  float settled(float y, float low) { return mix(y, (y - .31) * 1.42, low); }`;
const PLACED = `vec2 span = vec2(tree.x, tree.y) * 25.5 * vec2(1., 2.); float c = cos(place.w), s = sin(place.w), low_ = (1. - uSpruce) * bush(span.y);
  // the core grows out of nothing where the picture of the whole tree gives way to it, instead of appearing
  float stem = step(shade, .31), come = smoothstep(uReach * .985, uReach * .84, distance((modelMatrix * vec4(place.xyz, 1.)).xz, cameraPosition.xz)), grown = come * mix(mix(.74, .56, uSpruce) * (uSnow > .5 && uSpruce < .5 ? 0. : 1.), 1., stem);
  vec3 q = vec3(position.x * span.x * grown, settled(uSpruce < .5 ? mix((position.y - .62) * grown + .62, position.y, stem) : position.y * come * .97, low_) * span.y, position.z * span.x * grown);
  vec3 transformed = place.xyz + vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x);
  ${TINT}
  vTint *= mix(.62, .40, uSpruce); // (what the leaves about it leave of the light)
  // (in the shadow of a house, tree by tree)
  vTint *= mix(.42, 1., cityLight((modelMatrix * vec4(place.x, place.y + span.y * (.35 + .5 * position.y), place.z, 1.)).xyz, vec3(0., 1., 0.)).x);`;
/** The cores and stems. */
function coreMaterial(kind, reach, city) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7 });
  m.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer);     // (the haze: js/world/sky.js)
    Object.assign(sh.uniforms, { uShade: city.uShade, uShades: city.uShades, uLay: city.uLay, uLayOn: city.uLayOn, uSnow: snow, uReach: reach, uSpruce: { value: kind === KIND.SPRUCE ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX} uniform float uSpruce, uSnow; ${CITY_GLSL} ${BUSH}`).replace('#include <beginnormal_vertex>', `float turnC = cos(place.w), turnS = sin(place.w); vec3 objectNormal = vec3(turnC * normal.x + turnS * normal.z, normal.y, turnC * normal.z - turnS * normal.x);`).replace('#include <begin_vertex>', PLACED);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vTint;`).replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;');
    // (light goes through leaves: a crown against the sun is not black)
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.45; reflectedLight.directSpecular *= .12; reflectedLight.indirectSpecular *= .3;');       // (nor does it shine grey between them)
  };
  m.customProgramCacheKey = () => `alps-tree-${kind}-2`; return m;
}

/** The clumps of leaves about the cores: squares that face the eye, each with its part of one picture. */
function leafMaterial(kind, reach, city, picture, smooth) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7, side: THREE.DoubleSide, alphaToCoverage: smooth });
  m.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer);
    Object.assign(sh.uniforms, { uShade: city.uShade, uShades: city.uShades, uLay: city.uLay, uLayOn: city.uLayOn, uSnow: snow, uLeaves: { value: picture }, uReach: reach, uSpruce: { value: kind === KIND.SPRUCE ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 card, look, place, tree; uniform float uReach, uSpruce, uSnow; varying vec3 vTint; varying vec2 vTile; ${CITY_GLSL} ${BUSH}`)
      .replace('#include <beginnormal_vertex>', `vec2 span = vec2(tree.x, tree.y) * 25.5 * vec2(1., 2.); float c = cos(place.w), s = sin(place.w), chance = fract(place.w * 3.17 + look.w * 7.3), grown = smoothstep(uReach * .985, uReach * .84, distance((modelMatrix * vec4(place.xyz, 1.)).xz, cameraPosition.xz));
      vec3 unit = card.xyz * vec3(.84 + .30 * chance, .96 + .08 * fract(chance * 5.7), .84 + .30 * chance); unit.y = settled(unit.y, (1. - uSpruce) * bush(span.y)); vec3 q = unit * vec3(span.x, span.y, span.x), out_ = vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x), middle = place.xyz + out_;
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), above = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); float turn = look.y + (uSpruce > .5 ? 0. : fract(place.w * 1.7) - .5), size = card.w * min(span.x, span.y) * grown;
      vec2 k = vec2(cos(turn) * position.x - sin(turn) * position.y, sin(turn) * position.x + cos(turn) * position.y); vec3 over = right * k.x + above * k.y;
      vec3 objectNormal = normalize(vec3(out_.x, (unit.y - .42) * span.x * 1.3, out_.z) / span.x * 2.2 + over * .55 + vec3(0., .30, 0.));`)
      .replace('#include <begin_vertex>', `vec3 transformed = middle + (over + normalize(cameraPosition - (modelMatrix * vec4(middle, 1.)).xyz) * .35) * size; float shade = look.z;
      { vec3 position = unit; ${TINT} } vTint *= mix(1.7, 1., grown);       // (as light as the picture it grows out of)
      vTint *= mix(.42, 1., cityLight((modelMatrix * vec4(place.x, place.y + span.y * (.35 + .5 * unit.y), place.z, 1.)).xyz, vec3(0., 1., 0.)).x);
      float tile = uSnow > .5 && uSpruce < .5 ? ${CLUMP.TWIGS}. + mod(look.x, 2.) : look.x; vTile = (vec2(mod(tile, 4.), floor(tile / 4.)) + vec2(.5 + (chance < .5 ? .49 : -.49) * position.x, .5 - .49 * position.y)) / 4.;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vTint; varying vec2 vTile; uniform sampler2D uLeaves;')
      .replace('#include <color_fragment>', `vec4 leaf = texture2D(uLeaves, vTile); ${cut('leaf.a - .42', smooth)} diffuseColor.rgb = vTint * (.10 + 2.15 * leaf.r);`)
      // (both sides of a leaf are lit as the clump is; and the light goes through)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.45; ${through('.7')}`);
  };
  m.customProgramCacheKey = () => `alps-leaves-${kind}-${smooth}-2`; return m;
}

/** Farther off: one picture of the whole tree, standing up and turned to the eye, lit as if it were round. Within `reach` the core and its clumps grow over it (`leafy`: while those are drawn), and only when they hide it does it go. */
function wholeMaterial(kind, reach, city, picture, leafy, smooth) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7, side: THREE.DoubleSide, alphaToCoverage: smooth });
  m.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer);
    Object.assign(sh.uniforms, { uShade: city.uShade, uShades: city.uShades, uLay: city.uLay, uLayOn: city.uLayOn, uSnow: snow, uLeaves: { value: picture }, uReach: { value: reach }, uLeafy: leafy, uSpruce: { value: kind === KIND.SPRUCE ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 place, tree; uniform float uReach, uSpruce, uSnow, uLeafy; varying vec3 vTint; varying vec2 vTile, vRound; ${CITY_GLSL} ${BUSH}`)
      .replace('#include <beginnormal_vertex>', `vec2 span = vec2(tree.x, tree.y) * 25.5 * vec2(1., 2.); vec3 foot = (modelMatrix * vec4(place.xyz, 1.)).xyz, middle = vec3(0., span.y * settled(.5, (1. - uSpruce) * bush(span.y)), 0.), eye_ = cameraPosition - foot - middle; float level = max(length(eye_.xz), .01), away = smoothstep(uReach * .74, uReach * .83, level), whole = uReach > 1. ? mix(1., away, uLeafy) : 1., far_ = length(eye_);
      // (seen from above it leans back towards the eye and is as wide as high)
      vec2 to = eye_.xz / level; float dive = clamp(eye_.y / far_, 0., 1.), flat_ = sqrt(1. - dive * dive); vec3 right = vec3(to.y, 0., -to.x), above = vec3(-to.x * dive, flat_, -to.y * dive);
      vec3 over = right * position.x * span.x * .53 + above * position.y * mix(span.y * (1. + .42 * (1. - uSpruce) * bush(span.y)), span.x, dive * dive) * .51; vec3 objectNormal = vec3(to.x, 0., to.y); vRound = position.xy;`)
      .replace('#include <begin_vertex>', `vec3 transformed = place.xyz + middle + over * whole; float shade = .62 + .42 * (.5 + .5 * position.y); { vec3 unit = vec3(0., .5 + .5 * position.y, 0.), position = unit; ${TINT} }
      vTint *= mix(.42, 1., cityLight(foot + middle * 1.2, vec3(0., 1., 0.)).x);
      float pick = floor(fract(place.w * 2.13) * 3.99), tile = uSpruce > .5 ? ${CLUMP.SPRUCE}. + mod(pick, 2.) : uSnow > .5 ? ${CLUMP.BARE}. + mod(pick, 2.) : ${CLUMP.TREE}. + pick; vTile = (vec2(mod(tile, 4.), floor(tile / 4.)) + vec2(.5 + (fract(place.w * 7.7) < .5 ? .49 : -.49) * position.x, .5 - .49 * position.y)) / 4.;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vTint; varying vec2 vTile, vRound; uniform sampler2D uLeaves;')
      // (small, a crown's picture is thin all over: what is left of it is drawn)
      .replace('#include <color_fragment>', `float small = smoothstep(2., 9., length(dFdx(vTile)) * 512.); vec4 leaf = texture2D(uLeaves, vTile, .7 * small - .7); ${cut('leaf.a - mix(.42, .24, small)', smooth)} diffuseColor.rgb = vTint * max(.12, 3.1 * leaf.r - .24);`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vec3(vRound.x * .85, vRound.y * .60 + .56, .72 * sqrt(max(.08, 1. - .8 * dot(vRound, vRound)))) );').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.45; ${through('clamp(dot(vRound, vRound), 0., 1.)')}`);
  };
  m.customProgramCacheKey = () => `alps-whole-${kind}-${smooth}-2`; return m;
}

/** A shape's geometry for many trees: where each stands and its turn; its width, height, light and green (bytes). */
function geometry(shape, place, tree) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(shape.at, 3)); g.setIndex(shape.index); g.computeVertexNormals(); g.setAttribute('shade', new THREE.Float32BufferAttribute(shape.shade, 1));
  g.setAttribute('place', place); g.setAttribute('tree', tree); return g;
}

/** The squares by which the trees about the eye are found (m). */
export const NEAR = 100;
/**
 * The trees about the eye, leafy: chosen anew as it moves; on a computer the nearest of them (`closest` m) in the finest shape.
 * `near`: which trees stand in each square of 100 m, by `${x}:${z}`; `place`, `tree`, `kinds`: what they are (see geometry);
 * `ground`: its height; `shown`, `far`: what the pictures of whole trees read: are there leafy ones, and how far out (m).
 * With more than `most` of a kind about it they reach less far.
 */
export function leafyTrees(group, { light, low, smooth, reach, most, closest, ground, near, place, tree, kinds, shown, far = null }) {
  const picture = leafTexture(), out = far || { value: reach }, cores = [0, 1].map((kind) => coreMaterial(kind, out, light)), leafy = [0, 1].map((kind) => leafMaterial(kind, out, light, picture, smooth)), fine = [[stemmed(spruce(3, 7), 0.035, 0.3), spruceClumps(10)], [stemmed(crown(0, 3), 0.03, 0.4), broadClumps(26)], ...(low ? [] : [[stemmed(spruce(5, 9), 0.035, 0.3), spruceClumps(14)], [stemmed(crown(1, 4), 0.03, 0.4), broadClumps(48)]])].map(([shape, clumps], k) => {
    const kind = k % 2, p = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage), t = new THREE.InstancedBufferAttribute(new Uint8Array(most * 4), 4, true).setUsage(THREE.DynamicDrawUsage), g = geometry(shape, p, t); g.instanceCount = 0;
    clumps.setAttribute('place', p); clumps.setAttribute('tree', t); clumps.instanceCount = 0;
    const meshes = [new THREE.Mesh(g, cores[kind]), new THREE.Mesh(clumps, leafy[kind])]; meshes.forEach((mesh, i) => { mesh.frustumCulled = false; mesh.name = `${i ? 'Leaves' : 'Trees'} near ${k}`; mesh.visible = false; mesh.receiveShadow = !low; mesh.renderOrder = i * 5; group.add(mesh); }); return { mesh: meshes[0], meshes, p, t };
  });
  const last = new THREE.Vector3(1e9, 0, 0), BIN = 10, bins = [0, 1].map(() => new Uint16Array(Math.ceil(reach / BIN) + 1)), choose = (eye) => {
    if (last.distanceToSquared(eye) < 625) return; last.copy(eye); const away = eye.y - ground(eye.x, eye.z), r = Math.ceil(reach / NEAR), cx = Math.floor(eye.x / NEAR), cz = Math.floor(eye.z / NEAR), count = fine.map(() => 0), found = [];
    shown.value = away < reach ? 1 : 0; bins.forEach((b) => b.fill(0));
    if (away < reach) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const i of near.get(`${cx + a}:${cz + b}`) || []) { const off = Math.hypot(place[i * 4] - eye.x, place[i * 4 + 2] - eye.z); if (off > reach) continue; found.push(i, off); bins[kinds[i]][Math.floor(off / BIN)]++; }
    if (far) { let to = reach; for (const b of bins) { let n = 0; for (let k = 0; k < b.length; k++) { n += b[k]; if (n > most) { to = Math.min(to, k * BIN); break; } } } far.value = to; }
    for (let q = 0; q < found.length; q += 2) { const i = found[q], off = found[q + 1]; if (off > out.value) continue; const k = kinds[i] + (off * off + away * away < closest * closest ? 2 : 0), n = count[k]; if (n >= most) continue; fine[k].p.array.set(place.subarray(i * 4, i * 4 + 4), n * 4); fine[k].t.array.set(tree.subarray(i * 4, i * 4 + 4), n * 4); count[k]++; }
    fine.forEach((f, k) => { for (const m of f.meshes) { m.visible = count[k] > 0; m.geometry.instanceCount = count[k]; } f.p.clearUpdateRanges(); f.p.addUpdateRange(0, count[k] * 4); f.t.clearUpdateRanges(); f.t.addUpdateRange(0, count[k] * 4); f.p.needsUpdate = f.t.needsUpdate = true; });
  };
  return { fine, choose };
}

export async function addForest(world) {
  const low = world.lowDetail || world.quality === 'low', phone = world.lowDetail, smooth = world.quality === 'high', whole = !low || world.quality === 'high', work = createWorkSlices(), rng = makeRng(5521), bytes = await gunzip('gardens.bin.gz'), gardens = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  const list = [], { shade } = world.alps, nG = gardens.length / 6, G = Math.min(nG, whole ? nG : 16000), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  // [x, y, z, turn, kind, width, height, light, green]
  for (let i = 0; i < G; i++) { const x = gardens[i] / 2, z = gardens[nG + i] / 2, h = gardens[2 * nG + i] / 8, w = gardens[3 * nG + i] / 8, y = alpsHeight(x, z), conifer = (h > 9 && w < h * 0.42 && rng() < 0.75) || (y > 45 && h > 13 && rng() < 0.8), wide = conifer ? Math.max(h * 0.30, Math.min(h * 0.42, w)) : Math.max(h * 0.62, Math.min(h * 1.15, w * 1.12)); list.push([x, y, z, conifer ? KIND.SPRUCE : KIND.CROWN, wide, h, gardens[4 * nG + i] / 105, 0.3 + gardens[5 * nG + i] / 90]); shade.tree(x, z, wide * (conifer ? 0.7 : 1), h); }
  const group = new THREE.Group(), near = new Map(), picture = leafTexture(), leafyNow = { value: 0 }, reach = phone ? 400 : 560, far = [0, 1].map((k) => wholeMaterial(k, reach, world.groundUniforms, picture, leafyNow, smooth)), beyondFar = [0, 1].map((k) => wholeMaterial(k, 0, world.groundUniforms, picture, leafyNow, smooth)), square = wholeTree(), parts = []; let done = 0; group.name = 'Trees of the valley';
  /** Plant these: a mesh for each kind and square kilometre; returns where they stand and what they are. `near`: the squares they are found by when the eye is close. */
  const plant = async (list, near, beyond = 0) => {
    const cell = beyond ? 2 * CELL : CELL;
    const lots = new Map(); list.forEach((t, i) => { for (const [map, key] of [[lots, `${Math.floor(t[0] / cell)}:${Math.floor(t[2] / cell)}:${t[3]}`], [near, `${Math.floor(t[0] / NEAR)}:${Math.floor(t[2] / NEAR)}`]]) { if (!map) continue; if (!map.has(key)) map.set(key, []); map.get(key).push(i); } });
    const place = new Float32Array(list.length * 4), tree = new Uint8Array(list.length * 4); list.forEach((t, i) => { place.set([t[0], t[1] - 0.3, t[2], rng() * 6.283], i * 4); const v = (0.86 + rng() * 0.28) * Math.min(1.35, Math.max(0.7, t[6])); tree.set([byte(t[4] * 10), byte(t[5] * 5), byte(v * 127.5), byte(Math.min(1, Math.max(0, t[7] + (rng() - 0.5) * 0.5)) * 255)], i * 4); });
    for (const [key, own] of lots) {
      own.sort((a, b) => list[b][5] * (0.6 + place[b * 4 + 3] * 0.12) - list[a][5] * (0.6 + place[a * 4 + 3] * 0.12));         // (the tall ones, give or take, are seen from farther)
      const kind = +key.split(':')[2], n = own.length, p = new Float32Array(n * 4), t = new Uint8Array(n * 4), [cx, cz] = key.split(':').map((q) => (+q + 0.5) * cell); let lo = 1e9, hi = -1e9;
      own.forEach((i, k) => { p.set(place.subarray(i * 4, i * 4 + 4), k * 4); p[k * 4] -= cx; p[k * 4 + 2] -= cz; t.set(tree.subarray(i * 4, i * 4 + 4), k * 4); lo = Math.min(lo, place[i * 4 + 1]); hi = Math.max(hi, place[i * 4 + 1] + 40); });
      const at = new THREE.InstancedBufferAttribute(p, 4), of = new THREE.InstancedBufferAttribute(t, 4, true), g = new THREE.InstancedBufferGeometry(); for (const name of ['position', 'normal']) g.setAttribute(name, square.attributes[name]); g.setIndex(square.index); g.setAttribute('place', at); g.setAttribute('tree', of); { g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (lo + hi) / 2, 0), Math.hypot(cell * 0.72, (hi - lo) / 2)); }
      const mesh = new THREE.Mesh(g, (beyond ? beyondFar : far)[kind]); mesh.position.set(cx, 0, cz); mesh.name = `Woods ${key}`; mesh.receiveShadow = !low; group.add(mesh); parts.push({ mesh, n, beyond, cell, x: cx, y: (lo + hi) / 2, z: cz }); if ((++done & 3) === 0) { const pause = work.checkpoint(); if (pause) await pause; }
    }
    return { place, tree };
  };
  const { place, tree } = await plant(list, near);
  const kinds = Uint8Array.from(list, (t) => t[3]), { fine, choose } = leafyTrees(group, { light: world.groundUniforms, low, smooth, reach, most: phone ? 1500 : 4500, closest: low ? 0 : 260, ground: alpsHeight, near, place, tree, kinds, shown: leafyNow });
  world.scene.add(group);
  // far off a wood is the photograph's: only its tallest stand up from it
  const share = (away) => (low ? (away > 4600 ? 0 : Math.max(0.10, 1.12 - away / 1900)) : away > 11000 ? 0 : Math.max(0.12, 1.15 - away / 5200));
  world.alps.forest = { group, count: list.length, gardens: G, near: fine.map((f) => f.mesh), leaves: fine.map((f) => f.meshes[1]), /** More woods, farther out: x and z in steps of 2 m. */ async extend(woods) {
    const n = woods.length / 4, m = low ? (whole ? 20000 : 8000) : n, more = []; for (let i = 0; i < m; i++) { const x = woods[i] * 2, z = woods[n + i] * 2, h = woods[2 * n + i] / 4, y = alpsHeight(x, z), conifer = h > 13 && (y > 60 ? rng() < 0.85 : rng() < 0.4); more.push([x, y, z, conifer ? KIND.SPRUCE : KIND.CROWN, conifer ? h * (0.38 + rng() * 0.14) : h * (0.72 + rng() * 0.3), h, 0.95 + woods[3 * n + i] * 2 / 210, 0.75]); }
    await plant(more, null, 1); world.alps.forest.beyond = m;
  }, update(eye) { for (const p of parts) { const away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - p.cell * 0.6; p.mesh.geometry.instanceCount = Math.ceil(p.n * Math.min(1, p.beyond ? 2.4 - away / (low ? 2600 : 4500) : share(away))); p.mesh.visible = p.mesh.geometry.instanceCount > 0; } choose(eye); } };
}
