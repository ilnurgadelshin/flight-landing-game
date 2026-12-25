// The other aircraft as they are seen: js/traffic.js says where they are, this draws them. The two
// airliner models that also stand parked at the terminal (js/world/scenery-models.js), with their
// undercarriage, a soft shadow on the ground under them (the sun's own shadow map is drawn once, for
// what does not move) and their lights, which are what is seen of them at night and far away.
import * as THREE from 'three';
import { FLEET } from '../traffic.js';
import { TERRAIN } from '../physics/terrain.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SPAN = 34, LENGTH = 38;            // m, about both types

function glow() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(255,255,255,.65)'); r.addColorStop(.6, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/** An airliner's outline from above, blurred; the nose is at the top. */
function silhouette() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.translate(64, 64); g.scale(2.6, 2.6);
  const shape = () => {
    g.beginPath(); g.ellipse(0, 0, 2.1, LENGTH / 2, 0, 0, 2 * Math.PI); g.fill();
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(0, -4.5); g.lineTo(s * SPAN / 2, 5); g.lineTo(s * SPAN / 2, 6.6); g.lineTo(s * 5, 3.6); g.lineTo(0, 3.6); g.fill();
      g.beginPath(); g.moveTo(0, 13.5); g.lineTo(s * 6.5, 17.2); g.lineTo(s * 6.5, 18.4); g.lineTo(0, 17.4); g.fill();
      g.fillRect(s * 5.2 - 1, -4.6, 2, 4.5);
    }
  };
  // (drawn small many times over instead of the canvas blur filter, which Safari does not have)
  g.fillStyle = 'rgba(0,0,0,.085)';
  for (let i = 0; i < 28; i++) { const a = i * 2.4, r = 1.5 * Math.sqrt(i / 28); g.save(); g.translate(Math.cos(a) * r, Math.sin(a) * r); shape(); g.restore(); }
  return new THREE.CanvasTexture(c);
}

/** An airliner of plain shapes, until the models are loaded (or if they cannot be): an aircraft that can be run into is seen. */
function standIn() {
  const plane = new THREE.Group(), gear = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a3036, roughness: 0.8 });
  const part = (to, geometry, material, x, y, z) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); to.add(m); return m; };
  part(plane, new THREE.CapsuleGeometry(1.95, LENGTH - 5, 6, 14).rotateX(Math.PI / 2), white, 0, 3.6, 0);
  part(plane, new THREE.BoxGeometry(SPAN, 0.35, 3.6), white, 0, 2.9, 2); part(plane, new THREE.BoxGeometry(13, 0.25, 2.4), white, 0, 4.6, 16.5);
  part(plane, new THREE.BoxGeometry(0.35, 6, 3.6), dark, 0, 8, 16);
  for (const s of [-1, 1]) part(plane, new THREE.CylinderGeometry(1, 0.8, 3.8, 14).rotateX(Math.PI / 2), dark, s * 5.2, 1.9, -1.5);
  gear.name = 'Undercarriage'; plane.add(gear);
  for (const [x, z] of [[-3.5, 2], [3.5, 2], [0, -13]]) part(gear, new THREE.BoxGeometry(0.9, 1.9, 0.9), dark, x, 0.95, z);
  return plane;
}

export class TrafficView {
  /** @param world js/world/scene.js World */
  constructor(world) {
    this.world = world; this.build = standIn; this.jets = new Map(); this.time = 0;
    this.group = new THREE.Group(); this.group.name = 'Traffic'; world.scene.add(this.group);
    this.glow = glow(); this.shadowMap = silhouette();
    this.v = new THREE.Vector3(); this.f = new THREE.Vector3();
    this.own = this.shade('Own shadow'); this.group.add(this.own);
    this.prepare();
  }

  /** An aircraft's shadow: a soft outline laid on the ground. */
  shade(name) {
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(128 / 2.6, 128 / 2.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.shadowMap, transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    shadow.renderOrder = 1; shadow.name = name; shadow.visible = false; return shadow;
  }
  /** Lay it where the sun puts it, softer and fainter with the height (m, wheels above the ground); under an overcast straight below. */
  layShadow(s, x, height, z, heading) {
    const w = this.world, L = w.lightDir, sun = w.sun ? w.sun.intensity : 0, k = L && L.y > 0.15 ? Math.min(3, 1 / L.y) * clamp(sun / 2, 0, 1) : 0;
    const sx = x - (L ? L.x : 0) * k * height, sz = z - (L ? L.z : 0) * k * height;
    s.visible = height < 260; s.position.set(sx, TERRAIN.heightAt(sx, sz) + 0.07, sz); s.rotation.y = -heading;
    s.material.opacity = (0.35 + 0.5 * clamp(sun / 3, 0, 1)) * clamp(1 - height / 260, 0, 1) * clamp(w.daylight ?? 1, 0.12, 1);
  }
  /** The player's own aircraft has one too: seen to the side in the flare, ahead when taxiing away from the sun, and in the replay. null: none. */
  ownShadow(at) { if (at) this.layShadow(this.own, at.x, at.height, at.z, at.heading); else this.own.visible = false; }

  /** The models have been loaded: `build(type, id)` gives an airliner in its airline's colours on its wheels, its nose along -z. */
  use(build) {
    this.build = build;
    for (const j of this.jets.values()) this.group.remove(j.model, j.shadow);
    this.jets.clear(); this.prepare();
  }
  /** All of them now, so that their shaders and textures are ready before a flight (World.warmUp). */
  prepare() { for (const [id, type] of Object.entries(FLEET)) { const j = this.jet(id, type); j.model.visible = j.shadow.visible = false; } }

  jet(id, type) {
    let j = this.jets.get(id); if (j) return j;
    const model = this.build(type, id); model.name = `Traffic ${id}`; model.rotation.order = 'YXZ';
    model.traverse((o) => { if (o.isMesh) o.castShadow = false; });   // the shadow map does not follow them
    const shadow = this.shade('Traffic shadow');
    const lamp = (color, x, y, z, size) => { const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })); p.position.set(x, y, z); p.userData.size = size; model.add(p); return p; };
    const h = SPAN / 2 - 0.6;
    j = { model, shadow, gear: model.getObjectByName('Undercarriage') || null, lamps: {
      position: [lamp(0xff2a2a, -h, 3.6, 4.6, 1), lamp(0x35ff5a, h, 3.6, 4.6, 1), lamp(0xfff4e0, 0, 4.4, LENGTH / 2 - 0.4, 1)],
      beacon: [lamp(0xff2a2a, 0, 6.1, -1, 1.7), lamp(0xff2a2a, 0, 1.6, 0, 1.7)],
      strobe: [lamp(0xffffff, -h, 3.6, 5, 2.4), lamp(0xffffff, h, 3.6, 5, 2.4)],
      landing: [lamp(0xfff2d0, -2.6, 2.6, -4.5, 3.2), lamp(0xfff2d0, 2.6, 2.6, -4.5, 3.2)],
      taxi: [lamp(0xfff2d0, 0, 1.8, -13.6, 1.5)] } };
    this.group.add(model, shadow); this.jets.set(id, j);
    return j;
  }

  /**
   * Per frame: draw these aircraft (js/traffic.js `list`, or a replay's snapshot of it), and no others.
   * `eye`: where they are seen from; `fov`: the camera's (deg), which the lights' size follows.
   * `at`: the flight's { time, behind }: like the player's own aircraft they are drawn a little behind their last
   * step (js/sim.js shown), so that they move evenly too. Without it (a replay) they are where the list says.
   */
  update(dt, list, eye, fov, at = null) {
    this.time += dt;
    const w = this.world, density = 1.73 / Math.max(w.visibility || 5e4, 50), t = this.time;
    for (const [id, j] of this.jets) if (!list || !list.some((a) => a.id === id)) j.model.visible = j.shadow.visible = false;
    this.drawTug(list);
    if (list) list.forEach((a, n) => {
      const j = this.jet(a.id, a.type), m = j.model;
      const { x, y, z } = this.shown(j, a, at);
      m.visible = true; m.position.set(x, y, z); m.rotation.set(a.pitch, -a.heading, 0);
      if (j.gear) j.gear.visible = a.gear;
      this.layShadow(j.shadow, x, y, z, a.heading);
      // the lights: points whose size follows the distance, dimmed by the haze, hidden by the cloud layer
      const d = this.v.copy(eye).sub(m.position).length(), near = d * Math.tan(fov * Math.PI / 360) * 0.0085, fog = density * d;
      const behindCloud = w.hasDeck && (a.y > w.cloudBase) !== (eye.y > w.cloudBase), bright = behindCloud ? 0 : Math.exp(-0.45 * fog * fog) * (0.55 + 0.45 * (1 - (w.daylight ?? 1)));
      const ahead = this.v.normalize().dot(this.f.set(Math.sin(a.heading), 0, -Math.cos(a.heading)));   // 1: seen from in front
      const running = a.phase !== 'parked', on = ['final', 'rollout', 'lineup', 'ready', 'roll', 'climb', 'around'].includes(a.phase), T = t + n * 0.37;
      const show = (group, lit, k = 1) => { for (const p of group) { p.visible = lit && bright * k > 0.01; p.scale.setScalar(Math.max(0.35, near) * p.userData.size); p.material.opacity = Math.min(1, bright * k); } };
      show(j.lamps.position, running);
      show(j.lamps.beacon, running && T % 1.1 < 0.12);
      show(j.lamps.strobe, on && (T % 1.2 < 0.05 || (T % 1.2 > 0.14 && T % 1.2 < 0.19)));
      show(j.lamps.landing, on, 1.8 * clamp((ahead - 0.2) / 0.7, 0, 1));
      show(j.lamps.taxi, running && !on && a.phase !== 'push', 1.4 * clamp((ahead - 0.2) / 0.7, 0, 1));
    });
  }

  /** Where one of them is drawn: its place, less what it moved in the time the picture is behind. */
  shown(j, a, at) {
    const p = j.at = j.at || { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, lx: 0, ly: 0, lz: 0, time: null };
    if (!at) { p.time = null; p.x = a.x; p.y = a.y; p.z = a.z; return p; }
    if (at.time !== p.time) {
      const t = p.time === null ? 0 : at.time - p.time, ok = t > 0 && t < 0.5 && Math.hypot(a.x - p.lx, a.y - p.ly, a.z - p.lz) < 150 * t + 0.1;
      p.vx = ok ? (a.x - p.lx) / t : 0; p.vy = ok ? (a.y - p.ly) / t : 0; p.vz = ok ? (a.z - p.lz) / t : 0;
      p.lx = a.x; p.ly = a.y; p.lz = a.z; p.time = at.time;
    }
    p.x = a.x - p.vx * at.behind; p.y = a.y - p.vy * at.behind; p.z = a.z - p.vz * at.behind;
    return p;
  }

  /** The tug that pushes one of them back, and drives clear of it towards the terminal. */
  drawTug(list) {
    const a = list && list.find((p) => p.phase === 'push' || p.phase === 'ready-to-taxi');
    if (a && !this.tug) {
      const model = this.world.scene.getObjectByName('Pushback tug'); if (!model) return;
      this.tug = model.clone(true); this.tug.name = 'Traffic tug'; this.tug.traverse((o) => { o.castShadow = false; }); this.group.add(this.tug);
    }
    if (!this.tug) return;
    this.tug.visible = !!a; if (!a) return;
    const fx = Math.sin(a.heading), fz = -Math.cos(a.heading), away = a.phase === 'push' ? 0 : a.t === undefined ? 0 : Math.max(0, a.t - 2), side = Math.min(1, away / 2);
    this.tug.position.set(a.x + fx * 22, 0, a.z + fz * 22 + 0.22 * away * away * 2);
    this.tug.rotation.y = -a.heading + Math.PI + side * Math.PI / 2;
  }

  /** How loud they are at the listener, 0 to 1: a take-off passing close is 1. */
  static loudness(list, eye) {
    const POWER = { roll: 1, climb: 1, around: 1, rollout: 0.5, final: 0.4, lineup: 0.12, taxi: 0.1, taxiin: 0.08, ready: 0.08, hold: 0.05, push: 0.03 };
    let level = 0;
    for (const a of list || []) { const d = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z); level = Math.max(level, (POWER[a.phase] || 0) * Math.pow(Math.min(1, 90 / Math.max(d, 1)), 1.1)); }
    return level;
  }
}
