// The small parts of the houses beside the approach: chimneys, dormers, balconies, bay windows, the rims and machine
// rooms of flat roofs. All of one shape, a box that may have a little gable on top, placed by the thousand; each square
// of 400 m is drawn only while the eye is near it, its largest parts from farthest.
import * as THREE from 'three';
import { lieSnow } from './season.js';
import { lightCity } from './shade.js';
import { surface, SURFACE, SURFACE_GLSL } from './surfaces.js';

export const TRIM = { PLAIN: 0, BALCONY: 1, WINDOW: 2, CHIMNEY: 3 };
const CELL = 400;

/** One metre each way, the foot at 0: four sides, and a top of two slopes whose ridge (`lift`) runs along z. No underside. */
function shape() {
  const at = [], lift = [], index = [], quad = (a, b, c, d) => { const i = at.length / 3; for (const [x, y, z, up = 0] of [a, b, c, d]) { at.push(x, y, z); lift.push(up); } index.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const h = 0.5; quad([-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]); quad([h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]); quad([h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]); quad([-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]);
  quad([-h, 1, h], [0, 1, h, 1], [0, 1, -h, 1], [-h, 1, -h]); quad([0, 1, h, 1], [h, 1, h], [h, 1, -h], [0, 1, -h, 1]);
  for (const s of [1, -1]) { const i = at.length / 3; at.push(-h * s, 1, h * s, h * s, 1, h * s, 0, 1, h * s); lift.push(0, 0, 1); index.push(i, i + 1, i + 2); }
  return { at: new Float32Array(at), lift: new Float32Array(lift), index };
}

function trimMaterial(night, city, smooth) {
  const material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9, envMapIntensity: 0.55 });
  material.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer);     // (the haze: js/world/sky.js)
    sh.uniforms.uNightWindows = night; Object.assign(sh.uniforms, surface);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lift; attribute vec4 place, size; attribute vec4 paint; varying vec3 vPart, vPaint; varying vec4 vSize;')
      .replace('#include <begin_vertex>', `vec3 span = size.xyz * .01; float peak = mod(size.w, 1000.) * .01; vPart = position; vSize = vec4(span, floor(size.w / 1000. + .001) + paint.a * .5); vPaint = pow(paint.rgb, vec3(2.2));
        // (what is less than some two pixels high or wide would only blink: it sinks into its roof or wall, and grows out of it as the eye comes; the balconies, that give a house its colour, last, and later still where edges are smoothed)
        float broad = min(max(span.x, span.z), span.y + peak), balcony = 1. - step(.5, abs(floor(size.w / 1000. + .001) - ${TRIM.BALCONY}.)), grown = smoothstep(mix(.0021, ${smooth ? '.0007' : '.0012'}, balcony), mix(.0046, ${smooth ? '.0014' : '.0024'}, balcony), broad / distance(cameraPosition, (modelMatrix * vec4(place.xyz, 1.)).xyz));
        vec3 q = position * span; q.y += lift * peak; q *= grown; float c = cos(place.w), s = sin(place.w); vec3 transformed = place.xyz + vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vPart, vPaint; varying vec4 vSize; uniform float uNightWindows; vec3 pane = vec3(0.); ${SURFACE_GLSL}`)
      .replace('#include <color_fragment>', `diffuseColor.rgb = vPaint; float kind = floor(vSize.w + .01), seed = floor(fract(vSize.w + .01) * 510.) / 255.;
        bool top = vPart.y > .999; float across = abs(vPart.x) > .4999 ? vPart.z * vSize.z : vPart.x * vSize.x, up = vPart.y * vSize.y, px = max(fwidth(across), fwidth(up)), fine = 1. - smoothstep(.10, .30, px);
        { vec3 made = kind == 1. ? surfaceOf(${SURFACE.BOARDS}., vec2(up, across) / 2.4 + seed, px / 2.4) : top ? surfaceOf(${SURFACE.SLATE}., vPart.xz * vSize.xz / 2.9 + seed, px / 2.9) : surfaceOf(${SURFACE.PLASTER}., vec2(across, up) / 5. + seed, px / 5.); diffuseColor.rgb *= made * mix(vec3(1.), made, .6); }
        if (kind == 1.) {                       // a balcony: its floor in the shade behind the rail, upright boards, on some a row of geraniums
          if (top) { vec2 in2 = vec2(.5) - abs(vPart.xz); diffuseColor.rgb = min(in2.x * vSize.x, in2.y * vSize.z) > .13 ? vPaint * .34 : seed > .5 ? mix(vec3(.05, .10, .03), vec3(.42, .03, .04), step(.45, fract(sin(floor(vPart.x * vSize.x * 6.) * 12.9 + floor(vPart.z * vSize.z * 6.) * 7.) * 4375.5))) : vPaint; }
          else { diffuseColor.rgb *= 1. - .55 * fine * step(.70, fract(across / .21)) * step(.16, up) * step(up, vSize.y - .14); if (seed > .5 && up > vSize.y - .24) diffuseColor.rgb = mix(vec3(.06, .11, .04), vec3(.40, .03, .045), step(.5, fract(sin(floor(across * 7.) * 12.9 + floor(up * 9.) * 3.) * 4375.5))); }
        } else if (kind == 2. && !top) {        // a window in it, storey by storey
          float n = max(1., floor(vSize.y / 2.8)), t = vSize.y / n, y = up - (floor(up / t) + .54) * t, wide = abs(vPart.x) > .4999 ? vSize.z : vSize.x; vec2 half2 = vec2(min(.62, wide * .34), min(.70, t * .34)), q = smoothstep(half2 + px, half2 - px, abs(vec2(across, y))), r = smoothstep(half2 + .07 + px, half2 + .07 - px, abs(vec2(across, y)));
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.5), r.x * r.y * .6), vec3(.04, .052, .066), q.x * q.y); pane = vec3(1., .72, .40) * q.x * q.y * step(.55, seed);
        } else if (kind == 3. && top) diffuseColor.rgb = vec3(.035);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += pane * uNightWindows;');
    lieSnow(sh, 0.45, 0.66); lightCity(sh, city, 0.5, city.area);
  };
  material.customProgramCacheKey = () => `alps-trims-${smooth}-${city.area ? city.area.x : ''}`; return material;
}

/** Collects the parts as the houses are built, then makes the squares. */
export class Trims {
  constructor(low, smooth) { this.low = low; this.smooth = smooth; this.cells = new Map(); this.count = 0; }
  /** A box: the middle of its foot (m), its size (across, up, along), the turn of its own z from the world's, a colour, and the rise of its gable. */
  add(kind, x, y, z, w, h, d, turn, colour, seed = 0, peak = 0) {
    const key = `${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`; if (!this.cells.has(key)) this.cells.set(key, []);
    this.cells.get(key).push([Math.max(w, d) * h + (kind === TRIM.BALCONY ? 6 : 0), x, y, z, turn, w, h, d, kind * 1000 + Math.min(999, Math.round(peak * 100)), colour, seed]); this.count++;
  }
  finish(night, city) {
    const box = shape(), material = trimMaterial(night, city, this.smooth), group = new THREE.Group(), parts = []; group.name = 'Parts of houses';
    const at = new THREE.BufferAttribute(box.at, 3), lift = new THREE.BufferAttribute(box.lift, 1), index = new THREE.Uint16BufferAttribute(box.index, 1);
    for (const [key, list] of this.cells) {
      list.sort((a, b) => b[0] - a[0]); const n = list.length, place = new Float32Array(n * 4), size = new Uint16Array(n * 4), paint = new Uint8Array(n * 4), [cx, cz] = key.split(':').map((q) => (+q + 0.5) * CELL), low = Math.min(...list.map((l) => l[2])), high = Math.max(...list.map((l) => l[2] + l[6]));
      list.forEach((l, i) => { place.set([l[1] - cx, l[2], l[3] - cz, l[4]], i * 4); size.set([l[5] * 100, l[6] * 100, l[7] * 100, l[8]], i * 4); paint.set([l[9][0], l[9][1], l[9][2], l[10] * 255], i * 4); });
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', at); g.setAttribute('lift', lift); g.setIndex(index); g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4)); g.setAttribute('size', new THREE.InstancedBufferAttribute(size, 4)); g.setAttribute('paint', new THREE.InstancedBufferAttribute(paint, 4, true));
      g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (low + high) / 2, 0), Math.hypot(CELL * 0.72, (high - low) / 2 + 10));
      const mesh = new THREE.Mesh(g, material); mesh.position.set(cx, 0, cz); mesh.name = `Parts ${key}`; mesh.visible = false; mesh.receiveShadow = !this.low; group.add(mesh); parts.push({ mesh, n, x: cx, z: cz, y: (low + high) / 2 });
    }
    this.cells.clear(); this.group = group; this.parts = parts; return this;
  }
  /** All of a square's parts from 300 m, none from beyond 1.4 km (a phone: 900 m). */
  update(eye) {
    const far = this.low ? 900 : 1400;
    for (const p of this.parts) { const away = Math.max(0, Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - CELL * 0.6), k = Math.min(1, (far - away) / (far - 300)); p.mesh.visible = k > 0.02; if (k > 0.02) p.mesh.geometry.instanceCount = Math.ceil(p.n * k); }
  }
}
