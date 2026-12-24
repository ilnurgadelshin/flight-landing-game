// The Inn valley around the airport (a trial, `?place=alps`): real heights, the photograph from the air laid over them,
// and a picture that says where there is water, wood and town. What stands on it: city.js, forest.js, lamps.js.
import * as THREE from 'three';
import { makeGroundTexture } from '../world/textures.js';
import { AIRPORT_GROUND_GLSL } from '../world/airport-ground.js';
import { detailPavement, wearTexture } from '../world/pavement.js';
import { compressedPhotos } from '../world/compressed-photos.js';
import { NEAR, VALLEY, FAR, SLOPES, alpsHeight } from './heights.js';
import { addCity } from './city.js';
import { KERB, SHADED, Shade } from './shade.js';
import { closePhotos, CLOSE_FN, CLOSE_GLSL } from './close.js';
import { addFarValley } from './far.js';
import { addForest } from './forest.js';
import { addLandmarks } from './landmarks.js';
import { addRails } from './rails.js';
import { addStreets } from './streets.js';
import { addBanks } from './banks.js';
import { snow } from './season.js';
import { loadSurfaces, surface, SURFACE, SURFACE_GLSL } from './surfaces.js';
import { addRoads, ROADS_GLSL } from './roads.js';
import { flowTexture, RIVER_GLSL, RIVER_MIRROR, RIVER_NORMAL, RIVER_PARS } from './river.js';
import { reliefTexture, wildData, WILD_GLSL } from './wild.js';
import { addWoods } from './woods.js';

export { dressForWinter, snow } from './season.js';
const file = (name) => new URL(`../../assets/alps/${name}`, import.meta.url).href, scenery = (name) => new URL(`../../assets/scenery/${name}.jpg`, import.meta.url).href;
/** The photographs: centre and side of each square (m), the sharpest first (tools/alps/photos.py). */
export const PHOTOS = { airport: [0, 0, 8000], final: [6000, 0, 8000], approach: [6000, 0, 24000], valley: [29500, -4500, 24000], region: [16000, 0, 80000] };

/** A patch of a height grid: cells i0..i1, j0..j1 in steps of `s`, with a skirt that hides the gap to a coarser one. */
function patch(g, i0, i1, j0, j1, s, hole = null) {
  const nx = Math.floor((i1 - i0) / s) + 1, nz = Math.floor((j1 - j0) / s) + 1, at = [], normal = [], index = [], H = (i, j) => g.data[Math.min(g.nz - 1, Math.max(0, j)) * g.nx + Math.min(g.nx - 1, Math.max(0, i))];
  const point = (i, j, down = 0) => { const dx = (H(i - s, j) - H(i + s, j)) / (2 * s * g.step), dz = (H(i, j - s) - H(i, j + s)) / (2 * s * g.step), l = Math.hypot(dx, 1, dz); at.push(g.x + i * g.step, H(i, j) - 0.05 - down, g.z + j * g.step); normal.push(dx / l, 1 / l, dz / l); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) point(i0 + i * s, j0 + j * s);
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (hole && hole(g.x + (i0 + (i + 0.5) * s) * g.step, g.z + (j0 + (j + 0.5) * s) * g.step)) continue;
    const a = j * nx + i, b = a + nx; index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  if (!index.length) return null;
  const edge = []; for (let i = 0; i < nx; i++) edge.push([i, 0]); for (let j = 1; j < nz; j++) edge.push([nx - 1, j]); for (let i = nx - 2; i >= 0; i--) edge.push([i, nz - 1]); for (let j = nz - 2; j >= 0; j--) edge.push([0, j]);
  const base = at.length / 3; edge.forEach(([i, j]) => point(i0 + i * s, j0 + j * s, 25 * s * g.step / 50));
  for (let k = 0; k + 1 < edge.length; k++) { const a = edge[k][1] * nx + edge[k][0], b = edge[k + 1][1] * nx + edge[k + 1][0]; index.push(a, b, base + k, b, base + k + 1, base + k); }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2));
  geometry.setIndex(index); return geometry;
}

const UNDER = [
  ...Object.values(PHOTOS).map(([x, z, size], i) => `under(land,open,uPhoto[${i}],(vGroundXZ-vec2(${x}.,${z}.))*vec2(1.,-1.)/${size}.+.5,${i < 4 ? '1.' : '0.'},vec2(${size}.));`)].join('\n      ');

/** The shadows of the city and its trees on the ground, for the sun as it stands and whenever it has moved; none at night. */
function castShadows(world) {
  const { shade } = world.alps, g = world.groundUniforms; g.uLay.value = shade.lay(); g.uLayOn.value = 1; shade.finish();
  const cast = () => { const day = world.tod !== 'night'; if (day || !shade.map) g.uShade.value = shade.render(world.renderer, world.lightDir); g.uShades.value = day ? 1 : 0; };
  if (world.approachBuildings) world.approachBuildings.updateShadows = cast; cast();
}

export function buildAlps(world) {
  const low = world.lowDetail || world.quality === 'low'; world.groundLowDetail = low;
  const fallback = makeGroundTexture(world.maxAniso), dry = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dry.needsUpdate = true;
  const uniforms = world.groundUniforms = { uPhoto: { value: [fallback, fallback, fallback, fallback, fallback] }, uClose: { value: null }, uCloseOn: { value: 0 }, uShade: { value: dry }, uShades: { value: 0 }, uLay: { value: dry }, uLayOn: { value: 0 }, ...surface, uCover: { value: dry }, uFlow: { value: dry }, uFlowOn: { value: 0 }, uGroundSun: { value: new THREE.Vector2(0, 1) }, uRelief: { value: dry }, uReliefOn: { value: 0 }, uSnow: snow, uReady: { value: 0 }, uWet: { value: 0 }, uAlbedo: { value: 0.92 }, uTime: { value: 0 } };
  world.groundTex = fallback;
  const material = world.groundMat = new THREE.MeshStandardMaterial({ map: fallback, roughness: 1, polygonOffset: world.plainDepth, polygonOffsetUnits: 4 }), base = THREE.Material.prototype.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer); Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ; varying float vGroundY; varying vec3 vLie;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = position.xz; vGroundY = position.y; vLie = normal;')
      // (the land gives way in depth to what lies on it: js/world/landscape.js)
      .replace('#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
        #ifndef USE_LOGARITHMIC_DEPTH_BUFFER
          vec4 further = projectionMatrix * vec4(mvPosition.xyz * 1.003, 1.0); gl_Position.z = further.z / further.w * gl_Position.w;
        #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        gl_FragDepth += 2.7e-4;
      #endif`).replace('#include <common>', `#include <common>
      varying vec2 vGroundXZ; varying float vGroundY; varying vec3 vLie; uniform sampler2D uPhoto[5], uCover, uShade, uRelief, uLay; ${CLOSE_FN} uniform float uShades, uLayOn; ${SURFACE_GLSL} uniform float uSnow, uReady, uReliefOn, uWet, uAlbedo, uTime; vec2 groundDx, groundDy, tilt = vec2(0.); vec3 lie; float water = 0., rock = 0., wood = 0., crown_ = .37, cast_ = 1., white_ = 0., deep_ = 0., paved_ = 0., road_ = 0.;
      ${AIRPORT_GROUND_GLSL} ${RIVER_PARS}
      // One photograph under the sharper ones already laid: read only where some of it still shows.
      void under(inout vec3 land, inout float open, sampler2D photo, vec2 uv, float edged, vec2 span) {
        float mask = edged > 0. ? 1. - smoothstep(.45, .495, max(abs(uv.x - .5), abs(uv.y - .5))) : 1.; if (open * mask < .004) return;
        land += textureGrad(photo, uv, groundDx * vec2(1., -1.) / span, groundDy * vec2(1., -1.) / span).rgb * open * mask; open *= 1. - mask;
      }`).replace('#include <map_fragment>', `
      groundDx = dFdx(vGroundXZ); groundDy = dFdy(vGroundXZ); float far = length(vViewPosition); vec2 groundDy_ = vec2(dFdx(vGroundY), dFdy(vGroundY)); lie = normalize(vLie);
      vec3 land = vec3(0.); float open = 1.;
      ${CLOSE_GLSL}
      float near_ = 1. - open;                                        // (under the approach the sharp photographs show the trees themselves)
      ${UNDER}
      land = mix(diffuseColor.rgb * vec3(.10, .13, .07), land, uReady);
      vec2 coverUV = (vGroundXZ - vec2(6000., 0.)) * vec2(1., -1.) / 24000. + .5; vec3 cover = max(abs(coverUV.x - .5), abs(coverUV.y - .5)) < .5 ? textureGrad(uCover, coverUV, groundDx * vec2(1., -1.) / 24000., groundDy * vec2(1., -1.) / 24000.).rgb : vec3(0.);
      // The shadows of houses and trees (shade.js), over the photograph's own.
      vec2 shadeUV = (vGroundXZ - vec2(${SHADED.x}., ${SHADED.z}.)) * vec2(1., -1.) / vec2(${SHADED.w}., ${SHADED.d}.) + .5; float street_ = -8., lawn_ = 0.; if (max(abs(shadeUV.x - .5), abs(shadeUV.y - .5)) < .499) { vec4 lie4 = textureGrad(uShade, shadeUV, groundDx * vec2(1., -1.) / vec2(${SHADED.w}., ${SHADED.d}.), groundDy * vec2(1., -1.) / vec2(${SHADED.w}., ${SHADED.d}.)); cast_ = 1. - .58 * uShades * lie4.r; if (lie4.b > 0.) street_ = lie4.b * ${KERB * 2}. - ${KERB}.; lawn_ = lie4.a; } land *= cast_; vec3 seen_ = land;
      // (between houses less of the sky is seen)
      if (uLayOn > .5 && max(abs(shadeUV.x - .5), abs(shadeUV.y - .5)) < .49) { float built = texture2D(uLay, vec2(shadeUV.x, 1. - shadeUV.y)).g * 1.5; deep_ = built / (built + 7.); }
      // Near the eye the photograph has less than a pixel of its own to give: grain of its kind goes on.
      float close = (1. - smoothstep(60., 900., far)) * uReady;
      // The airport's own turf, over what stood there; a strip of it under the approach lights.
      vec2 q = abs(vGroundXZ - vec2(75., 175.)) - vec2(1675., 475.), s = abs(vGroundXZ - vec2(2050., 0.)) - vec2(480., 22.);
      float ragged = 9. * sin(vGroundXZ.x * .024) + 7. * sin(vGroundXZ.y * .035), airfield = max(1. - smoothstep(-30., 45., max(q.x, q.y) + ragged), .85 * (1. - smoothstep(-9., 9., max(s.x, s.y) + ragged * .35))) * uReady, offField = 1. - smoothstep(-20., 20., -max(q.x, q.y) - ragged); airfield = max(airfield, lawn_ * uReady);
      if (close > .001 || airfield > .001) {
        const mat2 across = mat2(.545, -.839, .839, .545);
        float grass = textureGrad(uSurf, vec3(vGroundXZ / 18., ${SURFACE.GRASS}.), groundDx / 18., groundDy / 18.).g + textureGrad(uSurf, vec3(across * vGroundXZ / 29. + .31, ${SURFACE.GRASS}.), across * groundDx / 29., across * groundDy / 29.).g;
        float tuft = clamp(.95 * grass * grass, .35, 1.9);
        land *= mix(1., mix(.55, tuft, .75) + .1, close * .55 * (1. - cover.r) * (1. - cover.b * .7));
        if (airfield > .001) {
          float broad = airportPatch(vGroundXZ * .0137 + 3.1) + .6 * airportPatch(vGroundXZ * .043 + 9.7);
          // a hay meadow kept short: lush and thin patches as wide as a house, that show from the whole of the last mile, and on them the mower's swaths along the runway
          float patch_ = textureGrad(uSurf, vec3(across * vGroundXZ / 137. + .17, ${SURFACE.GRASS}.), across * groundDx / 137., across * groundDy / 137.).g * 2., swath = sin(vGroundXZ.y * .39 + .9 * sin(vGroundXZ.x * .004)) * (1. - smoothstep(2.5, 7., max(abs(groundDx.y), abs(groundDy.y))));
          vec3 turf = vec3(.064, .101, .034) * mix(1., tuft, (1. - smoothstep(60., 620., far)) * .9) * (.70 + .36 * broad) * mix(1., patch_ * patch_, .75) * (1. + .07 * swath * smoothstep(.5, 1., broad));
          turf = mix(turf, turf * vec3(1.42, 1.08, .86), smoothstep(.85, 1.35, broad) * .6); land = mix(land, airportTurf(turf, vGroundXZ, 1. - smoothstep(1000., 2200., far)), airfield);
        }
      }
      ${WILD_GLSL}
      ${ROADS_GLSL}
      // Winter: snow on the fields and the mountains, thinner on steep rock; the woods dusted with it; streets and squares cleared but for their edges.
      if (uSnow > .01) {
        float l = max(light_, .012), green_ = smoothstep(.02, .14, (seen_.g - max(seen_.r, seen_.b)) / l), town_ = max(smoothstep(.05, .45, cover.b), near_), swept = town_ * (1. - green_) * smoothstep(.028, .085, light_) * smoothstep(.93, .985, lie.y) * (1. - airfield), thin = mix(1., .30, smoothstep(.80, .55, lie.y));
        float drift = wildAt(vGroundXZ / 97., groundDx / 97., groundDy / 97.).a; white_ = uSnow * (1. - cover.r) * mix(mix(.97, .16 + .42 * drift, swept), .16 + .62 * crown_, wood) * mix(thin * (.86 + .28 * drift), 1., max(wood, swept)) * (1. - .82 * road_);
        vec3 bed = mix(land, land * .62 + vec3(.012, .014, .018), swept); land = mix(bed, vec3(.70, .75, .82) * (.92 + .10 * drift) * cast_, clamp(white_, 0., 1.));
      }
      // The Inn: glacier water, the sky in it.
      water = smoothstep(.35, .65, cover.r) * (1. - airfield);${RIVER_GLSL}
      diffuseColor.rgb = land * uAlbedo * mix(1., .65, uWet);
    `).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize((viewMatrix * vec4(normalize(lie + vec3(tilt.x, 0., tilt.y)), 0.)).xyz);
${RIVER_NORMAL.trimStart()}`)
      // rough land does not shine against the sun, a wood least of all
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n float shine = mix(mix(.45, .08, wood) * (1. - .7 * white_), 1., max(water, uWet)); material.specularColor *= shine; material.specularF90 *= shine;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= (1. + .8 * wood) * (1. - .5 * deep_); if (water > .01) reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(2.6));')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, mix(.09, .30, smoothstep(80., 1600., length(vViewPosition))), water);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>${RIVER_MIRROR}`);
  };
  material.customProgramCacheKey = () => 'alps-ground';

  const terrain = world.ground = new THREE.Group(); terrain.name = 'Inn valley'; const add = (geometry) => { if (!geometry) return; const mesh = new THREE.Mesh(geometry, material); mesh.renderOrder = 9;       // (the dearest to draw, so last: what houses and trees hide of it is not drawn)
    mesh.receiveShadow = true; terrain.add(mesh); }, onSlopes = (x, z) => SLOPES.some((g) => x > g.x && x < g.x + (g.nx - 1) * g.step && z > g.z && z < g.z + (g.nz - 1) * g.step);
  // 25 m on the lower slopes beside the approach, 50 m on the valley floor and round it, 100 m on the mountains beside it and down the valley, 200 m beyond
  for (let i = 0; i < NEAR.nx - 1; i += 80) for (let j = 0; j < NEAR.nz - 1; j += 80) { const middle = j >= 160 && j < 320, beside = i >= 80 && i < 560; add(patch(NEAR, i, i + 80, j, j + 80, middle ? 1 : low ? (beside ? 2 : 4) : beside ? 1 : 2, middle ? onSlopes : null)); }
  for (const g of SLOPES) for (let i = 0; i < g.nx - 1; i += 60) for (let j = 0; j < g.nz - 1; j += 48) add(patch(g, i, i + 60, j, j + 48, 1));
  for (let i = 0; i < VALLEY.nx - 1; i += 60) for (let j = 0; j < VALLEY.nz - 1; j += 60) add(patch(VALLEY, i, i + 60, j, j + 60, low ? 2 : 1));
  const inside = (x, z) => (x > NEAR.x && x < NEAR.x + 36000 && z > NEAR.z && z < NEAR.z + 24000) || (x > VALLEY.x && x < VALLEY.x + 18000 && z > VALLEY.z && z < VALLEY.z + 24000);
  for (let i = 0; i < FAR.nx - 1; i += 86) for (let j = 0; j < FAR.nz - 1; j += 80) add(patch(FAR, i, Math.min(FAR.nx - 1, i + 86), j, Math.min(FAR.nz - 1, j + 80), low ? 2 : 1, inside));
  world.scene.add(terrain);

  // (at a flat angle a photograph is read up to four times for a pixel, eight on a computer; more is not seen, and maps are read once)
  const sharp = Math.min(world.maxAniso, world.lowDetail ? 4 : 8), loader = new THREE.TextureLoader(), load = (url, color = true, repeat = false) => loader.loadAsync(url).then((t) => { if (color) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = sharp; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; });
  const use = (images) => { const before = world.landscapeImages; uniforms.uPhoto.value = images; uniforms.uReady.value = 1; world.landscapeImages = images; before?.forEach((t) => t.dispose()); };
  const names = Object.keys(PHOTOS), photos = async (suffix) => use(await Promise.all(names.map((n) => load(file(`${n}${suffix}.webp`)))));
  world.assetJobs.push(photos('-preview'));
  world.sceneryJobs.push(async () => {
    const small = world.lowDetail || world.quality === 'low', reader = compressedPhotos(world);
    const full = reader ? Promise.all(names.map((n) => reader.load(file(`${n}.ktx2`)).then((t) => { t.anisotropy = sharp; return t; }))).then(use).catch((error) => { console.warn('Compressed ground photographs unavailable:', error); return photos('-low'); }) : photos(small ? '-low' : '');
    const cover = load(file(`cover${world.lowDetail ? '-low' : ''}.webp`), false).then((t) => { t.anisotropy = 1; uniforms.uCover.value = t; world.alpsCover = t; });
    const city = addCity(world), woods = addForest(world), marks = addLandmarks(world), roads = Promise.allSettled([city, marks]).then(() => addRoads(world)), jobs = [full, cover, closePhotos(world).then((t) => { uniforms.uClose.value = t; uniforms.uCloseOn.value = 1; }), loadSurfaces(wildData()), flowTexture().then((t) => { uniforms.uFlow.value = t; uniforms.uFlowOn.value = 1; }), reliefTexture().then((t) => { uniforms.uRelief.value = t; uniforms.uReliefOn.value = 1; }), addWoods(world), city, woods, marks, city.catch(() => {}).then(() => addStreets(world)), roads, Promise.allSettled([city, woods, marks, roads]).then(() => castShadows(world)), Promise.all([city, woods, marks]).then(() => addFarValley(world)), marks.then(() => addRails(world))];
    jobs.push(Promise.all([load(scenery('asphalt-color'), true, true), load(scenery('asphalt-normal'), false, true), load(scenery('asphalt-rough'), false, true)]).then(([color, normal, rough]) => {
      world.pavementTextures = { color, normal, rough, wear: wearTexture(world.maxAniso) }; world.runwayShoulders.setTextures(world.pavementTextures);
      for (const m of [world.runwayMat, ...world.pavementMats].filter(Boolean)) detailPavement(m, world.pavementTextures, { painted: !!m.map, wet: uniforms.uWet });
    }));
    const progress = world.sceneryProgress; progress.total += jobs.length;
    const results = await Promise.allSettled(jobs.map((job) => job.finally(() => progress.done++))); world.assetErrors.push(...results.filter((r) => r.status === 'rejected').map((r) => String(r.reason?.stack || r.reason)));
  });
  world.alps = { heightAt: alpsHeight, shade: new Shade(), hangBanks: addBanks };
}
