// The woods on the mountainsides: a tree for every 14 m of them, 740,000, each where the laser survey found a crown and as
// high (tools/alps/slopes.py: woods.bin.gz). Squares of 1.8 km, a draw each; in it the trees stand in the order of a
// lottery, so that its first tenth is a thin wood of the same shape: the farther off, the fewer are drawn, each a little
// wider, and none appears at once: the vertex shader lets every tree grow as the eye comes near.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { snow } from './season.js';
import { BUSH } from './forest.js';
import { CLUMP, cut, leafTexture, through, wholeTree } from './leaves.js';
import { createWorkSlices } from '../world/work-slices.js';

export const CELL = 14, GRID = { x: -6000, z: -6500, nx: 1715, nz: 929 };
const BLOCK = 128, UNIT = 0.1, GROW = 0.08, SPREAD = [2, 7, 11.4];                   // (a crown's place in its cell: thirds)

/** How many of the trees are drawn at a distance: all up to `full` metres, none from `end` on. The same sum is in the shader. */
export const shareAt = (d, full, end) => Math.min(1, (full / Math.max(d, 1)) ** 1.35) * (1 - Math.min(1, Math.max(0, (d - end * 0.8) / (end * 0.2))));

/** The cells' trees by squares: { x, z, n, place (Int16: x, y, z in 10 cm from the middle, turn; below nought: broadleaved), tree (width, height, light, lot) } */
export async function readWoods(share = 1, pause = null) {
  const cells = await gunzip('woods.bin.gz'), rng = makeRng(6151), blocks = [];
  for (let bz = 0; bz < GRID.nz; bz += BLOCK) for (let bx = 0; bx < GRID.nx; bx += BLOCK) {
    const list = [], x0 = GRID.x + (bx + BLOCK / 2) * CELL, z0 = GRID.z + (bz + BLOCK / 2) * CELL;
    for (let j = bz; j < Math.min(GRID.nz, bz + BLOCK); j++) for (let i = bx; i < Math.min(GRID.nx, bx + BLOCK); i++) { const v = cells[j * GRID.nx + i]; if (v && (share >= 1 || rng() < share)) list.push(j * GRID.nx + i); }
    const n = list.length; if (!n) continue;
    for (let k = n - 1; k > 0; k--) { const q = Math.floor(rng() * (k + 1)); [list[k], list[q]] = [list[q], list[k]]; }
    const place = new Int16Array(n * 4), tree = new Uint8Array(n * 4), y0 = Math.round(alpsHeight(x0, z0)); let lo = 1e9, hi = -1e9;
    for (let k = 0; k < n; k++) {
      const i = list[k] % GRID.nx, j = (list[k] - i) / GRID.nx, v = cells[list[k]], h = 3 + 2.6 * (v >> 4), at = v & 15, x = GRID.x + i * CELL + SPREAD[at % 3] + rng() * 2 - 1, z = GRID.z + j * CELL + SPREAD[Math.floor(at / 3)] + rng() * 2 - 1, y = alpsHeight(x, z), needles = h > 9 && rng() < 0.42 + y / 420, r = rng();
      const wide = needles ? Math.max(5, h * (0.30 + 0.12 * r)) : Math.max(5.5, h * (0.55 + 0.25 * r)); place[k * 4] = Math.round((x - x0) / UNIT); place[k * 4 + 1] = Math.max(-32768, Math.min(32767, Math.round((y - 0.5 - y0) / UNIT))); place[k * 4 + 2] = Math.round((z - z0) / UNIT); place[k * 4 + 3] = (needles ? 1 : -1) * (1 + Math.floor(rng() * 6000));
      tree[k * 4] = Math.min(255, wide * 12); tree[k * 4 + 1] = Math.min(255, h * 5); tree[k * 4 + 2] = Math.floor(rng() * 256); tree[k * 4 + 3] = Math.floor(k / n * 256); lo = Math.min(lo, y); hi = Math.max(hi, y + h);
    }
    blocks.push({ x: x0, y: y0, z: z0, lo, hi, n, place, tree }); const wait = pause?.checkpoint(); if (wait) await wait;
  }
  return blocks;
}

/** Each tree is a picture of a whole one (leaves.js), standing up and turned to the eye, lit as if it were round: forest.js has the same for the valley. */
function material(full, end, smooth, tone, close) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7, side: THREE.DoubleSide, alphaToCoverage: smooth }), picture = leafTexture();
  m.onBeforeCompile = (sh, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer); sh.uniforms.uSnow = snow; sh.uniforms.uLeaves = { value: picture }; if (close) Object.assign(sh.uniforms, close.uniforms);              // (the haze: js/world/sky.js)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 place, tree; varying vec3 vTint, vFar; varying vec2 vTile; varying vec3 vRound; uniform float uSnow; ' + BUSH + (close ? '\n' + close.glsl : ''))
      .replace('#include <beginnormal_vertex>', `float needles = step(0., place.w); vec3 foot = place.xyz * ${UNIT.toFixed(3)}, eye_ = cameraPosition - (modelMatrix * vec4(foot, 1.)).xyz; float away = length(eye_), level = max(length(eye_.xz), .01);
        float share = min(1., pow(${full}. / max(away, 1.), 1.35)) * (1. - clamp((away - ${(end * 0.8).toFixed(1)}) / ${(end * 0.2).toFixed(1)}, 0., 1.)), grown = clamp((share - tree.w * .99) / ${GROW}, 0., 1.)${close ? ' * pictured(cameraPosition - eye_)' : ''};
        // (seen from above it leans back towards the eye, and is as wide as high)
        vec2 span = vec2(tree.x * 21.25 * (1.7 - .7 * share), tree.y * 51.), to = eye_.xz / level; float low_ = (1. - needles) * bush(span.y), dive = clamp(eye_.y / away, 0., 1.), flat_ = sqrt(1. - dive * dive); vec3 right = vec3(to.y, 0., -to.x), above = vec3(-to.x * dive, flat_, -to.y * dive);
        vec3 objectNormal = vec3(to.x, 0., to.y); vRound = vec3(position.xy, needles);`)
      .replace('#include <begin_vertex>', `vec3 transformed = foot + (vec3(0., span.y * settled(.5, low_), 0.) + right * position.x * span.x * .53 + above * position.y * mix(span.y * (1. + .42 * low_), span.x, dive * dive) * .51) * grown;
        float high = .5 + .5 * position.y, light = .72 + .5 * tree.z, lit = .62 + .42 * high; vTint = mix(mix(vec3(.036, .054, .021), vec3(.027, .052, .018), tree.z), mix(vec3(.020, .037, .024), vec3(.016, .037, .019), tree.z), needles) * light * lit;
        // (winter: spruces dusted white, the most on their upper boughs; the others bare)
        vTint = mix(vTint, mix(vec3(.21, .195, .185) * (.75 + .4 * high) * light, mix(vTint, vec3(.60, .65, .72), .20 + .42 * high * tree.z), needles), uSnow);
        vTint *= vec3(${tone.map((v) => v.toFixed(3))});
        // (what stands for its leaves' own light and shade when it is too small to show them)
        vFar = mix(mix(vec3(1.62, 1.36, 1.40), vec3(2.45, 1.70, 1.62), needles), vec3(1.28), uSnow);
        float pick = mod(floor(abs(place.w)), 4.), tile = needles > .5 ? ${CLUMP.SPRUCE}. + mod(pick, 2.) : uSnow > .5 ? ${CLUMP.BARE}. + mod(pick, 2.) : ${CLUMP.TREE}. + pick;
        vTile = (vec2(mod(tile, 4.), floor(tile / 4.)) + vec2(.5 + (mod(abs(place.w), 8.) < 4. ? .49 : -.49) * position.x, .5 - .49 * position.y)) / 4.;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint, vFar; varying vec2 vTile; varying vec3 vRound; uniform sampler2D uLeaves;')
      // (small, a tree's picture is a blur: from some 15 pixels down its outline is drawn instead, a spruce's narrow, a broad crown's round, and its light is the slope's)
      .replace('#include <color_fragment>', `float texels = length(dFdx(vTile)) * 512., small = smoothstep(2., 9., texels), tiny = smoothstep(6., 12., texels); vec4 leaf = texture2D(uLeaves, vTile, .7 * small - .7); vec2 egg = vec2(vRound.x * 1.12, (vRound.y - .12) * 1.14);
        float within = mix(leaf.a - mix(.42, .24, small), mix(1. - dot(egg, egg), .50 - .44 * vRound.y - abs(vRound.x), step(.5, vRound.z)), tiny); ${cut('within', smooth)} diffuseColor.rgb = vTint * mix(vec3(max(.12, 3.1 * leaf.r - .24)), vFar + .36 * vRound.y, tiny);`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vec3(vRound.x * .85, mix(vRound.y * .60 + .56, .62, vRound.z), .72 * sqrt(max(.08, 1. - .8 * dot(vRound.xy, vRound.xy))))); normal = normalize(mix(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz, .42 * tiny));').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.9; ${through('clamp(dot(vRound.xy, vRound.xy), 0., 1.) * (1. - .6 * tiny)')}`);
  };
  m.customProgramCacheKey = () => `alps-woods-${full}-${end}-${smooth}-${tone}-${!!close}`; return m;
}

/** These squares of trees (`side` m wide) in the scene; the farther off, the fewer: { group, count, parts, update(eye) }. `close`: { glsl, uniforms } with `pictured(place)`: how much of a tree's picture there is where others stand for it near the eye */
export function woodsOf(world, blocks, side, name, tone = [1, 1, 1], most = 9000, close = null) {
  const phone = world.lowDetail, low = phone || world.quality === 'low', plain = low && world.quality !== 'high', full = plain ? 650 : low ? 850 : 1450, end = plain ? 4200 : low ? 5600 : most;
  const group = new THREE.Group(), leaves = material(full, end, world.quality === 'high', tone, close), square = wholeTree(), parts = []; group.name = name; let count = 0;
  for (const b of blocks) {
    const place = new THREE.InstancedBufferAttribute(b.place, 4), tree = new THREE.InstancedBufferAttribute(b.tree, 4, true), r = side / 2, sphere = new THREE.Sphere(new THREE.Vector3(0, (b.lo + b.hi) / 2 - b.y, 0), Math.hypot(r * 1.4143, (b.hi - b.lo) / 2 + 10));
    const g = new THREE.InstancedBufferGeometry(); for (const name of ['position', 'normal']) g.setAttribute(name, square.attributes[name]); g.setIndex(square.index); g.setAttribute('place', place); g.setAttribute('tree', tree); g.boundingSphere = sphere; g.instanceCount = b.n;
    const mesh = new THREE.Mesh(g, leaves); mesh.position.set(b.x, b.y, b.z); mesh.name = `Wood ${b.x}:${b.z}`; group.add(mesh); parts.push({ mesh, r, ...b }); count += b.n; b.place = b.tree = null;
  }
  world.scene.add(group);
  return { group, count, parts, update(eye) {
    for (const p of parts) { const d = Math.hypot(Math.max(0, Math.abs(p.x - eye.x) - p.r), Math.max(0, p.lo - eye.y, eye.y - p.hi), Math.max(0, Math.abs(p.z - eye.z) - p.r)), n = Math.ceil(p.n * Math.min(1, shareAt(d, full, end) * 1.01)); p.mesh.visible = n > 0; p.mesh.geometry.instanceCount = Math.max(1, n); }
  } };
}
export async function addWoods(world) {
  const plain = (world.lowDetail || world.quality === 'low') && world.quality !== 'high'; world.alps.woods = woodsOf(world, await readWoods(plain ? 0.6 : 1, createWorkSlices()), BLOCK * CELL, 'Woods on the mountainsides');
}
