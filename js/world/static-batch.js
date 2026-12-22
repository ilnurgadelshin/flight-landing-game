// Fewer draw calls: meshes that never move and share a material are drawn as one. A phone spends most of a
// frame asking for things to be drawn (about 25 µs each on an iPhone 12 Pro Max), not on their pixels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Replace these children of `parent` by one mesh for each material (and way of casting shadows). They
 * must not move against the parent afterwards. Returns the meshes that stand for them.
 */
export function mergeStill(parent, meshes, name = 'Static parts') {
  const sets = new Map(), out = [], old = new Set();
  for (const m of meshes) {
    const key = [m.material.uuid, m.castShadow, m.receiveShadow, m.renderOrder].join();
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(m);
  }
  for (const set of sets.values()) {
    const indexed = set.every((m) => m.geometry.index);
    const parts = set.map((m) => { m.updateMatrix(); const g = m.geometry.index && !indexed ? m.geometry.toNonIndexed() : m.geometry.clone(); for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); g.clearGroups(); return g.applyMatrix4(m.matrix); });
    const geometry = mergeGeometries(parts); if (!geometry) continue;
    geometry.computeBoundingSphere(); parts.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(geometry, set[0].material);
    Object.assign(mesh, { name, castShadow: set[0].castShadow, receiveShadow: set[0].receiveShadow, renderOrder: set[0].renderOrder });
    for (const m of set) { old.add(m.geometry); parent.remove(m); }
    parent.add(mesh); out.push(mesh);
  }
  old.forEach((g) => g.dispose());
  return out;
}

/** The larger triangles of a geometry (m²), for a mesh seen from far away: the same ones, so the two can be drawn together. */
export function largeTriangles(geometry, area) {
  const p = geometry.attributes.position, index = geometry.index, n = index ? index.count : p.count, kept = [], at = (i) => (index ? index.getX(i) : i);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    const u = at(i), v = at(i + 1), w = at(i + 2); a.fromBufferAttribute(p, u); b.fromBufferAttribute(p, v).sub(a); c.fromBufferAttribute(p, w).sub(a);
    if (0.5 * b.cross(c).length() >= area) kept.push(u, v, w);
  }
  // only the vertices in use: a far mesh must not carry the near one's
  const map = new Map(), out = new THREE.BufferGeometry(), idx = kept.map((v) => { if (!map.has(v)) map.set(v, map.size); return map.get(v); });
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const values = new Float32Array(map.size * attr.itemSize);
    for (const [from, to] of map) for (let k = 0; k < attr.itemSize; k++) values[to * attr.itemSize + k] = attr.getComponent(from, k);
    out.setAttribute(name, new THREE.BufferAttribute(values, attr.itemSize));
  }
  out.setIndex(idx);
  return out;
}

/**
 * The flight deck's shadow map, drawn again only when it would look different: the sun has moved in the cabin (the
 * aircraft turned), a lever or a yoke has, or the eye. In between the map stays fixed to the aircraft, which carries it along.
 */
export class CabinShadow {
  constructor(light) {
    this.light = light; this.stale = true; this.age = 0; this.draws = 0;
    this.toMap = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.sun = new THREE.Vector3(); this.eye = new THREE.Vector3();
    this._sun = new THREE.Vector3(); this._eye = new THREE.Vector3(); this._m = new THREE.Matrix4(); this.key = null;
    light.shadow.autoUpdate = false;
  }
  /** @param root the flight deck (its matrixWorld is current) @param dir the sun's direction @param eye the pilot's eye, both in the world @param key the moving parts' positions, as a number list */
  before(root, dir, eye, key) {
    const s = this.light.shadow; this.age++;
    this.inv.copy(root.matrixWorld).invert();
    this._sun.copy(dir).transformDirection(this.inv); this._eye.copy(eye).applyMatrix4(this.inv);
    const moved = !this.key || key.some((v, i) => Math.abs(v - this.key[i]) > 0.012);
    // 0.25° of sun is 1 cm at the far side of the cabin
    const turned = this._sun.angleTo(this.sun) > 0.0044 || this._eye.distanceToSquared(this.eye) > 4e-4;
    if (this.stale || s.needsUpdate || !s.map || (this.age > 1 && (moved || turned)) || this.age > 180) {
      // (a map drawn while the flight deck is hidden has none of it, and is not kept)
      let seen = true; for (let p = root; p; p = p.parent) seen = seen && p.visible;
      s.needsUpdate = true; this.redraw = true; this.stale = !seen; this.age = 0; this.draws++;
      this.sun.copy(this._sun); this.eye.copy(this._eye); this.key = key.slice();
    } else { this.redraw = false; s.matrix.multiplyMatrices(this.toMap, this.inv); }
  }
  /** After the flight deck was drawn: where a fresh map lies in the aircraft. */
  after(root) { if (this.redraw) this.toMap.multiplyMatrices(this.light.shadow.matrix, root.matrixWorld); }
}
