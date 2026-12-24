// What the mountainsides' ground is made of, where the photograph has a blur of 6 m to the pixel: the roof of a wood seen from
// above, and rock. One picture made here, no download: r: how high the crowns are, g and b: which way they face, a: the
// cracks and blocks of rock. And the relief: which way the land falls, every 12 m (tools/alps/slopes.py), for the light on it.
import * as THREE from 'three';
import { makeRng } from '../physics/atmosphere.js';
import { SURFACE } from './surfaces.js';

const SIZE = 256;
/** The metres that one repeat of the woods' roof covers. */
export const ROOF = 80;

export function wildData() {
  const rng = makeRng(4207), high = new Float32Array(SIZE * SIZE), data = new Uint8Array(SIZE * SIZE * 4), at = (x, y) => high[(y & SIZE - 1) * SIZE + (x & SIZE - 1)], step = ROOF / SIZE;
  // crowns of 4 to 9 m, the tall over the low
  for (let k = 0; k < 420; k++) { const x = rng() * SIZE, y = rng() * SIZE, r = (2 + 2.6 * rng() * rng() + 0.6) / step, top = 0.45 + 0.55 * rng(), edge = rng() * 6.283, n = 5 + Math.floor(rng() * 4); for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) { const dx = i - x, dy = j - y, q = Math.hypot(dx, dy) / (r * (0.88 + 0.12 * Math.sin(Math.atan2(dy, dx) * n + edge))); if (q < 1) { const p = (j & SIZE - 1) * SIZE + (i & SIZE - 1), h = top * (1 - 0.75 * q * q); if (h > high[p]) high[p] = h; } } }
  // rock: ridged noise that repeats, with its cracks
  const lattice = Array.from({ length: 5 }, () => Float32Array.from({ length: 64 * 64 }, () => rng())), noise = (o, x, y, n) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), L = lattice[o], g = (p, q) => L[(q % n) * 64 + p % n]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const p = (y * SIZE + x) * 4, c = at(x, y); let r = 0, sum = 0; for (let o = 0, n = 4, w = 1; o < 5; o++, n *= 2, w *= 0.62) { const v = noise(o, x / SIZE * n, y / SIZE * n, n); r += w * (1 - Math.abs(2 * v - 1)); sum += w; }
    data[p] = c * 255; data[p + 1] = Math.max(0, Math.min(255, 128 + (at(x - 1, y) - at(x + 1, y)) * 420)); data[p + 2] = Math.max(0, Math.min(255, 128 + (at(x, y - 1) - at(x, y + 1)) * 420)); data[p + 3] = Math.max(0, Math.min(255, ((r / sum - 0.62) * 2.6 + 0.5) * 255));
  }
  return data;
}

/** The relief of the 24 km square: red the fall to the east, green to the south, both bent so that gentle slopes have the finer steps. */
export async function reliefTexture() {
  const r = await fetch(new URL('../../assets/alps/relief.webp', import.meta.url)); if (!r.ok) throw new Error(`relief.webp: HTTP ${r.status}`);
  const picture = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), n = picture.width, canvas = document.createElement('canvas'); canvas.width = n; canvas.height = 256;
  const g = canvas.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(n * n * 2);
  for (let half = 0; half < 2; half++) for (let y = 0; y < n; y += 256) { g.drawImage(picture, 0, -half * n - y); const part = g.getImageData(0, 0, n, 256).data; for (let i = 0, o = y * n * 2 + half; i < part.length; i += 4, o += 2) data[o] = part[i]; if (y % 1024 === 768) await new Promise((done) => setTimeout(done, 0)); }
  picture.close(); const t = new THREE.DataTexture(data, n, n, THREE.RGFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** Before the colour: the lie of the land here (`lie`, up and fall), and what it is: `wood`, bare, `rock`. Few reads: what is too far to be seen is left out. */
export const WILD_GLSL = `
      vec2 mapUV = vec2(vGroundXZ.x - 6000., vGroundXZ.y) / 24000. + .5; float mapped = uReliefOn * (1. - smoothstep(.47, .5, max(abs(mapUV.x - .5), abs(mapUV.y - .5)))) * (1. - airfield) * smoothstep(.9995, .996, lie.y);       // (level ground has no relief)
      if (mapped > .001) { vec2 v = textureGrad(uRelief, mapUV, groundDx / 24000., groundDy / 24000.).rg * 2.0079 - 1.0079; v = sign(v) * pow(abs(v), vec2(1.42857)) * 3.; lie = normalize(mix(lie, normalize(vec3(-v.x, 1., -v.y)), mapped)); }
      float light_ = dot(land, vec3(.2126, .7152, .0722)), leafy = max(smoothstep(.42, .66, cover.g), uReady * smoothstep(.050, .026, light_) * smoothstep(1350., 1150., vGroundY) * (1. - smoothstep(.05, .3, cover.b)));
      // (down the valley, where no map says so: what is dark and greener than the meadows)
      if (max(abs(mapUV.x - .5), abs(mapUV.y - .5)) > .5) leafy = max(leafy, uReady * smoothstep(.100, .060, light_) * smoothstep(.06, .20, (land.g - land.r) / max(light_, .01)) * smoothstep(1450., 1200., vGroundY));   // (as dark as that is only a wood)
      // asphalt and paving are grey in the sun, not white
      { float most = max(land.r, max(land.g, land.b)), dull = 1. - smoothstep(.10, .26, (most - min(land.r, min(land.g, land.b))) / max(most, .01)); paved_ = dull * smoothstep(.06, .20, light_) * max(near_, smoothstep(.04, .35, cover.b)) * smoothstep(.93, .985, lie.y) * (1. - airfield) * uReady; land *= 1. - .40 * paved_;
        // (its cracks, joints and patches, where the photograph has none of its own to show)
        if (paved_ > .05 && far < 1100.) { vec2 a = vGroundXZ / 27., b = mat2(.819, -.574, .574, .819) * vGroundXZ / 8.3; vec3 worn = textureGrad(uSurf, vec3(a, ${SURFACE.ASPHALT}.), groundDx / 27., groundDy / 27.).rgb * 2.; worn *= textureGrad(uSurf, vec3(b, ${SURFACE.ASPHALT}.), groundDx / 8.3, groundDy / 8.3).g * 2.; land *= mix(vec3(1.), worn, paved_ * uSurfOn * (1. - smoothstep(500., 1100., far))); } }
      wood = leafy * (1. - cover.r) * (1. - airfield) * (1. - near_); float bare = (1. - wood) * (1. - cover.r) * (1. - smoothstep(.0, .5, cover.b)) * (1. - airfield) * (1. - near_) * uReady;
      if (max(wood, bare) > .02) {
        const mat2 askew = mat2(.819, -.574, .574, .819);
        // one broad read for both: a wood's stands of lighter and darker green, a mountain's blocks
        vec2 broadUV = askew * vGroundXZ / 430., broadDx = askew * groundDx / 430., broadDy = askew * groundDy / 430.; float broad_ = wildAt(broadUV, broadDx, broadDy).a;
        if (wood > .02) {
          // the roof of a wood: its crowns near by; of the photograph only how light it is there
          vec4 crowns = vec4(.37, .502, .502, 0.); if (far < 4500.) crowns = mix(wildAt(vGroundXZ / ${ROOF}., groundDx / ${ROOF}., groundDy / ${ROOF}.), crowns, smoothstep(2500., 4500., far));
          vec3 roof = mix(vec3(.014, .032, .019), vec3(.029, .053, .021), broad_) * mix(.78, 1.28, smoothstep(.012, .075, light_)) * (.42 + 1.15 * crowns.r); crown_ = crowns.r; land = mix(land, roof, wood * .86); tilt += (crowns.gb - .502) * 1.9 * wood;
        }
        if (bare > .02) {
          // meadow and rock: grain of 5 to 200 m, on a steep face laid on from the side; the brighter and steeper, the more of it is rock
          float steep = smoothstep(.90, .72, lie.y), grey = 1. - smoothstep(.02, .16, (land.g - max(land.r, land.b)) / max(light_, .01)), grain = broad_; rock = max(steep, smoothstep(.10, .26, light_) * .8 * smoothstep(.985, .93, lie.y)) * grey;
          if (rock * steep > .05) { float side = step(abs(lie.x), abs(lie.z)); vec2 w = vec2(mix(vGroundXZ.y, vGroundXZ.x, side), vGroundY * 1.6) / 330., dx = vec2(mix(groundDx.y, groundDx.x, side), groundDy_.x * 1.6) / 330., dy = vec2(mix(groundDy.y, groundDy.x, side), groundDy_.y * 1.6) / 330.; grain = mix(grain, wildAt(w, dx, dy).a, steep); }
          if (far < 4000.) grain = mix(grain, mix(wildAt(vGroundXZ / 61., groundDx / 61., groundDy / 61.).a, grain, .5), smoothstep(4000., 2000., far));
          land *= 1. + (grain - .5) * bare * mix(.55, 1.35, rock) * (1. - .75 * smoothstep(4000., 14000., far));
        }
      }`;
