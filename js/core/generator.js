import { midiName, midiHz, validateRange, toMidi } from './music.js';
import { resample, toMono, withChannels, pitchTrack, pitchMarks, psola, medianF0, utauPlan, normalize, fade, fixLength } from './dsp.js';

export function buildOrder(mode, count, range, rnd = Math.random) {
  const idx = [...Array(count).keys()];
  if (mode === 'random') return Array.from({ length: range }, () => Math.floor(rnd() * count));
  if (mode === 'shuffle') for (let i = count - 1; i > 0; i--) { const j = Math.floor(rnd()*(i+1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return Array.from({ length: range }, (_, i) => idx[i % count]);
}

export function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const DEFAULTS = { noteIndex: 0, octave: 2, range: 36, order: 'sequential', pitched: true, algorithm: 'psola',
  normalize: false, voice: 'normal', engine: 'world', vibrato: 25, vibRate: 5.5, scoop: 120, gender: 0, fadeIn: 0, fadeOut: 0, gap: 0.3, fixedLength: 0, sampleRate: 48000, channels: 1, bits: 16, dump: false };

// samples: [{name, sampleRate, channels:[Float32Array]}]
export function generate(samples, options, onProgress = () => {}) {
  const o = { ...DEFAULTS, ...options };
  if (o.voice === 'utau' && o.engine === 'world' && o.pitched && !o.world) throw new Error('El motor WORLD no se cargó.');
  if (samples.length < 5 || samples.length > 7) throw new Error('Se necesitan entre 5 y 7 muestras.');
  samples.forEach(s => { if (!s?.channels?.[0]?.length) throw new Error('Hay muestras vacías.'); });
  validateRange(o.noteIndex, o.octave, o.range);
  if (o.gap < 0 || o.fixedLength < 0 || o.fadeIn < 0 || o.fadeOut < 0) throw new Error('Gap, duración y fundidos no pueden ser negativos.');
  const warnings = [];
  const prepared = samples.map((s, i) => {
    onProgress(0, o.range, `Analizando ${s.name}`);
    const channels = withChannels(s.channels, o.channels).map(c => resample(c, s.sampleRate / o.sampleRate));
    if (!o.pitched) return { channels };
    const mono = toMono(channels), track = pitchTrack(mono, o.sampleRate), f0 = medianF0(track);
    if (!f0) warnings.push(`"${s.name}": no se detectó tono; sus notas quedan sin afinar.`);
    const marks = f0 ? pitchMarks(mono, o.sampleRate, track) : null;
    const world = o.voice === 'utau' && o.engine === 'world' && f0 ? o.world : null;
    return { channels, f0, marks, index: i, analysis: world ? channels.map(c => world.analyze(c, o.sampleRate)) : null };
  });
  const order = buildOrder(o.order, samples.length, o.range, o.seed != null ? seeded(o.seed) : Math.random);
  const start = toMidi(o.noteIndex, o.octave);
  const quiet = [], rms = c => Math.sqrt(c.reduce((a, v) => a + v*v, 0) / c.length);
  const notes = order.map((src, i) => {
    const midi = start + i, p = prepared[src];
    let chs = p.channels;
    const utau = o.voice === 'utau' && o.pitched && p.f0;
    if (utau) {
      const len = o.fixedLength > 0 ? Math.round(o.fixedLength * o.sampleRate) : chs[0].length;
      chs = chs.map((c, k) => {
        const plan = utauPlan(c, o.sampleRate, p.marks, len, o);
        return p.analysis ? o.world.render(p.analysis[k], midiHz(midi), plan) : psola(c, o.sampleRate, p.marks, midiHz(midi), plan);
      });
    } else if (o.pitched && p.f0) chs = o.algorithm === 'resample'
      ? chs.map(c => resample(c, midiHz(midi) / p.f0))
      : chs.map(c => psola(c, o.sampleRate, p.marks, midiHz(midi)));
    if (o.pitched && p.f0 && rms(chs[0]) < rms(p.channels[0]) * 0.2) quiet.push(midiName(midi));
    if (o.fixedLength > 0) chs = fixLength(chs, Math.round(o.fixedLength * o.sampleRate));
    if (o.fadeIn || o.fadeOut) chs = fade(chs, o.sampleRate, o.fadeIn, o.fadeOut);
    if (o.normalize) chs = normalize(chs);
    else if (o.pitched) { // evita recorte por solapamiento
      let pk = 0; for (const c of chs) for (let k = 0; k < c.length; k++) pk = Math.max(pk, Math.abs(c[k]));
      if (pk > 0.98) chs = normalize(chs);
    }
    onProgress(i + 1, o.range, midiName(midi));
    return { midi, name: midiName(midi), source: src, sourceName: samples[src].name, channels: chs.map(c => c === p.channels[0] ? c.slice() : c) };
  });
  if (quiet.length) warnings.push(`Notas con volumen muy bajo (${quiet.join(', ')}): quedan muy lejos del tono de la muestra. Usa muestras más agudas, Peak Normalize o Remuestreo.`);
  return { ...assemble(notes, o.sampleRate, o.gap), notes, warnings, bits: o.bits };
}

export function assemble(notes, sampleRate, gap) {
  const gapF = Math.round(gap * sampleRate), nch = notes[0].channels.length;
  const total = notes.reduce((a, n) => a + n.channels[0].length, 0) + gapF * (notes.length - 1);
  const channels = Array.from({ length: nch }, () => new Float32Array(total));
  const markers = []; let pos = 0;
  notes.forEach(n => {
    n.channels.forEach((c, i) => channels[i].set(c, pos));
    markers.push({ pos, label: n.name, length: n.channels[0].length });
    pos += n.channels[0].length + gapF;
  });
  return { sampleRate, channels, markers };
}
