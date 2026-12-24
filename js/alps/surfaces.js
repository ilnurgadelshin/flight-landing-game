// What the city's houses and streets are made of: plaster, clay tiles, slate, bitumen, boards and asphalt, six CC0 scans
// (assets/alps/surfaces.json, tools/alps/surfaces.py), with the grass and what wild.js draws, in the layers of one texture:
// the ground's material may read sixteen textures and no more on an iPhone or a Mac (test/alps.mjs counts them). A surface does not bring a colour of
// its own but what it adds to one: twice its value, one in the mean.
import * as THREE from 'three';

export const SURFACE = { PLASTER: 0, CLAY: 1, SLATE: 2, BITUMEN: 3, BOARDS: 4, ASPHALT: 5, GRASS: 6, WILD: 7 }, SIZE = 512, LAYERS = 8;
/** The uniforms of everything that has a surface; `uSurfOn` 0 until the picture is there. */
export const surface = { uSurf: { value: null }, uSurfOn: { value: 0 } };
export const SURFACE_GLSL = `uniform mediump sampler2DArray uSurf; uniform float uSurfOn;
vec4 wildAt(vec2 at, vec2 dx, vec2 dy) { return textureGrad(uSurf, vec3(at * .5, ${SURFACE.WILD}.), dx * .5, dy * .5); }
// wide: how much of the picture's side one pixel covers. (Asked for by its level, so that it may stand in a branch; and not at all where nothing of it is left to see.)
vec3 surfaceOf(float layer, vec2 at, float wide) { return uSurfOn > .5 && wide < .30 ? mix(textureLod(uSurf, vec3(at, layer), log2(max(wide, 1e-5) * 512.) - .4).rgb * 2., vec3(1.), smoothstep(.20, .30, wide)) : vec3(1.); }`;

/** `wild`, in the Alps: the last layer, 256 by 256, made by wild.js. */
export async function loadSurfaces(wild) {
  const r = await fetch(new URL('../../assets/alps/surfaces.webp', import.meta.url)); if (!r.ok) throw new Error(`surfaces.webp: HTTP ${r.status}`);
  const picture = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), canvas = document.createElement('canvas'); canvas.width = SIZE; canvas.height = SIZE * SURFACE.WILD;
  const g = canvas.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(SIZE * SIZE * 4 * LAYERS); g.drawImage(picture, 0, 0); picture.close(); data.set(g.getImageData(0, 0, SIZE, SIZE * SURFACE.WILD).data);
  // (the last: four times the same, it is half as large)
  const half = SIZE / 2, from = SIZE * SIZE * 4 * SURFACE.WILD; if (wild) for (let y = 0; y < SIZE; y++) for (const x of [0, half]) data.set(wild.subarray((y % half) * half * 4, (y % half + 1) * half * 4), from + (y * SIZE + x) * 4);
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, LAYERS); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  surface.uSurf.value = t; surface.uSurfOn.value = 1; return t;
}
