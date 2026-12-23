// Procedural canvas textures: runway markings, taxiway, ground fields, clouds.
import * as THREE from 'three';
import { RUNWAY } from '../config.js';
import { makeRng } from '../physics/atmosphere.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeTexture(c, opts = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = opts.anisotropy || 1;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Upright outlines in metres for Westhaven's two designators. The long paint
// strokes in FAA AC 150/5340-1M Figure A-6 account for the pilot's shallow view.
const runwayNumerals = {
  '0': 'M0 0H6V18H0Z M1.5 3V15H4.5V3Z',
  '2': 'M0 0H6V6L1.5 13.2V15H6V18H0V12.6L4.5 5.6V3H1.5V4.8H0Z',
  '7': 'M0 0H6.9L2.3 18H0.6L4.5 3H0Z',
  '9': 'M0 0H6V15L1.5 18.9V16.8L4.5 14.1V11.1H0Z M1.5 3V8.1H4.5V3Z',
};

function drawRunwayDesignator(g, label) {
  const spacing = 4.5;
  const widths = [...label].map(digit => digit === '7' ? 6.9 : 6);
  const span = widths.reduce((sum, width) => sum + width, 0) + (label.length - 1) * spacing;
  g.translate(-span / 2, -9);
  for (const [i, digit] of [...label].entries()) {
    if (runwayNumerals[digit]) {
      g.fill(new Path2D(runwayNumerals[digit]), 'evenodd');
    } else {
      // Keep other configured designators usable too.
      g.font = 'bold 24px sans-serif';
      g.fillText(digit, 0, 18, widths[i]);
    }
    g.translate(widths[i] + spacing, 0);
  }
}

/**
 * Runway texture. U runs along the runway from the "09" end (x = -L/2) to the
 * "27" end (x = +L/2); V across the width. Markings follow ICAO Annex 14 for a
 * 45 m wide precision runway: threshold stripes, designators, aiming point,
 * touchdown-zone stripes, centreline and edge lines.
 */
export function makeRunwayTexture(anisotropy, maxSize = 8192) {
  const W = Math.min(8192, maxSize), H = W / 16;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const L = RUNWAY.length, RW = RUNWAY.width;
  const sx = W / L;            // px per metre along
  const sy = H / RW;           // px per metre across
  // asphalt base with subtle noise + tyre rubber in the touchdown zones (medium grey: a runway
  // reads as a light strip against grass from miles out)
  g.fillStyle = '#56575b';
  g.fillRect(0, 0, W, H);
  const rng = makeRng(42);
  const img = g.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Asphalt has resurfaced lanes and occasional repairs, not a concrete joint
  // every 7.5 m. Broad low-contrast variation survives the approach distance.
  for(let strip=0;strip<6;strip++){
    const gradient=g.createLinearGradient(0,strip*H/6,0,(strip+1)*H/6);
    gradient.addColorStop(0,'rgba(10,12,14,.035)');gradient.addColorStop(.12,'rgba(10,12,14,.008)');
    gradient.addColorStop(.88,'rgba(10,12,14,.008)');gradient.addColorStop(1,'rgba(10,12,14,.035)');
    g.fillStyle=gradient;g.fillRect(0,strip*H/6,W,H/6);
  }
  for(let i=0;i<38;i++){
    const x=rng()*W,y=rng()*H,w=(4+rng()*16)*sx,h=(1+rng()*3)*sy;
    g.fillStyle=`rgba(18,20,22,${.025+rng()*.065})`;g.fillRect(x,y,w,h);
  }

  const white = '#e9e9e2';
  g.fillStyle = white;
  const rect = (mFrom, mLen, zFrom, zLen) => { g.fillRect(mFrom * sx, (RW / 2 + zFrom) * sy, mLen * sx, zLen * sy); };
  // edge lines (0.9 m)
  rect(0, L, -RW / 2, 0.9); rect(0, L, RW / 2 - 0.9, 0.9);
  // centreline: 30 m stripes / 20 m gaps, 0.9 m wide, starting 100 m past each threshold region
  for (let m = 90; m < L - 90; m += 50) rect(m, 30, -0.45, 0.9);

  // per-threshold markings; dir=+1 is the 27 end (aircraft lands toward -x), dir=-1 is the 09 end
  const endMarkings = (dir, label) => {
    const at = (d) => (dir === 1 ? L - d : d);             // metre position for a distance d from this threshold
    const along = (d, len) => (dir === 1 ? [at(d + len), len] : [at(d), len]);
    // The paved overrun abuts this end. Keep the threshold bar entirely
    // inside the landing surface, with a gap before the longitudinal stripes.
    const [barStart, barLength] = along(0, 3);
    rect(barStart, barLength, -RW / 2, RW);
    // threshold stripes: 12 stripes 1.8 m wide, 30 m long, from 6 m to 36 m
    const stripeW = 1.8, gap = 1.5;
    const totalStripes = 12;
    const groupW = totalStripes / 2 * stripeW + (totalStripes / 2 - 1) * gap; // per side
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < totalStripes / 2; i++) {
        const z0 = side === -1 ? -(1.8 + groupW) + i * (stripeW + gap) : 1.8 + i * (stripeW + gap);
        const [m, len] = along(6, 30); rect(m, len, z0, stripeW);
      }
    }
    // designator numerals 18 m tall, centred 48..66 m from the threshold; rotated so it reads for the landing pilot
    const [mNum] = along(48, 18);
    g.save();
    g.translate((mNum + 9) * sx, (RW / 2) * sy);
    // pilot looks along -dir*x; text "up" must point away from the pilot
    g.rotate(dir === 1 ? -Math.PI / 2 : Math.PI / 2);
    g.fillStyle = white;
    // After rotation, horizontal glyph coordinates run across the runway and
    // vertical coordinates along it. Preserve their physical dimensions.
    g.scale(sy, sx);
    drawRunwayDesignator(g, label);
    g.restore();
    g.fillStyle = white;
    // aiming point: two 45 m x 6 m bars at 300 m, inner edges 9 m from the centreline
    { const [m, len] = along(300, 45); rect(m, len, -15, 6); rect(m, len, 9, 6); }
    // touchdown-zone stripes: 1.8 m x 22.5 m, pairs at 150 m intervals: 3,2,2,1,1 (skip 300 m = aiming point)
    const tdz = [[150, 3], [450, 2], [600, 2], [750, 1], [900, 1]];
    for (const [d, n] of tdz) {
      const [m, len] = along(d, 22.5);
      for (let i = 0; i < n; i++) {
        const off = 9 + i * (1.8 + 1.5);
        rect(m, len, -off - 1.8, 1.8); rect(m, len, off, 1.8);
      }
    }
  };
  endMarkings(1, RUNWAY.ident);
  endMarkings(-1, RUNWAY.reciprocal);
  // Rubber sits ON the paint as well as the asphalt. Narrow overlapping tyre
  // paths build up gradually near touchdown, with feathered ends and a worn edge.
  for(const dir of [1,-1])for(let i=0;i<460;i++){
    const d=160+rng()*850,m=dir===1?L-d:d;
    const lane=rng()<.18?(rng()-.5)*.6:(rng()<.5?-1:1)*(2.7+(rng()-.5)*2.1)+(rng()-.5)*1.0;
    const len=12+rng()*85,thickness=(.12+rng()*.35)*sy;
    const x=m*sx,end=(m-dir*len)*sx,y=(RW/2+lane)*sy;
    const deposit=g.createLinearGradient(x,y,end,y),strength=(.035+rng()*.11)*Math.max(.15,1-Math.abs(d-390)/650);
    deposit.addColorStop(0,'rgba(13,14,15,0)');deposit.addColorStop(.12,`rgba(13,14,15,${strength})`);
    deposit.addColorStop(.7,`rgba(13,14,15,${strength*.7})`);deposit.addColorStop(1,'rgba(13,14,15,0)');
    g.strokeStyle=deposit;g.lineWidth=thickness;g.beginPath();g.moveTo(x,y);g.lineTo(end,y+(rng()-.5)*.15*sy);g.stroke();
  }
  return makeTexture(c, { anisotropy });
}

// FAA AC 150/5340-1M, Figure A-9, short paved overrun. Texture X is metres
// outward from the threshold, so each tip points towards the landing surface.
export function makeBlastPadTexture(anisotropy) {
  const { padLength, width } = RUNWAY;
  const pixelsPerMetre = 4;
  const c = canvas(padLength * pixelsPerMetre, width * pixelsPerMetre);
  const g = c.getContext('2d');
  g.scale(pixelsPerMetre, pixelsPerMetre);
  g.fillStyle = '#4a4a4c';
  g.fillRect(0, 0, padLength, width);

  const margin = 1;
  const arm = width / 2 - margin;
  const stripeDepth = Math.SQRT2; // One metre perpendicular to each 45° arm.
  g.beginPath();
  g.rect(0, margin, padLength - margin, width - 2 * margin);
  g.clip();
  g.fillStyle = '#dfbc40';
  for (let tip = 0; tip < padLength; tip += 15) {
    g.beginPath();
    g.moveTo(tip + arm, margin);
    g.lineTo(tip, width / 2);
    g.lineTo(tip + arm, width - margin);
    g.lineTo(tip + arm + stripeDepth, width - margin);
    g.lineTo(tip + stripeDepth, width / 2);
    g.lineTo(tip + arm + stripeDepth, margin);
    g.closePath();
    g.fill();
  }
  return makeTexture(c, { anisotropy });
}

export function makeTaxiwayTexture(anisotropy, lengthM, widthM, centreline = true) {
  const W = Math.min(2048, Math.round(lengthM * 2)), H = 64;
  const c = canvas(W, H); const g = c.getContext('2d');
  g.fillStyle = '#5e5e60'; g.fillRect(0, 0, W, H);
  const rng = makeRng(9);
  // Repairs have a metric size and spacing. A fixed 400 marks made a short
  // connector far more blotchy than the 3 km parallel taxiway. Scans supply grain.
  for (let i = 0; i < Math.ceil(lengthM/80); i++) {
    g.fillStyle = `rgba(0,0,0,${.015+rng()*.04})`;
    g.fillRect(rng()*W,rng()*H,(2+rng()*12)*W/lengthM,(1.2+rng()*3)*H/widthM);
  }
  if (centreline) { g.fillStyle = '#e0c020'; g.fillRect(0, H / 2 - 1.5, W, 3); }
  return makeTexture(c, { anisotropy });
}

/** Patchwork of fields, hedgerows and roads: the ground until the aerial texture has loaded (or if it cannot). */
export function makeGroundTexture(anisotropy) {
  const S = 1024;
  const c = canvas(S, S); const g = c.getContext('2d');
  const rng = makeRng(3);
  const palette = ['#557a38', '#63883f', '#728f48', '#868c48', '#9a9457', '#5e6f36', '#7d6c40', '#587337', '#93a05a', '#6f7d44'];
  // base
  g.fillStyle = palette[0]; g.fillRect(0, 0, S, S);
  // irregular fields: random rectangles rotated a little
  for (let i = 0; i < 160; i++) {
    const w = 60 + rng() * 220, h = 60 + rng() * 220;
    const x = rng() * S, y = rng() * S;
    g.save(); g.translate(x, y); g.rotate((rng() - 0.5) * 0.5);
    g.fillStyle = palette[Math.floor(rng() * palette.length)];
    g.globalAlpha = 0.85;
    g.fillRect(-w / 2, -h / 2, w, h);
    // furrows
    if (rng() < 0.4) {
      g.globalAlpha = 0.18; g.strokeStyle = '#000'; g.lineWidth = 1;
      for (let f = -w / 2; f < w / 2; f += 6) { g.beginPath(); g.moveTo(f, -h / 2); g.lineTo(f, h / 2); g.stroke(); }
    }
    g.restore();
  }
  g.globalAlpha = 1;
  // hedgerows / tree lines
  g.strokeStyle = '#3d5a2a'; g.lineWidth = 3;
  for (let i = 0; i < 60; i++) {
    g.beginPath(); const x = rng() * S, y = rng() * S; g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * 300, y + (rng() - 0.5) * 300); g.stroke();
  }
  // roads: a few winding lanes (drawn wrapped so the tile stays seamless)
  g.strokeStyle = '#8a877e'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    let x = rng() * S, y = rng() * S, a = rng() * Math.PI * 2;
    for (let k = 0; k < 60; k++) {
      const nx = x + Math.cos(a) * 40, ny = y + Math.sin(a) * 40;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(nx + ox, ny + oy); g.stroke(); }
      x = ((nx % S) + S) % S; y = ((ny % S) + S) % S; a += (rng() - 0.5) * 0.5;
    }
  }
  // small villages
  for (let v = 0; v < 5; v++) {
    const vx = rng() * S, vy = rng() * S;
    for (let i = 0; i < 40; i++) { g.fillStyle = rng() < 0.5 ? '#9a6b4a' : '#b0b0b0'; g.fillRect(vx + (rng() - 0.5) * 80, vy + (rng() - 0.5) * 80, 3 + rng() * 4, 3 + rng() * 4); }
  }
  // fine noise
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) { const n = (rng() - 0.5) * 14; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  return makeTexture(c, { repeat: true, anisotropy });
}

/** Fine grass / soil noise used as a close-range detail layer. */
export function makeDetailTexture() {
  const S = 256;
  const c = canvas(S, S); const g = c.getContext('2d');
  const rng = makeRng(31);
  const img = g.createImageData(S, S);
  for (let i = 0; i < img.data.length; i += 4) { const v = 96 + Math.floor(rng() * 64); img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  // blotches
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? 60 : 200},${rng() < 0.5 ? 60 : 200},${rng() < 0.5 ? 60 : 200},0.12)`; g.beginPath(); g.arc(rng() * S, rng() * S, 2 + rng() * 6, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** Low-frequency brightness variation to hide the ground tiling (20 km period). */
export function makeMacroTexture() {
  const S = 256;
  const c = canvas(S, S); const g = c.getContext('2d');
  const rng = makeRng(77);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 400; i++) {
    const r = 10 + rng() * 60;
    const grad = g.createRadialGradient(rng() * S, rng() * S, 0, 0, 0, r);
    const x = rng() * S, y = rng() * S;
    const gg = g.createRadialGradient(x, y, 0, x, y, r);
    const v = 100 + Math.floor(rng() * 60);
    gg.addColorStop(0, `rgba(${v},${v},${v},0.5)`); gg.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gg; g.fillRect(x - r, y - r, r * 2, r * 2);
    void grad;
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Soft cumulus puff sprite. */
/** A fair-weather cloud for the simpler graphics: a heap of puffs, sunlit above, grey at its flat base. */
export function makeCloudTexture(seed = 5) {
  const S = 256, c = canvas(S, S), g = c.getContext('2d'), rng = makeRng(seed), base = S * 0.62, puffs = [];
  for (let i = 0; i < 46; i++) { const u = (rng() + rng()) / 2 - 0.5, room = 1 - Math.abs(u) * 1.75; puffs.push([S / 2 + u * S * 0.72, base - rng() * room * S * 0.27, S * (0.05 + rng() * 0.075) * (0.55 + 0.6 * room)]); }
  // from the back (high) to the front (low): each lit from above
  for (const [x, y, r] of puffs.sort((a, b) => a[1] - b[1])) {
    const shade = Math.max(0, Math.min(1, (base - y) / (S * 0.2))), t = Math.round(176 + 79 * shade), f = g.createRadialGradient(x - r * 0.2, y - r * 0.45, r * 0.1, x, y, r);
    f.addColorStop(0, `rgba(${Math.min(255, t + 26)},${Math.min(255, t + 26)},${Math.min(255, t + 28)},.85)`); f.addColorStop(0.6, `rgba(${t},${t + 2},${Math.min(255, t + 7)},.55)`); f.addColorStop(1, `rgba(${t - 18},${t - 14},${t - 6},0)`); g.fillStyle = f; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // the base: flat, and thin at the ends
  g.globalCompositeOperation = 'destination-out'; const cut = g.createLinearGradient(0, base + S * 0.015, 0, base + S * 0.085); cut.addColorStop(0, 'rgba(0,0,0,0)'); cut.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = cut; g.fillRect(0, base, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}

export function makeTreeTexture() {
  const c = canvas(256, 256); const g = c.getContext('2d'), rng = makeRng(83);
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = '#514d3e'; g.lineWidth = 9;
  g.beginPath(); g.moveTo(128, 255); g.lineTo(125, 100); g.stroke();
  for (let i = 0; i < 18; i++) {
    const y = 100 + rng() * 100;
    g.lineWidth = 2 + rng() * 3; g.beginPath();g.moveTo(126, y);g.lineTo(126+(rng()-.5)*145,y-35-rng()*40);g.stroke();
  }
  // Irregular broadleaf crown: overlapping shaded clusters with a broken silhouette.
  const clusters = [[88,105,60],[151,87,65],[127,52,42],[181,130,46],[68,147,40],[126,151,63]];
  for (const [x,y,r] of clusters) {
    const grad=g.createRadialGradient(x-r*.3,y-r*.3,0,x,y,r);
    grad.addColorStop(0,'#66714c');grad.addColorStop(.65,'#43593b');grad.addColorStop(1,'rgba(36,54,30,0)');
    g.fillStyle=grad;g.fillRect(x-r,y-r,r*2,r*2);
    for(let i=0;i<260;i++){
      const a=rng()*Math.PI*2, d=Math.sqrt(rng())*r*.92;
      const px=x+Math.cos(a)*d, py=y+Math.sin(a)*d;
      const v=Math.floor(39+rng()*35+(1-py/220)*16);
      g.fillStyle=`rgba(${v},${v+12},${Math.floor(v*.65)},${.5+rng()*.5})`;
      g.beginPath();g.ellipse(px,py,2+rng()*5,2+rng()*3,rng()*3,0,Math.PI*2);g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
