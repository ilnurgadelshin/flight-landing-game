// The paved ground close up: asphalt with stones, paving joints, sealed cracks and repairs, worn paint, and the
// aprons' concrete slabs. The scans give only the grain: their own colours (the asphalt's is purple) are taken
// out, and the surfaces get those of real, weathered pavement.
import * as THREE from 'three';
import { makeRng } from '../physics/atmosphere.js';
import { HANGAR_APRON_GLSL } from './airport-ground.js';
import { calmShade } from './airport-surfaces.js';

/** Side of the wear map (m): six paving lanes of 7.5 m. */
export const WEAR_SIDE = 45;

/**
 * One seamless square of wear. Red: the surface's tone (128: as it is), green: how much paint is left,
 * blue: oil and drips. @returns {Uint8ClampedArray} RGBA, size × size
 */
export function wearPixels(size, makeCanvas) {
  const rng = makeRng(2207), layer = (base) => { const c = makeCanvas(size), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = base; g.fillRect(0, 0, size, size); return g; };
  const m = size / WEAR_SIDE, tone = layer('#808080'), paint = layer('#ffffff'), oil = layer('#000000');
  // everything is drawn at its place and at the neighbours', so that the square has no edge
  const around = (g, x, y, reach, draw) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) if (x + ox > -reach && x + ox < size + reach && y + oy > -reach && y + oy < size + reach) { g.save(); g.translate(x + ox, y + oy); draw(g); g.restore(); } };
  const blot = (g, x, y, r, colour, strength) => around(g, x, y, r, (g) => { const f = g.createRadialGradient(0, 0, 0, 0, 0, r); f.addColorStop(0, `rgba(${colour},${strength})`); f.addColorStop(0.6, `rgba(${colour},${strength * 0.55})`); f.addColorStop(1, `rgba(${colour},0)`); g.fillStyle = f; g.fillRect(-r, -r, 2 * r, 2 * r); });
  // sun-bleached and darker areas
  for (let i = 0; i < 70; i++) blot(tone, rng() * size, rng() * size, (2 + rng() * 7) * m, rng() < 0.55 ? '255,255,255' : '0,0,0', 0.05 + rng() * 0.08);
  // each paving lane was laid by itself: a slightly different mix, and a joint
  for (let lane = 0; lane < 6; lane++) { tone.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${rng() * 0.06})` : `rgba(0,0,0,${rng() * 0.07})`; tone.fillRect(0, lane * 7.5 * m, size, 7.5 * m); }
  const joint = (y, dark, w) => { for (let x = 0; x < size; x += 3) { tone.fillStyle = `rgba(12,12,12,${dark * (0.55 + 0.45 * Math.sin(x * 0.021 + y) ** 2) * (0.7 + rng() * 0.3)})`; for (const oy of [0, size]) tone.fillRect(x, y + oy - w / 2, 3, w); } };
  for (let lane = 0; lane < 6; lane++) joint(lane * 7.5 * m, 0.5, 0.09 * m);
  // repairs: a cut rectangle of newer, darker asphalt with a sealed edge
  for (let i = 0; i < 5; i++) {
    const w = (1.5 + rng() * 5) * m, h = (1 + rng() * 2.6) * m, dark = 0.1 + rng() * 0.18;
    around(tone, rng() * size, rng() * size, 8 * m, (g) => { g.fillStyle = `rgba(8,9,10,${dark})`; g.fillRect(-w / 2, -h / 2, w, h); g.strokeStyle = `rgba(4,4,5,${dark + 0.25})`; g.lineWidth = 0.09 * m; g.strokeRect(-w / 2, -h / 2, w, h); });
  }
  // cracks: thin ones, and wider ones filled with tar
  for (let i = 0; i < 26; i++) {
    const sealed = i < 9, steps = 14 + Math.floor(rng() * 26), path = [[0, 0]]; let a = rng() < 0.6 ? (rng() - 0.5) * 0.7 : Math.PI / 2 + (rng() - 0.5) * 0.6, x = 0, y = 0;
    for (let k = 0; k < steps; k++) { a += (rng() - 0.5) * 0.75; const step = (0.25 + rng() * 0.5) * m; x += Math.cos(a) * step; y += Math.sin(a) * step; path.push([x, y]); }
    around(tone, rng() * size, rng() * size, size * 0.6, (g) => { g.beginPath(); path.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = sealed ? 'rgba(6,6,7,.62)' : 'rgba(10,10,10,.42)'; g.lineWidth = (sealed ? 0.12 : 0.05) * m; g.stroke(); });
  }
  // paint: rubbed off in spots and along the way the wheels go
  for (let i = 0; i < 900; i++) { const r = (0.03 + rng() ** 3 * 0.5) * m; blot(paint, rng() * size, rng() * size, r, '0,0,0', 0.25 + rng() * 0.5); }
  for (let i = 0; i < 160; i++) { const w = (0.5 + rng() * 4) * m; around(paint, rng() * size, rng() * size, w, (g) => { g.fillStyle = `rgba(0,0,0,${0.08 + rng() * 0.2})`; g.fillRect(-w / 2, 0, w, 0.04 * m + rng() * 0.05 * m); }); }
  // oil: small drops, a few old puddles
  for (let i = 0; i < 90; i++) blot(oil, rng() * size, rng() * size, (0.06 + rng() ** 4 * 1.6) * m, '255,255,255', 0.25 + rng() * 0.45);
  const [t, p, o] = [tone, paint, oil].map((g) => g.getImageData(0, 0, size, size).data), out = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < out.length; i += 4) { out[i] = t[i] + (rng() - 0.5) * 9; out[i + 1] = p[i] - rng() * 26; out[i + 2] = o[i]; out[i + 3] = 255; }
  return out;
}

export function wearTexture(anisotropy, size = 1024) {
  const pixels = wearPixels(size, (s) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; });
  const t = new THREE.DataTexture(pixels, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropy; t.name = 'Pavement wear'; t.needsUpdate = true; return t;
}

/**
 * Give a paved surface its close-up detail. World-space mapping: grain, joints and slabs keep their size on a
 * runway, a connector and the apron. @param painted its map holds paint as well as asphalt
 */
export function detailPavement(mat, { color, normal, rough, wear }, { painted = false, wet } = {}) {
  mat.normalMap = normal; mat.normalScale.set(0.35, 0.35);
  const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    previous.call(mat, sh, r); calmShade(sh);
    Object.assign(sh.uniforms, { uAsphalt: { value: color }, uAsphaltRough: { value: rough }, uWear: { value: wear }, uPavementWet: wet || { value: 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPavement;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPavement=(modelMatrix*vec4(position,1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPavement; uniform sampler2D uAsphalt, uAsphaltRough, uWear; uniform float uPavementWet;\n' + HANGAR_APRON_GLSL)
      // Runway filtering owns its map lookup; grain still follows its base colour.
      .replace('#include <color_fragment>', `#include <color_fragment>
        // the scan's grain without its colour: 1 on average
        float stone=clamp(dot(texture2D(uAsphalt,vPavement/4.3).rgb,vec3(.3333))*7.4,.35,1.9);
        vec3 wear=texture2D(uWear,vPavement/${WEAR_SIDE.toFixed(1)}).rgb;
        // a second, blurred look at another scale: the square does not show when it repeats
        float broad=texture2D(uWear,vec2(.8,.6)*vPavement.x/163.+vec2(-.6,.8)*vPavement.y/163.,4.6).r*2.;
        float tone=wear.r*2.*mix(1.,broad,.9);
        float apron=step(abs(vPavement.x),699.0)*step(151.0,vPavement.y)*step(vPavement.y,433.0);
        apron=max(apron,hangarApronMask(vPavement));
        ${painted ? `vec3 laid=diffuseColor.rgb/max(diffuse,vec3(.001));
        float paint=smoothstep(.17,.40,max(laid.r,laid.g));
        // stones stand through old paint
        paint*=1.-.72*(1.-smoothstep(.30,.78,wear.g+.16*(1.-stone)));
        vec3 asphalt=vec3(1.30,1.39,1.47)*dot(laid,vec3(.2126,.7152,.0722))*mix(1.,stone,.62)*tone;
        diffuseColor.rgb=diffuse*mix(asphalt,laid*(.84+.16*stone),paint);`
      : 'diffuseColor.rgb*=mix(1.,stone,.62)*tone;'}
        if(apron>.5){
          vec2 slabs=vPavement/7.5,slab=floor(slabs);
          // (poured in long lanes: a slab is much like its neighbours, a lane a little lighter or darker than the next)
          float own=.35*fract(sin(dot(slab,vec2(12.9898,78.233)))*43758.5453)+.65*fract(sin(slab.y*41.7+floor(slab.x/9.)*17.3)*4375.85);
          vec2 seam=.5-abs(fract(slabs)-.5),pixel=max(fwidth(slabs),vec2(.0001));
          float reach=max(max(pixel.x,pixel.y),.0025),joint=1.-smoothstep(.0026,.0026+reach,min(seam.x,seam.y));
          joint*=clamp(.008/reach,.14,1.);              // (thinner than a pixel: fainter instead)
          vec3 concrete=vec3(.232,.243,.244)*(.93+.12*own)*mix(1.,stone,.30)*mix(1.,tone,.34);
          concrete*=(1.-.62*joint)*(1.-.60*wear.b);
          diffuseColor.rgb=concrete;
        }
        diffuseColor.rgb*=mix(1.,.62,uPavementWet);`)
      .replace('#include <normal_fragment_begin>', '#define vNormalMapUv (vPavement/4.3)\n#include <normal_fragment_begin>')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#undef vNormalMapUv')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor*=0.78+0.22*texture2D(uAsphaltRough,vPavement/4.3).g;`);
  };
  mat.customProgramCacheKey = () => `${key}|pavement-v3|${painted}`;
  mat.needsUpdate = true;
}
