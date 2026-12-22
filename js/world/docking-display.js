// The visual docking display on the terminal in front of stand 4, as airports have them: the gate
// and the aircraft type, an arrow towards the stand's line, a bar that empties as the stop mark
// comes up, the metres to go, then STOP and OK. What it shows is worked out in js/taxi-in.js (dockingFace).
import * as THREE from 'three';
import { TERMINAL_Z } from '../airport-layout.js';
import { TAXI_IN_STAND, dockingFace } from '../taxi-in.js';

const W = 256, H = 224, COLOR = { amber: '#ffb52e', green: '#3dff7a', red: '#ff4a3d' };

export function addDockingDisplay(world) {
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d'), map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const group = new THREE.Group(); group.name = 'Docking display';
  // facing the stand (north) at the canopy's edge, clear of the column behind it, on two posts
  const face = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.15), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1e21, roughness: 0.8 }), y = 5.4, z = TERMINAL_Z;
  const box = (w, h, d, x, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark); m.position.set(x, py, pz); m.castShadow = true; group.add(m); };
  face.rotation.y = Math.PI; face.position.set(TAXI_IN_STAND.x, y, z - 0.21);
  box(3.9, 3.45, 0.4, TAXI_IN_STAND.x, y, z);
  for (const s of [-1.3, 1.3]) box(0.16, y - 1.7, 0.16, TAXI_IN_STAND.x + s, (y - 1.7) / 2, z);
  group.add(face); world.scene.add(group);

  let shown = '';
  const draw = (f) => {
    g.fillStyle = '#050606'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = COLOR.amber; g.font = 'bold 38px "DejaVu Sans", Arial, sans-serif'; g.fillText(f.top, W / 2, 28);
    g.fillStyle = COLOR[f.color]; g.font = `bold ${f.main.length > 4 ? 52 : 74}px "DejaVu Sans", Arial, sans-serif`; g.fillText(f.main, W / 2, 106);
    if (f.side) {
      // an arrow the way to steer
      const s = f.side === 'left' ? -1 : 1, x = W / 2 + s * 96; g.fillStyle = COLOR.red;
      g.beginPath(); g.moveTo(x + s * 24, 106); g.lineTo(x - s * 12, 82); g.lineTo(x - s * 12, 130); g.closePath(); g.fill();
    }
    if (f.bar > 0) { const w = 200 * f.bar; g.fillStyle = COLOR.amber; g.fillRect(W / 2 - w / 2, 172, w, 22); }
    if (f.bar > 0) { g.fillStyle = '#5a4312'; g.fillRect(W / 2 - 100, 200, 200, 3); }
    map.needsUpdate = true;
  };
  world.dockingDisplay = {
    group, canvas,
    update(dock, gate = TAXI_IN_STAND.index + 1) {
      const f = dockingFace(dock, gate), key = `${f.top}|${f.main}|${f.side}|${Math.round(f.bar * 60)}`;
      if (key === shown) return; shown = key; this.face = f; draw(f);
    },
  };
  world.dockingDisplay.update(null);
  return world.dockingDisplay;
}
