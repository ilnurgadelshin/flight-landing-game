// ---------------------------------------------------------------------------
// Aircraft flight model: 6-DOF rigid body (cannon-es) driven by tabulated
// aerodynamic coefficients (js/physics/aero.js), two engines with spool
// dynamics, thrust lapse and their own thrust lines (js/physics/engines.js),
// and a spring/damper landing gear with a tyre friction model.
//
// Runs at a fixed rate (PHYSICS_HZ) via `step(dt)`; the caller accumulates
// frame time and calls step() as many times as needed — rendering never
// affects the integration.
//
// It knows nothing about runways or instruments: after each step it publishes its dynamic state
// (this.state) and passes it to an optional `derive(state, aircraft)` hook, through which the
// Simulation adds the approach geometry (js/avionics.js).
// ---------------------------------------------------------------------------
import * as CANNON from 'cannon-es';
import { AIRCRAFT as AC, KTS, DEG, G, PHYSICS_DT } from '../config.js';
import { TERRAIN } from './terrain.js';
import { aeroCoefficients, alphaForLift, flapValue } from './aero.js';
import { engineThrust, n1ForThrust, n1ThrustFraction } from './engines.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sign = (v) => (v < 0 ? -1 : 1);

// Pre-allocated temporaries
const _v1 = new CANNON.Vec3();
const _v2 = new CANNON.Vec3();
const _v3 = new CANNON.Vec3();
const _v4 = new CANNON.Vec3();
const _v5 = new CANNON.Vec3();
const _q1 = new CANNON.Quaternion();
const _aero = { CL: 0, CD: 0, Cm: 0 };

// Height of the CG above the ground with the gear extended and compressed
// under static load. Used as the radio-altimeter datum.
export const CG_HEIGHT_ON_GROUND = 3.3;
// the simplified engine start: the starter's motoring, then the run-up to idle (seconds, N1 fraction)
const START = { motorS: 14, motorN1: 0.06, motorTau: 4, runUpTau: 6 };
// fuel flow per engine (kg/s): ground idle, and take-off thrust
const FUEL = { idle: 0.11, rated: 1.22 };
// taxi steering: the tiller's nosewheel angle, limited so a turn stays within this lateral acceleration
const TILLER = { maxDeg: 65, lateralAccel: 0.6, rateDeg: 20, wheelbase: 14.8 };

export class Aircraft {
  /**
   * @param {object} opts { atmosphere, terrain, derive }
   */
  constructor(opts) {
    this.atmosphere = opts.atmosphere;
    this.terrain = opts.terrain || TERRAIN;
    this.derive = opts.derive || null;   // adds derived fields to each published state
    this.time = 0;

    // ----- cannon world --------------------------------------------------
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -G, 0) });
    // cannon-es bounds each friction impulse by mu * |frictionGravity| * mass
    // PER STEP. For a 62 t body at 120 Hz the default (|g|) would allow a 35 g
    // deceleration; scale it to the physically meaningful mu * m * g * dt.
    world.frictionGravity = new CANNON.Vec3(0, G * PHYSICS_DT * 0.6, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.solver.iterations = 12;
    world.defaultContactMaterial.friction = 0.5;
    world.defaultContactMaterial.restitution = 0.0;
    world.defaultContactMaterial.contactEquationStiffness = 1.5e7;
    world.defaultContactMaterial.contactEquationRelaxation = 4;
    this.world = world;

    const groundMat = new CANNON.Material('ground');
    const hullMat = new CANNON.Material('hull');
    // the engine only keeps the hull out of the ground; its friction would add a fixed limit per
    // contact point (so four touching boxes stopped the aircraft at >1 g), so sliding friction is
    // applied explicitly from the load the hull carries (see hullFriction)
    world.addContactMaterial(new CANNON.ContactMaterial(groundMat, hullMat, {
      friction: 0.0, restitution: 0.0, contactEquationStiffness: 1.5e7, contactEquationRelaxation: 4,
    }));

    const ground = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Plane() });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0); // plane normal +Y
    world.addBody(ground);
    this.groundBody = ground;

    this.mass = AC.mass;   // kg: the landing weight unless a departure sets its own (setMass)
    this.fuel = null;      // kg of fuel, where a flight burns it (setFuel): the weight then falls with it
    const body = new CANNON.Body({ mass: AC.mass, material: hullMat });
    this.hullShapes = {};
    for (const [name, h] of Object.entries(AC.hull)) {
      const shape = new CANNON.Box(new CANNON.Vec3(h.half[0], h.half[1], h.half[2]));
      shape.hullName = name;
      body.addShape(shape, new CANNON.Vec3(h.pos[0], h.pos[1], h.pos[2]));
      this.hullShapes[name] = shape;
    }
    // Override the inertia with realistic airliner values.
    // cannon local: X = pitch axis, Y = yaw axis, Z = roll axis
    body.inertia.set(AC.inertia.pitch, AC.inertia.yaw, AC.inertia.roll);
    body.invInertia.set(1 / AC.inertia.pitch, 1 / AC.inertia.yaw, 1 / AC.inertia.roll);
    body.updateInertiaWorld(true);
    body.linearDamping = 0;
    body.angularDamping = 0;
    body.allowSleep = false;
    world.addBody(body);
    this.body = body;

    // hull contact tracking (belly / tail / wing / nacelle strikes)
    this.hullContacts = new Set();
    this.hullContactImpulse = 0;
    this._hullTouching = false;
    this._hullTouchTimer = 0;
    // (hull contacts are collected from world.contacts after every step; the
    // 'collide' event only fires when a contact pair first appears)

    // ----- pilot inputs (all -1..1 or 0..1) --------------------------------
    this.input = {
      pitch: 0,       // +1 = nose up command (pull)
      roll: 0,        // +1 = roll right
      yaw: 0,         // +1 = nose right (right rudder)
      throttle: 0,    // 0..1 lever position
      brake: 0,       // 0..1
      reverse: false,
      reverseLevel: 1, // with reverse selected: 0 reverse idle .. 1 max reverse
      speedbrake: 0,  // 0..1 lever
      speedbrakeArmed: false,
      gearDown: true,
      flapIndex: 0,   // detent index
      trim: 0,        // degrees of stabiliser trim (+ = nose up)
      autobrake: 0,   // 0 off, 1,2,3, 4 = MAX
      parkingBrake: false,
    };

    // ----- internal state ---------------------------------------------------
    this.surfaces = { elevator: 0, aileron: 0, rudder: 0 }; // radians, actual positions
    // engine 1 (left) and engine 2 (right), each with its thrust line's distance from the centreline
    this.engines = [-1, 1].map((side) => ({ n1: AC.engines.idleN1, thrust: 0, failed: false, running: true, starting: false, startT: 0, x: side * AC.engines.lateralArm }));
    this.tow = null;   // a tug moving the aircraft: { vx, vz, headingRate } (m/s, rad/s clockwise seen from above)
    this.reverserPos = 0;         // 0 stowed .. 1 deployed
    this.flapDeg = 0;
    this.gearPos = 1;             // 0 up .. 1 down & locked
    this.speedbrakePos = 0;       // actual panel position 0..1
    this.gear = {
      nose: this.makeGear('nose', AC.gear.nose),
      left: this.makeGear('left', AC.gear.left),
      right: this.makeGear('right', AC.gear.right),
    };
    this.wind = [0, 0, 0];
    this.state = this.emptyState();
    this.resetDamage();
    this.events = [];             // physics-level events (touchdown, bounce, strikes)
    this.stallWarning = false;
    this.stalled = false;
    this.airborne = true;
    this.airborneTime = 100;
    this.groundTime = 0;
    this.touchdown = null;        // record of the first touchdown
    this.landingRollDistance = 0;
    this.maxG = 1;
    this.skidding = false;
    this.brakeApplied = 0;
    this.brakeTemp = 0;
    this._gFilt = 1;
    this._lastVy = undefined;
    this._bounces = 0;
    this._brakePower = 0;
    this.autoTrim = true;
    this._holdT = 0;
  }

  makeGear(name, cfg) {
    return {
      name, cfg,
      pos: new CANNON.Vec3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      compression: 0, compressionRate: 0, load: 0, onGround: false, contactPoint: new CANNON.Vec3(),
      surface: 'grass', steer: 0, collapsed: false, wasOnGround: false, skid: false,
    };
  }

  resetDamage() {
    this.damage = { gearCollapsed: false, collapsedGear: [], tailStrike: false, wingStrike: false,
      engineStrike: false, bellyContact: false, hardLanding: false, destroyed: false, overstress: false, notes: [] };
  }

  emptyState() {
    return {
      x: 0, y: 0, z: 0, alt: 0, agl: 0, terrainH: 0,
      vx: 0, vy: 0, vz: 0, vs: 0, groundSpeed: 0,
      pitch: 0, roll: 0, heading: 0,
      p: 0, q: 0, r: 0,
      ias: 0, tas: 0, tasKts: 0, alpha: 0, beta: 0, mach: 0,
      track: 0, gamma: 0, gLoad: 1,
      n1: [0, 0], thrust: 0, engineThrust: [0, 0], engineFailed: [false, false], engineRunning: [true, true], engineStarting: [false, false], parkingBrake: false, towed: false, flapDeg: 0, flapIndex: 0, gearPos: 1, gearDown: true, gearInTransit: false,
      speedbrake: 0, speedbrakeArmed: false, reverser: 0, reverseSelected: false, trim: 0,
      elevator: 0, aileron: 0, rudder: 0, throttle: 0, brake: 0, autobrake: 0,
      onGround: false, wheelsOnGround: 0, mainsOnGround: false, noseOnGround: false,
      surface: 'grass', anyOnRunway: false, skidding: false, brakeTemp: 0,
      quat: [0, 0, 0, 1],
      windDirDeg: 0, windKts: 0, headwind: 0, crosswind: 0,
      stallWarning: false, stalled: false, aStallDeg: 13,
      CL: 0, CD: 0, qbar: 0, gearCollapsed: false, destroyed: false, time: 0,
      gearLoads: [0, 0, 0], gearCompression: [0, 0, 0], noseSteer: 0,
    };
  }

  // ----- placement -----------------------------------------------------------
  /** Place the aircraft at a position with heading (deg), speed (kts), config. */
  place({ x, y, z, headingDeg, iasKts, flapIndex = 4, gearDown = true, throttle = 'trim', gammaDeg = 0, onGround = false, enginesRunning = true }) {
    const b = this.body;
    b.position.set(x, y, z);
    b.velocity.set(0, 0, 0);
    b.angularVelocity.set(0, 0, 0);
    b.force.set(0, 0, 0);
    b.torque.set(0, 0, 0);
    this.time = 0;
    this.input.pitch = this.input.roll = this.input.yaw = 0;
    this.input.flapIndex = flapIndex;
    this.flapDeg = AC.flapDetents[flapIndex];
    this.input.gearDown = gearDown;
    this.gearPos = gearDown ? 1 : 0;
    this.input.throttle = throttle;
    this.input.speedbrake = 0;
    this.input.speedbrakeArmed = false;
    this.input.reverse = false;
    this.input.reverseLevel = 1;
    this.input.brake = 0;
    this.input.parkingBrake = false;
    this.tow = null; this.noseSteer = 0;
    this.tillerAssist = false;   // set for a departure's ground handling; off again once airborne
    this.systems = null;         // the aircraft's systems, where a flight models them (js/systems.js)
    this.fuel = null; this.fuelFlow = 0;
    this.reverserPos = 0;
    this.speedbrakePos = 0;
    this.surfaces.elevator = this.surfaces.aileron = this.surfaces.rudder = 0;
    this.resetDamage();
    for (const g of Object.values(this.gear)) { g.collapsed = false; g.compression = 0; g.onGround = false; g.wasOnGround = false; g.load = 0; }
    this.events.length = 0;
    this.landingTouches = [];   // gear contacts of the landing, kept for the debrief (events are consumed by the game)
    this.touchdown = null;
    this.landingRollDistance = 0;
    this.airborne = !onGround;
    this.airborneTime = onGround ? 0 : 100;
    this.groundTime = 0;
    this.maxG = 1;
    this._gFilt = 1;
    this._lastVy = undefined;
    this._bounces = 0;
    this.hullContacts.clear();
    this.hullContactImpulse = 0;
    this._hullTouching = false;
    this.brakeTemp = 0;
    this.stallWarning = false; this.stalled = false;
    this._rto = false; this._mainsGroundT = 0; this._abInt = 0; this._lastGs = undefined; this._sbUpOnGround = false; this._holdT = 0; this._holdSign = 0;

    const psi = headingDeg * DEG;
    const rho = this.atmosphere.density(y);
    const tas = iasKts * KTS / Math.sqrt(rho / 1.225);   // the start speed is an indicated airspeed
    // angle of attack, thrust and stabiliser trim for equilibrium on this flight path
    const E = AC.engines, flapDeg = AC.flapDetents[flapIndex];
    const trim = onGround ? null : this.trimFor({ alt: y, tas, gamma: gammaDeg * DEG, flapDeg, gearDown,
      n1: throttle === 'trim' ? null : lerp(E.idleN1, 1, throttle) });
    const alpha = onGround ? 0 : trim.alpha;
    const theta = onGround ? 0 : gammaDeg * DEG + alpha;
    const qYaw = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -psi);
    const qPitch = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(1, 0, 0), theta);
    b.quaternion.copy(qYaw.mult(qPitch));
    const wind = this.atmosphere.meanWind(y, [0, 0, 0]);
    const cg = Math.cos(gammaDeg * DEG);
    const dirX = Math.sin(psi) * cg, dirZ = -Math.cos(psi) * cg, dirY = Math.sin(gammaDeg * DEG);
    if (onGround) b.velocity.set(0, 0, 0);
    else b.velocity.set(dirX * tas + wind[0], dirY * tas + wind[1], dirZ * tas + wind[2]);
    const n1 = onGround ? lerp(E.idleN1, 1, throttle === 'trim' ? 0 : throttle) : trim.n1;
    if (throttle === 'trim') this.input.throttle = clamp((n1 - E.idleN1) / (1 - E.idleN1), 0, 1);
    this.input.trim = onGround ? 0 : clamp(trim.trimDeg, -AC.controls.maxTrimDeg, AC.controls.maxTrimDeg);
    const thrust = onGround ? 0 : trim.thrust;
    for (const e of this.engines) { e.n1 = enginesRunning ? n1 : 0; e.thrust = enginesRunning ? thrust / E.count : 0; e.failed = false; e.running = enginesRunning; e.starting = false; e.startT = 0; e.manualStart = false; }
    const wv = onGround ? 0 : tas;
    this.updateState(0, { tas: wv, totalThrust: thrust, alpha, wind });
  }

  /**
   * Steady straight flight on a path angle gamma (rad) at a true airspeed: the angle of attack,
   * the thrust (and its N1) and the stabiliser trim that balance lift, drag and pitching moment,
   * from the same tables and engines as step(). With an N1 given, the thrust is that N1's and
   * only lift and moment are balanced.
   */
  trimFor({ alt, tas, gamma, flapDeg, gearDown, n1 = null }) {
    const A = AC.aero, E = AC.engines, c = { CL: 0, CD: 0, Cm: 0 };
    const qS = Math.max(0.5 * this.atmosphere.density(alt) * tas * tas * AC.wingArea, 1);
    const mach = tas / this.atmosphere.speedOfSound(alt), pr = this.atmosphere.pressureRatio(alt);
    const W = this.mass * G;
    let thrust = n1 === null ? 0 : E.count * engineThrust(n1, mach, pr, E), alpha = 0;
    for (let k = 0; k < 20; k++) {
      // the thrust line is along the body axis: alpha above the flight path
      alpha = alphaForLift((W * Math.cos(gamma) - thrust * Math.sin(alpha)) / qS, flapDeg);
      aeroCoefficients(alpha, flapDeg, c);
      if (n1 === null) {
        const CD = c.CD + A.dCD_gear * (gearDown ? 1 : 0) + A.K * c.CL * c.CL;
        thrust = Math.max(0, (qS * CD + W * Math.sin(gamma)) / Math.cos(alpha));
      }
    }
    if (n1 === null) n1 = n1ForThrust(thrust / E.count, mach, pr, E);
    // the stabiliser holds the pitching moment, the thrust's (its line is below the CG) included:
    // Cm + Cmde * (-trim) = 0
    const Cm = c.Cm + thrust * (-E.thrustArmY) / (qS * AC.chord);
    return { alpha, thrust, n1, trimDeg: Cm / A.Cmde / DEG };
  }

  /** Fail an engine (0 = left, 1 = right), or restore it: it winds down to a windmilling fan. */
  setEngineFailed(index, failed = true) { this.engines[index].failed = failed; }

  /**
   * Fuel on board (kg), burned from here on: each running engine uses FUEL.idle kg/s at idle and
   * FUEL.rated at take-off thrust (a CFM56-7B26's, about 0.11 and 1.22 kg/s), in between with its
   * thrust. The weight falls with it, and the engines stop when it is gone.
   */
  setFuel(kg) { this.fuel = kg; this.state.fuel = kg; this._fuelMass = this.mass; }

  /** The aircraft's weight (kg): a departure's take-off weight. The inertia scales with it. */
  setMass(kg) {
    const b = this.body, k = kg / AC.mass, I = AC.inertia;
    this.mass = kg; b.mass = kg; b.invMass = 1 / kg;
    b.inertia.set(I.pitch * k, I.yaw * k, I.roll * k); b.invInertia.set(1 / (I.pitch * k), 1 / (I.yaw * k), 1 / (I.roll * k));
    b.updateInertiaWorld(true); this.state.mass = kg;
  }

  /**
   * Start a stopped engine (simplified: one action for the start switch, the fuel lever and the
   * monitoring). The starter turns the fan for START.motorS seconds, the engine lights off and
   * runs up to idle: about 35 s in all. An 'engineStable' event follows.
   */
  startEngine(index) {
    const e = this.engines[index];
    if (e.running || e.starting || e.failed) return false;
    e.starting = true; e.startT = 0;
    this.events.push({ t: this.time, type: 'engineStart', engine: index });
    return true;
  }

  /** Stop a running engine (the start lever to CUTOFF): the fan runs down. */
  stopEngine(index) {
    const e = this.engines[index];
    if (!e.running && !e.starting) return false;
    e.running = false; e.starting = false; e.manualStart = false;
    return true;
  }

  // ----- main fixed step ---------------------------------------------------------
  step(dt) {
    this.time += dt;
    const b = this.body;
    const inp = this.input;
    const E = AC.engines;
    const A = AC.aero;

    // --- control surfaces follow the inputs with an actuator lag
    const kS = 1 - Math.exp(-AC.controls.surfaceRate * dt);
    // pitch input +1 = nose up = elevator trailing edge UP = negative elevator angle (aero convention)
    const elevatorCmd = -inp.pitch * AC.controls.maxElevatorDeg * DEG;
    const aileronCmd = inp.roll * AC.controls.maxAileronDeg * DEG;
    this.surfaces.elevator += (elevatorCmd - this.surfaces.elevator) * kS;
    this.surfaces.aileron += (aileronCmd - this.surfaces.aileron) * kS;
    // rudder: pilot + yaw damper (uses the previous step's yaw rate).
    // Aero convention: positive rudder = trailing edge LEFT = nose-left moment
    // (Cndr < 0), so right pedal (yaw input +1) commands a negative deflection.
    // The damper deflects the rudder to oppose the yaw rate.
    // the yaw damper also works on the ground (it is engaged whenever it is switched on), which
    // gives the roll-out the directional damping a real aircraft has
    const yawDamper = AC.controls.yawDamperGain * this.state.r * (this.airborne ? 1 : 0.7);
    const rudderCmd = clamp(-inp.yaw * AC.controls.maxRudderDeg * DEG + yawDamper, -AC.controls.maxRudderDeg * DEG, AC.controls.maxRudderDeg * DEG);
    this.surfaces.rudder += (rudderCmd - this.surfaces.rudder) * kS;
    // trim follow-up: like the 737 speed-trim system, a sustained column input slowly
    // runs the stabiliser so the pilot can relax the input (can be disabled)
    // It only runs when the same input has been held for a while AND the aircraft is not
    // pitching (a pilot trims once the attitude is steady); a fast follow-up chasing a
    // moving input turns every correction into a slow pitch oscillation.
    if (this.autoTrim && this.airborne && this.state.ias > 60) {
      const s = Math.abs(inp.pitch) > 0.08 ? sign(inp.pitch) : 0;
      if (s !== 0 && s === this._holdSign) this._holdT += dt; else { this._holdT = 0; this._holdSign = s; }
      if (this._holdT > 2.0 && Math.abs(this.state.q) < 1.5 * DEG) inp.trim = clamp(inp.trim + s * 0.3 * dt, -AC.controls.maxTrimDeg, AC.controls.maxTrimDeg);
    }
    const trimRad = clamp(inp.trim, -AC.controls.maxTrimDeg, AC.controls.maxTrimDeg) * DEG;

    // flaps move at a fixed rate toward the selected detent
    const flapTarget = AC.flapDetents[inp.flapIndex];
    const dF = AC.flapMoveRate * dt;
    // (the flaps, the gear's retraction and the nosewheel steering need hydraulic pressure where the
    // aircraft's systems are modelled: js/systems.js)
    const hyd = this.systems ? this.systems.limits : null;
    if (hyd && !hyd.flaps) { /* no pressure: the flaps stay where they are */ }
    else if (Math.abs(flapTarget - this.flapDeg) <= dF) this.flapDeg = flapTarget;
    else this.flapDeg += sign(flapTarget - this.flapDeg) * dF;

    // gear
    const gTarget = inp.gearDown || (hyd && !hyd.gear) ? 1 : 0;
    const dG = dt / AC.gear.retractTime;
    if (Math.abs(gTarget - this.gearPos) <= dG) this.gearPos = gTarget;
    else this.gearPos += sign(gTarget - this.gearPos) * dG;

    // speedbrake panels follow the lever
    this.speedbrakePos += (inp.speedbrake - this.speedbrakePos) * (1 - Math.exp(-dt / 0.6));

    // reversers only deploy on the ground (weight on wheels or within a few feet)
    const reverseAllowed = inp.reverse && (!this.airborne || this.state.agl < 2);
    this.reverserPos += ((reverseAllowed ? 1 : 0) - this.reverserPos) * (1 - Math.exp(-dt / 0.9));

    // --- kinematics in the body frame
    const q = b.quaternion;
    const qInv = q.conjugate(_q1);
    const alt = b.position.y;
    const wind = this.atmosphere.windAt(alt, this.wind);
    _v1.set(b.velocity.x - wind[0], b.velocity.y - wind[1], b.velocity.z - wind[2]);
    const vRelBody = qInv.vmult(_v1, _v2);          // body frame relative air velocity
    const u = -vRelBody.z;                           // forward
    const v = vRelBody.x;                            // right
    const w = -vRelBody.y;                           // down
    const tas = Math.sqrt(u * u + v * v + w * w);
    const alpha = tas > 1 ? Math.atan2(w, Math.max(u, 0.1)) : 0;
    const beta = tas > 1 ? Math.asin(clamp(v / tas, -1, 1)) : 0;
    const rho = this.atmosphere.density(alt);
    const qbar = 0.5 * rho * tas * tas;
    const S = AC.wingArea, bSpan = AC.wingSpan, c = AC.chord;

    const wBody = qInv.vmult(b.angularVelocity, _v3);
    const p = -wBody.z;   // roll rate, right wing down +
    const qr = wBody.x;   // pitch rate, nose up +
    const r = -wBody.y;   // yaw rate, nose right +

    // --- engines: N1 spool dynamics, and each engine's thrust at this airspeed and altitude
    let throttleForN1 = inp.throttle;
    // the reverse levers: from reverse idle (idle N1, the reversers deployed) to max reverse
    if (reverseAllowed) throttleForN1 = E.reverseMaxN1 * clamp(inp.reverseLevel === undefined ? 1 : inp.reverseLevel, 0, 1);
    else if (this.reverserPos > 0.3) throttleForN1 = 0; // stowing: engines go to idle first
    const n1Target = lerp(E.idleN1, 1.0, clamp(throttleForN1, 0, 1));
    const mach = tas / this.atmosphere.speedOfSound(alt), pRatio = this.atmosphere.pressureRatio(alt);
    const reverseFactor = (1 - this.reverserPos) - this.reverserPos * E.reverseFraction;
    let totalThrust = 0, thrustYaw = 0;
    for (const eng of this.engines) {
      // a failed engine winds down to its windmilling fan, which drags instead of pushing
      let target = eng.failed ? E.windmillN1 : n1Target;
      const up = target > eng.n1;
      let tau = up ? (eng.n1 < 0.55 ? E.tauUpLow : E.tauUpHigh) : E.tauDown;
      if (eng.starting) {
        // the starter motors the fan, then the engine lights off and accelerates slowly to idle
        eng.startT += dt;
        // (with the full procedures, js/systems.js lights the engine when the crew moves the start lever)
        if (!eng.manualStart && !eng.running && eng.startT >= START.motorS) eng.running = true;
        target = eng.running ? E.idleN1 : START.motorN1; tau = eng.running ? START.runUpTau : START.motorTau;
        if (eng.running && eng.n1 > E.idleN1 - 0.008) { eng.starting = false; this.events.push({ t: this.time, type: 'engineStable', engine: this.engines.indexOf(eng) }); }
      } else if (!eng.running && !eng.failed) { target = 0; tau = 6; }
      eng.n1 += (target - eng.n1) * (1 - Math.exp(-dt / tau));
      eng.thrust = this.damage.destroyed || !eng.running ? 0
        // a failed engine's thrust dies away as it runs down (about a second from take-off thrust),
        // leaving the windmilling fan's drag
        : eng.failed ? engineThrust(eng.n1, mach, pRatio, E) * clamp((eng.n1 - E.idleN1) / 0.1, 0, 1) * Math.max(0, reverseFactor) - qbar * E.windmillDragArea
          : engineThrust(eng.n1, mach, pRatio, E) * reverseFactor;
      totalThrust += eng.thrust;
      thrustYaw += eng.thrust * eng.x;   // about +Y (up): the right engine's thrust turns the nose left
    }

    // --- fuel, where this flight burns it
    if (this.fuel !== null) {
      let flow = 0;
      for (const eng of this.engines) if (eng.running && !eng.failed) flow += FUEL.idle + (FUEL.rated - FUEL.idle) * clamp((n1ThrustFraction(eng.n1) - n1ThrustFraction(E.idleN1)) / (1 - n1ThrustFraction(E.idleN1)), 0, 1);
      this.fuelFlow = flow;
      const burn = Math.min(this.fuel, flow * dt);
      this.fuel -= burn; this._fuelMass -= burn;
      if (this.mass - this._fuelMass > 25) this.setMass(this._fuelMass);         // the weight follows in 25 kg steps
      if (this.fuel <= 0) for (const eng of this.engines) if (!eng.failed) { eng.failed = true; this.events.push({ t: this.time, type: 'fuelOut' }); }
    }
    // --- aerodynamic coefficients: the tables, then the control, rate and configuration terms
    const aero = aeroCoefficients(alpha, this.flapDeg, _aero);
    const aStallDeg = flapValue('stallAlphaDeg', this.flapDeg);

    const V = Math.max(tas, 5);
    const qhat = qr * c / (2 * V), phat = p * bSpan / (2 * V), rhat = r * bSpan / (2 * V);
    const de = this.surfaces.elevator, da = this.surfaces.aileron, dr = this.surfaces.rudder;
    const deTrim = -trimRad; // stabiliser acts like an additional elevator deflection

    // ground effect within about a wingspan of the ground
    const hAGL = Math.max(0, alt - this.terrain.heightAt(b.position.x, b.position.z) - CG_HEIGHT_ON_GROUND);
    const geExp = Math.exp(-2.5 * hAGL / bSpan);
    const geFactor = 1 - 0.5 * geExp;   // induced drag multiplier
    const geLift = 1 + 0.06 * geExp;

    const sbGround = !this.airborne;
    const dCLsb = this.speedbrakePos * (sbGround ? A.dCL_speedbrakeGround : A.dCL_speedbrakeFlight);
    const dCDsb = this.speedbrakePos * (sbGround ? A.dCD_speedbrakeGround : A.dCD_speedbrakeFlight);

    const CL = (aero.CL + A.CLq * qhat + A.CLde * de) * geLift + dCLsb;
    const CD = aero.CD + A.dCD_gear * this.gearPos + dCDsb + A.K * CL * CL * geFactor
      + (this.damage.gearCollapsed ? 0.05 : 0);
    const CY = A.CYb * beta + A.CYdr * dr;
    const Cl = A.Clb * beta + A.Clp * phat + A.Clr * rhat + A.Clda * da + A.Cldr * dr;
    const Cm = aero.Cm + A.Cmq * qhat + A.Cmde * (de + deTrim);
    const Cn = A.Cnb * beta + A.Cnp * phat + A.Cnr * rhat + A.Cnda * da + A.Cndr * dr;

    // --- aerodynamic forces and moments
    let aeroFy = 0;
    if (tas > 0.5) {
      const dragDir = _v4.set(-vRelBody.x / tas, -vRelBody.y / tas, -vRelBody.z / tas);
      const symLen = Math.hypot(vRelBody.y, vRelBody.z) || 1;
      // lift direction = right × vSym, perpendicular to the symmetry-plane velocity (up for level flight)
      const liftDir = _v5.set(0, -vRelBody.z / symLen, vRelBody.y / symLen);
      const wreck = this.damage.destroyed ? 0.15 : 1;   // a wreck sliding on its belly makes no useful lift
      const L = qbar * S * CL * wreck, D = qbar * S * CD, Y = qbar * S * CY;
      const fBody = _v1.set(
        dragDir.x * D + liftDir.x * L + Y,
        dragDir.y * D + liftDir.y * L,
        dragDir.z * D + liftDir.z * L,
      );
      const fWorld = q.vmult(fBody, _v2);
      b.applyForce(fWorld, CANNON.Vec3.ZERO);
      aeroFy = fWorld.y;
      // moments (aero convention -> cannon local axes: pitch about +X, yaw about -Y, roll about -Z)
      const Lm = qbar * S * bSpan * Cl;
      const Mm = qbar * S * c * Cm;
      const Nm = qbar * S * bSpan * Cn;
      const tBody = _v1.set(Mm, -Nm, -Lm);
      const tWorld = q.vmult(tBody, _v2);
      b.torque.vadd(tWorld, b.torque);
    }
    // --- thrust along -Z (forward) on each engine's line: below the CG (nose-up with thrust)
    // and either side of it (a yawing moment whenever the engines' thrusts differ)
    const thrustWorld = q.vmult(_v1.set(0, 0, -totalThrust), _v2);
    b.applyForce(thrustWorld, CANNON.Vec3.ZERO);
    this._aeroFy = aeroFy + thrustWorld.y;
    b.torque.vadd(q.vmult(_v1.set(totalThrust * (-E.thrustArmY), thrustYaw, 0), _v2), b.torque);

    // the stick shaker at 7 % above the 1-g stall speed (the tables' warning angle), the stall
    // at the maximum lift's angle of attack
    this.stallWarning = tas > 20 && alpha > flapValue('warnAlphaDeg', this.flapDeg) * DEG;
    this.stalled = tas > 20 && alpha > aStallDeg * DEG;

    // --- landing gear + tyres
    this.stepGear(dt);
    this.hullFriction(dt);
    this.autoSpeedbrake();

    // --- integrate
    this.hullContacts.clear();
    this.hullContactImpulse = 0;
    // impact velocity is read before the solver changes the velocity
    const vyBefore = b.velocity.y;
    // The hull's local support plane follows the shared terrain datum. Leaving
    // it at Y=0 creates invisible collisions over valleys below the airport.
    // Gear contacts still query each wheel independently, as before.
    this.groundBody.position.y = this.terrain.heightAt(b.position.x, b.position.z);
    this.groundBody.aabbNeedsUpdate = true;
    this.world.step(dt);
    if (this.tow) {   // the tug sets the path over the ground; the struts still carry the aircraft
      b.velocity.x = this.tow.vx; b.velocity.z = this.tow.vz; b.angularVelocity.y = -this.tow.headingRate;
    }
    for (const c of this.world.contacts) {
      if (c.bi !== b && c.bj !== b) continue;
      const shape = c.bi === b ? c.si : c.sj;
      if (shape && shape.hullName) this.hullContacts.add(shape.hullName);
    }
    if (this.hullContacts.size) {
      this.hullContactImpulse = Math.max(0, -vyBefore);
      this.handleHullContacts();
    }

    // --- terrain crash check (hills far from the airport)
    const th = this.terrain.heightAt(b.position.x, b.position.z);
    if (Math.abs(th) > 0.5 && b.position.y < th + 1.5 && !this.damage.destroyed) {
      this.destroy('Controlled flight into terrain');
    }

    // --- G load from the change in vertical velocity
    const gz = this._lastVy === undefined ? 1 : 1 + (b.velocity.y - this._lastVy) / dt / G;
    this._lastVy = b.velocity.y;
    this._gFilt += (gz - this._gFilt) * (1 - Math.exp(-dt / 0.15));
    if (Math.abs(this._gFilt) > Math.abs(this.maxG)) this.maxG = this._gFilt;
    if (this.airborne && Math.abs(this._gFilt) > 3.5 && !this.damage.overstress) {
      this.damage.overstress = true; this.damage.notes.push('Airframe overstressed');
      this.events.push({ t: this.time, type: 'overstress' });
    }

    // --- airborne bookkeeping (debounced)
    const wheelsOnGround = Object.values(this.gear).filter((g) => g.onGround).length;
    const anyContact = wheelsOnGround > 0 || this.hullContacts.size > 0 || this._hullTouching;
    if (anyContact) {
      this.groundTime += dt;
      if (this.groundTime > 0.12 && this.airborne) { this.airborne = false; this.airborneTime = 0; this.onTouchdownConfirmed(); }
    } else {
      this.airborneTime += dt;
      if (this.airborneTime > 0.5 && !this.airborne) { this.airborne = true; this.groundTime = 0; this.tillerAssist = false; if (this.input.autobrake === 5) this.input.autobrake = 0; if (this.touchdown) this.onLiftoffAfterTouchdown(); }
    }
    if (!this.airborne) this.landingRollDistance += Math.hypot(b.velocity.x, b.velocity.z) * dt;

    // brake temperature (display only)
    this.brakeTemp += (this._brakePower / 3.0e6) * dt - this.brakeTemp * 0.004 * dt;

    this.updateState(dt, { alpha, beta, tas, uFwd: u, p, q: qr, r, totalThrust, wind, aStallDeg, CL, CD, qbar });
  }

  // ----- landing gear ------------------------------------------------------------
  stepGear(dt) {
    const b = this.body;
    const inp = this.input;
    const T = AC.tyres;
    const gearExtended = this.gearPos > 0.98;
    let brakePower = 0;
    this.skidding = false;
    const gsNow = Math.hypot(b.velocity.x, b.velocity.z);

    // autobrake: target deceleration. Like the real system it engages only once both main
    // gears are on the ground (wheel spin-up) with the throttles closed, and ramps the
    // pressure in over a second, so it can never brake one wheel and slew the aircraft.
    let autoBrakeCmd = 0;
    const AB = AC.autobrake;
    const bothMains = this.gear.left.wasOnGround && this.gear.right.wasOnGround;
    this._mainsGroundT = bothMains ? (this._mainsGroundT || 0) + dt : 0;
    // disarm on the ground after landing: the pilot's pedals, the thrust levers advanced (after the
    // first 3 s), or the speedbrake lever stowed once the spoilers were up
    if (inp.autobrake > 0 && this.touchdown && bothMains) {
      if (inp.speedbrake >= 1) this._sbUpOnGround = true;
      const why = inp.brake > AB.disarmBrake ? 'manual braking'
        : (inp.throttle > AB.disarmThrottle && this._mainsGroundT > AB.disarmAfterS) ? 'thrust levers advanced'
          : (this._sbUpOnGround && inp.speedbrake < 0.5) ? 'speedbrake lever stowed' : '';
      if (why) { inp.autobrake = 0; this.events.push({ t: this.time, type: 'autobrakeDisarm', reason: why }); }
    }
    if (inp.autobrake > 0 && this.touchdown && this._mainsGroundT > 0.5 && inp.throttle < 0.05 && gsNow > 1) {
      const target = inp.autobrake >= 4 ? (gsNow > AB.maxSplitKts * KTS ? AB.maxHigh : AB.maxLow) : AB.decel[inp.autobrake];  // m/s²
      const decel = this._lastGs === undefined ? 0 : -(gsNow - this._lastGs) / dt;
      this._abInt = clamp((this._abInt || 0) + (target - decel) * dt * 0.35, 0, 1);
      autoBrakeCmd = clamp((target - decel) * 0.25 + this._abInt, 0, 1) * clamp((this._mainsGroundT - 0.5) / 1.0, 0, 1);
    } else { this._abInt = 0; }
    // RTO: armed for a take-off, it gives maximum braking when the thrust levers are closed above
    // 90 kt of wheel speed, to a stop; the pedals or lift-off disarm it (below 90 kt it does nothing)
    if (inp.autobrake === 5) {
      if (!this._rto && inp.throttle < 0.05 && gsNow > 90 * KTS && bothMains) { this._rto = true; this.events.push({ t: this.time, type: 'rtoBrake' }); }
      if (this._rto) {
        autoBrakeCmd = 1;
        const why = inp.brake > AB.disarmBrake ? 'manual braking' : gsNow < 0.5 ? 'stopped' : '';
        if (why) { this._rto = false; inp.autobrake = 0; this.events.push({ t: this.time, type: 'autobrakeDisarm', reason: why }); }
      }
    }
    this._lastGs = gsNow;
    const brakeCmd = inp.parkingBrake ? 1 : clamp(Math.max(inp.brake, autoBrakeCmd), 0, 1);
    this.brakeApplied = brakeCmd;
    const wet = this.atmosphere.scenario.wet;

    for (const g of Object.values(this.gear)) {
      g.wasOnGround = g.onGround;
      g.onGround = false;
      g.load = 0;
      g.skid = false;
      if (!gearExtended || g.collapsed) { g.compression = 0; continue; }
      const attachWorld = b.pointToWorldFrame(g.pos, _v1);
      const downWorld = b.quaternion.vmult(_v2.set(0, -1, 0), _v3);
      const groundY = this.terrain.heightAt(attachWorld.x, attachWorld.z);
      if (downWorld.y > -0.2) { g.compression = 0; continue; }
      const s = (groundY - attachWorld.y) / downWorld.y;  // distance along the strut to the ground
      const compression = g.cfg.rest - s;
      if (compression <= 0) { g.compression = 0; g.compressionRate = 0; continue; }
      const prevComp = g.compression;
      g.compression = Math.min(compression, g.cfg.travel + 0.3);
      g.compressionRate = (g.compression - prevComp) / dt;
      g.onGround = true;
      const contact = _v4.set(attachWorld.x + downWorld.x * s, groundY, attachWorld.z + downWorld.z * s);
      g.contactPoint.copy(contact);
      g.surface = this.terrain.surfaceAt(contact.x, contact.z);

      // strut: spring + damper, hard stop past max travel
      const xr = g.compression / g.cfg.travel;
      let force = g.cfg.k * g.compression * (1 + 3 * xr * xr) + g.cfg.c * g.compressionRate;
      if (g.compression > g.cfg.travel) force += AC.gear.bottomOutK * (g.compression - g.cfg.travel);
      force = Math.max(0, force);
      g.load = force;
      const rel = _v1.set(contact.x - b.position.x, contact.y - b.position.y, contact.z - b.position.z);
      b.applyForce(_v2.set(0, force, 0), rel);

      // --- tyre forces
      const vel = b.getVelocityAtWorldPoint(contact, _v3);
      const fwd = b.quaternion.vmult(_v2.set(0, 0, -1), _v2);
      let fx = fwd.x, fz = fwd.z;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      if (g.name === 'nose') {
        // the pedals' nosewheel steering: ±7° at any speed, as on a 737 (at speed the rudder does
        // most of the work; the nosewheel is lightly loaded)
        let maxSteer = g.cfg.steerMaxDeg * DEG;
        if (this.tillerAssist) {
          // Taxiing (out to a take-off, or in after a whole flight) the rudder control also works the tiller: the
          // nosewheel turns as far as the speed allows, up to the tiller's angle at walking pace,
          // and moves at the tiller's rate. A landing's roll-out has the pedals' ±7° alone.
          const v = Math.max(gsNow, 0.5);
          maxSteer = clamp(Math.atan(TILLER.wheelbase * TILLER.lateralAccel / (v * v)), maxSteer, TILLER.maxDeg * DEG);
          const want = this.systems && !this.systems.limits.steering ? 0 : inp.yaw * maxSteer, step = TILLER.rateDeg * DEG * dt;
          g.steer = Math.abs(want) <= g.cfg.steerMaxDeg * DEG && Math.abs(this.noseSteer) <= g.cfg.steerMaxDeg * DEG ? want
            : this.noseSteer + clamp(want - this.noseSteer, -step, step);
        } else g.steer = inp.yaw * maxSteer;
        if (this.tow) {
          // towed: the nosewheel is turned by the towbar, along the way its contact point moves
          const v0 = b.getVelocityAtWorldPoint(contact, _v3), sp = Math.hypot(v0.x, v0.z);
          if (sp > 0.05) { const along = v0.x * fx + v0.z * fz, cross = v0.x * -fz + v0.z * fx; g.steer = Math.atan2(cross, Math.abs(along)) * (along < 0 ? -1 : 1); }
        }
        this.noseSteer = g.steer;
        const cs = Math.cos(g.steer), sn = Math.sin(g.steer);
        // rotate the forward vector clockwise (seen from above, +Y up) by the
        // steer angle: heading h -> h + steer. For west (-1,0) and +steer this
        // gives (-cos s, -sin s): west turning toward north = a right turn.
        const nx = fx * cs - fz * sn, nz = fx * sn + fz * cs;
        fx = nx; fz = nz;
      }
      const rx = -fz, rz = fx;                       // right vector (horizontal)
      const vLong = vel.x * fx + vel.z * fz;
      const vLat = vel.x * rx + vel.z * rz;

      const mu = g.surface === 'grass' ? T.muGrass : (wet ? T.muWet : T.muDry);
      const rolling = g.surface === 'grass' ? T.rollingGrass : T.rollingRunway;
      const N = force;
      let fLong = -rolling * N * sign(vLong) * clamp(Math.abs(vLong) / 0.5, 0, 1);
      if (g.name !== 'nose' && brakeCmd > 0) {
        const maxBrake = mu * T.brakeMuFrac * N;      // anti-skid limit
        // Taxiing a departure, the rudder control with the brakes held is the toe brakes: more on
        // the side of the turn, less on the other, which tightens a slow turn as pilots do.
        const toe = this.tillerAssist && !inp.parkingBrake && gsNow < 30 * KTS ? clamp(inp.yaw, -1, 1) * (g.name === 'left' ? 1 : -1) : 0;
        const fb = -brakeCmd * (1 - Math.max(0, toe)) * maxBrake * sign(vLong) * clamp(Math.abs(vLong) / (inp.parkingBrake ? 0.05 : 0.3), 0, 1);   // (set to park, it holds against idle thrust almost without creeping)
        fLong += fb;
        brakePower += Math.abs(fb * vLong);
      }
      const slip = Math.atan2(vLat, Math.max(Math.abs(vLong), 0.5));
      let fLat = -mu * N * clamp(slip / T.corneringSlipPeakRad, -1, 1);
      const vMag = Math.hypot(vLong, vLat);
      if (vMag < 0.3) fLat *= vMag / 0.3;
      const fMag = Math.hypot(fLong, fLat);
      const limit = mu * N;
      if (fMag > limit) { const k = limit / fMag; fLong *= k; fLat *= k; g.skid = true; this.skidding = true; }
      if (Math.abs(slip) > T.corneringSlipPeakRad * 1.5 && vMag > 3) { g.skid = true; this.skidding = true; }
      if (g.surface === 'grass') fLong -= 0.04 * N * sign(vLong) * clamp(Math.abs(vLong), 0, 1);
      // towed, the tug sets the motion over the ground: the tyres roll along it without pushing back
      if (this.tow) { fLong = 0; fLat = 0; g.skid = false; this.skidding = false; }
      const fWorld = _v2.set(fx * fLong + rx * fLat, 0, fz * fLong + rz * fLat);
      b.applyForce(fWorld, rel);

      if (g.onGround && !g.wasOnGround) this.onGearTouch(g, vLong, vLat);
      if (g.surface === 'grass' && gsNow > AC.gear.grassCollapseKts * KTS && !g.collapsed) {
        this.collapseGear(g, 'Runway excursion at high speed — gear dug into soft ground');
      }
    }
    this._brakePower = brakePower;
  }

  onGearTouch(g, vLong, vLat) {
    const sink = -this.body.velocity.y;   // positive down at the CG
    const st = this.state;
    // the runway-relative figures (crab, offset, distance) come from the derive hook (js/avionics.js)
    this.events.push({ t: this.time, type: 'geartouch', gear: g.name, sink, ias: st.ias, surface: g.surface,
      crabDeg: st.crabDeg, bank: st.roll, pitch: st.pitch, lateralOffset: st.lateralOffset, distFromThreshold: st.distFromThreshold,
      groundSpeed: st.groundSpeed, onRunway: st.anyOnRunway });
    (this.landingTouches = this.landingTouches || []).push({ t: this.time, type: 'geartouch', gear: g.name, sink, ias: st.ias, surface: g.surface,
      crabDeg: st.crabDeg, bank: st.roll, pitch: st.pitch, lateralOffset: st.lateralOffset, distFromThreshold: st.distFromThreshold,
      groundSpeed: st.groundSpeed, onRunway: st.anyOnRunway });
    const mainsWereUp = !this.gear.left.wasOnGround && !this.gear.right.wasOnGround && !this.gear.left.onGround && !this.gear.right.onGround;
    if (g.name === 'nose' && mainsWereUp && this.airborne) {
      this.events.push({ t: this.time, type: 'nosefirst', sink });
      if (sink > 3.0) this.collapseGear(g, 'Nose gear collapsed — nose-wheel-first touchdown');
      else if (sink > 1.2) this.damage.notes.push('Nose-wheel-first touchdown');
    }
    // a harder contact within the landing sequence (a bounce and a second arrival) is the one the debrief reports
    if (this.touchdown && this.time - this.touchdown.t < 3 && sink > this.touchdown.sink) this.touchdown.sink = sink;
    if (g.name !== 'nose') {
      if (sink > AC.gear.collapseSink) this.collapseGear(g, `Main gear collapsed — vertical speed ${(sink / 0.00508).toFixed(0)} fpm`);
      else if (sink > AC.gear.hardSink && !this.damage.hardLanding) {
        this.damage.hardLanding = true; this.damage.notes.push('Hard landing — structural inspection required');
        this.events.push({ t: this.time, type: 'hardlanding', sink });
      }
      const crabDeg = Math.abs(Math.atan2(vLat, Math.max(Math.abs(vLong), 1))) / DEG;
      // side-load collapse belongs to the landing itself (first seconds); a wheel re-contacting
      // during a swerve on the roll-out scrubs its tyres instead
      const landingPhase = !this.touchdown || this.time - this.touchdown.t < 3;
      if (crabDeg > AC.gear.maxCrabDeg && Math.hypot(vLong, vLat) > 30) {
        if (landingPhase) this.collapseGear(g, `Main gear collapsed — landed with ${crabDeg.toFixed(0)}° of drift (side load)`);
        else this.events.push({ t: this.time, type: 'scrub', text: `${g.name} tyres scrubbed at ${crabDeg.toFixed(0)}° of drift` });
      }
    }
  }

  /**
   * 737 auto speedbrake: with the lever ARMED the spoilers deploy once the main gear is on the
   * ground (air/ground logic, so not on a belly) and the thrust levers are at idle — or, armed or
   * not, as soon as reverse thrust is selected on the ground. Checked every step, so closing the
   * throttles after touchdown still deploys them.
   */
  autoSpeedbrake() {
    const inp = this.input;
    if (inp.speedbrake >= 1 || !this.touchdown || this.airborne) return;
    const mainsDown = this.gearPos > 0.98 && (this.gear.left.onGround || this.gear.right.onGround);
    if (!mainsDown) return;
    if ((inp.speedbrakeArmed && inp.throttle < 0.1) || inp.reverse) {
      inp.speedbrake = 1; inp.speedbrakeArmed = false;
      this.events.push({ t: this.time, type: 'spoilers', auto: true });
    }
  }

  /** Coulomb sliding friction for the airframe on the ground (belly, nacelles, wing tips). */
  hullFriction(dt) {
    if (!(this._hullTouching || this.hullContacts.size > 0)) return;
    const b = this.body;
    let gearLoad = 0;
    for (const g of Object.values(this.gear)) gearLoad += g.load || 0;
    // the hull carries whatever the lift and the gear do not
    const N = Math.max(0, this.mass * G - (this._aeroFy || 0) - gearLoad);
    if (N <= 0) return;
    const surface = this.terrain.surfaceAt(b.position.x, b.position.z);
    const mu = surface === 'grass' ? AC.hullSlideMu.grass : AC.hullSlideMu.runway;
    const vx = b.velocity.x, vz = b.velocity.z, v = Math.hypot(vx, vz);
    if (v < 1e-3) return;
    // never more than stops the aircraft in this step (static friction at rest)
    const F = Math.min(mu * N, this.mass * v / dt);
    // applied at the belly line so the scraping also pitches the nose down and damps yaw
    const rel = b.quaternion.vmult(_v4.set(0, -1.6, -2.0), _v4);
    b.applyForce(_v3.set(-vx / v * F, 0, -vz / v * F), rel);
  }

  collapseGear(g, reason) {
    if (g.collapsed) return;
    g.collapsed = true;
    this.damage.gearCollapsed = true;
    this.damage.collapsedGear.push(g.name);
    this.damage.notes.push(reason);
    this.events.push({ t: this.time, type: 'gearcollapse', gear: g.name, reason });
    if (g.name !== 'nose') {
      const other = g.name === 'left' ? this.gear.right : this.gear.left;
      if (-this.body.velocity.y > AC.gear.collapseSink + 1.5 && !other.collapsed) { other.collapsed = true; this.damage.collapsedGear.push(other.name); }
    }
  }

  handleHullContacts() {
    const gs = this.state.groundSpeed;
    this._hullTouching = true;
    this._hullTouchTimer = 0.1;
    for (const name of this.hullContacts) {
      if (name === 'tail' && !this.damage.tailStrike) {
        this.damage.tailStrike = true; this.damage.notes.push('Tail strike'); this.events.push({ t: this.time, type: 'tailstrike' });
      }
      if ((name === 'wingL' || name === 'wingR' || name === 'wingTipL' || name === 'wingTipR') && !this.damage.wingStrike) {
        this.damage.wingStrike = true; this.damage.notes.push('Wing struck the ground'); this.events.push({ t: this.time, type: 'wingstrike', side: name });
        if (gs > 40) this.destroy('Wing struck the ground at high speed — aircraft cartwheeled');
      }
      if ((name === 'engL' || name === 'engR') && !this.damage.engineStrike) {
        this.damage.engineStrike = true; this.damage.notes.push('Engine nacelle strike'); this.events.push({ t: this.time, type: 'enginestrike', side: name });
      }
      if ((name === 'fuselage' || name === 'nose' || name === 'tail2' || this.gearPos < 0.98) && !this.damage.bellyContact) {
        this.damage.bellyContact = true;
        const reason = this.gearPos < 0.98 ? 'Belly landing — the gear was not down' : (this.damage.gearCollapsed ? 'Fuselage on the ground after gear collapse' : 'Fuselage struck the ground');
        this.damage.notes.push(reason);
        this.events.push({ t: this.time, type: 'bellycontact', reason, impact: this.hullContactImpulse });
      }
      if (name === 'nose' && this.hullContactImpulse > 4) this.destroy('Nose impact with the ground');
    }
    if (this.hullContactImpulse > 6) this.destroy('Impact with the ground');
  }

  destroy(reason) {
    if (this.damage.destroyed) return;
    if (!this.touchdown) this.onTouchdownConfirmed(); // make sure the debrief has a record of the impact
    this.damage.destroyed = true;
    this.damage.notes.push(reason);
    this.events.push({ t: this.time, type: 'destroyed', reason });
  }

  onTouchdownConfirmed() {
    if (this.touchdown) return;
    const st = this.state;
    const touches = this.landingTouches || [];
    const mains = touches.filter((e) => e.gear !== 'nose');
    // the debrief describes the first contact: the first main gear, unless the nose wheel hit
    // first (then that impact is the landing); the sink rate is the hardest contact of the
    // touchdown sequence so a bounce cannot mask a hard arrival
    const noseFirst = touches.length > 0 && touches[0].gear === 'nose';
    const first = (noseFirst ? touches[0] : mains[0]) || touches[0] || { sink: -this.body.velocity.y, ias: st.ias, crabDeg: st.crabDeg, bank: st.roll, pitch: st.pitch,
      lateralOffset: st.lateralOffset, distFromThreshold: st.distFromThreshold, groundSpeed: st.groundSpeed, onRunway: st.anyOnRunway };
    const hardest = touches.reduce((m, e) => Math.max(m, e.sink), first.sink);
    this.touchdown = {
      t: this.time,
      sink: hardest,
      ias: first.ias, groundSpeed: first.groundSpeed,
      alongRunway: first.distFromThreshold, distFromThreshold: first.distFromThreshold,
      lateralOffset: first.lateralOffset,
      bank: first.bank, pitch: first.pitch, crabDeg: first.crabDeg,
      gearDown: this.gearPos > 0.98, flapIndex: this.input.flapIndex, flapDeg: this.flapDeg,
      surface: st.surface, onRunway: first.onRunway, direction: st.landingDirection,
      x: this.body.position.x, z: this.body.position.z,
      gLoad: this.maxG,
      speedbrakeArmed: this.input.speedbrakeArmed,
      hull: this.hullContacts.size > 0 || this.gearPos < 0.98,
    };
    this.events.push({ t: this.time, type: 'touchdown', ...this.touchdown });
    this.autoSpeedbrake();
    this._bounces = 0;
  }

  /**
   * The wheels touched during a go-around and the aircraft flew away again (a touch-and-go):
   * forget that contact, so the landing that follows is the one recorded and graded.
   */
  forgetTouchdown() {
    this.landingTouches = [];
    this.touchdown = null;
    this.landingRollDistance = 0;
    this.maxG = 1;
    this._bounces = 0;
  }

  onLiftoffAfterTouchdown() {
    this._bounces += 1;
    this.events.push({ t: this.time, type: 'liftoff', bounce: this._bounces });
    if (this.input.speedbrake > 0.5 && this.input.throttle > 0.5) this.input.speedbrake = 0;
  }

  // ----- derived state for instruments / game logic ------------------------------
  updateState(dt, extra = {}) {
    const b = this.body, st = this.state, q = b.quaternion;
    st.x = b.position.x; st.y = b.position.y; st.z = b.position.z;
    st.alt = b.position.y;
    st.terrainH = this.terrain.heightAt(st.x, st.z);
    st.agl = Math.max(0, st.alt - st.terrainH - CG_HEIGHT_ON_GROUND);
    st.vx = b.velocity.x; st.vy = b.velocity.y; st.vz = b.velocity.z;
    st.vs = b.velocity.y;
    st.groundSpeed = Math.hypot(st.vx, st.vz);
    st.quat[0] = q.x; st.quat[1] = q.y; st.quat[2] = q.z; st.quat[3] = q.w;   // attitude, for the view
    const fwd = q.vmult(_v1.set(0, 0, -1), _v1);
    const right = q.vmult(_v3.set(1, 0, 0), _v3);
    st.pitch = Math.asin(clamp(fwd.y, -1, 1));
    st.heading = Math.atan2(fwd.x, -fwd.z);
    if (st.heading < 0) st.heading += Math.PI * 2;
    {
      const hl = Math.hypot(fwd.x, fwd.z) || 1;
      const hrx = -fwd.z / hl, hrz = fwd.x / hl;   // where the right wing would point if level
      const cosR = right.x * hrx + right.z * hrz;
      const sinR = -right.y;
      st.roll = Math.atan2(sinR, cosR);
    }
    st.p = extra.p || 0; st.q = extra.q || 0; st.r = extra.r || 0;
    st.tas = extra.tas !== undefined ? extra.tas : st.groundSpeed;
    const rho = this.atmosphere.density(st.alt);
    // indicated airspeed comes from the pitot: the forward component only (a tailwind on a
    // parked aircraft reads zero, not the wind speed)
    const pitot = extra.uFwd !== undefined ? Math.max(0, extra.uFwd) : st.tas;
    st.ias = pitot * Math.sqrt(rho / 1.225) / KTS;
    st.tasKts = st.tas / KTS;
    st.alpha = extra.alpha || 0; st.beta = extra.beta || 0;
    st.mach = st.tas / this.atmosphere.speedOfSound(st.alt);
    st.track = st.groundSpeed > 0.5 ? Math.atan2(st.vx, -st.vz) : st.heading;
    if (st.track < 0) st.track += Math.PI * 2;
    st.gamma = st.groundSpeed > 0.5 ? Math.atan2(st.vy, st.groundSpeed) : 0;
    st.gLoad = this._gFilt;
    st.n1[0] = this.engines[0].n1; st.n1[1] = this.engines[1].n1;
    st.engineThrust[0] = this.engines[0].thrust; st.engineThrust[1] = this.engines[1].thrust;
    st.engineFailed[0] = this.engines[0].failed; st.engineFailed[1] = this.engines[1].failed;
    st.engineRunning[0] = this.engines[0].running; st.engineRunning[1] = this.engines[1].running;
    st.engineStarting[0] = this.engines[0].starting; st.engineStarting[1] = this.engines[1].starting;
    st.parkingBrake = this.input.parkingBrake; st.towed = !!this.tow; st.mass = this.mass; st.fuel = this.fuel; st.fuelFlow = this.fuelFlow || 0;
    st.thrust = extra.totalThrust || 0;
    st.flapDeg = this.flapDeg; st.flapIndex = this.input.flapIndex;
    st.gearPos = this.gearPos; st.gearDown = this.gearPos > 0.98; st.gearInTransit = this.gearPos > 0.02 && this.gearPos < 0.98;
    st.speedbrake = this.speedbrakePos; st.speedbrakeArmed = this.input.speedbrakeArmed;
    st.reverser = this.reverserPos; st.reverseSelected = this.input.reverse;
    st.trim = this.input.trim;
    st.elevator = this.surfaces.elevator; st.aileron = this.surfaces.aileron; st.rudder = this.surfaces.rudder;
    st.throttle = this.input.throttle; st.brake = this.brakeApplied; st.autobrake = this.input.autobrake;
    st.brakeTemp = this.brakeTemp;
    const wheels = Object.values(this.gear);
    st.wheelsOnGround = wheels.filter((g) => g.onGround).length;
    st.onGround = !this.airborne;
    st.mainsOnGround = this.gear.left.onGround && this.gear.right.onGround;
    st.noseOnGround = this.gear.nose.onGround;
    st.surface = this.terrain.surfaceAt(st.x, st.z);
    st.anyOnRunway = st.surface === 'runway';
    st.skidding = this.skidding;
    st.stallWarning = this.stallWarning; st.stalled = this.stalled;
    st.aStallDeg = extra.aStallDeg || 13;
    st.CL = extra.CL || 0; st.CD = extra.CD || 0; st.qbar = extra.qbar || 0;
    st.gearCollapsed = this.damage.gearCollapsed; st.collapsedGear = this.damage.collapsedGear; st.destroyed = this.damage.destroyed;
    st.time = this.time;

    // wind (FROM direction)
    const wind = extra.wind || this.wind;
    const wdir = Math.atan2(-wind[0], wind[2]);
    st.windDirDeg = ((wdir / DEG) + 360) % 360;
    st.windKts = Math.hypot(wind[0], wind[2]) / KTS;
    const hx = Math.sin(st.heading), hz = -Math.cos(st.heading);
    st.headwind = -(wind[0] * hx + wind[2] * hz) / KTS;         // + = headwind
    st.crosswind = -(wind[0] * (-hz) + wind[2] * hx) / KTS;     // + = from the right

    st.gearLoads[0] = this.gear.nose.load; st.gearLoads[1] = this.gear.left.load; st.gearLoads[2] = this.gear.right.load;
    st.gearCompression[0] = this.gear.nose.compression; st.gearCompression[1] = this.gear.left.compression; st.gearCompression[2] = this.gear.right.compression;
    st.noseSteer = this.gear.nose.steer;
    if (this._hullTouching) { this._hullTouchTimer -= dt; if (this._hullTouchTimer <= 0) this._hullTouching = false; }
    if (this.derive) this.derive(st, this);
    return st;
  }
}
