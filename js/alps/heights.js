// The Inn valley's heights (tools/alps/heights.py): a 50 m grid from Tyrol's laser survey near the airport and a 200 m
// grid of the region, in metres over the runway. The drawn ground has the same triangles, so wheels, houses and
// trees meet what is seen. Loaded before anything asks for a height (js/physics/elevation.js).
export const NEAR = { x: -12000, z: -12000, step: 50, nx: 721, nz: 481 }, FAR = { x: -30000, z: -40000, step: 200, nx: 431, nz: 401 };

export async function gunzip(name) {
  const url = new URL(`../../assets/alps/${name}`, import.meta.url);
  let data;
  if (url.protocol === 'file:') data = new Uint8Array(await (await import('node:fs/promises')).readFile(url));
  else { const r = await fetch(url); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); data = new Uint8Array(await r.arrayBuffer()); }
  if (data[0] === 0x1f && data[1] === 0x8b) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return data;
}
function unpack(raw, g, from) {
  const out = new Float32Array(g.nx * g.nz); let row = 0;
  for (let j = 0, i = 0; j < g.nz; j++) { let v = row += raw[from + i]; out[i] = v / 10; for (let k = 1; k < g.nx; k++) { v += raw[from + i + k]; out[i + k] = v / 10; } i += g.nx; }
  return out;
}
export async function loadHeights() {
  const bytes = await gunzip('heights.bin.gz'), raw = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  NEAR.data = unpack(raw, NEAR, 0); FAR.data = unpack(raw, FAR, NEAR.nx * NEAR.nz);
}
/** On the triangle that is drawn there. Beyond the region the edge goes on. */
function on(g, x, z) {
  const u = Math.min(g.nx - 1.0001, Math.max(0, (x - g.x) / g.step)), v = Math.min(g.nz - 1.0001, Math.max(0, (z - g.z) / g.step)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * g.nx + i, d = g.data;
  if (a + b <= 1) return d[k] + (d[k + 1] - d[k]) * a + (d[k + g.nx] - d[k]) * b;
  const e = d[k + g.nx + 1]; return e + (d[k + g.nx] - e) * (1 - a) + (d[k + 1] - e) * (1 - b);
}
export const inNear = (x, z) => x >= NEAR.x && z >= NEAR.z && x <= NEAR.x + (NEAR.nx - 1) * NEAR.step && z <= NEAR.z + (NEAR.nz - 1) * NEAR.step;
export const alpsHeight = (x, z) => on(inNear(x, z) ? NEAR : FAR, x, z);
