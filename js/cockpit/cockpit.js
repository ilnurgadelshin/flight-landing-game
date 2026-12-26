// Procedural fallback flight deck: window frames, glareshield with MCP,
// main panel with six display units, pedestal with animated thrust /
// speedbrake / flap levers and trim wheels, gear lever, yokes, seats, wipers.
// Everything lives in a group attached to the aircraft body; the camera sits
// at the captain's design eye point.
import * as THREE from 'three';
import { AIRCRAFT as AC, RUNWAY, DEG } from '../config.js';
import { PFD, ND, UpperDU, LowerDU, displayMaterial, makeMCPTexture, makePanelTexture, makeOverheadTexture } from './instruments.js';
import { surfaceGrain, rounded, detailFlightDeck } from './finish.js';
import { ND_RANGES } from '../nd.js';
import { loadFlightDeck } from './model.js';
import { commandSpeed } from '../autothrottle.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * How often (Hz) each display is drawn again. Every redraw is copied from the page to the graphics chip, which is
 * slow in Safari: all of them in every frame took most of a phone's frame. The aircraft's own displays do not
 * refresh faster. A phone shows only their upper edge; its PANEL and MAP views draw on the page itself.
 */
const DISPLAY_HZ = { computer: { pfd: 30, nd: 12, upper: 8, lower: 4, standby: 5 }, phone: { pfd: 12, nd: 5, upper: 4, lower: 2, standby: 3 } };

/** Whose turn it is to be drawn: one display in a frame at most, the one that has waited longest for its rate. */
export class DisplayTurns {
  constructor(hz) { this.hz = hz; this.age = {}; this.all(); }
  /** All of them are out of date (power came on, the view came back to the flight deck). */
  all() { for (const k of Object.keys(this.hz)) this.age[k] = 1e3; }
  now(name) { this.age[name] = 1e3; }
  /** @param only the displays that have power */
  next(dt, only = null) {
    let best = null, due = 0.95;           // (a frame is seldom exactly a sixtieth)
    for (const k of Object.keys(this.hz)) { this.age[k] += dt; if (only && !only.includes(k)) continue; const w = this.age[k] * this.hz[k]; if (w >= due) { due = w; best = k; } }
    if (best) this.age[best] = 0;
    return best;
  }
}

export class Cockpit {
  /** @param phone its displays are seen on a phone: fewer redraws */
  /** `atlas`: the forward panels' lettering as a picture on a computer too (its last step is in the screen's own pixels, without four samples: js/world/sharp-screen.js) */
  constructor(camera, { lowDetail = false, phone = false, fine = true, atlas = false } = {}) {
    this.atlas = atlas;
    this.lowDetail = lowDetail; this.fine = fine;
    this.camera = camera;
    this.turns = new DisplayTurns(DISPLAY_HZ[phone ? 'phone' : 'computer']);
    this.fresh = [];                      // the textures drawn in this frame (js/view.js copies them)
    this.group = new THREE.Group();       // attached to the aircraft group
    const eye = AC.pilotEye;
    // cockpit frame centred on the aircraft centreline at eye height
    // the structure sits 0.17 m below the design eye point so the pilot looks
    // over the glareshield at ~17° down (the 737's over-the-nose cut-off angle)
    this.root = new THREE.Group();
    this.root.position.set(0, eye[1] - 0.14, eye[2]);
    this.group.add(this.root);
    this.eyeLocal = new THREE.Vector3(eye[0], 0.14, 0);
    // camera rig: base position + look offsets
    this.camRig = new THREE.Group();
    this.camRig.position.copy(this.eyeLocal);
    this.root.add(this.camRig);
    this.camRig.add(camera);
    camera.position.set(0, 0, 0);
    camera.fov = 70; camera.updateProjectionMatrix();
    this.basePitch = -15 * DEG;
    camera.rotation.set(this.basePitch, 0, 0);
    this.lookDown = 0; this.lookYaw = 0; this.lookPitch = 0;
    // the instrument view (as Microsoft Flight Simulator's): the camera leans in until the captain's
    // navigation display fills the screen; 0 = at the eye, 1 = there
    this.focus = 0;
    this._qLook = new THREE.Quaternion(); this._v = new THREE.Vector3();
    this.shake = new THREE.Vector3();
    this.shakeAmt = 0;
    this.bob = 0; this.bobV = 0; this.lean = 0;   // touchdown jolt (m, m/s) and braking lean (0..1)

    // "Boeing grey" plastics; lit by the hemisphere/sun plus the interior lights below
    const grain = surfaceGrain();
    this.mat = {
      dark: new THREE.MeshStandardMaterial({ color: 0x33383b, roughness: 0.86, metalness: 0.0, bumpMap: grain, bumpScale: 0.0012 }),
      frame: new THREE.MeshStandardMaterial({ color: 0x737e83, roughness: 0.6, metalness: 0.18, bumpMap: grain, bumpScale: 0.0005 }),
      panel: new THREE.MeshStandardMaterial({ color: 0x606a70, roughness: 0.77, bumpMap: grain, bumpScale: 0.0006 }),
      grey: new THREE.MeshStandardMaterial({ color: 0x8a8d94, roughness: 0.7 }),
      white: new THREE.MeshStandardMaterial({ color: 0xe0e0d8, roughness: 0.6 }),
      black: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6 }),
      red: new THREE.MeshStandardMaterial({ color: 0xaa1010, roughness: 0.5 }),
      seat: new THREE.MeshStandardMaterial({ color: 0x2f3450, roughness: 1 }),
      // the windows: a faint tint and a hint of reflection (a sharp glint of the sun off the inside would read as a smudge)
      glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb3d9, transparent: true, opacity: 0.08, roughness: 0.18, specularIntensity: 0.2, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
    };
    this.anchors = {};   // named 3D anchor points (local to root) for the Flight School highlights
    this.buildShell();
    this.buildPanel();
    this.buildPedestal();
    this.buildYokes();
    detailFlightDeck(this);
    this.buildLights();
    this.assetsReady = loadFlightDeck(this);
  }

  box(w, h, d, x, y, z, mat, parent = this.root) {
    const geometry = mat.transparent || Math.min(w, h, d) < 0.012 ? new THREE.BoxGeometry(w, h, d) : rounded(w, h, d);
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z); parent.add(m); return m;
  }

  // ------------------------------------------------------------------ structure
  buildShell() {
    const M = this.mat;
    // floor, side walls, ceiling
    this.box(3.0, 0.05, 3.0, 0, -1.35, 0.3, M.dark);
    for (const s of [-1, 1]) {
      // side wall with the #3 window cut out (z -0.25 .. 0.35, y -0.08 .. 0.58)
      this.box(0.06, 1.32, 3.0, s * 1.42, -0.74, 0.4, M.dark);      // below the windows
      this.box(0.06, 0.42, 3.0, s * 1.42, 0.79, 0.4, M.dark);       // above
      this.box(0.06, 0.66, 1.55, s * 1.42, 0.25, 1.125, M.dark);    // aft of the #3 window
      this.box(0.06, 0.66, 0.13, s * 1.42, 0.25, -0.315, M.dark);   // post between #2 and #3
      const g3 = this.box(0.004, 0.66, 0.6, s * 1.41, 0.25, 0.05, M.glass); void g3;
    }
    // aft bulkhead / door
    this.box(3.0, 2.4, 0.06, 0, -0.2, 1.9, M.dark);
    // overhead panel (sloping) + ceiling
    const oh = this.box(2.2, 0.06, 0.9, 0, 0.72, -0.35, new THREE.MeshStandardMaterial({ map: makeOverheadTexture(), roughness: 0.9 }));
    oh.rotation.x = 0.35;
    this.box(3.0, 0.06, 2.0, 0, 0.98, 0.9, M.dark);
    // windshield frames: the 737 has two raked front panes and angled side panes.
    // Front panes: bottom edge at y=-0.06,z=-1.08; top at y=0.55,z=-0.78
    const rake = Math.atan2(0.30, 0.61);  // tilt of the front panes
    const frame = (w, h, d, x, y, z, rx = 0, ry = 0) => { const f = this.box(w, h, d, x, y, z, M.frame); f.rotation.set(rx, ry, 0); return f; };
    // centre post & outer posts (front)
    frame(0.10, 0.72, 0.06, 0, 0.25, -0.93, -rake);
    frame(0.07, 0.72, 0.06, -0.98, 0.25, -0.93, -rake);
    frame(0.07, 0.72, 0.06, 0.98, 0.25, -0.93, -rake);
    // top and bottom rails
    frame(2.05, 0.08, 0.06, 0, 0.58, -0.78, -rake);
    frame(2.05, 0.06, 0.10, 0, -0.08, -1.09, 0);
    // side panes: from (x=±0.98, z=-1.08) back to (x=±1.42, z=-0.35) — angled ~60°
    for (const s of [-1, 1]) {
      const ang = Math.atan2(0.73, 0.44) * s;
      const g = new THREE.Group(); g.position.set(s * 1.20, 0.25, -0.71); g.rotation.y = -ang + (s > 0 ? Math.PI : 0); this.root.add(g);
      this.box(0.85, 0.08, 0.06, 0, 0.33, 0, M.frame, g);    // top rail
      this.box(0.85, 0.08, 0.06, 0, -0.33, 0, M.frame, g);   // bottom rail
      this.box(0.06, 0.72, 0.06, 0.42, 0, 0, M.frame, g);    // aft post
      // aft side pane (#3) — smaller, flat along the wall
      this.box(0.06, 0.08, 0.6, s * 1.40, 0.58, 0.05, M.frame);
      this.box(0.06, 0.08, 0.6, s * 1.40, -0.08, 0.05, M.frame);
      this.box(0.06, 0.72, 0.06, s * 1.40, 0.25, 0.35, M.frame);
      // glass (very faint)
      const gl = this.box(0.8, 0.66, 0.005, 0, 0, 0, M.glass, g); gl.position.set(0, 0, 0);
      // side console / armrest
      this.box(0.25, 0.08, 1.0, s * 1.22, -0.55, 0.2, M.dark);
    }
    // front glass panes
    for (const s of [-1, 1]) { const gl = this.box(0.9, 0.82, 0.005, s * 0.5, 0.19, -0.93, M.glass); gl.rotation.x = -rake; }
    // nose structure below the windshield (what you see over the glareshield edge): none — the view is outside
    // wipers: pivot at the bottom rail
    this.wipers = [];
    for (const s of [-1, 1]) {
      const piv = new THREE.Group(); piv.position.set(s * 0.55, -0.12, -1.09); piv.rotation.x = -rake; this.root.add(piv);
      const arm = this.box(0.014, 0.55, 0.012, 0, 0.27, 0, M.black, piv);
      void arm;
      this.wipers.push(piv);
    }
    // seats (only the top of the seat back is in view)
    for (const s of [-1, 1]) {
      this.box(0.55, 0.9, 0.6, s * 0.52, -0.95, 0.65, M.seat);
      this.box(0.55, 0.85, 0.16, s * 0.52, -0.25, 0.98, M.seat);
    }
    // glareshield: shelf + lip + MCP face
    // The shelf sits ~0.29 m below the eye with its far edge ~1 m ahead: a ~15° cut-off angle over
    // the nose, so the runway stays in view through the flare (the real 737 is about 17°).
    this.box(2.3, 0.05, 0.30, 0, -0.15, -0.84, M.dark);           // shelf
    this.box(2.3, 0.05, 0.05, 0, -0.175, -0.70, M.dark);          // lip (MCP housing)
    this.box(2.3, 0.16, 0.30, 0, -0.25, -0.83, M.dark);           // underside filler down to the panel
    const mcpTex = makeMCPTexture(); this.mcpTex = mcpTex;
    const mcp = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.05), new THREE.MeshStandardMaterial({ map: mcpTex, roughness: 0.8, emissive: 0xffffff, emissiveMap: mcpTex, emissiveIntensity: 0.25 }));
    mcp.position.set(0, -0.175, -0.674); this.root.add(mcp);
    this.anchors.mcp = new THREE.Vector3(0, -0.175, -0.68);
    this.anchors.windshield = new THREE.Vector3(-0.45, 0.02, -0.95);
  }

  // ------------------------------------------------------------------ main panel
  buildPanel() {
    // the panel plane: top edge y=-0.19 z=-0.72, bottom y=-0.70 z=-0.58 (tilted back ~15°)
    const tilt = Math.atan2(0.14, 0.51);
    this.panelGroup = new THREE.Group();
    this.panelGroup.position.set(0, -0.46, -0.62);
    this.panelGroup.rotation.x = -tilt;   // top edge away from the pilot so the face looks up at the eye
    this.root.add(this.panelGroup);
    const panelTex = makePanelTexture();
    const panel = new THREE.Mesh(rounded(2.3, 0.53, 0.04), new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.8, bumpMap: this.mat.panel.bumpMap, bumpScale: 0.0006, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 0.035 }));
    this.panelGroup.add(panel);
    // kick panel below the main panel down to the floor (closes the view to the outside)
    this.box(2.3, 0.80, 0.06, 0, -1.03, -0.52, this.mat.dark);
    this.box(2.3, 0.10, 0.08, 0, -0.72, -0.56, this.mat.dark);     // panel bottom ledge
    // display units
    this.pfd = new PFD(); this.nd = new ND(); this.upper = new UpperDU(); this.lower = new LowerDU();
    const du = (tex, x, y, size = 0.20) => {
      const bezel = new THREE.Mesh(rounded(size + 0.035, size + 0.035, 0.026, 0.006), this.mat.black);
      bezel.position.set(x, y, 0.025); this.panelGroup.add(bezel);
      const inset = new THREE.Mesh(rounded(size + 0.012, size + 0.012, 0.008, 0.003), this.mat.grey);
      inset.position.set(x, y, 0.034); this.panelGroup.add(inset);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(size, size), displayMaterial(tex));
      screen.position.set(x, y, 0.039); this.panelGroup.add(screen);
      return screen;
    };
    // Captain side: PFD outboard, ND inboard; centre: upper/lower DU; F/O side mirrored (same textures)
    du(this.pfd.tex, -0.70, 0.14); this.ndScreen = du(this.nd.tex, -0.46, 0.14);
    du(this.upper.tex, 0.0, 0.14); du(this.lower.tex, 0.0, -0.10);
    du(this.nd.tex, 0.46, 0.14); du(this.pfd.tex, 0.70, 0.14);
    // standby instruments between ND and centre: attitude (ISFD-style), altimeter, clock
    this.standby = new StandbyInstruments();
    [[-0.30, 0.18], [-0.30, 0.06], [-0.30, -0.06]].forEach(([x, y], i) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20), this.mat.black); b.rotation.x = Math.PI / 2; b.position.set(x, y, 0.03); this.panelGroup.add(b);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.038, 24), new THREE.MeshBasicMaterial({ map: this.standby.tex[i], toneMapped: false })); face.position.set(x, y, 0.041); this.panelGroup.add(face);
    });
    // gear lever (right of the lower DU): a vertical slot with a wheel-shaped handle
    this.gearLever = new THREE.Group(); this.gearLever.position.set(0.30, -0.08, 0.03); this.panelGroup.add(this.gearLever);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.01), this.mat.black); this.gearLever.add(slot);
    this.gearHandle = new THREE.Group(); this.gearLever.add(this.gearHandle);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09), this.mat.grey); stem.position.set(0, 0, 0.045); stem.rotation.x = Math.PI / 2; this.gearHandle.add(stem);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.016, 16), this.mat.white); knob.rotation.z = Math.PI / 2; knob.position.set(0, 0, 0.09); this.gearHandle.add(knob);
    // gear lights next to the lever
    this.gearLights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12), new THREE.MeshBasicMaterial({ color: 0x113311 })); l.position.set(0.36 + (i === 0 ? 0 : (i === 1 ? -0.02 : 0.02)), 0.02 - (i === 0 ? 0 : 0.03), 0.03); this.panelGroup.add(l); this.gearLights.push(l); }
    const lbl = (x, y, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0xcccccc })); m.position.set(x, y, 0.021); this.panelGroup.add(m); };
    lbl(0.30, -0.18, 0.04, 0.006);
    // flap position gauge next to the gear lever (analog, needle)
    this.flapGauge = new THREE.Group(); this.flapGauge.position.set(0.42, -0.12, 0.03); this.panelGroup.add(this.flapGauge);
    const fb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 20), this.mat.black); fb.rotation.x = Math.PI / 2; this.flapGauge.add(fb);
    const ff = new THREE.Mesh(new THREE.CircleGeometry(0.034, 20), new THREE.MeshStandardMaterial({ color: 0x222a33 })); ff.position.z = 0.011; this.flapGauge.add(ff);
    this.flapNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.03, 0.003), this.mat.white); this.flapNeedle.position.set(0, 0.012, 0.014); this.flapGauge.add(this.flapNeedle);
    this.flapNeedlePivot = new THREE.Group(); this.flapNeedlePivot.position.set(0, 0, 0.013); this.flapGauge.add(this.flapNeedlePivot); this.flapNeedlePivot.add(this.flapNeedle); this.flapNeedle.position.set(0, 0.014, 0);
    // anchors (local to root) for onboarding highlights: transform panelGroup-local points
    const toRoot = (x, y) => new THREE.Vector3(x, y, 0.04).applyEuler(this.panelGroup.rotation).add(this.panelGroup.position);
    this.anchors.pfd = toRoot(-0.70, 0.14);
    this.anchors.nd = toRoot(-0.46, 0.14);
    this.anchors.upper = toRoot(0.0, 0.14);
    this.anchors.lower = toRoot(0.0, -0.10);
    this.anchors.gear = toRoot(0.30, -0.08);
    this.anchors.flapGauge = toRoot(0.42, -0.12);
    this.anchors.airspeed = toRoot(-0.79, 0.14);
    this.anchors.altimeter = toRoot(-0.61, 0.14);
    this.anchors.attitude = toRoot(-0.70, 0.16);
  }

  // ------------------------------------------------------------------ pedestal
  buildPedestal() {
    const M = this.mat;
    const ped = new THREE.Group(); ped.position.set(0, -0.62, -0.25); this.root.add(ped);
    this.box(0.46, 0.55, 1.05, 0, -0.30, 0.25, M.dark, ped);         // pedestal body
    this.box(0.46, 0.03, 0.42, 0, -0.02, -0.05, M.grey, ped);        // throttle quadrant top
    // thrust levers: pivot at the quadrant base
    this.throttles = [];
    for (const s of [-1, 1]) {
      const piv = new THREE.Group(); piv.position.set(s * 0.05, -0.02, -0.05); ped.add(piv);
      const lever = this.box(0.03, 0.22, 0.03, 0, 0.11, 0, M.black, piv);
      void lever;
      const knob = this.box(0.05, 0.05, 0.05, 0, 0.23, 0, M.white, piv);
      void knob;
      // reverse lever: small piggy-back lever on top, rotates up when reverse is selected
      const rev = new THREE.Group(); rev.position.set(0, 0.16, -0.02); piv.add(rev);
      this.box(0.02, 0.10, 0.02, 0, 0.05, 0, M.grey, rev);
      this.throttles.push({ piv, rev });
    }
    // speedbrake lever (left of the throttles)
    this.sbLever = new THREE.Group(); this.sbLever.position.set(-0.17, -0.02, -0.02); ped.add(this.sbLever);
    this.box(0.025, 0.16, 0.025, 0, 0.08, 0, M.black, this.sbLever);
    this.box(0.045, 0.03, 0.045, 0, 0.17, 0, M.grey, this.sbLever);
    // flap lever (right): slides along a gated slot
    this.box(0.04, 0.005, 0.30, 0.17, -0.005, 0.05, M.black, ped);
    this.flapLever = new THREE.Group(); this.flapLever.position.set(0.17, -0.02, -0.08); ped.add(this.flapLever);
    this.box(0.02, 0.12, 0.02, 0, 0.06, 0, M.black, this.flapLever);
    this.box(0.035, 0.03, 0.05, 0, 0.13, 0, M.white, this.flapLever);
    // trim wheels either side of the pedestal
    this.trimWheels = [];
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 24), M.frame);
      w.rotation.z = Math.PI / 2; w.position.set(s * 0.245, -0.10, 0.10); ped.add(w);
      // a white stripe so the rotation is visible
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.02, 0.05), M.white); stripe.position.set(0, 0.10, 0); w.add(stripe);
      this.trimWheels.push(w);
    }
    // parking brake, radios (decor)
    this.box(0.02, 0.06, 0.02, -0.12, 0.02, 0.35, M.red, ped);
    this.box(0.36, 0.04, 0.16, 0, 0.0, 0.35, new THREE.MeshStandardMaterial({ color: 0x1a1c22, emissive: 0x223322, emissiveIntensity: 0.4 }), ped);
    this.pedestal = ped;
    this.anchors.throttle = new THREE.Vector3(0, -0.45, -0.30);
    this.anchors.speedbrake = new THREE.Vector3(-0.17, -0.48, -0.27);
    this.anchors.flapLever = new THREE.Vector3(0.17, -0.48, -0.25);
    this.anchors.trim = new THREE.Vector3(-0.245, -0.72, -0.15);
  }

  buildYokes() {
    const M = this.mat;
    this.yokes = [];
    for (const s of [-1, 1]) {
      const col = new THREE.Group(); col.position.set(s * 0.52, -1.3, -0.15); this.root.add(col);
      this.box(0.05, 0.75, 0.05, 0, 0.375, 0, M.black, col);       // column
      const hub = new THREE.Group(); hub.position.set(0, 0.78, 0); col.add(hub);
      this.box(0.10, 0.10, 0.08, 0, 0, 0, M.black, hub);
      // W-shaped wheel: two horns + crossbar
      this.box(0.36, 0.035, 0.035, 0, 0.0, 0, M.black, hub);
      for (const h of [-1, 1]) { const horn = this.box(0.035, 0.16, 0.035, h * 0.19, 0.07, 0, M.black, hub); horn.rotation.z = -h * 0.35; this.box(0.03, 0.06, 0.05, h * 0.23, 0.15, 0.0, M.grey, hub); }
      this.yokes.push({ col, hub });
    }
    this.anchors.yoke = new THREE.Vector3(-0.52, -0.52, -0.15);
    this.anchors.rudder = new THREE.Vector3(-0.52, -1.2, -0.9);
  }

  buildLights() {
    // dome light so the flight deck is readable at night; the DUs are emissive anyway
    this.dome = new THREE.PointLight(0xfff0dd, 1.2, 5, 2);
    this.dome.position.set(0, 0.8, 0.3);
    this.root.add(this.dome);
    // panel flood: far enough back to light the whole panel and the pedestal evenly, as the
    // glareshield's flood strips do (close to the panel a point light makes a bright pool)
    this.flood = new THREE.PointLight(0xffe7c0, 0.5, 3, 2);
    this.flood.position.set(0, -0.12, -0.15);
    this.root.add(this.flood);
  }

  setNight(night, dusk = false) {
    // at night the flood and dome lights are turned well down, as crews fly: a dark flight deck
    // keeps night vision and lets the displays stand out (the panel stays readable, dimmer than by day)
    // Daylight supplies most cabin illumination. Strong warm lamps flattened
    // the modeled panels and gave the neutral source materials a brown cast.
    this.dome.intensity = night ? 0.25 : 0.45;
    this.flood.intensity = night ? 0.25 : 0.12;
    this.letterGlow = night ? 0.5 : dusk ? 0.16 : 0;           // (the lettering is lit from behind)
  }

  // ------------------------------------------------------------------ per frame
  /** The eye: look offsets, shake, and the head sinking under g. */
  updateCamera(st, dt, extra) {
    const look = extra.look || {};
    const targetDown = typeof look.down === 'number' ? look.down : (look.down ? 1 : 0);
    this.lookDown += (targetDown - this.lookDown) * Math.min(1, dt * 6);
    this.lookYaw += ((look.yaw || 0) - this.lookYaw) * Math.min(1, dt * 8);
    this.lookPitch += ((look.pitch || 0) - this.lookPitch) * Math.min(1, dt * 8);
    // shake: g-load deviation, rough ground, touchdown
    const rough = st.onGround ? (st.surface === 'grass' ? 0.02 : 0.004) * Math.min(1, st.groundSpeed / 30) : 0;
    const gdev = Math.abs(st.gLoad - 1) * 0.008;
    this.shakeAmt = Math.max(this.shakeAmt * (1 - dt * 3), rough + gdev + (extra.shake || 0));
    const sh = this.shakeAmt;
    // a rumble, not static: the shake eases towards a new random offset about 25 times a second
    const follow = Math.min(1, dt * 25);
    this.shake.x += ((Math.random() - 0.5) * sh - this.shake.x) * follow;
    this.shake.y += ((Math.random() - 0.5) * sh - this.shake.y) * follow;
    this.camera.position.copy(this.shake);
    // head moves slightly under lateral/vertical acceleration (feels heavy)
    this.camera.position.y -= clamp((st.gLoad - 1) * 0.02, -0.04, 0.04);
    // the touchdown's jolt: the head drops and settles (a damped spring, kicked by jolt())
    const h = Math.min(dt, 0.05);
    this.bobV += (-140 * this.bob - 11 * this.bobV) * h; this.bob += this.bobV * h;
    this.camera.position.y += clamp(this.bob, -0.06, 0.03);
    // braking and reverse thrust: the body leans into the straps as the aircraft slows on the runway
    let lean = 0;
    if (dt > 0 && st.onGround && this._gs !== undefined) lean = clamp((this._gs - st.groundSpeed) / dt / 4, 0, 1);   // 1 at 0.4 g
    this._gs = st.groundSpeed;
    this.lean += (lean - this.lean) * Math.min(1, dt * 2.5);
    this.camera.position.z -= this.lean * 0.035;
    const base = extra.viewPitch === undefined ? this.basePitch : extra.viewPitch;
    this.camera.rotation.set(base - this.lookDown * (extra.panelTilt ?? 40 * DEG) + this.lookPitch - this.lean * 0.9 * DEG, this.lookYaw, 0, 'YXZ');
    // The instrument view: ease from the eye to the selected display in 0.45 s.
    const step = Math.min(dt, 0.1) / 0.45;
    this.focus = extra.focus ? Math.min(1, this.focus + step) : Math.max(0, this.focus - step);
    if (this.focus === 0) { this.camRig.position.copy(this.eyeLocal); return; }
    const s = this.focus * this.focus * (3 - 2 * this.focus);
    const p = this.displayFocusPose(extra.focusFov || 30, extra.focusFrame || { h: 0.7, cx: 0.5, cy: 0.5 });
    this.camRig.position.lerpVectors(this.eyeLocal, p.pos, s);
    this._qLook.copy(this.camera.quaternion);
    this.camera.quaternion.slerpQuaternions(this._qLook, p.quat, s);
    this.camera.position.multiplyScalar(1 - s);         // no shake or head bob once leaning in
  }

  /**
   * The camera's pose (in the flight deck's frame) looking square at the selected display so its
   * screen fills `frame.h` of the view's height, centred `frame.cx` of the way across and `frame.cy`
   * of the way down, at a vertical field of view of `fovDeg`.
   */
  displayFocusPose(fovDeg, frame) {
    const screen = this.focusDisplay === 'pfd' ? this.pfdScreen : this.ndScreen;
    screen.updateWorldMatrix(true, false); this.root.updateWorldMatrix(true, false);
    const transform = this.root.matrixWorld.clone().invert().multiply(screen.matrixWorld);
    const c = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
    transform.decompose(c, q, scale);
    const size = screen.geometry.parameters.height * scale.y;
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const t = Math.tan(fovDeg * DEG / 2);
    const d = size / (frame.h * 2 * t);                 // the view is 2 d t high at the screen
    const side = new THREE.Vector3().crossVectors(up, n);
    // raise the eye to show the screen lower, move it left to show the screen further right
    const pos = c.clone().addScaledVector(n, d).addScaledVector(up, (frame.cy - 0.5) * 2 * d * t).addScaledVector(side, -((frame.cx === undefined ? 0.5 : frame.cx) - 0.5) * 2 * d * t * this.camera.aspect);
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, n));
    return { pos, quat };
  }

  ndScreenRect(width, height) { return this.displayScreenRect(this.ndScreen,width,height); }

  /** A fitted display's projected bounds in CSS pixels. */
  displayScreenRect(m, width, height) {
    if (!m) return null;
    m.updateWorldMatrix(true, false);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const h = m.geometry.parameters.height / 2, w = m.geometry.parameters.width / 2;
    for (const [x, y] of [[-w, -h], [w, -h], [w, h], [-w, h]]) {
      const v = this._v.set(x, y, 0); m.localToWorld(v); v.project(this.camera);
      const px = (v.x + 1) / 2 * width, py = (1 - v.y) / 2 * height;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /** Where the moving parts that cast a shadow stand (rad, m), as a list of numbers: js/world/static-batch.js CabinShadow. */
  levers() { return [...this.yokes.map((y) => y.col), ...this.throttles.map((t) => t.piv), this.sbLever, this.flapLever, this.gearLever].filter(Boolean); }
  movingParts() {
    const p = this._parts = this._parts || []; let n = 0;
    for (const t of this.throttles) { p[n++] = t.piv.rotation.x; p[n++] = t.rev.rotation.x; }
    for (const y of this.yokes) { p[n++] = y.col.rotation.x; p[n++] = y.hub.rotation.z * 0.4; }
    p[n++] = this.sbLever.rotation.x; p[n++] = this.flapLever.rotation.x; p[n++] = this.flapLever.position.z; p[n++] = this.gearHandle.position.y;
    p.length = n;
    return p;
  }

  /**
   * Per frame: the camera, then the levers, yokes and displays.
   * @param st aircraft state
   * @param input aircraft input
   * @param dt seconds
   * @param extra { look: {yaw,pitch,down}, fd, targetSpeed, papi, checklist, gaMode, rain,
   *   hidden: the head-up view, where none of the flight deck is drawn (only the camera moves),
   *   viewPitch: how far below the nose the eye looks (rad; default the cockpit's −15°, which shows the panel) }
   */
  update(st, input, dt, extra = {}) {
    this.updateCamera(st, dt, extra);
    if(this.windshield){
      this.windshield.viewVisible=!extra.hidden&&this.focus<1;
      this.windshield.update(dt,!!extra.rain,st.groundSpeed,extra.daylight??1);
    }
    this.fresh.length = 0;
    if (extra.hidden) { this.turns.all(); return; }
    // levers
    this.throttles.forEach((t) => {
      t.piv.rotation.x = 0.55 - input.throttle * 1.1;
      // the reverse levers: up to the interlock at reverse idle, all the way aft at max reverse
      t.rev.rotation.x = -st.reverser * (0.7 + 0.5 * (input.reverse && input.reverseLevel !== undefined ? input.reverseLevel : 1));
    });
    this.sbLever.rotation.x = 0.5 - st.speedbrake * 0.9 - (input.speedbrakeArmed ? 0.12 : 0);
    if(this.flapLever.userData.rotaryGate){
      this.flapLever.rotation.x = -0.35 + input.flapIndex * 0.14;
    }else{
      this.flapLever.position.z = -0.08 + (input.flapIndex / 5) * 0.26;
      this.flapLever.rotation.x = -0.2;
    }
    this.gearHandle.position.y = input.gearDown ? -0.05 : 0.05;
    const dead = !!extra.power && !extra.power.standby;      // no battery: nothing on the flight deck is lit
    this.gearLights.forEach((l) => l.material.color.set(dead ? 0x0a120a : st.gearDown ? 0x33ff55 : (st.gearInTransit ? 0xff3030 : 0x113311)));
    this.flapNeedlePivot.rotation.z = -(st.flapDeg / 40) * 2.4;
    // trim wheels spin when the trim moves
    const dTrim = st.trim - (this._lastTrim === undefined ? st.trim : this._lastTrim); this._lastTrim = st.trim;
    this.trimWheels.forEach((w) => { w.rotation.x += dTrim * 4; });
    // yokes
    this.yokes.forEach((y) => { y.col.rotation.x = -input.pitch * 0.14; y.hub.rotation.z = -input.roll * 1.1; });
    // wipers
    if (!this.windshield) {
      if (extra.rain) { this.wiperT = (this.wiperT || 0) + dt * 2.2; const a = (Math.sin(this.wiperT) * 0.5 + 0.5) * 1.1; this.wipers[0].rotation.z = 1.25 - a; this.wipers[1].rotation.z = -1.25 + a; }
      else { this.wipers[0].rotation.z = 1.25; this.wipers[1].rotation.z = -1.25; }
    }
    const glow = extra.power && !extra.power.displays ? 0 : this.letterGlow || 0; if (glow !== this._glow) { this._glow = glow; for (const m of this.lettering || []) m.emissiveIntensity = glow; }
    // without AC power the displays are dark (the full procedures, js/systems.js); the standby
    // instruments run from the battery
    if (extra.power && !extra.power.displays) {
      if (!this._dark) {
        this._dark = true;
        for (const d of [this.pfd, this.nd, this.upper, this.lower]) { d.ctx.fillStyle = '#020304'; d.ctx.fillRect(0, 0, d.canvas.width, d.canvas.height); d.tex.needsUpdate = true; }
      }
      if (extra.power.standby) { this._deadStandby = false; if (this.turns.next(dt, ['standby'])) this.standby.draw(st); }
      else if (!this._deadStandby) { this._deadStandby = true; this.standby.blank(); }
      if (this._mcpKey !== 'dark') { this._mcpKey = 'dark'; this.mcpTex.userData.draw({ ias: '', hdg: '', alt: '', vs: '', crs: '' }); }   // the windows need AC power
      return;
    }
    if (this._dark) { this._dark = false; this.turns.all(); }
    // displays, in turn
    this.pfd.fdEnabled = !!extra.fd;
    if (extra.fd) this.pfd.fd = extra.fd;
    const efisKey = extra.efis ? `${extra.efis.mode}|${extra.efis.range}|${extra.efis.auto}` : '';
    if (efisKey !== this._efisKey) { this._efisKey = efisKey; this.turns.now('nd'); }   // turned by the pilot: shown at once
    const turn = this.turns.next(dt);
    if (turn === 'pfd') this.pfd.draw(st, extra);
    else if (turn === 'nd') this.nd.draw(st, extra.efis, extra.nd);
    else if (turn === 'upper') this.upper.draw(st, extra);
    else if (turn === 'lower') this.lower.draw(st, extra);
    else if (turn === 'standby') this.standby.draw(st);
    if (turn) { const t = this[turn].tex; if (Array.isArray(t)) this.fresh.push(...t); else this.fresh.push(t); }
    // Native-resolution vector redraw only while the phone's PANEL view is open.
    // Reuse exactly the same state, FD and annunciations as the fitted 3D display.
    if (this.pfdTarget) {
      const {g,scale} = this.pfdTarget;
      g.setTransform(scale,0,0,scale,0,0);
      this.pfd.draw(st,extra,g);
    }
    // MCP windows: what the autoland has selected; flown by hand, the speed for the flap setting,
    // the runway heading and the missed-approach altitude
    const mcp = extra.mcp || { spd: commandSpeed(input, st), hdg: RUNWAY.headingDeg, alt: 3000 };
    const mcpKey = `${mcp.spd}|${mcp.hdg}|${mcp.alt}`, course = RUNWAY.headingDeg % 360;
    if (mcpKey !== this._mcpKey || course !== this._course) { this._mcpKey = mcpKey; this._course = course; this.mcp = mcp; this.mcpTex.userData.draw({ ias: String(mcp.spd), hdg: String(mcp.hdg % 360).padStart(3, '0'), alt: String(mcp.alt), vs: '', crs: String(course).padStart(3, '0') }); }
    // the EFIS panels' mode selector and range knob turn to what is selected
    if (this.efisKnobs && extra.efis) {
      const e = extra.efis, range = e.auto ? this.nd.last && this.nd.last.range : e.range;
      const modeA = ({ APP: -0.5, MAP: 0, PLN: 0.5 })[e.mode] || 0, rangeA = (ND_RANGES.indexOf(range) - 2.5) * 0.4;
      for (const k of this.efisKnobs.mode) k.rotation.z = -modeA;
      for (const k of this.efisKnobs.range) k.rotation.z = -rangeA;
    }
  }

  /** World-space position of the pilot's eye. */
  eyeWorld(target) {
    return this.camera.getWorldPosition(target);
  }

  /** Project a named anchor to screen coordinates (px). */
  anchorScreen(name, renderer) {
    const a = this.anchors[name]; if (!a) return null;
    const v = a.clone(); this.root.localToWorld(v); v.project(this.camera);
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, visible: v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 };
  }
}

/** Three small round standby instruments drawn on canvases: attitude with speed/altitude, altimeter, clock. */
class StandbyInstruments {
  /** Unpowered: dark faces. */
  blank() { for (let i = 0; i < 3; i++) { this.ctx[i].fillStyle = '#050607'; this.ctx[i].fillRect(0, 0, 96, 96); this.tex[i].needsUpdate = true; } }
  constructor() {
    this.canvas = []; this.ctx = []; this.tex = [];
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.canvas.push(c); this.ctx.push(c.getContext('2d')); this.tex.push(t);
    }
    this.draw({ pitch: 0, roll: 0, ias: 0, alt: 0, time: 0 });
  }
  draw(st) {
    const DEG = Math.PI / 180;
    // attitude
    let g = this.ctx[0]; g.save(); g.clearRect(0, 0, 96, 96);
    g.translate(48, 48); g.rotate(-st.roll); const py = clamp(st.pitch / DEG, -30, 30) * 1.6;
    g.fillStyle = '#2f7fe0'; g.fillRect(-70, -70 + py, 140, 70); g.fillStyle = '#8a5a2a'; g.fillRect(-70, py, 140, 70);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-40, py); g.lineTo(40, py); g.stroke();
    for (const d of [-10, 10, -20, 20]) { const yy = py - d * 1.6; g.beginPath(); g.moveTo(-12, yy); g.lineTo(12, yy); g.stroke(); }
    g.restore();
    g.strokeStyle = '#ffd23a'; g.lineWidth = 3; g.beginPath(); g.moveTo(22, 48); g.lineTo(38, 48); g.lineTo(44, 54); g.lineTo(48, 48); g.lineTo(52, 54); g.lineTo(58, 48); g.lineTo(74, 48); g.stroke();
    g.fillStyle = '#000'; g.fillRect(2, 38, 24, 14); g.fillRect(70, 38, 24, 14);
    g.fillStyle = '#fff'; g.font = 'bold 11px monospace'; g.textAlign = 'center'; g.fillText(Math.round(st.ias), 14, 49); g.fillText(Math.round(st.alt / 0.3048 / 10) * 10, 82, 49);
    // altimeter (one turn per 1000 ft)
    g = this.ctx[1]; g.clearRect(0, 0, 96, 96); g.fillStyle = '#10141c'; g.fillRect(0, 0, 96, 96);
    g.strokeStyle = '#ddd'; g.lineWidth = 1.5; g.fillStyle = '#ddd'; g.font = '9px monospace'; g.textAlign = 'center';
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2; g.beginPath(); g.moveTo(48 + Math.cos(a) * 40, 48 + Math.sin(a) * 40); g.lineTo(48 + Math.cos(a) * 34, 48 + Math.sin(a) * 34); g.stroke(); g.fillText(i, 48 + Math.cos(a) * 27, 48 + Math.sin(a) * 27 + 3); }
    const altFt = st.alt / 0.3048; const a1 = (altFt % 1000) / 1000 * Math.PI * 2 - Math.PI / 2; const a2 = (altFt % 10000) / 10000 * Math.PI * 2 - Math.PI / 2;
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(48, 48); g.lineTo(48 + Math.cos(a1) * 36, 48 + Math.sin(a1) * 36); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.moveTo(48, 48); g.lineTo(48 + Math.cos(a2) * 22, 48 + Math.sin(a2) * 22); g.stroke();
    g.fillStyle = '#000'; g.fillRect(30, 58, 36, 13); g.fillStyle = '#fff'; g.font = 'bold 10px monospace'; g.fillText(Math.round(altFt / 20) * 20, 48, 68);
    // clock (elapsed flight time)
    g = this.ctx[2]; g.clearRect(0, 0, 96, 96); g.fillStyle = '#10141c'; g.fillRect(0, 0, 96, 96);
    g.strokeStyle = '#ccc'; g.lineWidth = 1.5;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.moveTo(48 + Math.cos(a) * 40, 48 + Math.sin(a) * 40); g.lineTo(48 + Math.cos(a) * 35, 48 + Math.sin(a) * 35); g.stroke(); }
    const t = st.time || 0; const am = (t / 60 / 60) * Math.PI * 2 - Math.PI / 2, as = (t % 60) / 60 * Math.PI * 2 - Math.PI / 2;
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(48, 48); g.lineTo(48 + Math.cos(am) * 28, 48 + Math.sin(am) * 28); g.stroke();
    g.strokeStyle = '#ff5533'; g.lineWidth = 1; g.beginPath(); g.moveTo(48, 48); g.lineTo(48 + Math.cos(as) * 36, 48 + Math.sin(as) * 36); g.stroke();
    g.fillStyle = '#fff'; g.font = '9px monospace'; g.textAlign = 'center'; g.fillText(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`, 48, 80);
    for (const tx of this.tex) tx.needsUpdate = true;
  }
}
