// The opening behind the menu, in Node: its camera keeps clear of ground, tower and buildings, and moves gently.
//   node test/opening.test.mjs
import * as THREE from 'three';
import { Opening, ROUND } from '../js/opening.js';
import { TERRAIN } from '../js/physics/terrain.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
const calls = [], keep = {}, world = { camera: keep, drawCockpit: true, composer: { passes: [{ camera: keep }] }, update(dt, st, eye) { calls.push([this.opening, this.camera !== keep, this.drawCockpit, eye.y]); }, render() { if (this.fail) throw new Error('lost'); } };
const o = new Opening({ world, game: { sim: { state: {} } } });

console.log('\n[O1] The way round the airport');
let low = 1e9, fast = 0, turn = 0, hit = 0, sees = 0, n = 0, when = 0; const p = new THREE.Vector3(), d = new THREE.Vector3(), d0 = new THREE.Vector3();
for (let t = 0; t <= ROUND; t += 0.25) {
  const c = o.place(t).position.clone(); if (n) { fast = Math.max(fast, c.distanceTo(p) / 0.25); } o.camera.getWorldDirection(d); if (n) { const q = d.angleTo(d0) * 57.3 / 0.25; if (q > turn) { turn = q; when = t; } } d0.copy(d); p.copy(c); n++;
  low = Math.min(low, c.y - TERRAIN.heightAt(c.x, c.z));
  if ((c.z > 415 && c.z < 505 && Math.abs(c.x) < 640 && c.y < 26) || Math.hypot(c.x + 250, c.z - 330) < 26 && c.y < 75) hit++;       // terminal, tower
  const at = new THREE.Vector3(0, 0, 200).project(o.camera); if (Math.abs(at.x) < 1.6 && at.z < 1) sees++;
}
check('never near the ground, the terminal or the tower', low > 22 && hit === 0, `${low.toFixed(0)} m at the lowest, ${hit}`);
check('slow enough to look at', fast < 110 && turn < 9, `${fast.toFixed(0)} m/s, ${turn.toFixed(1)}° a second at ${when} s`);
check('the airport stays in the picture', sees / n > 0.9, `${Math.round(100 * sees / n)} %`);
const a = o.place(0).position.clone(), b = o.place(ROUND).position.clone(); check('one closed round', a.distanceTo(b) < 0.01);

console.log('\n[O2] A guest in the world');
o.draw(0.04); check('it draws with its own camera, without the flight deck, and says so', calls.length === 1 && calls[0][0] === true && calls[0][1] && calls[0][2] === false);
check('and leaves the world as it was', world.camera === keep && world.drawCockpit === true && world.composer.passes[0].camera === keep && world.opening === false);
world.fail = true; let threw = false; try { o.draw(0.04); } catch (e) { threw = true; } check('also when drawing fails', threw && world.camera === keep && world.opening === false);
const t = o.time; world.fail = false; o.draw(9); check('a long pause does not make it jump', o.time - t <= 0.1001);
globalThis.matchMedia = () => ({ matches: true }); const quiet = new Opening({ world, game: { sim: { state: {} } } }); quiet.draw(0.05); quiet.draw(0.05); check('someone who asks for less motion gets a still picture', quiet.time === 0);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
