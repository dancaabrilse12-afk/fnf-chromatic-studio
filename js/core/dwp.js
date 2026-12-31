// SPDX-License-Identifier: LGPL-3.0-or-later
// Escritor/lector DWP v37 monolítico. Formato según ConvertWithMoss (c) Jürgen Moßgraber y archivos reales de DirectWave
import * as T from './dwp-templates.js';
import { flName } from './music.js';
import { pcmBytes } from './wav.js';
import { resample } from './dsp.js';

const hex = s => Uint8Array.from(s.match(/../g), h => parseInt(h, 16));
const enc = new TextEncoder(), dec = new TextDecoder();
const view = u => new DataView(u.buffer, u.byteOffset, u.byteLength);
const concat = list => { const o = new Uint8Array(list.reduce((a,x) => a+x.length, 0)); let p = 0; for (const x of list) { o.set(x,p); p += x.length; } return o; };
function chunk(tag, payload) {
  const o = new Uint8Array(12 + payload.length), v = view(o);
  v.setUint32(0, tag, true); v.setUint32(4, payload.length, true); o.set(payload, 12); return o;
}
export function parseChunks(u, offset = 0) {
  const v = view(u), out = [];
  while (offset + 12 <= u.length) {
    const tag = v.getUint32(offset, true), len = v.getUint32(offset+4, true);
    if (offset + 12 + len > u.length) throw new Error('DWP truncado.');
    out.push({ tag, payload: u.subarray(offset+12, offset+12+len) }); offset += 12 + len;
  }
  if (offset !== u.length) throw new Error('DWP con bytes sobrantes.');
  return out;
}
export const safeName = s => (s || '').replace(/[^\x20-\x7E]|[\\/:*?"<>|]/g, '').trim().slice(0, 31) || 'Chromatic';

const RATE = 44100;

// Bucle sin clic: con `snap` mueve el inicio para que coincida en fase con el final; con fundido mezcla ambos
function seamless(chs, start, end, ms, snap) {
  const want = Math.round(RATE * ms / 1000);
  start = Math.max(start, Math.min(want, Math.floor(end / 3))); // el fundido necesita audio antes del inicio
  const n = Math.min(want, start, Math.floor((end - start) / 2));
  const x = chs[0];
  let best = start, score = -Infinity;
  if (snap) {
    const reach = Math.min(Math.round(RATE * 0.016), end - start - 2*n);
    for (let s = start; s <= start + Math.max(0, reach); s++) {
      let xy = 0, yy = 1e-12;
      for (let k = 1; k <= 512 && k <= s && k <= end; k++) { xy += x[end-k] * x[s-k]; yy += x[s-k] * x[s-k]; }
      if (xy / Math.sqrt(yy) > score) { score = xy / Math.sqrt(yy); best = s; }
    }
  }
  return { start: best, chs: n < 16 ? chs : chs.map(c => {
    const y = c.slice();
    for (let k = 0; k < n; k++) { const w = (k + 1) / n; y[end-n+k] = c[end-n+k] * (1-w) + c[best-n+k] * w; }
    return y;
  }) };
}

// Recorte, silencio final, declick y normalizado de una muestra ya a 44,1 kHz
function prepare(chs, o) {
  let len = chs[0].length;
  const max = o.maxBars > 0 ? Math.round(o.maxBars * 240 / o.bpm * RATE) : len;
  len = Math.min(len, max);
  if (o.stopOnSilence) { while (len > 1 && chs.every(c => Math.abs(c[len-1]) < 1e-3)) len--; }
  let peak = 0;
  for (const c of chs) for (let k = 0; k < len; k++) peak = Math.max(peak, Math.abs(c[k]));
  const gain = o.normalize && peak > 1e-4 ? 0.98 / peak : 1;
  const fin = o.declickIn ? Math.min(len, Math.round(RATE * 0.003)) : 0;
  const fout = o.declickOut ? Math.min(len, Math.round(RATE * 0.008)) : 0;
  return chs.map(c => {
    const y = c.slice(0, len);
    for (let k = 0; k < len; k++) y[k] *= gain * (k < fin ? k / fin : 1) * (k >= len - fout ? (len - 1 - k) / fout : 1);
    return y;
  });
}

/** zones: [{midi, channels, sampleRate}]. Siempre monolítico: PCM estéreo 44,1 kHz (32 float o 16 bit) dentro del .dwp */
export function buildDwp(rawName, zones, opt = {}, onProgress = () => {}) {
  const { velLow = 0, velHigh = 127, loop = 'forward', loopStart = 0, loopEnd = 100, extendEdges = false, release = 0.18,
    lowNote = 0, highNote = 127, keysPerZone = 1, bits = 32, stopOnSilence = true, maxBars = 1, bpm = 130,
    declickIn = true, declickOut = true, normalize = true, crossfade = true, xfadeMs = 40, snap = true } = opt;
  if (bits !== 16 && bits !== 32) throw new Error('Bit depth no válido.');
  if (!(lowNote <= highNote)) throw new Error('Low Note no puede ser mayor que High Note.');
  if (!(Number.isInteger(keysPerZone) && keysPerZone >= 1 && keysPerZone <= 12)) throw new Error('Keys per zone debe estar entre 1 y 12.');
  if (maxBars > 0 && !(bpm > 0)) throw new Error('BPM no válido.');
  if (!zones.length) throw new Error('No hay zonas que exportar.');
  if (!(velLow >= 0 && velHigh <= 127 && velLow <= velHigh)) throw new Error('Rango de velocidad no válido.');
  if (loop !== 'off' && !(loopStart >= 0 && loopEnd <= 100 && loopStart < loopEnd)) throw new Error('Puntos de bucle no válidos.');
  const all = [...zones].sort((a,b) => a.midi - b.midi);
  if (new Set(all.map(z => z.midi)).size !== all.length) throw new Error('Hay notas raíz repetidas.');
  const sorted = all.filter(z => z.midi >= lowNote && z.midi <= highNote).filter((_, i) => i % keysPerZone === 0);
  if (!sorted.length) throw new Error('No hay notas entre Low Note y High Note.');
  const name = safeName(rawName), base = `%USERPROFILE%\\Documents\\Image-Line\\DirectWave\\${name}`;
  const template = parseChunks(hex(T.ZONE));
  const containers = sorted.map((z, i) => {
    const src = [z.channels[0], z.channels[1] || z.channels[0]];
    let left = resample(src[0], z.sampleRate / RATE);
    let right = src[1] === src[0] ? left : resample(src[1], z.sampleRate / RATE); // mono: una sola vez
    onProgress(i + 1, sorted.length);
    const mono = right === left;
    let chs = prepare(mono ? [left] : [left, right], { stopOnSilence, maxBars, bpm, declickIn, declickOut, normalize });
    const frames = chs[0].length, looped = loop !== 'off';
    let ls = looped ? Math.floor(frames*loopStart/100) : 0;
    const le = looped ? Math.min(frames-1, Math.floor(frames*loopEnd/100)) : 0;
    if (looped) { const r = seamless(chs, ls, le, crossfade ? xfadeMs : 0, snap); ls = r.start; chs = r.chs; }
    left = chs[0]; right = mono ? left : chs[1];
    const sample = `${name}_${flName(z.midi)}_${Math.max(1, velHigh)}`;
    const out = template.map(c => {
      let p = c.payload;
      if (c.tag === 0x1F4) {
        p = p.slice(); p[0] = z.midi;
        const next = sorted[i+1]?.midi, top = Math.min(highNote, z.midi + keysPerZone - 1, (next ?? 128) - 1);
        p[1] = extendEdges && i === 0 ? lowNote : z.midi;
        p[2] = extendEdges ? (next != null ? next - 1 : highNote) : top;
        p[3] = velLow; p[4] = velHigh;
      } else if (c.tag === 0x1F5) p = enc.encode(sample);
      else if (c.tag === 0x1F6) p = enc.encode(`${base}\\${sample}.wav`);
      else if (c.tag === 0x1F7) {
        p = p.slice(); const v = view(p);
        v.setUint32(0, frames, true); v.setUint32(36, bits, true); v.setUint32(20, looped ? 2 : 0, true);
        v.setUint32(24, ls, true);
        v.setUint32(28, le, true);
      } else if (c.tag === 0x1FD) { p = p.slice(); view(p).setFloat32(12, Math.max(0, Math.min(1, release)), true); }
      else if (c.tag === 0x205) { // planar, con 256 frames de silencio delante y detrás
        const size = bits / 8, plane = (frames+512)*size; p = new Uint8Array(plane*2);
        [left, right].forEach((ch, k) => pcmBytes(ch, bits, view(p), k*plane + 256*size, size));
      }
      return chunk(c.tag, p);
    });
    return chunk(3, concat(out));
  });
  const file = concat([hex(T.PREAMBLE), chunk(0x66, enc.encode(name)), chunk(0x67, enc.encode(`${base}.dwp`)), hex(T.HEAD), ...containers, chunk(2, new Uint8Array(0))]);
  view(file).setUint32(0x28, file.length - 48, true);
  view(file).setUint32(0x4A, containers.length, true);
  return { name, dwp: file, zones: containers.length };
}
export function readDwp(u) {
  if (dec.decode(u.subarray(0,4)) !== 'DwPr') throw new Error('Cabecera DWP incorrecta.');
  if (view(u).getUint32(0x28,true) !== u.length - 48) throw new Error('Tamaño declarado incorrecto.');
  const top = parseChunks(u, 0x5A);
  const zones = top.filter(c => c.tag === 3).map(c => {
    const inner = parseChunks(c.payload), get = t => inner.find(x => x.tag === t)?.payload;
    const m = get(0x1F4), f = view(get(0x1F7)), pcm = get(0x205);
    return { root: m[0], low: m[1], high: m[2], velLow: m[3], velHigh: m[4], path: dec.decode(get(0x1F6)),
      frames: f.getUint32(0,true), channels: f.getUint32(8,true), sampleRate: f.getFloat32(16,true),
      loopMode: f.getUint32(20,true), loopStart: f.getUint32(24,true), loopEnd: f.getUint32(28,true), bits: f.getUint32(36,true), pcmLength: pcm?.length ?? 0 };
  });
  if (view(u).getUint32(0x4A,true) !== zones.length) throw new Error('El contador de muestras no coincide.');
  if (top.at(-1).tag !== 2) throw new Error('Falta el terminador.');
  return { name: dec.decode(top.find(c => c.tag === 0x66).payload), zones };
}

/** Comprueba la estructura antes de ofrecer la descarga. */
export function verifyDwp(result, zones) {
  const r = readDwp(result.dwp);
  if (r.zones.length !== (result.zones ?? zones.length)) throw new Error('Número de zonas incorrecto.');
  r.zones.forEach(z => {
    if (z.low > z.root || z.root > z.high) throw new Error('Rango de teclas incoherente.');
    if (z.pcmLength !== (z.frames+512)*2*z.bits/8) throw new Error('Audio incrustado mal formado.');
  });
  return r;
}
