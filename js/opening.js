// The opening: a slow flight around the airport behind the menu, and while a flight's scenery is loading, in the
// light that is chosen there. The world draws itself as in a replay, with a camera of its own.
import * as THREE from 'three';

/** Where the camera passes, and what it looks at there (m): over the runway, along the terminal, round the valley. */
export const WAY = [
  [[2700, 135, -420], [900, 0, 60]], [[1300, 84, -330], [150, 4, 260]], [[743, 60, -360], [-65, 4, 469]], [[-653, 50, -425], [-506, 6, 754]], [[-1064, 60, -436], [-558, 8, 834]],
  [[-1471, 95, -458], [-531, 8, 812]], [[-1836, 150, 834], [-432, 5, 865]], [[-787, 205, 1174], [44, 0, 418]], [[699, 190, 1202], [547, 0, 85]], [[2450, 170, 700], [900, 0, 90]],
];
export const ROUND = 150;                // s, once around

export class Opening {
  constructor({ world, game }) {
    this.world = world; this.game = game; this.time = 0;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 60000); this.look = new THREE.Vector3();
    const curve = (k) => new THREE.CatmullRomCurve3(WAY.map((p) => new THREE.Vector3(...p[k])), true, 'centripetal'); this.path = curve(0); this.aim = curve(1);
    // (someone who asks for less motion sees a still picture)
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  /** The camera at a time (s). */
  place(time) {
    const c = this.camera, u = (0.02 + time / ROUND) % 1, t = this.path.getUtoTmapping(u); this.path.getPoint(t, c.position); this.aim.getPoint(t, this.look);     // (even speed along the way)
    c.aspect = innerWidth / innerHeight; c.fov = c.aspect < 1 ? 56 : 38; c.updateProjectionMatrix(); c.lookAt(this.look); c.updateMatrixWorld(); return c;
  }
  /** One frame of it. Nothing of it stays: a flight finds the world as it was. */
  draw(dt) {
    const w = this.world; if (!this.still) this.time += Math.min(dt, 0.1);
    const c = this.place(this.time), keep = { camera: w.camera, deck: w.drawCockpit }, pass = w.composer?.passes[0];
    w.opening = true; w.traffic?.ownShadow(null); w.lightPool?.update(null, 0);
    try { w.camera = c; if (pass) pass.camera = c; w.drawCockpit = false; w.update(dt, this.game.sim.state, c.position); w.render(); }
    finally { w.camera = keep.camera; if (pass) pass.camera = keep.camera; w.drawCockpit = keep.deck; w.opening = false; }
  }
}
