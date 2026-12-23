import fs from 'node:fs/promises'; import { encodeToKTX2 } from 'ktx2-encoder'; import sharp from 'sharp';
const D = (process.env.ALPS_WORK || './alps-work/').replace(/\/?$/, '/'), O = new URL('../../assets/alps/', import.meta.url).pathname; const n = process.argv[2], q = +process.argv[3], W = +(process.argv[4] || 3544);
const { data, info } = await sharp(D + n + '.png', { limitInputPixels: false }).resize({ width: W, withoutEnlargement: true, kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const out = await encodeToKTX2(new Uint8Array(data), { isUASTC: false, qualityLevel: q, compressionLevel: 2, generateMipmap: true, isKTX2File: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, isYFlip: true, imageDecoder: async () => ({ data: new Uint8Array(data), width: info.width, height: info.height }) });
await fs.writeFile(`${O}${n}.ktx2`, out); console.log(n, info.width + 'x' + info.height, (out.length / 1e6).toFixed(2), 'MB');
