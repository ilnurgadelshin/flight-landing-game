// The ground under the approach, close up: seven photographs of 4096 x 2048 (tools/alps/photos.py close-1..7), six of 0.4 m a
// pixel from the runway's threshold over the city, one of 0.8 m beyond, as the layers of one texture: one reading of it a
// pixel, whichever photograph that is. Compressed as they are where the graphics chip can (KTX2), else small ones.
import * as THREE from 'three';
import { compressedPhotos } from '../world/compressed-photos.js';

const file = (name) => new URL(`../../assets/alps/${name}`, import.meta.url).href;
/** Three by two of them: the corner (m) and the size of each; and the seventh: its middle and size. */
export const CLOSE = { x: 1700, z: -820, w: 1640, d: 820, across: 3, down: 2 }, BEYOND = [8220, 0, 3200, 1600], LAYERS = 7;

export async function closePhotos(world) {
  const reader = compressedPhotos(world, true), names = Array.from({ length: LAYERS }, (_, i) => `close-${i + 1}`);
  if (reader) {
    try {
      const each = await Promise.all(names.map((n) => reader.load(file(`${n}.ktx2`)))), [first] = each, { width, height } = first.mipmaps[0];
      if (each.some((t) => t.format !== first.format || t.mipmaps.length !== first.mipmaps.length)) throw new Error('Ground photographs of different kinds');
      const mipmaps = first.mipmaps.map((m, i) => { const size = m.data.byteLength, data = new Uint8Array(size * LAYERS); each.forEach((t, k) => data.set(new Uint8Array(t.mipmaps[i].data.buffer, t.mipmaps[i].data.byteOffset, size), size * k)); return { data, width: m.width, height: m.height }; });
      const texture = new THREE.CompressedArrayTexture(mipmaps, width, height, LAYERS, first.format, first.type); each.forEach((t) => t.dispose());
      texture.colorSpace = THREE.SRGBColorSpace; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.anisotropy = Math.min(world.maxAniso, world.lowDetail ? 4 : 8); texture.needsUpdate = true;
      texture.onUpdate = () => { texture.mipmaps = []; };          // (on the chip now; the copy here is let go)
      return texture;
    } catch (error) { console.warn('Compressed photographs of the city unavailable:', error); }
  }
  const pictures = await Promise.all(names.map(async (n) => createImageBitmap(await (await fetch(file(`${n}-low.webp`))).blob()))), { width, height } = pictures[0], canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(width * height * 4 * LAYERS); g.translate(0, height); g.scale(1, -1);
  pictures.forEach((p, k) => { g.drawImage(p, 0, 0); data.set(g.getImageData(0, 0, width, height).data, width * height * 4 * k); p.close(); });
  const texture = new THREE.DataArrayTexture(data, width, height, LAYERS); texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.anisotropy = Math.min(world.maxAniso, world.lowDetail ? 4 : 8); texture.needsUpdate = true; return texture;
}

/** What the ground's material does with them (land.js): the colour here, over what is still `open`. */
export const CLOSE_GLSL = `
      if (uCloseOn > .5) {
        vec3 sharp = vec3(0.);
        const vec2 corner = vec2(${CLOSE.x}., ${CLOSE.z}.), each = vec2(${CLOSE.w}., ${CLOSE.d}.), count = vec2(${CLOSE.across}., ${CLOSE.down}.);
        vec2 q = (vGroundXZ - corner) / each, border = min(vGroundXZ - corner, corner + each * count - vGroundXZ); float mask = smoothstep(0., 45., min(border.x, border.y));
        if (mask > .004) { vec2 at = clamp(floor(q), vec2(0.), count - 1.), uv = q - at; uv.y = 1. - uv.y; sharp += textureGrad(uClose, vec3(uv, at.x * count.y + at.y), groundDx * vec2(1., -1.) / each, groundDy * vec2(1., -1.) / each).rgb * open * mask; open *= 1. - mask; }
        const vec2 wide = vec2(${BEYOND[2]}., ${BEYOND[3]}.); vec2 b = (vGroundXZ - vec2(${BEYOND[0]}., ${BEYOND[1]}.)) * vec2(1., -1.) / wide + .5; vec2 edge = (.5 - abs(b - .5)) * wide; mask = smoothstep(0., 45., min(edge.x, edge.y));
        if (open * mask > .004) { sharp += textureGrad(uClose, vec3(b, ${LAYERS - 1}.), groundDx * vec2(1., -1.) / wide, groundDy * vec2(1., -1.) / wide).rgb * open * mask; open *= 1. - mask; }
        land += pow(sharp, vec3(1.10, 1.09, 1.12)) * .94;               // (its bright paving would be snow in our sun)
      }`;
