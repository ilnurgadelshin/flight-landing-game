// Bundles the sharp ground photographs of the last 8 km of each approach (and the kilometre around its
// threshold): 1 km tiles of USDA NAIP imagery from the USGS, at 0.5 m a pixel (high) and 1 m (low). The
// survey is generally 0.6 m: the spacing is not new detail. Nothing is fetched while playing.
//   npm install && node tools/fetch-ground-detail.mjs [27|09 ...]     (both without one)
// Tiles already bundled are kept; the manifest lists them all, each with the approach it is for.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile), out = new URL('../assets/scenery/detail/', import.meta.url);
const DEG = Math.PI / 180, R = 6378137, scale = 1 / Math.cos(40.828 * DEG), cx = R * -77.615 * DEG, cy = R * Math.log(Math.tan(Math.PI / 4 + 40.828 * DEG / 2));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const APPROACH = { 27: range(1, 9), '09': range(-10, -2) };   // the tiles' west edges (km)

async function tile(x, z, runway) {
  // 16 m gutters let the shader feather neighbouring tiles without seams
  const id = `${x}_${z}`, center = [x * 1000 + 500, z * 1000 + 500], side = 1032, h = side / 2;
  const bbox = [cx + (center[0] - h) * scale, cy - (center[1] + h) * scale, cx + (center[0] + h) * scale, cy - (center[1] - h) * scale];
  const source = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?' + new URLSearchParams({ bbox: bbox.join(), bboxSR: 3857, imageSR: 3857,
    size: '2064,2064', format: 'jpg', compressionQuality: 94, renderingRule: JSON.stringify({ rasterFunction: 'NaturalColor' }), f: 'image' });
  const files = ['', '-low'].map((s) => new URL(`${id}${s}.webp`, out));
  if (!files.every((f) => existsSync(f))) {
    const { stdout } = await run('curl', ['-fLsS', '--retry', '8', '--retry-all-errors', '--retry-delay', '6', '--max-time', '90', source], { encoding: 'buffer', maxBuffer: 1 << 26 });
    // the survey is soft and the tiles are magnified on short final: an unsharp mask of about a pixel,
    // as tools/optimize-delivery.mjs gave the first ones
    for (const [i, f] of files.entries()) await fs.writeFile(f, await (i ? sharp(await sharp(stdout).resize(1032, 1032).png().toBuffer()) : sharp(stdout)).sharpen({ sigma: i ? 0.8 : 1.1, m1: 1, m2: 2 }).webp({ quality: 76, effort: 6 }).toBuffer());
    console.log(id);
  }
  return { id, runway, center, side, source };
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(APPROACH), manifest = new URL('manifest.json', out);
const spec = JSON.parse(await fs.readFile(manifest, 'utf8')), tiles = new Map(spec.tiles.map((t) => [t.id, { id: t.id, runway: t.runway || '27', center: t.center, side: t.side, source: t.source }]));
for (const runway of wanted) for (const x of APPROACH[runway]) for (const z of [-1, 0]) { const t = await tile(x, z, runway); if (!tiles.has(t.id)) tiles.set(t.id, t); }   // (one at a time: the service is shared)
spec.tiles = [...tiles.values()].sort((a, b) => (a.runway === b.runway ? 0 : a.runway === '27' ? -1 : 1) || Math.abs(a.center[0]) - Math.abs(b.center[0]) || a.center[1] - b.center[1]);
await fs.writeFile(manifest, JSON.stringify(spec, null, 2) + '\n');
console.log(`${spec.tiles.length} tiles`);
