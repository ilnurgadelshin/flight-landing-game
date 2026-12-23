// The valley's 44,000 houses (tools/alps/buildings.py): outlines from OpenStreetMap by way of Overture, heights and the
// line of each roof from the laser survey, the roof's colour from the photograph. Two-kilometre squares, each a mesh
// whose houses are sorted by size: from far only its largest are drawn.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { createWorkSlices } from '../world/work-slices.js';

const TILE = 1000;
/** The file's tables: tiles [tx, tz, houses], and for each house x, z, ground, eaves (m), roof (m, 0: flat), colour and corners. */
export async function readBuildings() {
  const b = await gunzip('buildings.bin.gz'), v = new DataView(b.buffer, b.byteOffset); if (String.fromCharCode(...b.subarray(0, 4)) !== 'ALPB') throw new Error('Not a buildings file');
  const tiles = v.getUint32(4, true), n = v.getUint32(8, true), corners = v.getUint32(12, true); let at = 16;
  const take = (Type, count) => { const bytes = count * Type.BYTES_PER_ELEMENT, a = new Type(b.slice(at, at + bytes).buffer); at += bytes; return a; };
  const tab = take(Int32Array, tiles * 3), x = take(Uint16Array, n), z = take(Uint16Array, n), ground = take(Int16Array, n), eaves = take(Uint16Array, n), roof = take(Uint8Array, n), sides = take(Uint8Array, n), r = take(Uint8Array, n), g = take(Uint8Array, n), bl = take(Uint8Array, n), dx = take(Int16Array, corners), dz = take(Int16Array, corners);
  const X = new Float32Array(n), Z = new Float32Array(n), first = new Uint32Array(n + 1); let i = 0;
  for (let t = 0; t < tiles; t++) for (let k = 0; k < tab[t * 3 + 2]; k++, i++) { X[i] = tab[t * 3] * TILE + x[i] / 32; Z[i] = tab[t * 3 + 1] * TILE + z[i] / 32; first[i + 1] = first[i] + sides[i]; }
  return { n, tiles: tab, x: X, z: Z, ground, eaves, roof, sides, r, g, b: bl, dx, dz, first };
}
// plaster: white, cream, ochre, rose, pale green, grey
const PLASTER = [[232, 228, 218], [236, 224, 196], [226, 205, 158], [228, 200, 184], [206, 214, 196], [206, 206, 204], [240, 238, 232], [218, 188, 140]];
const area2 = (d, i0, n) => { let a = 0; for (let k = 0; k < n; k++) { const p = i0 + k, q = i0 + (k + 1) % n; a += d.dx[p] * d.dz[q] - d.dx[q] * d.dz[p]; } return Math.abs(a) / 512; };

// The photograph's colour of a roof, sorted into what it is made of: fired tiles, or slate and sheet metal. (Its shade is
// the photograph's own light, cool from the sky: taken as it is, every other roof is blue.)
function roofColour(r, g, b, h) {
  const l = (0.3 * r + 0.55 * g + 0.15 * b) / 128, warm = r - b, to = warm > 22 ? [150, 82, 60] : warm > 6 ? [134, 92, 72] : [124, 108, 92], k = warm > 22 ? 0.55 : 0.62, s = 0.62 + 0.42 * Math.min(1.7, l) + (h - 0.5) * 0.12;
  return [r, g, b].map((q, i) => Math.min(235, (q * (1 - k) / Math.max(0.35, l) + to[i] * k) * s));
}

function windows(material, night) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uNightWindows = night;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 storey; varying vec2 vStorey; varying vec3 vWallAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vStorey = storey; vWallAt = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vStorey; varying vec3 vWallAt; uniform float uNightWindows; vec3 pane = vec3(0.);\nfloat wallNoise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));       // (the photograph's colours, as light)
        if (vStorey.y > .5) {                                    // a wall: storeys of 3 m, a window every 2.7 m
          vec3 out3 = normalize(cross(dFdx(vWallAt), dFdy(vWallAt))); vec2 w = vec2(dot(vWallAt.xz, normalize(vec2(-out3.z, out3.x) + 1e-5)) / 2.7, vStorey.x / 3.), size = fwidth(w), f = abs(fract(w) - vec2(.5, .55));
          float seen = 1. - smoothstep(.25, .7, max(size.x, size.y)), glass = smoothstep(.22 + size.x, .20 - size.x * .5, f.x) * smoothstep(.25 + size.y, .22 - size.y * .5, f.y) * step(.35, vStorey.x);
          float lit = step(.62, wallNoise(floor(w) + floor(vWallAt.xz / 40.)));
          diffuseColor.rgb = mix(diffuseColor.rgb * .93, vec3(.055, .07, .085), glass * seen * .82);
          pane = vec3(1., .72, .40) * mix(.13 * step(.35, vStorey.x), glass, seen) * mix(.38, lit, seen);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += pane * uNightWindows;')
      // (what the sun does not reach has the sky's blue alone, and other houses' warm light with it in a town)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n { float l = dot(reflectedLight.indirectDiffuse, vec3(.2126, .7152, .0722)), a = max(.001, dot(diffuseColor.rgb, vec3(.2126, .7152, .0722))); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, diffuseColor.rgb / a * l, .6); }');
  };
  material.customProgramCacheKey = () => 'alps-city'; return material;
}

export async function addCity(world) {
  const d = await readBuildings(), work = createWorkSlices(), low = world.lowDetail || world.quality === 'low', night = { value: 0 };
  const material = windows(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, envMapIntensity: 0.55, side: THREE.FrontSide }), night), group = new THREE.Group(); group.name = 'Innsbruck';
  const lots = new Map(); for (let i = 0; i < d.n; i++) { const k = `${Math.floor(d.x[i] / 2000)}:${Math.floor(d.z[i] / 2000)}`; if (!lots.has(k)) lots.set(k, []); lots.get(k).push(i); }
  const footprints = [], parts = [], P = new THREE.Vector2(); let drawn = 0;
  for (const [key, list] of lots) {
    const size = (i) => Math.sqrt(area2(d, d.first[i], d.sides[i])) * (d.eaves[i] + d.roof[i]) / 10, sizes = new Map(list.map((i) => [i, size(i)]));
    // (a phone leaves out the sheds: the photograph shows them)
    const keep = (low ? list.filter((i) => sizes.get(i) > 52) : list).sort((a, b) => sizes.get(b) - sizes.get(a)); if (!keep.length) continue;
    let vertices = 0; for (const i of keep) vertices += d.sides[i] * 3 + 6;
    const [tx, tz] = key.split(':').map(Number), ox = tx * 2000 + 1000, oz = tz * 2000 + 1000, at = new Float32Array(vertices * 3), color = new Uint8Array(vertices * 4), storey = new Float32Array(vertices * 2), index = [], ends = []; let v = 0;
    const put = (x, y, z, c, shade, up, wall) => { at[v * 3] = x - ox; at[v * 3 + 1] = y; at[v * 3 + 2] = z - oz; for (let k = 0; k < 3; k++) color[v * 4 + k] = c[k] * shade; color[v * 4 + 3] = 255; storey[v * 2] = up; storey[v * 2 + 1] = wall; return v++; };
    for (const i of keep) {
      const n = d.sides[i], f = d.first[i], X = d.x[i], Z = d.z[i], corner = (k) => [X + d.dx[f + k] / 16, Z + d.dz[f + k] / 16], eaves = d.eaves[i] / 10, rise = d.roof[i] / 10; let g = 1e9, mean = 0;
      for (let k = 0; k < n; k++) g = Math.min(g, alpsHeight(...corner(k)));
      for (let k = 0; k < n; k++) { const y = alpsHeight(...corner(k)); mean += y / n; } const top = Math.max(mean, g + 1) + eaves, h = Math.abs(Math.sin(X * 12.9898 + Z * 78.233) * 43758.5453) % 1, big = eaves > 11 || n > 8, plaster = PLASTER[Math.floor(h * (big ? 5 : 8))], tile = roofColour(d.r[i], d.g[i], d.b[i], h);
      const low0 = v; for (let k = 0; k < n; k++) { const [x, z] = corner(k); put(x, g - 1.5, z, plaster, 0.62, 0, 1); } const high0 = v; for (let k = 0; k < n; k++) { const [x, z] = corner(k); put(x, top, z, plaster, 1, top - g, 1); }
      for (let k = 0; k < n; k++) { const q = (k + 1) % n; index.push(low0 + k, low0 + q, high0 + k, low0 + q, high0 + q, high0 + k); }
      const roof0 = v; for (let k = 0; k < n; k++) { const [x, z] = corner(k); put(x, top, z, tile, 1, 0, 0); }
      if (rise) {                                            // the ridge runs along the first side; the gables are walls
        const [a, b, c, e] = [0, 1, 2, 3].map(corner), m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], l = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2], R1 = put(m[0], top + rise, m[1], tile, 1, 0, 0), R0 = put(l[0], top + rise, l[1], tile, 1, 0, 0);
        index.push(roof0, roof0 + 1, R1, roof0, R1, R0, roof0 + 2, roof0 + 3, R0, roof0 + 2, R0, R1);
        const G1 = put(m[0], top + rise, m[1], plaster, 1, top + rise - g, 1), G0 = put(l[0], top + rise, l[1], plaster, 1, top + rise - g, 1); index.push(high0 + 1, high0 + 2, G1, high0 + 3, high0, G0);
      } else if (n === 4) index.push(roof0, roof0 + 1, roof0 + 2, roof0, roof0 + 2, roof0 + 3);
      else { const ring = Array.from({ length: n }, (_, k) => new THREE.Vector2(d.dx[f + k], d.dz[f + k])); for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) { const [p, q, s] = t.map((k) => ring[k]), turn = (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x); index.push(roof0 + t[0], roof0 + (turn < 0 ? t[1] : t[2]), roof0 + (turn < 0 ? t[2] : t[1])); } }
      ends.push(index.length); footprints.push({ x: X, z: Z, w: Math.sqrt(area2(d, f, n)), d: Math.sqrt(area2(d, f, n)), angle: Math.atan2(d.dz[f + 1] - d.dz[f], d.dx[f + 1] - d.dx[f]), height: eaves + rise });
      drawn++; if ((drawn & 127) === 0) { const pause = work.checkpoint(); if (pause) await pause; }
    }
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(at.slice(0, v * 3), 3)); geometry.setAttribute('color', new THREE.BufferAttribute(color.slice(0, v * 4), 4, true)); geometry.setAttribute('storey', new THREE.BufferAttribute(storey.slice(0, v * 2), 2));
    geometry.setIndex(v > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1)); geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(ox, 0, oz); mesh.name = `Houses ${key}`; mesh.castShadow = mesh.receiveShadow = !low; group.add(mesh); parts.push({ mesh, ends, sizes: keep.map((i) => sizes.get(i)), x: ox, z: oz });
  }
  world.scene.add(group); void P;
  // Houses of a pixel or two are the photograph's: each square draws its largest, as many as are seen from there.
  const update = (eye) => { for (const p of parts) { const away = Math.max(0, Math.hypot(p.x - eye.x, p.z - eye.z, eye.y * 0.7) - 1300), least = (away * (low ? 0.0029 : 0.0013)) ** 2; let a = 0, b = p.sizes.length; if (least > p.sizes[b - 1]) while (a < b) { const m = (a + b) >> 1; if (p.sizes[m] >= least) a = m + 1; else b = m; } else a = b; p.mesh.geometry.setDrawRange(0, a ? p.ends[a - 1] : 0); p.mesh.visible = a > 0 && away < 26000; } };
  world.alps.city = { group, parts, count: drawn, update, night };
  // (what the lamps, the gardens and the scene's own bookkeeping ask of the houses: js/world/approach-buildings.js)
  const glow = { set emissiveIntensity(v) { night.value = v * 2.2; }, get emissiveIntensity() { return night.value / 2.2; } };
  world.approachBuildings = { group, materials: [glow], footprints, updateShadows() {} };
  glow.emissiveIntensity = world.tod === 'night' ? 0.55 : world.tod === 'dusk' ? 0.2 : 0;
}
