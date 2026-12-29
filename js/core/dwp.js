// SPDX-License-Identifier: LGPL-3.0-or-later
// Escritor/lector DWP portado de la especificación y código de ConvertWithMoss (c) Jürgen Moßgraber
import * as T from './dwp-templates.js';
import { flName } from './music.js';
import { encodeWav, pcmBytes } from './wav.js';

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

/** zones: [{midi, channels, sampleRate}] */
export function buildDwp(rawName, zones, opt = {}) {
  const { monolithic = false, bits = 16, velLow = 0, velHigh = 127, loop = 'off', loopStart = 25, loopEnd = 90, extendEdges = true, release = null } = opt;
  if (!zones.length) throw new Error('No hay zonas que exportar.');
  if (!(velLow >= 0 && velHigh <= 127 && velLow <= velHigh)) throw new Error('Rango de velocidad no válido.');
  if (loop !== 'off' && !(loopStart >= 0 && loopEnd <= 100 && loopStart < loopEnd)) throw new Error('Puntos de bucle no válidos.');
  const sorted = [...zones].sort((a,b) => a.midi - b.midi);
  if (new Set(sorted.map(z => z.midi)).size !== sorted.length) throw new Error('Hay notas raíz repetidas.');
  const name = safeName(rawName), samples = [];
  const head = [chunk(0x66, enc.encode(name)), chunk(0x67, enc.encode(`D:\\${name}.dwp`)), chunk(0x68, new Uint8Array(10)),
    chunk(0x69, hex(T.TEMPLATE_PROGRAM_1)), chunk(0x6A, hex(T.TEMPLATE_PROGRAM_2)), chunk(0x6B, hex(T.TEMPLATE_PROGRAM_3)),
    chunk(0x6C, hex(T.TEMPLATE_PROGRAM_4)), chunk(0x6C, hex(T.TEMPLATE_PROGRAM_4))];
  for (let i = 0; i < 4; i++) head.push(chunk(0x6D, new Uint8Array(4)));
  for (let i = 0; i < 100; i++) { const s = new Uint8Array(13), v = view(s); v.setUint32(0,i,true); v.setFloat32(5,1,true); head.push(chunk(0x6E, s)); }
  const template = parseChunks(hex(T.TEMPLATE_CONTAINER));
  const containers = sorted.map((z, i) => {
    const nch = z.channels.length, real = z.channels[0].length;
    const frames = monolithic ? Math.max(512, Math.ceil(real/512)*512) : real;
    const sample = `${name}_${flName(z.midi)}_${Math.max(1, velHigh)}`;
    const out = [];
    for (const c of template) {
      let p = c.payload;
      if (c.tag === 0x1F4) {
        p = p.slice(); const v = view(p);
        p[0] = z.midi;
        p[1] = i === 0 && extendEdges ? 0 : z.midi;
        // cada zona llega hasta la siguiente raíz
        p[2] = i === sorted.length-1 ? (extendEdges ? 127 : z.midi) : sorted[i+1].midi - 1;
        p[3] = velLow; p[4] = velHigh; v.setFloat32(9,1,true); v.setFloat32(13,0.5,true);
      } else if (c.tag === 0x1F5) p = enc.encode(sample);
      else if (c.tag === 0x1F6) p = enc.encode(`D:\\${name}\\${sample}.wav`);
      else if (c.tag === 0x1F7) {
        p = p.slice(); const v = view(p);
        let stride = 1; while (stride < Math.ceil(frames/8192)) stride *= 2;
        v.setUint32(0,frames,true); v.setUint32(8,nch,true); v.setUint32(12,Math.max(4,stride),true); v.setFloat32(16,z.sampleRate,true);
        const looped = loop !== 'off';
        v.setUint32(20, looped ? 2 : 0, true);
        v.setUint32(24, looped ? Math.floor(real*loopStart/100) : 0, true);
        v.setUint32(28, looped ? Math.floor(real*loopEnd/100) : 0, true);
        v.setUint32(36, bits, true);
      } else if (c.tag === 0x1FD && release != null) { p = p.slice(); view(p).setFloat32(12, Math.max(0, Math.min(1, release)), true); }
      else if (c.tag === 0x4 && monolithic) {
        const b = bits/8, plane = (frames+512)*b, pcm = new Uint8Array(plane*nch);
        z.channels.forEach((ch, k) => pcmBytes(ch, bits, view(pcm), k*plane + 256*b, b));
        out.push(chunk(0x205, pcm));
      }
      out.push(chunk(c.tag, p));
    }
    if (!monolithic) samples.push({ path: `${name}/${sample}.wav`, data: new Uint8Array(encodeWav({ sampleRate: z.sampleRate, channels: z.channels }, bits)) });
    return chunk(3, concat(out));
  });
  const pre = hex(T.TEMPLATE_PREAMBLE);
  const file = concat([pre, ...head, ...containers, chunk(2, new Uint8Array(0))]);
  view(file).setUint32(0x28, file.length - 48, true);
  view(file).setUint32(0x4A, containers.length, true);
  return { name, dwp: file, samples };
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
export function verifyDwp(result, zones, monolithic) {
  const r = readDwp(result.dwp);
  if (r.zones.length !== zones.length) throw new Error('Número de zonas incorrecto.');
  r.zones.forEach((z, i) => {
    if (z.low > z.root || z.root > z.high) throw new Error('Rango de teclas incoherente.');
    if (i && z.low !== r.zones[i-1].high + 1 && z.low !== z.root) throw new Error('Zonas solapadas.');
    if (monolithic) { if (z.frames % 512 || z.pcmLength !== (z.frames+512)*z.channels*z.bits/8) throw new Error('Audio incrustado mal formado.'); }
    else if (!result.samples.some(s => s.path.endsWith('/' + z.path.split('\\').pop()))) throw new Error('Falta un WAV referenciado.');
  });
  return r;
}
