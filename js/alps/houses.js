// How a house looks: its style by what it is and where it stands, and the walls and roofs drawn from that (windows with
// frames and shutters, wooden gables, shop fronts, rows of tiles, roof windows) in the material itself, for each
// house in its own measure. city.js gives every wall and roof its own coordinates in metres.
import * as THREE from 'three';
import { lieSnow } from './season.js';
import { lightCity } from './shade.js';
import { CLOSE_FN, ROOF_PHOTO } from './close.js';
import { surface, SURFACE, SURFACE_GLSL } from './surfaces.js';

export const STYLE = { ALPINE: 0, TOWN: 1, MODERN: 2, OFFICE: 3, WORKS: 4, CHURCH: 5, OLD: 6, SHED: 7, HOUSE: 8 };       // (HOUSE: Westhaven's, of boards or brick, js/world/country.js)
export const FACE = { WALL: 0, ROOF: 1, FLAT: 2 };
/** The old town: its middle (the Golden Roof) and how far it reaches (m). */
export const OLD_TOWN = { x: 3400, z: -340, r: 300 };
// (the coloured row across the river, Mariahilf)
const ROW = { x: 3080, z: -480, r: 190 };

/** `kind`: what OpenStreetMap says (tools/alps/buildings.py KIND, 0: nothing); then what size, height and place suggest. */
export function styleOf(kind, x, z, area, eaves, rise, h) {
  const { ALPINE, TOWN, MODERN, OFFICE, WORKS, CHURCH, OLD, SHED } = STYLE;
  if (kind === 5) return CHURCH; if (kind === 7 || area < 46 || eaves < 2.7) return area > 500 || eaves > 6 ? WORKS : SHED;
  if (Math.hypot(x - OLD_TOWN.x, z - OLD_TOWN.z) < OLD_TOWN.r || Math.hypot(x - ROW.x, z - ROW.z) < ROW.r) return eaves > 6 ? OLD : TOWN;
  if (kind === 4) return WORKS; if (kind === 3) return area > 350 || !rise ? OFFICE : TOWN; if (kind === 1) return ALPINE;
  const middle = Math.hypot(x - 3500, (z - 100) * 1.2) < 1500;
  if (kind === 6) return rise && middle ? TOWN : OFFICE;
  if (!rise && area > 800 && eaves < 11) return WORKS; if (!rise && area > 900) return h < 0.5 ? OFFICE : MODERN;
  if (eaves > 9) return rise && (middle || h < 0.45) ? TOWN : MODERN; if (kind === 2) return rise ? (h < 0.5 ? ALPINE : TOWN) : MODERN;
  return rise ? ALPINE : eaves > 6 ? MODERN : area < 90 ? SHED : MODERN;
}

const WALLS = [
  [[236, 232, 222], [240, 236, 228], [232, 224, 204], [228, 208, 168], [234, 228, 214], [222, 214, 200], [238, 226, 196]],                  // alpine: white and cream
  [[224, 208, 172], [214, 190, 146], [208, 200, 184], [218, 182, 160], [196, 202, 180], [230, 220, 198], [202, 186, 160], [216, 204, 190]],   // town
  [[232, 230, 226], [214, 212, 208], [226, 216, 196], [206, 200, 190], [236, 234, 230], [216, 196, 172]],                                      // modern
  [[196, 198, 198], [222, 222, 220], [168, 172, 176], [210, 202, 188], [184, 176, 166]],                                                        // office
  [[196, 200, 202], [214, 212, 206], [172, 182, 190], [204, 192, 172], [186, 188, 184]],                                                        // works
  [[238, 230, 208], [232, 212, 164], [236, 234, 228]],                                                                                          // church
  [[206, 150, 126], [214, 180, 122], [168, 184, 160], [164, 178, 190], [224, 208, 174], [212, 168, 138], [192, 136, 120], [220, 196, 150], [186, 194, 172], [228, 218, 200], [208, 190, 178], [216, 206, 188], [204, 190, 164]],   // old town
  [[142, 116, 90], [176, 158, 134], [198, 192, 182], [120, 98, 78]],                                                                              // sheds
];
/** Plaster in the weather: fuller than its paint, and darker, each house by its own years. White paint loses most: fresh, it sends back
 *  0.8 of the light, after some winters 0.45 to 0.65, and a sunlit wall that stays above that is a white patch in the picture. */
const rich = (c, h) => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], years = (h * 104729) % 1, white = Math.max(0, Math.min(1, (l - 150) / 80)), f = 0.93 - white * (0.05 + 0.13 * years); return c.map((q, k) => Math.max(0, Math.min(255, (l + (q - l) * (1.22 - 0.12 * white)) * f - white * years * [0, 1, 4][k]))); };
const plaster = (style, h, area) => { const list = WALLS[style]; if (style === STYLE.OLD && area > 900) return [[222, 204, 164], [230, 218, 190], [214, 198, 172]][Math.floor(h * 3)]; return list[Math.floor(h * 7919) % list.length]; };
export const wallColour = (style, h, area) => rich(plaster(style, h, area), h);

/**
 * The photograph's colour of a roof, sorted into what it is made of: fired tiles, or slate and sheet metal; a flat one is
 * gravel, foil or metal. (Its shade is the photograph's own light, cool from the sky: taken as it is, every other roof is blue.)
 */
export function roofColour(r, g, b, h, flat) {
  const l = (0.3 * r + 0.55 * g + 0.15 * b) / 128, warm = r - b;
  if (flat && !(warm > 34)) { const s = 0.50 + 0.34 * Math.min(1.7, l) + (h - 0.5) * 0.14; return [158 * s + warm * 0.35, 156 * s, 152 * s - warm * 0.25].map((q) => Math.max(40, Math.min(225, q))); }
  const to = warm > 22 ? [146, 78, 56] : warm > 6 ? [120, 82, 66] : [104, 94, 84], k = warm > 22 ? 0.6 : 0.66, s = 0.56 + 0.40 * Math.min(1.7, l) + (h - 0.5) * 0.22;
  return [r, g, b].map((q, i) => Math.max(26, Math.min(225, (q * (1 - k) / Math.max(0.35, l) + to[i] * k) * s)));
}

const COMMON = `
${SURFACE_GLSL} ${CLOSE_FN} ${ROOF_PHOTO}
varying vec4 vFace; varying vec3 vSort, vRoof; varying float vSeed; uniform float uNightWindows; vec3 pane = vec3(0.); float shine = 0.;
// (the same for every pixel of a face: what is handed down wavers in its last digits, and chance would make noise of it)
float steady(float v, float steps) { return floor(v * steps + .5) / steps; }
float chance(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float panel(vec2 p, vec2 b, float s) { vec2 q = smoothstep(b + s, b - s, abs(p)); return q.x * q.y; }`;
// face: metres along the wall and up it, its length and its height to the eaves; sort: what it is, the style, a gable's rise
const WALL = `
  float px = max(fwidth(vFace.x), fwidth(vFace.y)), u = vFace.x, v = vFace.y - 4., L = steady(vFace.z, 10.), H = max(2.2, steady(vFace.w, 10.)), style = floor(vSort.y + .5), seed = steady(vSeed, 255.);
  vec3 wall = diffuseColor.rgb; float gable = steady(vSort.z, 10.), s = max(.012, px * .6), fine = 1. - smoothstep(.10, .34, px), seen = 1. - smoothstep(.5, 1.35, px);
  // plaster: its grain close to, its patches from farther, and what years of rain have left under the eaves and at the foot
  float years = (style == 6. ? 1. : style == 1. ? .85 : style == 0. ? .7 : style == 4. ? .9 : .5) * (.55 + .9 * fract(seed * 5.3)); vec2 own = vec2(seed * 7.3, seed * 3.1);
  { vec3 patches = surfaceOf(${SURFACE.PLASTER}., vec2(u, v) / 15. + own, px / 15.); float run = surfaceOf(${SURFACE.PLASTER}., vec2(u / 3.1, v / 46.) + own.yx, px / 3.1).g, stain = clamp((1.02 - run) * 7., 0., 1.);
    wall *= mix(vec3(1.), patches * patches * patches, .9 * years); wall *= 1. - years * stain * (.13 * smoothstep(H * .45, H, v) + .16 * smoothstep(3.2, .2, v) + .04); if (fine > .02) wall *= mix(vec3(1.), surfaceOf(${SURFACE.PLASTER}., vec2(u, v) / 2.3 + own, px / 2.3), fine); }
  if (style < 6.5 || style > 7.5) {
    // storeys and columns that fit the wall: no window is cut by a corner
    float tall = style == 8. ? 2.7 : style == 3. ? 3.5 : style == 5. ? H : style == 4. ? max(4.2, H) : style == 1. ? 3.3 : 2.85, floors = max(1., floor(H / tall + .35)), storey = H / floors, f = floor(v / storey), y = v - f * storey;
    float wide = style == 8. ? 2.75 : style == 0. ? 2.9 : style == 1. ? 2.35 : style == 2. ? 3.3 : style == 3. ? 1.9 : style == 4. ? 5.5 : style == 5. ? 5. : 2.05, columns = floor((L - 1.) / wide); if (columns < 1. && L > 2.4) columns = 1.;
    float c = (u - .5 * (L - columns * wide)) / wide, i = floor(c), x = (c - i - .5) * wide, h = chance(vec2(i + floor(L * 7.), f + seed * 91.));
    vec2 half2 = style == 8. ? vec2(.46, .76) : style == 0. ? vec2(.56, .62) : style == 1. ? vec2(.52, .86) : style == 2. ? vec2(h < .45 ? 1.25 : .7, .74) : style == 3. ? vec2(.88, 1.05) : style == 4. ? vec2(2.2, .5) : style == 5. ? vec2(.62, H * .24) : vec2(.46, .74);
    float middle = style == 4. ? storey - 1.4 : style == 5. ? H * .55 : style == 2. && h < .45 ? 1.05 : storey * .53, blank = step(chance(vec2(seed * 37., floor(L * 3.))), (style == 1. || style == 6.) && L > 9. ? .0 : style == 0. ? .10 : .16);
    if (style == 2. && h < .45) half2.y = 1.02;                                     // (a door to the balcony)
    float shop = (style == 1. || style == 6. || style == 3.) && f < .5 && floors > 2. && seed < .78 ? 1. : 0.;
    if (shop > .5) { half2 = vec2(wide * .43, storey * .37); middle = storey * .42; }
    float in2 = step(0., c) * step(c, columns) * step(0., v) * step(v, H) * (1. - blank);
    if (gable > 1.6 && v > H) { float up = v - H; y = up; x = u - .5 * L; if (gable > 3.4 && L > 8.) { x = abs(x) - 1.15; } middle = min(1.35, gable * .42); half2 = vec2(.48, .55); in2 = step(up, gable) * step(abs(u - .5 * L) + .7, .5 * L * (1. - up / gable)); }
    vec2 at = vec2(x, y - middle); float glass = panel(at, half2, s) * in2, frame = panel(at, half2 + .11, s) * in2 - glass;
    // wood: the top storey and the gable of many an alpine house, in upright boards
    float wood = style == 0. && seed < .52 && H < 9.5 && L < 19. ? smoothstep(H - storey - .02, H - storey + .02, seed < .24 ? v : v - storey) : 0.;
    vec3 board = mix(vec3(.20, .115, .06), vec3(.34, .22, .13), fract(seed * 7.)) * (1. - .28 * fine * step(.86, fract(u / .24))) * (.86 + .26 * chance(vec2(floor(u / .24), seed)));
    if (wood > .5) board *= surfaceOf(${SURFACE.BOARDS}., vec2(u, v) / 2.4 + own, px / 2.4); wall = mix(wall, board, wood);
    // boards one over the other, or courses of brick
    if (style == 8.) wall *= 1. - fine * (wall.r > wall.b * 1.45 ? .22 * step(.84, fract(v / .075)) : .26 * smoothstep(.72, 1., fract(v / .19)));
    // the socle, a line under the first floor in town, the eaves' shadow, and the street's dimness at the foot
    wall *= mix(1., .70, smoothstep(.62, .56, v) * (1. - wood)); if (style == 1. || style == 6.) { wall = mix(wall, wall * 1.22, panel(vec2(0., v - storey), vec2(1., .13), s) * step(1.5, floors)); wall = mix(wall, wall * 1.18, smoothstep(H - .42, H - .36, v) * step(v, H)); }
    wall *= mix(.70, 1., smoothstep(-.5, 4.5, v)); if (gable < .01) wall *= mix(1., .62, smoothstep(H - .75, H - .1, v) * step(style, 2.5));
    // shutters
    float leaf = (style == 0. && fract(seed * 13.) < .5 || style == 6. && fract(seed * 13.) < .36 || style == 8. && fract(seed * 13.) < .42) && shop < .5 ? panel(vec2(abs(x) - half2.x * 1.62, at.y), vec2(half2.x * .5, half2.y), s) * in2 : 0.;
    vec3 paint = fract(seed * 29.) < .45 ? vec3(.055, .13, .075) : fract(seed * 29.) < .75 ? vec3(.17, .085, .045) : vec3(.20, .045, .04);
    // glass: dark, some of it with the sky in it, some with a curtain; a bar down the middle close to
    float sky = h * h; vec3 pane2 = mix(vec3(.030, .038, .046), vec3(.17, .23, .29), sky * .85); pane2 = mix(pane2, vec3(.42, .40, .36), step(.80, h) * .55 * (1. - shop)); pane2 = mix(pane2, vec3(.62), fine * (1. - shop) * step(abs(x), .035) * .9);
    float cover = columns * wide * 0. + 4. * half2.x * half2.y / (wide * storey) * step(.5, columns) * step(v, H) * step(0., v) * (1. - blank);
    vec3 close2 = mix(mix(mix(wall, vec3(.70, .69, .66), frame * .85 * (1. - shop)), paint, leaf), pane2, glass);
    diffuseColor.rgb = mix(mix(wall, vec3(.075, .09, .105), cover * .72), close2, seen); shine = glass * seen;
    float lit = step(.60, chance(vec2(i * 3.1 + seed * 17., f * 5.3 + L)));
    pane = vec3(1., .72, .40) * mix(cover * .5, glass, seen) * mix(.38, lit, seen) * (style == 4. ? .35 : style == 5. ? .5 : 1.);
  } else {
    // sheds and garages: boards or plaster, a door in the longer sides
    float door = panel(vec2(u - .5 * L, v - 1.05), vec2(min(1.25, L * .3), 1.05), s) * step(3., L) * step(chance(vec2(seed, L)), .55);
    if (seed < .6) wall *= surfaceOf(${SURFACE.BOARDS}., vec2(u, v) / 2.2 + own, px / 2.2); wall *= (1. - .2 * fine * step(.88, fract(u / .3))) * mix(.72, 1., smoothstep(-.3, 2.5, v)); diffuseColor.rgb = mix(wall, wall * .45, door * seen);
  }`;
const ROOF = `
  float px = max(fwidth(vFace.x), fwidth(vFace.y)), u = vFace.x, v = vFace.y - 4., L = steady(vFace.z, 10.), H = steady(vFace.w, 10.), seed = steady(vSeed, 255.), style = floor(vSort.y + .5), s = max(.012, px * .6); vec3 tile = diffuseColor.rgb;
  if (!gl_FrontFacing) diffuseColor.rgb = style == 0. ? vec3(.19, .115, .065) : vec3(.42, .40, .37);      // the boards under the eaves
  else {
  // the roof itself, from the photograph, where there is one that shows it
  vec3 up_ = normalize(cross(dFdx(vCity), dFdy(vCity))); up_ *= sign(up_.y); vec2 inner = length(up_.xz) > .05 && vSort.x < 1.5 ? -normalize(up_.xz) * .6 * (1. - clamp(v / max(H, .1), 0., 1.)) : vec2(0.); vec4 real = roofAt(vCity.xz + inner, dFdx(vCity.xz), dFdy(vCity.xz), up_, pow(vRoof, vec3(2.2))); float made = 1. - real.a;
  if (vSort.x < 1.5) {
    // the tiles themselves, fired or slate, and over them moss, soot and newer patches, washed down the slope
    float fired = step(1.22, tile.r / max(tile.b, .001)); vec2 own = vec2(seed * 5.7, seed * 9.1); vec3 laid = surfaceOf(mix(${SURFACE.SLATE}., ${SURFACE.CLAY}., fired), vec2(u, v) / 2.9 + own, px / 2.9);
    if (made > .01) { vec3 old = surfaceOf(${SURFACE.PLASTER}., vec2(u / 5.5, v / 17.) + own.yx, px / 5.5), wide = surfaceOf(${SURFACE.PLASTER}., vec2(u, v) / 31. + own, px / 31.); tile *= mix(1., mix(1., old.g * old.g * old.g, .85) * mix(1., wide.g * wide.g, .8), made); }
    tile *= mix(vec3(1.), real.rgb, real.a) * mix(vec3(1.), laid, .9);
    float rows = 1. - smoothstep(.07, .22, px), patchy = chance(floor(vec2(u / 1.3 + seed * 9., v / .72)));
    tile *= .955 + .09 * patchy * (1. - smoothstep(.3, .9, px)); tile *= 1. + rows * (.20 * fract(v / .36) - .14 + .13 * (chance(floor(vec2(u / .3, v / .36)) + seed) - .5));
    tile = mix(tile, tile * 1.32, smoothstep(H - .30, H - .22, v) * .7); tile = mix(tile, vec3(.10, .10, .10), smoothstep(.22 + s, .14, v) * .75);          // the ridge's cap; the gutter
    // roof windows, and on some the sun's own panels
    float n = floor(L / 3.4), c = u / L * n, i = floor(c), h = chance(vec2(i + seed * 53., H)); float hatch = panel(vec2((c - i - .5) * L / max(1., n), v - H * .48), vec2(.42, .62), s) * step(h, .22) * step(3.4, H) * step(vSort.z, .05) * step(style, 6.5) * step(style * step(style, 5.5), 4.5) * step(.5, made);
    float power = step(style == 8. ? .985 : .93, fract(seed * 17.)) * step(4., H) * step(vSort.z, .05) * panel(vec2(u - .5 * L, v - H * .55), vec2(L * .36, H * .30), s) * step(.5, made), wire = 1. - .5 * rows * max(step(.94, fract(u / 1.)), step(.96, fract(v / 1.65)));
    float seen = 1. - smoothstep(.5, 1.4, px); shine = max(hatch * seen, power);
    diffuseColor.rgb = mix(mix(tile, vec3(.05, .065, .08), hatch * seen), vec3(.022, .032, .060) * wire, power);
  } else {
    float coarse = chance(floor(vec2(u, v) / 2.1 + seed * 40.)), grain = 1. - smoothstep(.15, .5, px); vec2 seam = abs(fract(vec2(u, v) / vec2(6.2, 11.)) - .5);
    if (made < .5) tile *= real.rgb; else { vec2 own = vec2(seed * 3.7, seed * 8.3); float pools = surfaceOf(${SURFACE.PLASTER}., vec2(u, v) / 26. + own, px / 26.).g; tile *= mix(vec3(1.), surfaceOf(${SURFACE.BITUMEN}., vec2(v, u) / 33. + own, px / 33.), .22) * mix(vec3(1.), surfaceOf(${SURFACE.ASPHALT}., vec2(u, v) / 21. + own.yx, px / 21.), .8) * pools * pools; } tile *= .94 + .07 * coarse + grain * .16 * (chance(floor(vec2(u, v) * 3.)) - .5); tile *= 1. - .16 * (1. - smoothstep(.12, .3, px)) * step(.488, max(seam.x, seam.y)); diffuseColor.rgb = tile;
  }
  }`;

/** The material of all houses. `night`: a uniform, how brightly the windows are lit. */
export function houseMaterial(night, city) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, envMapIntensity: 0.55, side: THREE.FrontSide });
  material.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer);     // (the haze: js/world/sky.js)
    sh.uniforms.uNightWindows = night; Object.assign(sh.uniforms, surface); sh.uniforms.uClose = city.uClose; sh.uniforms.uCloseOn = city.uCloseOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 face, roof; attribute vec3 sort; varying vec3 vRoof; varying vec4 vFace; varying vec3 vSort; varying float vSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vFace = face * .02; vSort = vec3(sort.xy, sort.z * .1); vSeed = color.a; vRoof = roof.rgb;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${COMMON}`)
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));       // (the colours are the photograph's, as light)
        if (vSort.x < .5) {${WALL}
        } else {${ROOF}
        }
        // far off a house is a few pixels, white wall beside dark roof: their light, not their colour, draws together, as it does in the eye
        { float l = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)); diffuseColor.rgb *= mix(1., clamp(.19 / max(l, .01), .45, 2.2), .55 * smoothstep(800., 3000., length(vViewPosition))); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .22, shine);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += pane * uNightWindows;')
      // (what the sun does not reach has the sky's blue alone, and other houses' warm light with it in a town)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n { float l = dot(reflectedLight.indirectDiffuse, vec3(.2126, .7152, .0722)), a = max(.001, dot(diffuseColor.rgb, vec3(.2126, .7152, .0722))); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, diffuseColor.rgb / a * l, vSort.y > 7.5 ? .85 : .6) * (vSort.y > 7.5 && vSort.x > .5 ? 1.9 : 1.); }');       // (dull shingles take the light of the sky, not its blue)
    lieSnow(sh, 0.45, 0.66); lightCity(sh, city, 0.5, city.area);
  };
  material.customProgramCacheKey = () => `alps-houses-${city.area ? city.area.x : ''}`; return material;          // (the shade's area is written into it)
}
