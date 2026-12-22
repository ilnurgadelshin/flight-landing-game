// The ground photographs as KTX2 (Basis ETC1S), which a phone's graphics chip reads as they are: an eighth of
// the memory of decoded pictures (js/world/compressed-photos.js). From the full .webp files beside them:
//   npm install --no-save ktx2-encoder sharp && node tools/compress-ground.mjs [name ...]
// The four wide photographs are stored upside down, as three.js uploads pictures; the tiles are not. The encoder
// takes at most 12 million pixels, so the 4000 px ones become 3544 px.
import fs from 'node:fs/promises';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const dir = new URL('../assets/scenery/', import.meta.url), only = process.argv.slice(2);
const wide = ['region', 'approach', 'airport', 'final-approach'].map((n) => [n, 190, true]);
const tiles = JSON.parse(await fs.readFile(new URL('detail/manifest.json', dir))).tiles.map((t) => [`detail/${t.id}`, 150, false]);
for (const [name, qualityLevel, isYFlip] of [...wide, ...tiles]) {
  if (only.length && !only.includes(name)) continue;
  const { data, info } = await sharp(new URL(`${name}.webp`, dir).pathname).resize({ width: 3544, withoutEnlargement: true, kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = await encodeToKTX2(new Uint8Array(data), { isUASTC: false, qualityLevel, compressionLevel: 2, generateMipmap: true, isKTX2File: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, isYFlip,
    imageDecoder: async () => ({ data: new Uint8Array(data), width: info.width, height: info.height }) });
  await fs.writeFile(new URL(`${name}.ktx2`, dir), out); console.log(`${name}.ktx2: ${info.width} px, ${(out.length / 1e6).toFixed(2)} MB`);
}
