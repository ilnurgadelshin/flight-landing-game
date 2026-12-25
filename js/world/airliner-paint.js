// The paint of the other airliners: parked at the gates, in the hangar, on the move. The models (amvlab's, assets/README.md) have
// good shapes and a small picture of plain colours. Here every surface knows what it is a part of and where on the airframe it
// lies, in metres, and is painted from that for each pixel, sharp at any distance: cabin windows, doors with their outlines,
// flight deck windows with posts, slats, flaps and spoilers, bright leading edges, engine lips, fans and exhausts, and the
// colours of the airlines heard on the radio (js/traffic.js), which exist in this game only.
import * as THREE from 'three';
import { floodlit } from './floodlight.js';

export const PART = { BODY: 0, WING: 1, TAIL: 2, FIN: 3, ENGINE: 4, TIP: 5 };
/** How much light there is in the cabins: 0 by day (World.applyScenario). */
export const cabin = { value: 0 };

/** Where things are on an airframe, in metres: its nose along -z, x to the right, y from the ground. (EX: the engines, left and right; the A320's are not alike in the model.) */
export const FRAME = {
  B737: { YC: 4.2, R: 2.07, V0: 0.78, W0: -13.35, W1: 10.55, PITCH: 0.508, DOORS: [-14.75, 11.75], EXITS: [-1.75, -0.8], HOLDS: [-9.6, 6.4], EX: [5.25, 5.25], EY: 2.45, ER: 1.17, EF: -6.0, EB: -2.05, TITLE: -11.6,
    LE: 'ax < 5.2 ? mix(-5.0, -2.6, (ax - 2.) / 3.2) : mix(-2.6, 4.75, (ax - 5.2) / 12.3)', TE: 'ax < 5.2 ? 1.5 : mix(1.5, 6.2, (ax - 5.2) / 12.3)', FLAP: 11.8, TIP: 16.6, KINK: 5.6,
    FIN: [12.7, 7.4, 17.8, 13.7, 18.2, 6.5, 19.7, 13.7], TAIL: [1.0, 14.3, 7.4, 18.7, 17.9, 19.6],
    GLASS: { back: -16.42, front: [4.64, 5.02], low: 'z < -17.15 ? mix(4.64, 4.53, clamp((z + 17.75) / .6, 0., 1.)) : mix(4.53, 4.69, (z + 17.15) / .75)', posts: [-17.02], corner: 0.85 } },
  A320: { YC: 4.78, R: 1.99, V0: 0.42, W0: -12.75, W1: 9.7, PITCH: 0.533, DOORS: [-13.95, 10.85], EXITS: [-2.6, -1.75], HOLDS: [-9.4, 5.6], EX: [5.42, 4.91], EY: 2.62, ER: 1.24, EF: -7.32, EB: -4.12, TITLE: -11.2,
    LE: 'mix(-6.3, 1.2, (ax - 1.93) / 14.27)', TE: 'ax < 6.6 ? -.15 : mix(-.15, 2.7, (ax - 6.6) / 9.6)', FLAP: 12.0, TIP: 15.6, KINK: 6.6,
    FIN: [11.3, 7.0, 16.2, 12.6, 16.7, 6.3, 18.0, 12.5], TAIL: [1.2, 12.9, 5.8, 15.6, 15.9, 17.0],
    GLASS: { back: -15.72, front: [5.23, 5.68], low: 'z < -16.6 ? 5.23 : mix(5.23, 5.12, (z + 16.6) / .7)', posts: [-16.78, -16.24], corner: 0.86 } },
};

/** The airlines: colours (sRGB), and how they are laid: 0 a sweep up to the tail with bands on the fin, 1 a straight line with chevrons, 2 the tail alone with a disc. */
export const AIRLINES = {
  osprey: { name: 'OSPREY', base: 0xf3f4f2, second: 0x14305e, accent: 0xf08a24, style: 0, engine: 1 },
  merlin: { name: 'MERLIN', base: 0xf4f2ea, second: 0x0f5a48, accent: 0xd8a93a, style: 1, engine: 0 },
  westhaven: { name: 'WESTHAVEN AIR', base: 0xf5f6f6, second: 0xb3202c, accent: 0xf2f2f0, style: 2, engine: 1 },
  falcon: { name: 'FALCON', base: 0xeef3f6, second: 0x1779b8, accent: 0x9fd4ea, style: 0, engine: 0 },
  heron: { name: 'HERON', base: 0xf1ede4, second: 0x4b4a63, accent: 0xe0674f, style: 1, engine: 1 },
};

/** The names, one under the other, white on black. */
let titles = null;
function titleSheet() {
  if (titles) return titles; const c = document.createElement('canvas'), names = Object.values(AIRLINES); c.width = 1024; c.height = 128 * names.length; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textBaseline = 'middle';
  names.forEach(({ name }, i) => { g.font = `italic 700 ${name.length > 8 ? 92 : 112}px "Helvetica Neue", Arial, sans-serif`; try { g.letterSpacing = name.length > 8 ? '4px' : '12px'; } catch { /* (older browsers: as it comes) */ } g.fillText(name, 14, 128 * i + 66, 990); });
  titles = new THREE.CanvasTexture(c); titles.anisotropy = 8; titles.generateMipmaps = true; titles.minFilter = THREE.LinearMipmapLinearFilter; titles.name = 'Airline names'; return titles;
}

/** What each triangle is a part of, from where its middle lies and how much it faces up or down. */
export function partOf(type, x, y, z, up = 1) {
  const f = FRAME[type], ax = Math.abs(x);
  if (Math.hypot(ax - f.EX[x < 0 ? 0 : 1], y - f.EY) < f.ER * 1.2 && z < f.EB + 1.6 && z > f.EF - 0.2 && y < f.EY + f.ER * 1.02) return PART.ENGINE;
  if (ax < 0.75 && z > 8 && y > f.YC + f.R - 0.12 && (up < 0.6 || y > f.YC + f.R + 0.5)) return PART.FIN;
  const half = Math.min(2, 2 - (z - f.FIN[6] + 9.7) * 0.19);         // (how wide the body still is back there)
  if (z > f.TAIL[1] - 0.9 && y > f.YC + 0.6 && ax > half - 0.05 && (up > 0.8 || ax > half + 0.35)) return PART.TAIL;
  if (ax > f.TIP) return PART.TIP;
  return Math.hypot(ax, y - f.YC) < f.R * 1.13 && ax < 2.12 ? PART.BODY : PART.WING;
}

/** A model as one mesh in metres, each corner with its part. */
export function airframe(type, mesh) {
  const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, part = new Float32Array(p.count), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), mid = (i, get) => (p[get](i) + p[get](i + 1) + p[get](i + 2)) / 3;
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize(); part.fill(partOf(type, mid(i, 'getX'), mid(i, 'getY'), mid(i, 'getZ'), Math.abs(b.y)), i, i + 3); }
  g.setAttribute('part', new THREE.BufferAttribute(part, 1)); g.computeBoundingSphere(); return g;
}

const n = (v) => (Number.isInteger(v) ? `${v}.` : String(v));
const glsl = (f) => `
  varying vec3 vP; varying float vPart; varying vec3 vOut; uniform vec3 uBase, uSecond, uAccent; uniform vec4 uWear; uniform float uCabin; uniform sampler2D uTitles;
  float cov(float d, float w) { return clamp(.5 - d / w, 0., 1.); }                                             // (d metres outside an edge, w metres a pixel)
  float box(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
  float seam(float d, float wide, float w) { return cov(abs(d) - .5 * max(wide, w), w) * min(1., wide / w); }    // (a line, thinner than a pixel too)
  float some(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float slope(float at, float x0, float y0, float x1, float y1) { return mix(y0, y1, (at - x0) / (x1 - x0)); }
  vec3 paint; float gloss = .40, metal = 0., lamps = 0.;
  void body(float w) {
    float z = vP.z, ax = abs(vP.x), side = vP.x < 0. ? -1. : 1., v = atan(vP.y - ${n(f.YC)}, ax) * ${n(f.R)}, style = uWear.x;
    paint = uBase;
    if (style < .5) { float lift = smoothstep(1., 16.5, z), edge = mix(-1.75, 3.6, lift * lift * (1.6 - .6 * lift)); paint = mix(paint, uSecond, cov(v - edge, w)); paint = mix(paint, uAccent, cov(abs(v - edge - .20) - .10, w)); }
    else if (style < 1.5) { float edge = ${n(f.V0)} - .62 - 1.0 * smoothstep(-13., -19., z); paint = mix(paint, uSecond, cov(v - edge, w)); paint = mix(paint, uAccent, cov(abs(v - edge - .16) - .06, w)); }
    else { float edge = z - 11.2 - v * .85; paint = mix(paint, uSecond, cov(-edge, w)); paint = mix(paint, mix(uSecond, uBase, .45), cov(abs(edge + .55) - .22, w)); }
    // the name, above the windows, to be read from either side
    float tall = 1.0, across = 8. * tall, along = side < 0. ? z - ${n(f.TITLE)} : ${n(f.TITLE)} + across - z, up = v - ${n(f.V0)} - .42;
    if (along > 0. && along < across && up > 0. && up < tall) { float ink = texture2D(uTitles, vec2(along / across, 1. - (uWear.z + 1. - up / tall) / ${n(Object.keys(AIRLINES).length)})).r; paint = mix(paint, uSecond, ink); }
    // seams of the skin, dirt under it
    float fine = 1. - smoothstep(.03, .16, w);
    if (fine > 0.) { float rib = (fract(z / 1.52) - .5) * 1.52, long_ = min(min(abs(v - 1.95), abs(v + 1.55)), abs(v + .72)); paint *= 1. - .30 * fine * max(seam(rib, .012, w), seam(long_, .012, w)); }
    paint *= 1. - .16 * smoothstep(-1.2, -2.6, v);
    // doors
    float holes = 0.;
    if (w < .5) {
      float near_ = 1e3; vec2 at; 
      ${f.DOORS.map((d) => `at = vec2(z - ${n(d)}, v - ${n(f.V0 - 0.17)}); near_ = min(near_, box(at, vec2(.43, .915), .16)); holes = max(holes, cov(box(at, vec2(.62, 1.), .1), .05));`).join('\n      ')}
      ${f.EXITS.map((d) => `near_ = min(near_, box(vec2(z - ${n(d)}, v - ${n(f.V0 - 0.06)}), vec2(.27, .47), .1));`).join('\n      ')}
      if (side > 0.) { ${f.HOLDS.map((d) => `near_ = min(near_, box(vec2(z - ${n(d)}, v + 1.72), vec2(.62, .5), .08));`).join(' ')} }
      paint = mix(paint, vec3(.12, .13, .14), seam(near_, .035, w) * .8); paint = mix(paint, mix(paint, vec3(.8), .35), cov(near_ + .06, w) * .35);
      ${f.DOORS.map((d) => `{ float pane = box(vec2(z - ${n(d)}, v - ${n(f.V0 + 0.12)}), vec2(.09, .13), .07); paint = mix(paint, vec3(.02, .025, .03), cov(pane, w)); gloss = mix(gloss, .08, cov(pane, w)); }`).join(' ')}
    }
    // the cabin's windows, and as a band where they are finer than a pixel
    float row = step(${n(f.W0)}, z) * step(z, ${n(f.W1)}) * (1. - holes); 
    if (row > 0.) {
      float seat = (z - ${n(f.W0)}) / ${n(f.PITCH)}, u = (fract(seat) - .5) * ${n(f.PITCH)}, d = box(vec2(u, v - ${n(f.V0)}), vec2(.125, .18), .10), blur = smoothstep(.16, .42, w);
      float pane = mix(cov(d, w), .46 * cov(abs(v - ${n(f.V0)}) - .17, w), blur), rim = (cov(d - .035, w) - cov(d, w)) * (1. - blur), shade = step(.80, some(vec2(floor(seat), side)));
      paint = mix(paint, vec3(.58, .60, .61), rim * .8); paint = mix(paint, mix(vec3(.022, .028, .036), vec3(.50, .50, .47), shade * .8 * (1. - blur)), pane); gloss = mix(gloss, .07 + .4 * shade, pane);
      lamps = pane * (1. - .85 * shade) * (.75 + .5 * some(vec2(floor(seat * .25), side + 3.)));
    }
    // the flight deck's
    if (z < ${n(f.GLASS.back + 0.1)}) {
      float front = cov(ax - ${n(f.GLASS.corner)}, w), low = mix(${f.GLASS.low}, ${n(f.GLASS.front[0])}, front), top = ${n(f.GLASS.front[1])} - .10 * smoothstep(${n(f.GLASS.back - 0.55)}, ${n(f.GLASS.back)}, z);
      float pane = cov(low - vP.y, w) * cov(vP.y - top, w) * cov(z - ${n(f.GLASS.back)}, w) * step(${n(f.YC)}, vP.y), post = max(seam(ax, .07, w), seam(ax - ${n(f.GLASS.corner)}, .10, w)); 
      ${f.GLASS.posts.map((p) => `post = max(post, seam(z - ${n(p)} - (vP.y - ${n(f.GLASS.front[0])}) * .35, .08, w) * (1. - front));`).join(' ')}
      float frame_ = cov(low - .07 - vP.y, w) * cov(vP.y - top - .07, w) * cov(z - ${n(f.GLASS.back + 0.08)}, w); paint = mix(paint, vec3(.055, .058, .062), frame_ * step(${n(f.YC)}, vP.y));
      paint = mix(paint, vec3(.016, .022, .030), pane * (1. - post)); gloss = mix(gloss, .05, pane * (1. - post)); lamps = max(lamps, pane * (1. - post) * .10);
    }
    // the tail's end: the auxiliary engine's exhaust
    paint = mix(paint, vec3(.10, .10, .11), cov(${n(f.FIN[6] - 0.75)} - z, w) * step(ax, .6));
  }
  void wing(float w) {
    float ax = abs(vP.x), z = vP.z, le = ${f.LE}, te = ${f.TE}, chord = max(te - le, .5), f_ = (z - le) / chord;
    paint = vec3(.42, .435, .45); gloss = .42;
    float nose = cov((f_ - .075) * chord, w); paint = mix(paint, vec3(.72, .73, .74), nose); metal = nose * .85; gloss = mix(gloss, .34, nose);
    float inner_ = step(2.2, ax) * cov(ax - ${n(f.FLAP)}, w); paint *= 1. - .10 * cov((.70 - f_) * chord, w) * inner_;
    if (w < .4) {
      float cut = seam((f_ - .14) * chord, .03, w);
      cut = max(cut, seam((f_ - .70) * chord, .04, w) * inner_);
      cut = max(cut, step(.70, f_) * max(seam(ax - ${n(f.KINK)}, .04, w), seam(ax - ${n(f.FLAP)}, .04, w)));
      cut = max(cut, step(.74, f_) * step(${n(f.FLAP + 0.4)}, ax) * max(seam((f_ - .74) * chord, .03, w), max(seam(ax - ${n(f.FLAP + 0.5)}, .03, w), seam(ax - ${n(f.TIP - 0.6)}, .03, w))));
      if (f_ > .56 && f_ < .70 && ax > 3.2 && ax < ${n(f.FLAP - 0.6)} && vOut.y > 0.) cut = max(cut, .8 * max(seam((f_ - .565) * chord, .02, w), seam((fract(ax / 1.45) - .5) * 1.45, .02, w)));
      if (f_ > .14 && f_ < .56) cut = max(cut, .35 * seam((fract(ax / 2.1) - .5) * 2.1, .015, w));
      paint *= 1. - .62 * cut;
    }
    paint *= 1. - .10 * smoothstep(.45, 1., f_) * some(floor(vec2(ax * 1.2, 1.)));
  }
  void flying(float w) {                                   // the tailplane
    float ax = abs(vP.x), le = slope(ax, ${f.TAIL.slice(0, 4).map(n).join(', ')}), te = slope(ax, ${n(f.TAIL[0])}, ${n(f.TAIL[4])}, ${n(f.TAIL[2])}, ${n(f.TAIL[5])}), chord = max(te - le, .4), f_ = (vP.z - le) / chord, nose = cov((f_ - .07) * chord, w);
    paint = mix(uBase * .93, vec3(.72, .73, .74), nose); metal = nose * .85; gloss = mix(.42, .34, nose); paint *= 1. - .55 * seam((f_ - .68) * chord, .035, w);
  }
  void fin(float w) {
    float y = vP.y, z = vP.z, le = slope(y, ${n(f.FIN[1])}, ${n(f.FIN[0])}, ${n(f.FIN[3])}, ${n(f.FIN[2])}), te = slope(y, ${n(f.FIN[5])}, ${n(f.FIN[4])}, ${n(f.FIN[7])}, ${n(f.FIN[6])}), chord = max(te - le, .5), f_ = (z - le) / chord, style = uWear.x;
    paint = uSecond; gloss = .38;
    if (style < .5) { float t = (y - ${n(f.FIN[1])}) * .62 - (z - ${n(f.FIN[0])}) * .78; paint = mix(paint, uAccent, cov(abs(t + 1.35) - .42, w)); paint = mix(paint, uBase, cov(abs(t + 2.35) - .24, w)); paint = mix(paint, uBase, cov(abs(t + 3.0) - .11, w)); }
    else if (style < 1.5) { float t = y - ${n(f.FIN[1])} - abs(z - mix(le, te, .52)) * .75; paint = mix(paint, uAccent, cov(abs(t - 1.5) - .30, w)); paint = mix(paint, uBase, cov(abs(t - 2.5) - .20, w)); paint = mix(paint, uBase, cov(abs(t - 3.3) - .12, w)); }
    else { vec2 at = vec2(z - mix(${n(f.FIN[0])}, ${n(f.FIN[6])}, .56), y - ${n(f.FIN[1] + 2.9)}); float r = length(at); paint = mix(paint, uAccent, cov(r - 1.22, w)); paint = mix(paint, uSecond, cov(abs(at.y + .22 * sin(at.x * 3.2)) - .10, w) * cov(r - 1.22, w)); paint = mix(paint, uSecond, cov(abs(at.y + .55 + .22 * sin(at.x * 3.2)) - .10, w) * cov(r - 1.22, w)); }
    float nose = cov((f_ - .035) * chord, w) * step(${n(f.FIN[1] + 0.3)}, y); paint = mix(paint, vec3(.72, .73, .74), nose); metal = nose * .85; paint *= 1. - .5 * seam((f_ - .70) * chord, .04, w) * step(${n(f.FIN[5] + 0.6)}, y);
  }
  void engine(float w) {
    vec2 at = vec2(vP.x < 0. ? -vP.x - ${n(f.EX[0])} : vP.x - ${n(f.EX[1])}, vP.y - ${n(f.EY)}); float r = length(at), z = vP.z, outward = dot(normalize(vOut.xy * vec2(vP.x < 0. ? -1. : 1., 1.) + 1e-4), at / max(r, .01));
    vec3 cowl = uWear.y > .5 ? uSecond : uBase; paint = cowl; gloss = .38;
    paint *= 1. - .4 * max(seam(z - ${n(f.EF + 1.35)}, .02, w), seam(z - ${n(f.EF + 2.35)}, .03, w)); paint = mix(paint, uAccent, cov(abs(z - ${n(f.EF + 1.0)}) - .09, w) * uWear.y);
    float lip = cov(z - ${n(f.EF + 0.26)}, w); paint = mix(paint, vec3(.78, .79, .80), lip); metal = lip * .9; gloss = mix(gloss, .28, lip);
    if (z < ${n(f.EF + 1.7)} && (vOut.z < -.72 && r < ${n(f.ER * 0.9)} || outward < -.2)) {       // looking into it: the duct, the fan, the spinner with its spiral
      float a = atan(at.y, at.x), blade = .5 + .5 * sin(a * 24. + r * 5.), seen = 1. - smoothstep(.05, .2, w); paint = vOut.z < -.72 ? mix(vec3(.045), vec3(.02) + vec3(.10, .105, .115) * blade * blade, seen) * (.55 + .45 * smoothstep(${n(f.ER * 0.9)}, ${n(f.ER * 0.5)}, r)) : vec3(.10, .105, .11); metal = .4; gloss = .4;
      if (vOut.z < -.72) { paint = mix(paint, vec3(.11, .115, .12), cov(r - .30, w)); paint = mix(paint, vec3(.75), cov(abs(r - .16 - .018 * a) - .028, w) * step(-2.2, a)); }
    }
    float hot = cov(${n(f.EB)} - z, w); paint = mix(paint, vec3(.17, .155, .145), hot); metal = mix(metal, .8, hot); gloss = mix(gloss, .38, hot);
    if (z > ${n(f.EB - 0.3)} && vOut.z > .6) { paint = vec3(.03); metal = 0.; gloss = .8; }
  }`;

/** One airline's paint on one kind of airliner. */
export function airlinerPaint(type, airline) {
  const a = AIRLINES[airline], row = Object.keys(AIRLINES).indexOf(airline), f = FRAME[type], linear = (c) => new THREE.Color(c), material = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0 }), base = THREE.Material.prototype.onBeforeCompile;
  material.name = `Airliner ${airline}`;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uBase: { value: linear(a.base) }, uSecond: { value: linear(a.second) }, uAccent: { value: linear(a.accent) }, uWear: { value: new THREE.Vector4(a.style, a.engine, row, 0) }, uTitles: { value: titleSheet() }, uCabin: cabin });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; varying vec3 vP; varying float vPart; varying vec3 vOut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vPart = part; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + glsl(f)).replace('#include <map_fragment>', `
      float w = max(.5 * (length(dFdx(vP)) + length(dFdy(vP))), 1e-4);
      if (vPart < .5) body(w); else if (vPart < 1.5) wing(w); else if (vPart < 2.5) flying(w); else if (vPart < 3.5) fin(w); else if (vPart < 4.5) engine(w); else { paint = mix(uSecond, uAccent, cov(${n(f.YC + 1.75)} - vP.y, w) * step(uWear.x, 1.5)); gloss = .38; }
      diffuseColor.rgb *= paint;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gloss;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1., .80, .52) * lamps * uCabin;');
  };
  material.customProgramCacheKey = () => `airliner|${type}`;
  return floodlit(material);
}
