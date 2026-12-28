// Westhaven's fields. In the aerial photographs a field a few hundred metres ahead is a blur, however fine they are: a pixel
// of the picture spans metres of ground seen so flat. So the fields, about 2,400 with their outlines and crops (assets/
// scenery/fields.json, traced by tools/prepare-fields.py), are laid on the land as surfaces of their own, cut along the land's
// own triangles: a sharp edge with a verge, a headland ploughed along it, and rows, swaths and wheel tracks that are worked
// out for every pixel and each fade before they are finer than one. The photograph keeps its say in the broad light and dark.
import * as THREE from 'three';
import { TERRAIN } from '../physics/terrain.js';
import { makeRng } from '../physics/atmosphere.js';
import { sceneryGroundCell, sceneryGroundHeight } from './scenery-ground.js';
import { createWorkSlices } from './work-slices.js';
import { GROUND_MATERIAL_GLSL } from './ground-materials.js';
import { DULL_GLSL, ROUGH_GRASS_GLSL } from './airport-ground.js';

export const KIND = { TILLED: 0, STRAW: 1, GRAIN: 2, HAY: 3, PASTURE: 4, MAIZE: 5 };
export const BAND = 9;                            // the headland: this far in from the edge (m), as the outlines have it
const SIDE = 5000, BALES_FROM = 3200;
// What each kind looks like in this season (linear); the photographs, taken in April, give half of the colour
const LOOK = [[0.150, 0.098, 0.058], [0.375, 0.275, 0.128], [0.082, 0.138, 0.034], [0.142, 0.178, 0.060], [0.092, 0.132, 0.044], [0.270, 0.198, 0.108]];

/** The points of an outline in metres, [x, z] each. */
export function points(steps) { const out = []; let x = 0, z = 0; for (let i = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / 2, (z += steps[i + 1]) / 2]); return out; }

let asked = null;
/** The outlines and the map of woods (read once). */
export const readFields = () => (asked ??= fetch(new URL('../../assets/scenery/fields.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`Fields: HTTP ${r.status}`); return r.json(); }));

/** What the photographs show at a place: (x, z) => 0 neither, 1 a wood, 2 a field. */
export function coverMap({ x, z, cell, nx, nz, runs }) {
  const kind = new Uint8Array(nx * nz); for (let i = 0, at = 0; i < runs.length; i += 2) { kind.fill(runs[i], at, at + runs[i + 1]); at += runs[i + 1]; }
  return (px, pz) => { const i = Math.floor((px - x) / cell), j = Math.floor((pz - z) / cell); return i < 0 || j < 0 || i >= nx || j >= nz ? 0 : kind[j * nx + i]; };
}

/** One field as triangles: corners [x, z, across the rows, along them, distance from the edge], and three indices each. */
export function layOut(field) {
  const corners = [], index = [], turn = field.a * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn);
  if (field.s) {                                   // a strip: its rows follow its sides
    const [left, right] = field.s.map(points); let along = 0;
    left.forEach((a, i) => { const b = right[i], w = Math.hypot(a[0] - b[0], a[1] - b[1]); if (i) along += Math.hypot(a[0] - left[i - 1][0], a[1] - left[i - 1][1]);
      corners.push([...a, 0, along, 0], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, w / 2, along, w / 2], [...b, w, along, 0]);
      if (i) for (const k of [0, 1]) { const q = i * 3 + k; index.push(q - 3, q, q - 2, q - 2, q, q + 1); } });
    return { corners, index };
  }
  const outline = field.p.map(points), [x0, z0] = outline[0][0], inner = (field.i || []).map((rings) => rings.map(points));
  const add = (rings, edge) => {
    const from = corners.length, flat = rings.map((r) => r.map((p) => new THREE.Vector2(...p)));
    rings.forEach((r, k) => { for (const [x, z] of r) corners.push([x, z, (z - z0) * c - (x - x0) * s, (x - x0) * c + (z - z0) * s, edge(k)]); });
    for (const t of THREE.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) index.push(...t.map((i) => i + from));
  };
  if (field.f) { add(outline, () => BAND); return { corners, index }; }            // (far away: its rows, no headland)
  if (!inner.length) { add(outline, () => BAND / 2); return { corners, index }; }
  add([...outline, ...inner.map((r) => r[0])], (k) => (k < outline.length ? 0 : BAND));      // the headland round it
  for (const rings of inner) add(rings, () => BAND);
  return { corners, index };
}

/** The part of a shape on one side: `side` is above nought there. */
const cut = (poly, side) => { const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], p = side(a), q = side(b); if (p >= 0) out.push(a); if ((p > 0 && q < 0) || (p < 0 && q > 0)) { const t = p / (p - q); out.push(a.map((v, k) => v + (b[k] - v) * t)); } } return out; };
/** A triangle cut along the land's own (squares of `step` metres, each halved from its south-west to its north-east corner): `emit` gets each piece's corners. */
export function cutToLand(triangle, step, emit) {
  const span = (poly, k) => { let lo = Infinity, hi = -Infinity; for (const p of poly) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } return [Math.floor(lo / step), Math.ceil(hi / step)]; };
  const [i0, i1] = span(triangle, 0);
  for (let i = i0; i < i1; i++) {
    const x = i * step, column = cut(cut(triangle, (p) => p[0] - x), (p) => x + step - p[0]); if (column.length < 3) continue;
    const [j0, j1] = span(column, 1);
    for (let j = j0; j < j1; j++) {
      const z = j * step, cell = cut(cut(column, (p) => p[1] - z), (p) => z + step - p[1]); if (cell.length < 3) continue;
      for (const sign of [1, -1]) { const half = cut(cell, (p) => sign * (step - (p[0] - x) - (p[1] - z))); if (half.length > 2) emit(half); }
    }
  }
}

/** The same on the land as it is drawn: its squares are larger in the far patches (landscape.js, scenery-ground.js). */
export function cutToPatches(triangle, low, emit) {
  let rest = [triangle]; const west = (p) => p[0] + 10000, north = (p) => 5000 - p[1];
  for (const side of [west, north]) rest = rest.flatMap((q) => (q.every((p) => side(p) >= 0) || q.every((p) => side(p) <= 0) ? [q] : [cut(q, side), cut(q, (p) => -side(p))]));
  for (const q of rest) { if (q.length < 3) continue; let x = 0, z = 0; for (const p of q) { x += p[0] / q.length; z += p[1] / q.length; } cutToLand(q, sceneryGroundCell(x, z, low).step, emit); }
}

/** The colour of a field: half its kind's, half the photograph's. A pasture's is the photograph's alone (the shader grows its grass on it); young grain in the April pictures is darker than any seen from the air in summer. */
export function lookOf(kind, photo, own) {
  if (kind === KIND.PASTURE) return photo;
  const c = LOOK[kind].map((v, i) => Math.min(1, (v * 0.55 + photo[i] * 0.45) * own)), light = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  if (kind !== KIND.GRAIN) return c;
  if (light > 0.2) return LOOK[kind].map((v) => v * 1.4);               // (three are white in the pictures)
  return light < 0.118 ? c.map((v, i) => v * (0.118 / light) * [1.20, 0.97, 0.96][i]) : c;
}

/** All fields, by squares: { x, z, position, normal, colour, field } with their triangles, and where round bales lie. */
export async function buildFields(fields, low, pause = null) {
  const squares = new Map(), rng = makeRng(40261), linear = (v) => (v / 255) ** 2.2, probe = 24, slope = new Map(), h = TERRAIN.heightAt, bales = [];
  const lean = (x, z) => { const key = `${x}:${z}`; let n = slope.get(key); if (!n) { const a = h(x - probe, z) - h(x + probe, z), b = h(x, z - probe) - h(x, z + probe), l = Math.hypot(a, 2 * probe, b); slope.set(key, n = [a / l, b / l]); } return n; };
  const normalAt = (x, z) => {                     // (as the land's: between its corners)
    const { x: x0, z: z0, step } = sceneryGroundCell(x, z, low), u = (x - x0) / step, v = (z - z0) / step, b = lean(x0 + step, z0), d = lean(x0, z0 + step), a = u + v <= 1 ? lean(x0, z0) : lean(x0 + step, z0 + step), p = u + v <= 1 ? u : 1 - v, q = u + v <= 1 ? v : 1 - u;
    return [a[0] + (b[0] - a[0]) * p + (d[0] - a[0]) * q, a[1] + (b[1] - a[1]) * p + (d[1] - a[1]) * q];
  };
  for (const field of fields) {
    const rest = pause?.checkpoint(); if (rest) await rest;
    const { corners, index } = layOut(field), [px, pz] = corners[0], key = `${Math.floor(px / SIDE)}:${Math.floor(pz / SIDE)}`;
    if (!squares.has(key)) squares.set(key, { x: (Math.floor(px / SIDE) + 0.5) * SIDE, z: (Math.floor(pz / SIDE) + 0.5) * SIDE, position: [], normal: [], colour: [], field: [], index: [] });
    const square = squares.get(key), known = new Map(), photo = field.c.map(linear), seed = rng(), own = 0.94 + 0.12 * rng(), colour = lookOf(field.k, photo, own);
    let mx = 0, mz = 0, grid = 0;                  // the piece's middle, on whose side of a seam in the land its corners are
    const corner = (p) => {
      const id = `${Math.round(p[0] * 50)}:${Math.round(p[1] * 50)}:${Math.round(p[4] * 10)}:${grid}`; let n = known.get(id); if (n !== undefined) return n;
      n = square.position.length / 3; known.set(id, n); const x = p[0] + (mx - p[0]) * 1e-4, z = p[1] + (mz - p[1]) * 1e-4, [nx, nz] = normalAt(x, z);
      square.position.push(p[0] - square.x, sceneryGroundHeight(x, z, low), p[1] - square.z); square.normal.push(nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz); square.colour.push(...colour); square.field.push(p[2], p[4], field.k + seed * 0.99); return n;
    };
    for (let i = 0; i < index.length; i += 3) cutToPatches([corners[index[i]], corners[index[i + 1]], corners[index[i + 2]]], low, (piece) => {
      mx = mz = 0; for (const p of piece) { mx += p[0] / piece.length; mz += p[1] / piece.length; } grid = sceneryGroundCell(mx, mz, low).step; const at = piece.map(corner); for (let k = 1; k < at.length - 1; k++) { const [a, b, c] = [piece[0], piece[k], piece[k + 1]], up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]); if (Math.abs(up) < 0.02) continue; square.index.push(at[0], ...(up > 0 ? [at[k], at[k + 1]] : [at[k + 1], at[k]])); }
    });
    // round bales, on the swaths, not yet carted
    if ((field.k === KIND.STRAW || field.k === KIND.HAY || field.k === KIND.MAIZE && seed < 0.3) && !field.s && rng() < 0.62) for (const rings of field.i || []) {
      const ring = rings.map(points), turn = field.a * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn), [x0, z0] = points(field.p[0])[0]; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const [x, z] of ring[0]) { const u = (z - z0) * c - (x - x0) * s, v = (x - x0) * c + (z - z0) * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      for (let u = Math.ceil(u0 / 32) * 32 + 4; u < u1; u += 32) for (let v = v0 + 60 * rng(); v < v1; v += 46 + 40 * rng()) { const x = x0 + v * c - u * s, z = z0 + v * s + u * c; if (inside(ring, x, z)) bales.push([x, sceneryGroundHeight(x, z, low), z, turn + (rng() - 0.5) * 0.7, rng()]); }
    }
  }
  return { squares: [...squares.values()], bales };
}
const inside = (rings, x, z) => { let odd = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i], [bx, bz] = r[j]; if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) odd = !odd; } return odd; };

const GLSL = `
  varying vec3 vField; varying vec2 vFieldXZ; uniform sampler2D uAirport, uFinal, uGrass; uniform float uWet, uAlbedo, uReady, uWeave;
  float fieldHash(vec2 p){ vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float fieldNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(fieldHash(i), fieldHash(i + vec2(1., 0.)), f.x), mix(fieldHash(i + vec2(0., 1.)), fieldHash(i + 1.), f.x), f.y); }
  // how much of a pixel (w metres across the rows) a line covers that comes back every so many metres
  float line(float x, float every, float wide, float w){ float a = abs(fract(x / every) - .5) * every; return mix(clamp((wide * .5 - a) / max(w, .02) + .5, 0., 1.), wide / every, smoothstep(.25, .7, w / every)); }
  // to and fro: +1 and -1 by turns
  float bout(float x, float wide, float w){ float s = sin(3.14159265 * x / wide); return clamp(s * wide / (3.14159265 * max(w, .02)), -1., 1.) * (1. - smoothstep(.35, .9, w / wide)); }
`;

/** The surface of all fields. */
function fieldMaterial(world) {
  const material = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true }), base = THREE.Material.prototype.onBeforeCompile, u = world.groundUniforms;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    for (const k of ['uAirport', 'uFinal', 'uGrass', 'uWet', 'uAlbedo', 'uReady', 'uWeave', ...Object.keys(u).filter((name) => name.startsWith('uGroundMaterials') || name.startsWith('uGroundColor') || name === 'uGroundSurface')]) shader.uniforms[k] = u[k];
    // (between the land and all that lies on it: half as far back as the land gives way, landscape.js)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 field; varying vec3 vField; varying vec2 vFieldXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = field; vFieldXZ = (modelMatrix * vec4(position, 1.)).xz;')
      .replace('#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
        #ifndef USE_LOGARITHMIC_DEPTH_BUFFER
          vec4 further = projectionMatrix * vec4(mvPosition.xyz * 1.0015, 1.0); gl_Position.z = further.z / further.w * gl_Position.w;
        #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        gl_FragDepth += 1.35e-4;
      #endif`).replace('#include <common>', '#include <common>\n' + GLSL + GROUND_MATERIAL_GLSL + ROUGH_GRASS_GLSL).replace('#include <map_fragment>', `
      float kind = floor(vField.z), own = fract(vField.z), edge = vField.y, wu = fwidth(vField.x), we = fwidth(edge), away = length(vViewPosition);
      vec2 dx = dFdx(vFieldXZ), dy = dFdy(vFieldXZ); float texel = max(length(dx), length(dy));
      bool headland = edge < ${(BAND - 0.4).toFixed(1)}; float lane = headland ? edge + .4 : vField.x + own * 40., w = headland ? we : wu;
      float tone = 1.; vec3 land = vec3(1.), earth = vec3(.128, .108, .068);
      // broad light and dark, wet and dry, as the photograph has it
      vec2 at = vFieldXZ / 8000. * vec2(1., -1.) + .5, on = vec2(.75, 0.);
      // (where the fine ones are)
      float pictured = uReady * smoothstep(-3950., -3750., vFieldXZ.x) * (1. - smoothstep(9750., 9950., vFieldXZ.x)) * (1. - smoothstep(3750., 3950., abs(vFieldXZ.y)));
      if (kind == 4.) {                      // pasture: the rough grass of the land round it, greener the farther in, so that no line shows where one becomes the other
        vec3 photo = vColor.rgb * vec3(.96, 1.05, .92); if (pictured > 0.) photo = mix(photo, (vFieldXZ.x < 3950. ? textureGrad(uAirport, at, vec2(.0036, 0.), vec2(0., .0036)).rgb : textureGrad(uFinal, at - on, vec2(.0036, 0.), vec2(0., .0036)).rgb) * vec3(.96, 1.05, .92), pictured);
        float in_ = edge > 8.9 ? 1. : smoothstep(.5, 7.4, edge + 3. * (airportPatch(vFieldXZ * .12) - .5)), near_ = uWeave * (1. - smoothstep(6., 26., texel));
        vec3 grass = mix(photo, vec3(.100, .128, .048), .35 * in_); if (near_ > .02) grass = mix(grass, roughGrass(vFieldXZ, dx, dy, texel, dot(photo, vec3(.3, .59, .11)), .30 * in_), near_ * .92); land = grass / max(vColor.rgb, .004) / 1.12;
      } else {
      if (pictured > 0.) {
        vec3 photo = vFieldXZ.x < 3900. ? textureGrad(uAirport, at, vec2(max(texel, 14.) / 8000., 0.), vec2(0., max(texel, 14.) / 8000.)).rgb : textureGrad(uFinal, at - on, vec2(max(texel, 14.) / 8000., 0.), vec2(0., max(texel, 14.) / 8000.)).rgb;
        tone *= mix(1., clamp(.35 + .65 * dot(photo, vec3(.3, .59, .11)) / (kind < .5 || kind == 5. || kind == 1. ? .22 : .085), .62, 1.22), pictured);
      }
      tone *= .90 + .20 * fieldNoise(vFieldXZ * .017 + own * 90.);
      vec3 crop = vec3(1.);
      if (kind < .5) {                      // tilled: the drill's bouts, furrows, clods
        tone *= 1. + .055 * bout(lane, 6.1, w) - .20 * (line(lane, .76, .34, w) - .45);
        if (texel < 1.2) tone *= 1. + .5 * (fieldNoise(vFieldXZ * 2.6) - .5) * (1. - texel / 1.2);
      } else if (kind == 1. || kind == 5.) { // stubble: the combine's bouts with chaff behind it, the cut rows
        float cut = kind == 1. ? 9.1 : 6.1; tone *= 1. + .070 * bout(lane, cut, w); crop = mix(crop, vec3(1.16, 1.15, 1.10), line(lane, cut * 2., 1.7, w));
        tone *= 1. + .30 * (line(lane, .76, .30, w) - .40); if (texel < 2.5) tone *= 1. + .34 * (fieldNoise(vFieldXZ * .9) - .5) * (1. - texel / 2.5);
      } else if (kind == 2.) {               // young grain: the sprayer's wheel tracks
        float track = max(line(lane - .95, 24., .7, w), line(lane + .95, 24., .7, w)); tone *= 1. + .035 * bout(lane, 3.05, w); land = mix(land, earth / max(vColor.rgb, .02) * .8, track * .8);
        if (texel < 2.) tone *= 1. + .26 * (fieldNoise(vFieldXZ * vec2(1.3, 1.1)) - .5) * (1. - texel / 2.);
      } else if (kind == 3.) {               // hay: mown to and fro, the swaths lying in rows
        float swath = own < .55 ? line(lane, 8.4, 1.5, w) : 0.; tone *= 1. + .075 * bout(lane, own < .55 ? 8.4 : 3.2, w) - .22 * (own < .55 ? line(lane + 1.2, 8.4, .8, w) : 0.); land = mix(land, vec3(.300, .262, .118) / max(vColor.rgb, .02), swath * .62);
        if (texel < 2.) tone *= 1. + .22 * (fieldNoise(vFieldXZ * 1.7) - .5) * (1. - texel / 2.);
      }
      if (away < 420. && uWeave > .5) {      // the stalks and blades themselves, near by
        float g = textureGrad(uGrass, vFieldXZ / 6., dx / 6., dy / 6.).r, k = textureGrad(uGrass, mat2(.8, -.6, .6, .8) * vFieldXZ / 15.7, mat2(.8, -.6, .6, .8) * dx / 15.7, mat2(.8, -.6, .6, .8) * dy / 15.7).r;
        tone *= mix(1., clamp((g * g + k * k) * 3.75, .5, 1.6), (1. - smoothstep(120., 420., away)) * .7);
      }
      // the furrow between headland and field; then the verge: rough grass, its outer side in the shade of itself
      if (kind != 3.) tone *= 1. - .30 * clamp((.35 - abs(edge - ${(BAND - 0.6).toFixed(1)})) / max(we, .02) + .5, 0., 1.) * (1. - smoothstep(.5, 2., we));
      float rough = texel < 6. ? .45 * fieldNoise(vFieldXZ * .19) + .35 * fieldNoise(vFieldXZ * .83) + .20 * (texel < 1. ? fieldNoise(vFieldXZ * 3.1) : .5) : .5, verge = clamp((1.7 + 1.5 * rough - edge) / max(we, .05) + .5, 0., 1.);
      vec3 weeds = mix(vec3(.052, .074, .026), vec3(.150, .146, .060), rough * rough) / max(vColor.rgb, .02);
      land = mix(land * crop * tone, weeds * (.8 + .4 * rough), verge * .85);
      }
      // right before the eye the scanned earth and grass, as the land has them
      float scanned = (1. - smoothstep(35., 260., away)) * uGroundMaterialsReady * uGroundMaterialsInfluence; vec3 relief = vec3(0., 0., 1.);
      if (scanned > .001) { vec3 scan; groundMaterial(vFieldXZ, dx, dy, kind == 0. || kind == 1. || kind == 5. ? 1. : 0., scan, relief); land *= mix(vec3(1.), scan, scanned * .8); }
      diffuseColor.rgb *= land * uAlbedo * 1.12 * mix(1., .65, uWet);
    `).replace('#include <normal_fragment_maps>', `if (scanned > .001) {
        vec3 east = (viewMatrix * vec4(1., 0., 0., 0.)).xyz; east -= normal * dot(east, normal); east *= inversesqrt(max(dot(east, east), 1e-6)); vec3 north = cross(normal, east);
        normal = normalize(normal + (east * relief.x + north * relief.y) * scanned * .65);
      }`).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectSpecular *= .4; ' + DULL_GLSL);
  };
  return material;
}

/** A round bale lying on its side: 1.6 m through, 1.3 m wide. */
function baleShape() {
  const g = new THREE.CylinderGeometry(0.8, 0.8, 1.3, 12, 1); g.rotateX(Math.PI / 2); g.translate(0, 0.76, 0);
  const n = g.attributes.normal, p = g.attributes.position, c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) { const end = Math.abs(n.getZ(i)) > 0.5, low = Math.max(0, 0.6 - p.getY(i)) * 0.5, v = (end ? 0.82 : 1) * (1 - low); c.set([0.47 * v, 0.355 * v, 0.165 * v], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}

export async function addFields(world) {
  const { fields } = await readFields(), low = world.groundLowDetail, { squares, bales } = await buildFields(fields, low, createWorkSlices());
  const group = new THREE.Group(), material = fieldMaterial(world), shape = baleShape(), straw = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true }), piles = []; group.name = 'Fields'; let triangles = 0;
  for (const s of squares) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(s.normal, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(s.colour, 3)); g.setAttribute('field', new THREE.Float32BufferAttribute(s.field, 3)); g.setIndex(s.index);
    const mesh = new THREE.Mesh(g, material); mesh.name = 'Field surfaces'; mesh.position.set(s.x, 0, s.z); mesh.receiveShadow = true; mesh.renderOrder = 8; group.add(mesh); triangles += s.index.length / 3;       // (before the land, which they hide)
    const mine = bales.filter((b) => Math.floor(b[0] / SIDE) === Math.floor(s.x / SIDE) && Math.floor(b[2] / SIDE) === Math.floor(s.z / SIDE)); if (!mine.length || world.quality === 'low') continue;
    const pile = new THREE.InstancedMesh(shape, straw, mine.length), m = new THREE.Matrix4(), c = new THREE.Color(); mine.forEach((b, i) => { m.makeRotationY(-b[3]).setPosition(b[0] - s.x, b[1], b[2] - s.z); pile.setMatrixAt(i, m); pile.setColorAt(i, c.setScalar(0.82 + 0.3 * b[4])); });
    pile.name = 'Round bales'; pile.position.copy(mesh.position); pile.castShadow = pile.receiveShadow = true; pile.computeBoundingSphere(); group.add(pile); piles.push(pile);
  }
  world.scene.add(group);
  world.fields = { group, count: fields.length, triangles, bales: bales.length, material, update(eye) { for (const p of piles) p.visible = Math.hypot(Math.max(0, Math.abs(eye.x - p.position.x) - SIDE / 2), Math.max(0, Math.abs(eye.z - p.position.z) - SIDE / 2), eye.y) < BALES_FROM; } };
  return world.fields;
}
