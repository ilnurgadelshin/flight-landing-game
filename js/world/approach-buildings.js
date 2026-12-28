// Offline, georegistered footprints of the approach to runway 27, raised as houses, barns and sheds by the tool that made the
// new town (tools/prepare-country.py: `older` in country.json) and drawn as they are (country.js). The farms with complete
// models of their own (valley-farm.js) stand in place of theirs.
import { sceneryGroundHeight } from './scenery-ground.js';
import * as THREE from 'three';
import { buildShadowMeshes } from './building-shadows.js';
import { buildHouses, readCountry } from './country.js';
import { houseLight } from './house-light.js';
import { loadValleyFarm } from './valley-farm.js';
import { createWorkSlices } from './work-slices.js';

const read = (name) => fetch(new URL(`../../assets/scenery/${name}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r.json(); });

/** Puts them up: world.approachBuildings = { group, count, footprints, town, update(eye), updateShadows(), … }. */
export async function addApproachBuildings(world) {
  const optional = (promise, without) => promise.catch((error) => { world.assetErrors.push(String(error)); return without; });
  const infill = optional(read('approach-infill'), { buildings: [] }), raised = optional(readCountry(), { older: [] }), { buildings } = await read('approach-buildings'), extra = await infill; buildings.push(...extra.buildings);
  const low = world.lowDetail || world.quality === 'low', ground = (x, z) => sceneryGroundHeight(x, z, world.groundLowDetail), night = { value: 0 };
  const [{ older }, farm] = await Promise.all([raised, optional(loadValleyFarm(world, buildings), null)]), group = new THREE.Group(); group.name = 'Georegistered approach buildings';
  if (farm) { group.add(farm.group); world.approachSiteExcludes = farm.site.excludes; world.approachSiteTrees = farm.site.trees; world.approachSiteRoadExcludes = farm.site.roadExcludes; world.valleyRoadMaterial = farm.site.roadMaterial; }
  // (the first part of each is its main one: as high as that its shadows are)
  const standing = older.filter((h) => !farm?.replaces.has(buildings[h.of])), seen = new Set(); for (const h of standing) if (!seen.has(h.of)) { seen.add(h.of); buildings[h.of].height = h.eaves + h.rise * 0.6; }
  const town = await buildHouses(standing, { low, smooth: world.quality === 'high', ground, night, light: houseLight, shade: null, pause: createWorkSlices() }); town.group.name = 'Older houses'; group.add(town.group);
  const index = new Map(); for (const b of buildings) {
    // Every footprint keeps the woods off, those with complete models of their own too.
    const r = Math.hypot(b.w, b.d) / 2 + 16; for (let x = Math.floor((b.x - r) / 100); x <= Math.floor((b.x + r) / 100); x++) for (let z = Math.floor((b.z - r) / 100); z <= Math.floor((b.z + r) / 100); z++) { const cell = `${x}:${z}`; if (!index.has(cell)) index.set(cell, []); index.get(cell).push(b); }
  }
  world.approachBuildingExcludes = (x, z) => (index.get(`${Math.floor(x / 100)}:${Math.floor(z / 100)}`) || []).some((b) => { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.angle), s = Math.sin(b.angle); return Math.abs(dx * c + dz * s) < b.w / 2 + 12 && Math.abs(-dx * s + dz * c) < b.d / 2 + 12; });
  const shadows = new THREE.Group(), dark = new THREE.MeshBasicMaterial({ color: 0x131a21, transparent: true, opacity: 0.19, vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); shadows.name = 'Approach building ground shadows'; group.add(shadows); let last = '';
  const updateShadows = () => {
    shadows.visible = !world.night; dark.opacity = world.hasDeck ? 0.035 : 0.19; if (world.night) return;
    const sun = world.sun.position.clone().sub(world.sun.target.position).normalize(), key = sun.toArray().map((v) => v.toFixed(3)).join(','); if (key === last) return; last = key;
    for (const mesh of [...shadows.children]) { mesh.geometry.dispose(); shadows.remove(mesh); } shadows.add(...buildShadowMeshes(buildings, sun, ground, dark));
  };
  // (the lit windows: as the town's, set with the time of day like a material's)
  const glow = { set emissiveIntensity(v) { night.value = v * 2.2; }, get emissiveIntensity() { return night.value / 2.2; } }, materials = [glow, ...(farm?.materials || [])];
  world.approachBuildings = { group, shadows, count: buildings.length, infillCount: extra.buildings.length, materials, footprints: buildings, town, update: town.update, updateShadows, farm: farm?.stats || null };
  world.scene.add(group); updateShadows(); for (const m of materials) m.emissiveIntensity = world.night ? 0.55 : 0; if (world.sun.castShadow) world.sun.shadow.needsUpdate = true;
}
