// The valley's trees. Beside the approach every garden's and avenue's own, found one by one in the laser survey with their
// height and the width of their crown (tools/alps/forest.py: gardens.bin.gz); the mountainsides' woods: woods.js.
// From far a tree is a solid little shape; near the eye a leafy crown grows round it, ragged at its rim.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { snow } from './season.js';
import { CITY_GLSL } from './shade.js';
import { createWorkSlices } from '../world/work-slices.js';

const CELL = 1000, ROUGH = 900, KIND = { SPRUCE: 0, CROWN: 1 };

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
  if (!lobes) ball(0, 0.56, 0, 0.47, 0.92);
  else { ball(0, 0.60, 0, 0.36, 1.05); for (let k = 0; k < lobes; k++) { const a = k * 2.399 + 0.4, up = 0.34 + 0.44 * ((k * 0.618) % 1), o = 0.27 - Math.abs(up - 0.5) * 0.18; ball(Math.cos(a) * o, up, Math.sin(a) * o, 0.24 + 0.05 * rng(), 0.95); } }
  return { at, shade, index };
}

const VERTEX = `attribute float shade; attribute vec4 place, tree; uniform float uNear, uReach; varying vec3 vTint, vLeaf;`;
const PLACED = `vec2 span = vec2(tree.x, tree.y) * 25.5 * vec2(1., 2.); float c = cos(place.w), s = sin(place.w);
  // near the eye the leafy crown grows out of the plain shape it replaces, instead of appearing
  float grown = uNear > .5 ? mix(.80, 1.06, smoothstep(uReach, uReach * .72, distance((modelMatrix * vec4(place.xyz, 1.)).xz, cameraPosition.xz))) : .93;
  vec3 q = vec3(position.x * span.x * grown, position.y * span.y, position.z * span.x * grown); vLeaf = q + place.xyz;
  vec3 transformed = place.xyz + vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x);
  float light = tree.z * 2., green = tree.w; vec3 broad = mix(vec3(.050, .056, .022), vec3(.030, .054, .017), green), needle = mix(vec3(.026, .036, .022), vec3(.019, .036, .017), green); vTint = (uSpruce > .5 ? needle : broad) * light * shade; vTint = mix(vTint, uSpruce > .5 ? mix(vTint, vec3(.60, .65, .72), .22 + .45 * position.y * fract(place.w * 7.)) : vec3(.235, .215, .205) * (.62 + .5 * shade) * mix(1., light, .5), uSnow); if (uSnow > .5 && uSpruce < .5) { transformed.xz = place.xz + (transformed.xz - place.xz) * .84; }
  // (in the shadow of a house, tree by tree)
  vTint *= mix(.42, 1., cityLight((modelMatrix * vec4(place.x, place.y + span.y * (.35 + .5 * position.y), place.z, 1.)).xyz, vec3(0., 1., 0.)).x);;`;
function material(kind, near, reach, city) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.7 });
  m.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(m, sh, renderer);     // (the haze: js/world/sky.js)
    Object.assign(sh.uniforms, { uShade: city.uShade, uShades: city.uShades, uLay: city.uLay, uLayOn: city.uLayOn, uSnow: snow, uNear: { value: near ? 1 : 0 }, uReach: { value: reach }, uSpruce: { value: kind === KIND.SPRUCE ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX} uniform float uSpruce, uSnow; ${CITY_GLSL}`).replace('#include <beginnormal_vertex>', `float turnC = cos(place.w), turnS = sin(place.w); vec3 objectNormal = vec3(turnC * normal.x + turnS * normal.z, normal.y, turnC * normal.z - turnS * normal.x);`).replace('#include <begin_vertex>', PLACED);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vTint, vLeaf; uniform float uSnow;
      float leafAt(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float leaves(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(leafAt(i), leafAt(i + vec3(1., 0., 0.)), f.x), mix(leafAt(i + vec3(0., 1., 0.)), leafAt(i + vec3(1., 1., 0.)), f.x), f.y), mix(mix(leafAt(i + vec3(0., 0., 1.)), leafAt(i + vec3(1., 0., 1.)), f.x), mix(leafAt(i + vec3(0., 1., 1.)), leafAt(i + 1.), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', near ? `float clump = leaves(vLeaf * 1.5), twig = leaves(vLeaf * 4.3 + 7.); diffuseColor.rgb = vTint * (.52 + .62 * clump + .34 * twig);
        // ragged at the rim: where the crown turns away from the eye, only some of it is leaves
        if (abs(dot(normalize(vNormal), normalize(vViewPosition))) < (.62 + .30 * uSnow) * (clump * .62 + twig * .38) - .06) discard;` : 'diffuseColor.rgb = vTint;');
    // (light goes through leaves: a crown against the sun is not black)
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= 1.45;');
  };
  m.customProgramCacheKey = () => `alps-tree-${kind}-${near}`; return m;
}

/** A shape's geometry for many trees: where each stands and its turn; its width, height, light and green (bytes). */
function geometry(shape, place, tree) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(shape.at, 3)); g.setIndex(shape.index); g.computeVertexNormals(); g.setAttribute('shade', new THREE.Float32BufferAttribute(shape.shade, 1));
  g.setAttribute('place', place); g.setAttribute('tree', tree); return g;
}

export async function addForest(world) {
  const low = world.lowDetail || world.quality === 'low', phone = world.lowDetail, whole = !low || world.quality === 'high', work = createWorkSlices(), rng = makeRng(5521), bytes = await gunzip('gardens.bin.gz'), gardens = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  const list = [], { shade } = world.alps, nG = gardens.length / 6, G = Math.min(nG, whole ? nG : 16000), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  // [x, y, z, turn, kind, width, height, light, green]
  for (let i = 0; i < G; i++) { const x = gardens[i] / 2, z = gardens[nG + i] / 2, h = gardens[2 * nG + i] / 8, w = gardens[3 * nG + i] / 8, y = alpsHeight(x, z), conifer = (h > 9 && w < h * 0.42 && rng() < 0.75) || (y > 45 && h > 13 && rng() < 0.8), wide = conifer ? Math.max(h * 0.30, Math.min(h * 0.42, w)) : Math.max(h * 0.62, Math.min(h * 1.15, w * 1.12)); list.push([x, y, z, conifer ? KIND.SPRUCE : KIND.CROWN, wide, h, gardens[4 * nG + i] / 105, 0.3 + gardens[5 * nG + i] / 90]); shade.tree(x, z, wide * (conifer ? 0.7 : 1), h); }
  const group = new THREE.Group(), near = new Map(), NEAR = 100, plain = [spruce(2, 6), crown(0, 0)], shapes = low ? plain : [spruce(3, 8), crown(1, 0)], far = [0, 1].map((k) => material(k, false, 1, world.groundUniforms)), parts = []; let done = 0; group.name = 'Trees of the valley';
  /** Plant these: a mesh for each kind and square kilometre; returns where they stand and what they are. `near`: the squares they are found by when the eye is close. */
  const plant = async (list, near, beyond = 0) => {
    const cell = beyond ? 2 * CELL : CELL;
    const lots = new Map(); list.forEach((t, i) => { for (const [map, key] of [[lots, `${Math.floor(t[0] / cell)}:${Math.floor(t[2] / cell)}:${t[3]}`], [near, `${Math.floor(t[0] / NEAR)}:${Math.floor(t[2] / NEAR)}`]]) { if (!map) continue; if (!map.has(key)) map.set(key, []); map.get(key).push(i); } });
    const place = new Float32Array(list.length * 4), tree = new Uint8Array(list.length * 4); list.forEach((t, i) => { place.set([t[0], t[1] - 0.3, t[2], rng() * 6.283], i * 4); const v = (0.86 + rng() * 0.28) * Math.min(1.35, Math.max(0.7, t[6])); tree.set([byte(t[4] * 10), byte(t[5] * 5), byte(v * 127.5), byte(Math.min(1, Math.max(0, t[7] + (rng() - 0.5) * 0.5)) * 255)], i * 4); });
    for (const [key, own] of lots) {
      own.sort((a, b) => list[b][5] * (0.6 + place[b * 4 + 3] * 0.12) - list[a][5] * (0.6 + place[a * 4 + 3] * 0.12));         // (the tall ones, give or take, are seen from farther)
      const kind = +key.split(':')[2], n = own.length, p = new Float32Array(n * 4), t = new Uint8Array(n * 4), [cx, cz] = key.split(':').map((q) => (+q + 0.5) * cell); let lo = 1e9, hi = -1e9;
      own.forEach((i, k) => { p.set(place.subarray(i * 4, i * 4 + 4), k * 4); p[k * 4] -= cx; p[k * 4 + 2] -= cz; t.set(tree.subarray(i * 4, i * 4 + 4), k * 4); lo = Math.min(lo, place[i * 4 + 1]); hi = Math.max(hi, place[i * 4 + 1] + 40); });
      // (from ROUGH metres on, and down the valley always, the plainest shape: the same trees in the same places)
      const at = new THREE.InstancedBufferAttribute(p, 4), of = new THREE.InstancedBufferAttribute(t, 4, true), rough = geometry(plain[kind], at, of), g = low || beyond ? rough : geometry(shapes[kind], at, of); for (const q of new Set([g, rough])) { q.instanceCount = n; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (lo + hi) / 2, 0), Math.hypot(cell * 0.72, (hi - lo) / 2)); }
      const mesh = new THREE.Mesh(g, far[kind]); mesh.position.set(cx, 0, cz); mesh.name = `Woods ${key}`; mesh.receiveShadow = !low; group.add(mesh); parts.push({ mesh, n, beyond, cell, g, rough, x: cx, y: (lo + hi) / 2, z: cz }); if ((++done & 3) === 0) { const pause = work.checkpoint(); if (pause) await pause; }
    }
    return { place, tree };
  };
  const { place, tree } = await plant(list, near);
  // the trees about the eye, leafy: chosen anew as it moves; on a computer the nearest of them in the finest shape
  const reach = phone ? 330 : 560, most = phone ? 1500 : 4500, closest = low ? 0 : 260, leafy = [0, 1].map((kind) => material(kind, true, reach, world.groundUniforms)), fine = [spruce(4, 8), crown(0, 5), ...(low ? [] : [spruce(6, 11), crown(1, 6)])].map((shape, k) => {
    const kind = k % 2;
    const p = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage), t = new THREE.InstancedBufferAttribute(new Uint8Array(most * 4), 4, true).setUsage(THREE.DynamicDrawUsage), g = geometry(shape, p, t); g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, leafy[kind]); mesh.frustumCulled = false; mesh.name = `Trees near ${k}`; mesh.visible = false; mesh.receiveShadow = !low; group.add(mesh); return { mesh, p, t };
  });
  const last = new THREE.Vector3(1e9, 0, 0), choose = (eye) => {
    if (last.distanceToSquared(eye) < 625) return; last.copy(eye); const count = fine.map(() => 0), r = Math.ceil(reach / NEAR), cx = Math.floor(eye.x / NEAR), cz = Math.floor(eye.z / NEAR), away = eye.y - alpsHeight(eye.x, eye.z);
    if (away < reach) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const i of near.get(`${cx + a}:${cz + b}`) || []) { const off = (list[i][0] - eye.x) ** 2 + (list[i][2] - eye.z) ** 2; if (off > reach * reach) continue; const k = list[i][3] + (off + away * away < closest * closest ? 2 : 0), n = count[k]; if (n >= most) continue; fine[k].p.array.set(place.subarray(i * 4, i * 4 + 4), n * 4); fine[k].t.array.set(tree.subarray(i * 4, i * 4 + 4), n * 4); count[k]++; }
    fine.forEach((f, k) => { f.mesh.visible = count[k] > 0; f.mesh.geometry.instanceCount = count[k]; f.p.clearUpdateRanges(); f.p.addUpdateRange(0, count[k] * 4); f.t.clearUpdateRanges(); f.t.addUpdateRange(0, count[k] * 4); f.p.needsUpdate = f.t.needsUpdate = true; });
  };
  world.scene.add(group);
  // far off a wood is the photograph's: only its tallest stand up from it
  const share = (away) => (low ? (away > 4600 ? 0 : Math.max(0.10, 1.12 - away / 1900)) : away > 11000 ? 0 : Math.max(0.12, 1.15 - away / 5200));
  world.alps.forest = { group, count: list.length, gardens: G, near: fine.map((f) => f.mesh), /** More woods, farther out: x and z in steps of 2 m. */ async extend(woods) {
    const n = woods.length / 4, m = low ? (whole ? 20000 : 8000) : n, more = []; for (let i = 0; i < m; i++) { const x = woods[i] * 2, z = woods[n + i] * 2, h = woods[2 * n + i] / 4, y = alpsHeight(x, z), conifer = h > 13 && (y > 60 ? rng() < 0.85 : rng() < 0.4); more.push([x, y, z, conifer ? KIND.SPRUCE : KIND.CROWN, conifer ? h * (0.38 + rng() * 0.14) : h * (0.72 + rng() * 0.3), h, 0.95 + woods[3 * n + i] * 2 / 210, 0.75]); }
    await plant(more, null, 1); world.alps.forest.beyond = m;
  }, update(eye) { for (const p of parts) { const away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - p.cell * 0.6; p.mesh.geometry = away > ROUGH ? p.rough : p.g; p.mesh.geometry.instanceCount = Math.ceil(p.n * Math.min(1, p.beyond ? 2.4 - away / (low ? 2600 : 4500) : share(away))); p.mesh.visible = p.mesh.geometry.instanceCount > 0; } choose(eye); } };
}
