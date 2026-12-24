// The streets, lanes and car parks beside the approach as the map has them (tools/alps/roads.py: roads.json.gz, 456 km). Their asphalt is drawn into
// the city's map from above (shade.js: how far it is to the kerb, so its edge is sharp however near) and coloured by the
// ground's material (land.js). Here: the dashes on the main ones, the lines between the bays of a car park, and the cars that stand
// there and at the kerbs of the smaller streets.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { lightCity } from './shade.js';
import { lieSnow } from './season.js';
import { SURFACE } from './surfaces.js';
import { makeRng } from '../physics/atmosphere.js';

const MAIN = 2, CELL = 400;                                    // (classes 0 to 2: primary, secondary, tertiary)
/** What the ground does with them: `lie`: the map's blue (metres to the kerb, inside positive) and alpha (grass where houses were left out). */
export const ROADS_GLSL = `
      // a yard or a slope between the houses is in the photograph as light as it was at noon in summer, and blurred: calmer, a lawn a lawn's green
      { float town_ = smoothstep(.12, .5, max(cover.b, near_)) * (1. - cover.r) * (1. - wood) * (1. - airfield) * uReady, l = dot(land, vec3(.2126, .7152, .0722)) / max(cast_, .3), green_ = smoothstep(.0, .10, (land.g - max(land.r, land.b)) / max(l, .01));
        land *= mix(1., (.105 + max(l - .105, 0.) * .34) / max(l, .105), town_); land = mix(land, vec3(.074, .108, .043) * cast_ * mix(.75, 1.3, smoothstep(.04, .16, l)), .5 * town_ * green_); }
      if (street_ > -3.4 && offField > .01) {
        float soft = clamp(fwidth(street_) * .75, .10, 3.), on = smoothstep(-soft, soft, street_) * offField, worn = uSurfOn > .5 && far < 900. ? mix(textureGrad(uSurf, vec3(vGroundXZ / 21., ${SURFACE.ASPHALT}.), groundDx / 21., groundDy / 21.).g * 2., 1., smoothstep(500., 900., far)) : 1.;
        // the pavement beside it, in a town; its kerb while that is wider than a pixel; the asphalt, with a little of what the photograph shows on it
        float beside = smoothstep(-2.9 - soft, -2.5 + soft, street_) * (1. - on) * smoothstep(.25, .6, max(cover.b, near_)) * offField * (1. - lawn_);
        land = mix(land, vec3(.175, .168, .155) * cast_, .55 * beside); land = mix(land, vec3(.26, .25, .235) * cast_, (1. - smoothstep(.10, .26, abs(street_ + .12))) * (1. - smoothstep(.12, .40, soft)) * offField * .7);
        vec3 tar = vec3(.074, .081, .094) * (.55 + .45 * worn) * cast_; land = mix(land, mix(tar, land * .55, .14 * near_), on * .92); road_ = on;
      }`;

/** Where another street is within `reach` of a place (m); a lane that joins needs less room. */
function crossings(roads) {
  const grid = new Map(), G = 40; roads.forEach((r, k) => { for (let i = 2; i + 3 < r.length; i += 2) { const [ax, az, bx, bz] = [r[i] / 10, r[i + 1] / 10, r[i + 2] / 10, r[i + 3] / 10], n = Math.ceil(Math.hypot(bx - ax, bz - az) / G); for (let j = 0; j <= n; j++) { const key = `${Math.floor((ax + (bx - ax) * j / n) / G)}:${Math.floor((az + (bz - az) * j / n) / G)}`; if (!grid.has(key)) grid.set(key, []); grid.get(key).push([k, ax, az, bx, bz, r[1] / 20, r[0] === 5]); } } });
  return (x, z, own, reach) => { const i = Math.floor(x / G), j = Math.floor(z / G); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const [k, ax, az, bx, bz, half, lane] of grid.get(`${i + a}:${j + b}`) || []) { if (k === own) continue; const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - ax - t * dx, z - az - t * dz) < half + (lane ? reach * 0.4 : reach)) return true; } return false; };
}
/** Places along a road, `step` apart: f(x, z, way it runs as an angle, metres from its end). */
function along(r, step, f) { let left = step / 2; for (let i = 2; i + 3 < r.length; i += 2) { const ax = r[i] / 10, az = r[i + 1] / 10, dx = r[i + 2] / 10 - ax, dz = r[i + 3] / 10 - az, l = Math.hypot(dx, dz); while (left < l) { f(ax + dx * left / l, az + dz * left / l, Math.atan2(dz, dx)); left += step; } left -= l; } }
/** Not on the airport, nor where the river is. */
const offField = (x, z) => x > 1840 || Math.abs(z - 175) > 560;

/** A car of 22 triangles: body, cabin, and the dark it stands on. `skin`: 0 paint, 1 glass, 2 shadow. */
function carShape() {
  const at = [], skin = [], index = [], quad = (q, s) => { const i = at.length / 3; q.forEach((p) => { at.push(...p); skin.push(s); }); index.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const box = (x0, x1, x2, x3, y0, y1, w0, w1, side, top) => { const a = [x0, y0, w0], b = [x3, y0, w0], c = [x3, y0, -w0], d = [x0, y0, -w0], e = [x1, y1, w1], f = [x2, y1, w1], g = [x2, y1, -w1], h = [x1, y1, -w1]; quad([a, b, f, e], side); quad([c, d, h, g], side); quad([b, c, g, f], side); quad([d, a, e, h], side); quad([e, f, g, h], top); };
  box(-2.15, -2.1, 2.05, 2.15, 0.28, 0.92, 0.88, 0.84, 0, 0); box(-1.75, -1.25, 0.55, 1.15, 0.92, 1.46, 0.80, 0.62, 1, 0); quad([[-2.3, 0.07, 1.02], [2.3, 0.07, 1.02], [2.3, 0.07, -1.02], [-2.3, 0.07, -1.02]], 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals(); g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 1)); return g;
}
const PAINTS = [[214, 214, 210], [172, 176, 178], [92, 96, 100], [34, 36, 40], [120, 30, 28], [34, 58, 96], [60, 62, 64], [196, 192, 178], [46, 70, 54], [140, 142, 146]];

/** Instanced things that lie about the city, in squares of 400 m: `list`: [x, y, z, turn, r, g, b]. */
function squares(name, list, shape, material, reach) {
  const cells = new Map(), group = new THREE.Group(), parts = []; group.name = name; for (const q of list) { const key = `${Math.floor(q[0] / CELL)}:${Math.floor(q[2] / CELL)}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(q); }
  for (const [key, own] of cells) {
    const [cx, cz] = key.split(':').map((q) => (+q + 0.5) * CELL), n = own.length, place = new Float32Array(n * 4), paint = new Uint8Array(n * 4); let low = 1e9, high = -1e9; own.forEach((q, i) => { place.set([q[0] - cx, q[1], q[2] - cz, q[3]], i * 4); paint.set([q[4], q[5], q[6], 255], i * 4); low = Math.min(low, q[1]); high = Math.max(high, q[1]); });
    const g = new THREE.InstancedBufferGeometry(); for (const k of Object.keys(shape.attributes)) g.setAttribute(k, shape.attributes[k]); g.setIndex(shape.index); g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4)); g.setAttribute('paint', new THREE.InstancedBufferAttribute(paint, 4, true)); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (low + high) / 2, 0), Math.hypot(CELL * 0.72, (high - low) / 2 + 3));
    const mesh = new THREE.Mesh(g, material); mesh.position.set(cx, 0, cz); mesh.name = `${name} ${key}`; mesh.visible = false; group.add(mesh); parts.push({ mesh, x: cx, y: (low + high) / 2, z: cz });
  }
  return { group, count: list.length, update(eye) { for (const p of parts) p.mesh.visible = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - CELL * 0.72 < reach; } };
}
const PLACED = 'float c = cos(place.w), s = sin(place.w), off = distance(cameraPosition, (modelMatrix * vec4(place.xyz, 1.)).xyz);';

/** Is there a house here? By the outlines of the city's houses (city.js). */
export function houses(d) {
  const G = 30, grid = new Map(), inside = (i, x, z) => { let s = false; const n = d.sides[i], f = d.first[i]; for (let a = 0, b = n - 1; a < n; b = a++) { const ax = d.x[i] + d.dx[f + a] / 16, az = d.z[i] + d.dz[f + a] / 16, bx = d.x[i] + d.dx[f + b] / 16, bz = d.z[i] + d.dz[f + b] / 16; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) s = !s; } return s; };
  for (let i = 0; i < d.n; i++) {
    if (Math.abs(d.x[i] - 5200) > 3800 || Math.abs(d.z[i]) > 2000) continue; let x0 = 0, x1 = 0, z0 = 0, z1 = 0; for (let k = d.first[i]; k < d.first[i] + d.sides[i]; k++) { x0 = Math.min(x0, d.dx[k]); x1 = Math.max(x1, d.dx[k]); z0 = Math.min(z0, d.dz[k]); z1 = Math.max(z1, d.dz[k]); }
    for (let a = Math.floor((d.x[i] + x0 / 16) / G); a <= (d.x[i] + x1 / 16) / G; a++) for (let b = Math.floor((d.z[i] + z0 / 16) / G); b <= (d.z[i] + z1 / 16) / G; b++) { const key = `${a}:${b}`; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i); }
  }
  return (x, z) => !!grid.get(`${Math.floor(x / G)}:${Math.floor(z / G)}`)?.some((i) => inside(i, x, z));
}
/** Every dash and every parked car: [x, y, z, turn, three bytes: a dash's length in dm; a car's paint]. `deckAt`: a bridge's deck there, or null; `house`: is there one? */
export function layOut({ roads, rows }, deckAt = () => null, house = () => false) {
  const rng = makeRng(8117), near = crossings(roads), dashes = [], cars = [];
  /** Is there room for a car: on no corner and no side of it a house? */
  const room = (x, z, a) => { const c = Math.cos(a), s = Math.sin(a); for (const f of [-2.3, 0, 2.3]) for (const w of [-1, 1]) if (house(x + c * f - s * w, z + s * f + c * w)) return false; return true; };
  roads.forEach((r, k) => {
    const half = r[1] / 20; if (r[0] <= MAIN) along(r, 7.5, (x, z, a) => { if (offField(x, z) && !near(x, z, k, 3.5)) dashes.push([x, alpsHeight(x, z) + 0.07, z, a, 30, 0, 0]); });
    else if (r[0] < 5) for (const side of [1, -1]) along(r, 6.1, (x, z, a) => { if (rng() > 0.52) return; const px = x - Math.sin(a) * side * (half - 0.95), pz = z + Math.cos(a) * side * (half - 0.95); if (offField(px, pz) && !near(px, pz, k, 5) && deckAt(px, pz) == null && room(px, pz, a)) cars.push([px, alpsHeight(px, pz), pz, a + (side < 0 ? Math.PI : 0) + (rng() - 0.5) * 0.05, ...PAINTS[Math.floor(rng() * PAINTS.length)]]); });
  });
  // in the car parks: a line on either side of each bay, and a car in six or seven of ten
  for (const [x0, z0, way, bays, behind] of rows) {
    if (!offField(x0 / 10, z0 / 10)) continue;
    const a = way * Math.PI / 180, ux = Math.cos(a), uz = Math.sin(a), step = behind ? 5.9 : 2.55, full = 0.5 + rng() * 0.35;
    for (let i = 0; i <= bays; i++) {
      const x = x0 / 10 + ux * i * step, z = z0 / 10 + uz * i * step, lx = x - ux * step / 2, lz = z - uz * step / 2; dashes.push([lx, alpsHeight(lx, lz) + 0.07, lz, a + Math.PI / 2, behind ? 20 : 46, 0, 0]);
      if (i < bays && rng() < full && room(x, z, a + (behind ? 0 : Math.PI / 2))) cars.push([x, alpsHeight(x, z), z, a + (behind ? 0 : Math.PI / 2) + (rng() < 0.5 ? Math.PI : 0) + (rng() - 0.5) * 0.05, ...PAINTS[Math.floor(rng() * PAINTS.length)]]);
    }
  }
  return { dashes, cars };
}

export async function addRoads(world) {
  const data = JSON.parse(new TextDecoder().decode(await gunzip('roads.json.gz'))), { dashes, cars } = layOut(data, world.alps.deckAt, world.alps.city ? houses(world.alps.city.data) : undefined); world.alps.shade.lie(data.roads, data.lawns, data.parks);
  // the dashes: 3 m by 15 cm; farther off wider and fainter, so that they fade instead of blinking
  const paint = new THREE.MeshStandardMaterial({ roughness: 0.85, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  paint.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(paint, sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 place, paint; varying float vThin;').replace('#include <begin_vertex>', `${PLACED} float wide = max(.15, off * .0011); vThin = .15 / wide * (1. - smoothstep(320., 620., off)); vec3 q = vec3(position.x * paint.r * 25.5, position.y, position.z * wide), transformed = place.xyz + vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vThin;').replace('#include <color_fragment>', 'diffuseColor = vec4(vec3(.52), vThin * .85); if (vThin < .02) discard;'); lightCity(sh, world.groundUniforms); }; paint.customProgramCacheKey = () => 'alps-dashes';
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, envMapIntensity: 0.9 });
  metal.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(metal, sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 place, paint; attribute float skin; varying vec3 vPaint; varying float vSkin;').replace('#include <beginnormal_vertex>', `${PLACED} vec3 objectNormal = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);`)
      .replace('#include <begin_vertex>', 'float grown = smoothstep(.0021, .0042, 1.5 / off); vec3 q = position * vec3(grown, skin > 1.5 ? 1. : grown, grown), transformed = place.xyz + vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z); vPaint = pow(paint.rgb, vec3(2.2)); vSkin = skin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaint; varying float vSkin;').replace('#include <color_fragment>', 'diffuseColor.rgb = vSkin < .5 ? vPaint * .8 : vSkin < 1.5 ? vec3(.022, .028, .034) : vec3(.016);').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n if (vSkin > 1.5) roughnessFactor = 1.; else if (vSkin > .5) roughnessFactor = .12;');
    lieSnow(sh, 0.5, 0.8, 0.85); lightCity(sh, world.groundUniforms); }; metal.customProgramCacheKey = () => 'alps-parked';
  const lines = squares('Dashes', dashes, flat, paint, 640), parked = squares('Parked cars', cars, carShape(), metal, 720); world.scene.add(lines.group, parked.group);
  world.alps.roads = { count: data.roads.length, lines, parked, update(eye) { lines.update(eye); parked.update(eye); } };
}
