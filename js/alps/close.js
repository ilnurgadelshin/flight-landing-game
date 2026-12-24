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

/** The photograph at a place in the world, and how much of it is there (0 beyond its edges). */
export const CLOSE_FN = `
uniform mediump sampler2DArray uClose; uniform float uCloseOn;
vec4 closeAt(vec2 p, vec2 dx, vec2 dy) {
  if (uCloseOn < .5) return vec4(0.);
  const vec2 corner = vec2(${CLOSE.x}., ${CLOSE.z}.), each = vec2(${CLOSE.w}., ${CLOSE.d}.), count = vec2(${CLOSE.across}., ${CLOSE.down}.); vec4 seen = vec4(0.);
  vec2 q = (p - corner) / each, border = min(p - corner, corner + each * count - p); float mask = smoothstep(0., 45., min(border.x, border.y));
  if (mask > .004) { vec2 at = clamp(floor(q), vec2(0.), count - 1.), uv = q - at; uv.y = 1. - uv.y; seen = vec4(textureGrad(uClose, vec3(uv, at.x * count.y + at.y), dx * vec2(1., -1.) / each, dy * vec2(1., -1.) / each).rgb, 1.) * mask; }
  const vec2 wide = vec2(${BEYOND[2]}., ${BEYOND[3]}.); vec2 b = (p - vec2(${BEYOND[0]}., ${BEYOND[1]}.)) * vec2(1., -1.) / wide + .5, edge = (.5 - abs(b - .5)) * wide; mask = smoothstep(0., 45., min(edge.x, edge.y)) * (1. - seen.a);
  if (mask > .004) seen += vec4(textureGrad(uClose, vec3(b, ${LAYERS - 1}.), dx * vec2(1., -1.) / wide, dy * vec2(1., -1.) / wide).rgb, 1.) * mask;
  return seen;
}`;
/** What the ground's material does with them (land.js): the colour here, over what is still `open`. */
export const CLOSE_GLSL = `
      { vec4 sharp = closeAt(vGroundXZ, groundDx, groundDy); land += pow(sharp.rgb * open, vec3(1.10, 1.09, 1.12)) * .94; open *= 1. - sharp.a; }               // (its bright paving would be snow in our sun)`;

/** What a roof's photograph adds to its colour, without the light of that day. Its sun stood here, and gave so much more than
 *  the sky in red, green and blue: found from the two slopes of 4,700 gabled roofs (tools/alps/roofs.py). `mean`: the roof's
 *  colour as a whole, measured the same way: the photograph is paler than what it shows, so only what differs is taken. */
export const ROOF_PHOTO = `
const vec3 THAT_SUN = vec3(-.055, .848, .527), THAT_LIGHT = vec3(6.2, 4.4, 2.6);
vec4 roofAt(vec2 p, vec2 dx, vec2 dy, vec3 n, vec3 mean) {
  vec4 seen = closeAt(p, dx, dy); if (seen.a < .01) return vec4(1., 1., 1., 0.);
  vec3 c = seen.rgb / seen.a * (1. + THAT_LIGHT * THAT_SUN.y) / (1. + THAT_LIGHT * max(0., dot(n, THAT_SUN))) * .80;
  // what lay in a neighbour's shadow or under a tree is drawn towards the rest of the roof; what shone, too
  vec3 q = c / max(mean, .01); float l = dot(q, vec3(.2126, .7152, .0722)), leaf = smoothstep(1.06, 1.3, c.g / max(c.r, c.b + .002)); q *= l < .5 ? sqrt(.5 / max(l, .02)) : l > 1.7 ? sqrt(1.7 / l) : 1.; q = mix(vec3(dot(q, vec3(.2126, .7152, .0722))), q, .5);         // (its small stains of colour are the camera's)
  return vec4(mix(q, vec3(.8), leaf * .8), seen.a);
}`;
