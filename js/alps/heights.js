// The Inn valley's heights (tools/alps/heights.py): a 50 m grid (25 m on the lower slopes) from Tyrol's laser survey near the airport, one of
// 100 m down the valley, where the long approach comes from, and a 200 m grid of the region, in metres over the runway. The drawn ground has the same triangles, so wheels, houses and
// trees meet what is seen. Loaded before anything asks for a height (js/physics/elevation.js).
export const NEAR = { x: -12000, z: -12000, step: 50, nx: 721, nz: 481 }, VALLEY = { x: 24000, z: -18000, step: 100, nx: 181, nz: 241 }, FAR = { x: -30000, z: -40000, step: 200, nx: 431, nz: 401 };
/** The lower mountainsides beside the approach, north and south of the city, in steps of 25 m. */
export const SLOPES = [-3400, 1000].map((z) => ({ x: 500, z, step: 25, nx: 421, nz: 97 }));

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
  let from = 0; for (const g of [NEAR, VALLEY, FAR, ...SLOPES]) { g.data = unpack(raw, g, from); from += g.nx * g.nz; }
}
/** On the triangle that is drawn there. Beyond the region the edge goes on. */
function on(g, x, z) {
  const u = Math.min(g.nx - 1.0001, Math.max(0, (x - g.x) / g.step)), v = Math.min(g.nz - 1.0001, Math.max(0, (z - g.z) / g.step)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * g.nx + i, d = g.data;
  if (a + b <= 1) return d[k] + (d[k + 1] - d[k]) * a + (d[k + g.nx] - d[k]) * b;
  const e = d[k + g.nx + 1]; return e + (d[k + g.nx] - e) * (1 - a) + (d[k + 1] - e) * (1 - b);
}
const within = (g, x, z) => x >= g.x && z >= g.z && x <= g.x + (g.nx - 1) * g.step && z <= g.z + (g.nz - 1) * g.step;
export const inNear = (x, z) => within(NEAR, x, z), inValley = (x, z) => within(VALLEY, x, z);
const onSlope = (x, z) => (z < -3400 || z > 3400 || (z > -1000 && z < 1000) || x < 500 || x > 11000 ? null : SLOPES[z < 0 ? 0 : 1]);
export const alpsHeight = (x, z) => on(onSlope(x, z) || (inNear(x, z) ? NEAR : inValley(x, z) ? VALLEY : FAR), x, z);
