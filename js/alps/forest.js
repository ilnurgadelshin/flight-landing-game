// Trees where the laser survey found them, as tall as it measured them (tools/alps/forest.py): spruces on the slopes, round
// crowns in the valley. Solid little shapes, not pictures: from the air a wood is seen from above, by the hundred.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { createWorkSlices } from '../world/work-slices.js';

/** A spruce one metre high: skirts of drooping branches, one over the other, ragged round the rim. */
function spruce(tiers, sides) {
  const at = [], color = [], index = [], rng = makeRng(77);
  for (let t = 0; t < tiers; t++) {
    const y0 = 0.04 + t / tiers * 0.80, y1 = t === tiers - 1 ? 1 : y0 + 1.55 / tiers * 0.80, r = 0.205 * (1 - y0 * 0.88), top = at.length / 3; at.push(0, y1, 0); color.push(1.05, 1.05, 1.05);
    for (let k = 0; k < sides; k++) { const a = (k + t * 0.5) / sides * 6.2832, q = r * (k % 2 ? 0.74 : 1.08) * (0.92 + rng() * 0.16); at.push(Math.cos(a) * q, y0 + (k % 2 ? 0.03 : -0.015), Math.sin(a) * q); const s = 0.46 + 0.36 * y0 + (k % 2 ? -0.10 : 0.06); color.push(s, s, s); }
    for (let k = 0; k < sides; k++) index.push(top, top + 1 + (k + 1) % sides, top + 1 + k);
  }
  return finish(at, color, index);
}
/** A round crown one metre high, on a hint of a trunk. */
function crown(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, at = [], color = [], index = [], seen = new Map();
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`; let v = seen.get(key); if (v === undefined) { const h = Math.abs(Math.sin(x * 41.3 + y * 17.7 + z * 29.1) * 9137.7) % 1, r = 0.80 + h * 0.34; v = at.length / 3; seen.set(key, v); at.push(x * r * 0.40, 0.58 + y * r * 0.42, z * r * 0.40); const s = 0.62 + 0.36 * (y * 0.5 + 0.5) + h * 0.10; color.push(s, s, s); } index.push(v); }
  g.dispose(); return finish(at, color, index);
}
function finish(at, color, index) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals(); return g; }

export async function addForest(world) {
  const low = world.lowDetail || world.quality === 'low', phone = world.lowDetail, raw = await gunzip('trees.bin.gz'), all = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), N = all.length / 4, n = low ? (phone && world.quality === 'high' ? 24000 : 13000) : N;
  const shapes = [spruce(low ? 2 : 4, low ? 8 : 8), crown(low ? 0 : 1)], material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.8 }), group = new THREE.Group(); group.name = 'Inn valley woods';
  const work = createWorkSlices(), rng = makeRng(5521), lots = new Map();
  for (let i = 0; i < n; i++) {
    const x = all[i] / 2, z = all[N + i] / 2, h = all[2 * N + i] / 4, light = all[3 * N + i] * 3, y = alpsHeight(x, z), kind = h > 13 && (y > 45 || rng() < 0.35) || y > 260 ? 0 : 1, key = `${Math.floor(x / 1500)}:${Math.floor(z / 1500)}:${kind}`;
    if (!lots.has(key)) lots.set(key, []); lots.get(key).push([x, y, z, h, light]);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), parts = []; let k = 0;
  for (const [key, list] of lots) {
    const kind = +key.split(':')[2], mesh = new THREE.InstancedMesh(shapes[kind], material, list.length); mesh.name = `Woods ${key}`; mesh.castShadow = mesh.receiveShadow = !low;
    for (let i = 0; i < list.length; i++) {
      const [x, y, z, h, light] = list[i], wide = kind ? h * (0.72 + rng() * 0.34) : Math.max(h, 13) * (0.92 + rng() * 0.35), l = Math.min(1.5, Math.max(0.65, light / 210));
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y - 0.4, z), q.setFromAxisAngle(up, rng() * 6.283), new THREE.Vector3(wide, h, wide)));
      const v = l * (0.85 + rng() * 0.3); mesh.setColorAt(i, kind ? c.setRGB(0.052 * v, 0.088 * v, 0.026 * v) : c.setRGB(0.034 * v, 0.066 * v, 0.032 * v));
      if ((++k & 255) === 0) { const pause = work.checkpoint(); if (pause) await pause; }
    }
    mesh.computeBoundingSphere(); group.add(mesh); const s = mesh.boundingSphere.center; parts.push({ mesh, n: list.length, x: s.x, y: s.y, z: s.z });
  }
  world.scene.add(group);
  // far off a wood is the photograph's: fewer of its trees stand up from it
  world.alps.forest = { group, count: n, update(eye) { for (const p of parts) { const away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - 1000; p.mesh.count = Math.ceil(p.n * Math.min(1, Math.max(0, 1.25 - away / (low ? 4500 : 9000)))); p.mesh.visible = p.mesh.count > 0; } } };
}
