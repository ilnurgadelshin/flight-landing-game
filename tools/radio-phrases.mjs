// Writes audio/radio/phrases.json, the list tools/make-voice.py --radio records, from js/atc.js.
//   node tools/radio-phrases.mjs
import fs from 'node:fs';
import { ALL_PHRASES } from '../js/atc.js';

const file = new URL('../audio/radio/phrases.json', import.meta.url);
fs.mkdirSync(new URL('.', file), { recursive: true });
// the crew's voice is the flight deck's (audio/voice/phrases.json)
const voices = { crew: 'am_michael', ground: 'am_fenrir', tower: 'af_sarah', approach: 'am_puck',
  // the other aircraft's crews
  falcon: 'bm_george', osprey: 'af_bella', heron: 'am_eric', merlin: 'bf_emma' };
fs.writeFileSync(file, JSON.stringify({ voices, speed: 1.12, phrases: Object.entries(ALL_PHRASES).map(([id, p]) => ({ id, who: p.who, say: p.say })) }, null, 1) + '\n');
console.log(`${Object.keys(ALL_PHRASES).length} phrases`);
