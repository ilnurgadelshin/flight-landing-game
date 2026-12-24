// The woods on the mountainsides: a tree for every 14 m of them, 740,000, each where the laser survey found a crown and as
// high (tools/alps/slopes.py: woods.bin.gz). Squares of 1.8 km, a draw each; in it the trees stand in the order of a
// lottery, so that its first tenth is a thin wood of the same shape: the farther off, the fewer are drawn, each a little
// wider, and none appears at once: the vertex shader lets every tree grow as the eye comes near.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { snow } from './season.js';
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

/** A tree of rings: (cosine, ring, sine) for each corner; ring 0 and 1 its skirts, 2 its top. The shader gives them their place by its kind. */
function shape(sides, rings) {
  const at = [], index = []; for (let r = 0; r < rings; r++) for (let k = 0; k < sides; k++) { const a = (k + r * 0.5) / sides * 6.28319; at.push(Math.cos(a), rings === 1 ? 0 : r, Math.sin(a)); } at.push(0, 2, 0);
  for (let r = 0; r + 1 < rings; r++) for (let k = 0; k < sides; k++) { const a = r * sides + k, b = r * sides + (k + 1) % sides, c = a + sides, d = b + sides; index.push(a, c, b, b, c, d); }
  const top = rings * sides, last = top - sides; for (let k = 0; k < sides; k++) index.push(last + k, top, last + (k + 1) % sides); return { at, index };
}

function material(full, end, uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7 });
  m.onBeforeCompile = (sh, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer); Object.assign(sh.uniforms, uniforms); sh.uniforms.uSnow = snow;              // (the haze: js/world/sky.js)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 place, tree; varying vec3 vTint; uniform float uSnow;')
      .replace('#include <beginnormal_vertex>', `float needles = step(0., place.w), turn = place.w * .0010472, tc = cos(turn), ts = sin(turn); vec2 dir = vec2(tc * position.x + ts * position.z, tc * position.z - ts * position.x);
        // (skirts of a spruce: wide below, half as wide above; a broad crown: widest above its middle)
        float ring = position.y, high = ring < .5 ? mix(.16, .04, needles) : ring < 1.5 ? mix(.60, .46, needles) : 1., out_ = ring < .5 ? mix(.36, .5, needles) : ring < 1.5 ? mix(.5, .29, needles) : 0.;
        vec3 objectNormal = normalize(vec3(dir.x, mix((high - .5) * 2.2, .42, needles) + (ring > 1.5 ? 1. : 0.), dir.y));`)
      .replace('#include <begin_vertex>', `vec3 foot = place.xyz * ${UNIT.toFixed(3)}; float away = distance((modelMatrix * vec4(foot, 1.)).xyz, cameraPosition);
        float share = min(1., pow(${full}. / max(away, 1.), 1.35)) * (1. - clamp((away - ${(end * 0.8).toFixed(1)}) / ${(end * 0.2).toFixed(1)}, 0., 1.)), grown = clamp((share - tree.w * .99) / ${GROW}, 0., 1.), wide = tree.x * 21.25 * (1.7 - .7 * share);
        vec3 transformed = foot + vec3(dir.x * out_ * wide, high * tree.y * 51., dir.y * out_ * wide) * grown;
        float light = .72 + .5 * tree.z, lit = .50 + .56 * high; vTint = mix(mix(vec3(.036, .054, .021), vec3(.027, .052, .018), tree.z), mix(vec3(.020, .037, .024), vec3(.016, .037, .019), tree.z), needles) * light * lit;
        // (winter: spruces dusted white, the most on their upper boughs; the others bare)
        vTint = mix(vTint, mix(vec3(.21, .195, .185) * (.75 + .4 * high) * light, mix(vTint, vec3(.60, .65, .72), .20 + .42 * high * tree.z), needles), uSnow);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;').replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.9;');
  };
  m.customProgramCacheKey = () => `alps-woods-${full}-${end}`; return m;
}

export async function addWoods(world) {
  const phone = world.lowDetail, low = phone || world.quality === 'low', plain = low && world.quality !== 'high', full = plain ? 650 : low ? 850 : 1450, end = plain ? 4200 : low ? 5600 : 9000, CLOSE = low ? 600 : 1300;
  const blocks = await readWoods(plain ? 0.6 : 1, createWorkSlices()), group = new THREE.Group(), leaves = material(full, end, {}), shapes = [shape(5, 2), shape(4, 1)], parts = []; group.name = 'Woods on the mountainsides'; let count = 0;
  for (const b of blocks) {
    const place = new THREE.InstancedBufferAttribute(b.place, 4), tree = new THREE.InstancedBufferAttribute(b.tree, 4, true), r = BLOCK * CELL / 2, sphere = new THREE.Sphere(new THREE.Vector3(0, (b.lo + b.hi) / 2 - b.y, 0), Math.hypot(r * 1.4143, (b.hi - b.lo) / 2 + 10));
    const [near, far] = shapes.map((s) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.at, 3)); g.setIndex(s.index); g.setAttribute('place', place); g.setAttribute('tree', tree); g.boundingSphere = sphere; g.instanceCount = b.n; return g; });
    const mesh = new THREE.Mesh(far, leaves); mesh.position.set(b.x, b.y, b.z); mesh.name = `Wood ${b.x}:${b.z}`; group.add(mesh); parts.push({ mesh, near, far, r, ...b }); count += b.n; b.place = b.tree = null;
  }
  world.scene.add(group);
  world.alps.woods = { group, count, parts, update(eye) {
    for (const p of parts) { const d = Math.hypot(Math.max(0, Math.abs(p.x - eye.x) - p.r), Math.max(0, p.lo - eye.y, eye.y - p.hi), Math.max(0, Math.abs(p.z - eye.z) - p.r)), n = Math.ceil(p.n * Math.min(1, shareAt(d, full, end) * 1.01)); p.mesh.visible = n > 0; const g = p.mesh.geometry = d < CLOSE ? p.near : p.far; g.instanceCount = Math.max(1, n); }
  } };
}
