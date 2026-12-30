import { readFileSync } from 'node:fs';
import { loadWorld } from '../js/core/world.js';
import assert from 'node:assert/strict';
import { generate, buildOrder } from '../js/core/generator.js';
import { encodeWav, decodeWav } from '../js/core/wav.js';
import { regionsFromMarkers, identify, slice } from '../js/core/regions.js';
import { buildDwp, verifyDwp } from '../js/core/dwp.js';
import { pitchTrack, medianF0 } from '../js/core/dsp.js';
import { midiHz, midiName, toMidi } from '../js/core/music.js';

const sr = 44100;
const voice = (f0, i) => ({ name: 'S' + (i+1), sampleRate: sr, channels: [Float32Array.from({ length: sr*0.4|0 }, (_, n) => {
  let s = 0; for (let h = 1; h <= Math.floor(9000/f0); h++) s += Math.sin(2*Math.PI*f0*h*n/sr) / h / (1 + Math.abs(h - 2 - i%3));
  return s * 0.3 * Math.min(1, n/400, (sr*0.4-n)/400);
})] });
const samples = n => Array.from({ length: n }, (_, i) => voice([180,200,220,190,210,170,230][i], i));
let tests = 0;
for (const [n, range] of [[5,24],[5,48],[5,60],[7,60],[6,12]])
  for (const order of ['sequential','shuffle','random']) for (const pitched of [true,false]) {
    const r = generate(samples(n), { range, order, pitched, gap: 0.1 });
    assert.equal(r.notes.length, range); assert.equal(r.markers.length, range);
    const src = r.notes.map(x => x.source);
    if (order === 'sequential') assert.deepEqual(src, src.map((_, i) => i % n));
    if (order === 'shuffle') { assert.equal(new Set(src.slice(0,n)).size, n); assert.deepEqual(src, src.map((_, i) => src[i % n])); }
    const back = decodeWav(encodeWav(r, 16));
    assert.equal(back.markers.length, range);
    assert.deepEqual(back.markers.map(m => m.label), r.notes.map(x => x.name));
    const regs = identify(back, regionsFromMarkers(back));
    assert.equal(regs.length, range);
    assert.equal(slice(back, regs[3])[0].length, r.notes[3].channels[0].length);
    tests++;
  }
// Afinación medida en toda la cromática
const r = generate(samples(5), { range: 60, gap: 0 });
assert.equal(r.notes[0].name, 'C2'); assert.equal(r.notes.at(-1).name, 'B6');
// Periodicidad en el periodo pedido y error de tono (ignorando errores de octava del medidor), C2–C6
let worst = 0;
for (const x of r.notes.filter(n => n.midi <= 84)) {
  const c = x.channels[0], s = c.subarray(c.length*.2|0, c.length*.8|0), L = r.sampleRate / midiHz(x.midi), i0 = Math.floor(L), fr = L - i0;
  let a = 0, b = 0, d = 0;
  for (let i = 0; i < s.length - i0 - 1; i++) { const y = s[i+i0]*(1-fr) + s[i+i0+1]*fr; a += s[i]*y; b += s[i]**2; d += y*y; }
  assert.ok(a / Math.sqrt(b*d) > 0.95, `${x.name} no es periódica en su nota`);
  const f = medianF0(pitchTrack(s, r.sampleRate, { fmin: 40, fmax: 2400 })), cents = 1200*Math.log2(f / midiHz(x.midi));
  worst = Math.max(worst, Math.abs(cents - 1200*Math.round(cents/1200)));
}
console.log('Error de afinación C2–C6 (cents): máx', worst.toFixed(1));
assert.ok(worst < 15);
for (const bits of [16,24,32]) { const b = decodeWav(encodeWav({ ...r, channels: [r.channels[0], r.channels[0]] }, bits)); assert.equal(b.channels.length, 2); assert.equal(b.channels[0].length, r.channels[0].length); }
assert.throws(() => generate(samples(4), {}));
assert.throws(() => generate(samples(5), { range: 0 }));
const zones = r.notes.map(x => ({ midi: x.midi, channels: x.channels, sampleRate: r.sampleRate }));
const d = buildDwp('Test', zones), p = verifyDwp(d, zones);
assert.equal(p.zones.length, 60); assert.ok(p.zones.every(z => z.low === z.root && z.high === z.root && z.loopMode === 2 && z.channels === 2 && z.sampleRate === 44100));
const world = await loadWorld(readFileSync(new URL('../vendor/world.wasm', import.meta.url)));
for (const engine of ['psola', 'world']) {
const t0 = Date.now();
// Voz UTAU: estira muestras cortas a la duración pedida, sin huecos y afinada
const u = generate(samples(5), { voice: 'utau', engine, world, range: 24, octave: 3, fixedLength: 1.5, vibrato: 25, scoop: 120, gender: 20, gap: 0 });
for (const x of u.notes) {
  const c = x.channels[0];
  assert.equal(c.length, Math.round(1.5 * u.sampleRate));
  for (let t = 0.1; t < 1.2; t += 0.1) assert.ok(Math.max(...c.subarray(t*u.sampleRate|0, (t+0.05)*u.sampleRate|0).map(Math.abs)) > 0.05, 'hueco en ' + x.name);
  const f = medianF0(pitchTrack(c.subarray(c.length*.25|0, c.length*.7|0), u.sampleRate, { fmin: 40, fmax: 2400 }));
  const cents = 1200*Math.log2(f / midiHz(x.midi));
  assert.ok(Math.abs(cents - 1200*Math.round(cents/1200)) < 30, `${x.name}: ${cents}`);
}
console.log(`UTAU ${engine}: 24 notas de 1.5 s en ${Date.now() - t0} ms`);
}
assert.equal(midiName(toMidi(0,2)), 'C2');
assert.equal(buildOrder('sequential',5,12).join(''), '012340123401');
console.log(`OK: ${tests} combinaciones + afinación, WAV 16/24/32, DWP`);
