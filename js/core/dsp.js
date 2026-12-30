// DSP sin dependencias: remuestreo, detección de tono, TD-PSOLA, nivelado y segmentación
export const peakOf = chs => chs.reduce((m, c) => { for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } return m; }, 0);
export function normalize(chs, target = 0.98) {
  const p = peakOf(chs); if (p < 1e-9) return chs;
  return chs.map(c => c.map(x => x * target / p));
}
export function fade(chs, sr, inMs, outMs) {
  return chs.map(c => {
    const o = c.slice(), a = Math.min(Math.round(inMs*sr/1000), o.length >> 1), b = Math.min(Math.round(outMs*sr/1000), o.length >> 1);
    for (let i = 0; i < a; i++) o[i] *= i / a;
    for (let i = 0; i < b; i++) o[o.length-1-i] *= i / b;
    return o;
  });
}
export const fixLength = (chs, frames) => chs.map(c => { const o = new Float32Array(frames); o.set(c.subarray(0, frames)); return o; });
export const toMono = chs => chs.length === 1 ? chs[0] : chs[0].map((_, i) => chs.reduce((a, c) => a + c[i], 0) / chs.length);
export const withChannels = (chs, n) => n === 1 ? [toMono(chs)] : [chs[0], chs[1] || chs[0]];

const PHASES = 512, kernels = new Map();
function kernel(cutoff) { // filtro sinc precalculado por fase (mucho más rápido que calcularlo por muestra)
  let k = kernels.get(cutoff);
  if (k) return k;
  const half = Math.ceil(16 / cutoff), taps = 2*half, table = new Float32Array((PHASES+1) * taps);
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0; const row = p * taps;
    for (let j = 0; j < taps; j++) {
      const d = p/PHASES + half - 1 - j, a = Math.PI * d * cutoff;
      const w = Math.abs(d) >= half ? 0 : (Math.abs(a) < 1e-9 ? 1 : Math.sin(a)/a) * (0.5 + 0.5*Math.cos(Math.PI*d/half));
      table[row+j] = w; sum += w;
    }
    for (let j = 0; j < taps; j++) table[row+j] /= sum;
  }
  if (kernels.size > 64) kernels.clear();
  kernels.set(cutoff, k = { half, taps, table });
  return k;
}
export function resample(x, ratio) { // ratio = frecuencia entrada / salida
  if (Math.abs(ratio - 1) < 1e-9) return x.slice();
  const n = Math.max(1, Math.round(x.length / ratio)), out = new Float32Array(n);
  const { half, taps, table } = kernel(Math.min(1, 1 / ratio)), len = x.length;
  for (let i = 0; i < n; i++) {
    const t = i * ratio, k0 = Math.floor(t), ph = (t - k0) * PHASES, p = ph | 0, f = ph - p;
    const from = k0 - half + 1, r0 = p * taps, r1 = r0 + taps;
    let sum = 0;
    for (let j = Math.max(0, -from), end = Math.min(taps, len - from); j < end; j++) sum += x[from+j] * (table[r0+j] + (table[r1+j] - table[r0+j]) * f);
    out[i] = sum;
  }
  return out;
}

// YIN por tramas. Devuelve [{f0 (0 = sordo), center}]
export function pitchTrack(x, sr, { fmin = 50, fmax = 1200, threshold = 0.18, hopSec = 0.01 } = {}) {
  const maxLag = Math.floor(sr / fmin), minLag = Math.max(2, Math.floor(sr / fmax));
  const W = maxLag, hop = Math.max(1, Math.round(sr * hopSec)), frames = [];
  const d = new Float64Array(maxLag + 2), cm = new Float64Array(maxLag + 2);
  const peak = peakOf([x]);
  for (let center = 0; center < x.length; center += hop) {
    const start = Math.max(0, Math.min(x.length - W - maxLag - 1, center - ((W + maxLag) >> 1)));
    const w = Math.min(W, x.length - start - minLag);
    let energy = 0; for (let i = 0; i < w; i++) energy += x[start+i] ** 2;
    let f0 = 0;
    if (w > minLag*2 && Math.sqrt(energy / w) > peak * 0.03) {
      let acc = 0; cm[0] = 1;
      const top = Math.min(maxLag + 1, x.length - start - w);
      for (let lag = 1; lag <= top; lag++) {
        let s = 0; for (let i = 0; i < w; i++) { const e = x[start+i] - x[start+i+lag]; s += e*e; }
        d[lag] = s; acc += s; cm[lag] = acc ? s * lag / acc : 1;
      }
      for (let lag = minLag; lag < top; lag++) if (cm[lag] < threshold) {
        while (lag + 1 < top && cm[lag+1] < cm[lag]) lag++;
        const a = cm[lag-1], b = cm[lag], c = cm[lag+1], den = a - 2*b + c;
        f0 = sr / (lag + (den ? 0.5*(a-c)/den : 0));
        break;
      }
    }
    frames.push({ f0, center });
  }
  return frames;
}
export function medianF0(track) {
  const v = track.map(t => t.f0).filter(Boolean).sort((a,b) => a-b);
  return v.length ? v[v.length >> 1] : 0;
}

// Marcas de tono: una por periodo en zonas sonoras, cada 10 ms en zonas sordas
export function pitchMarks(x, sr, track) {
  const hop = Math.round(sr * 0.01), marks = [];
  const f0At = p => track[Math.max(0, Math.min(track.length-1, Math.round(p / hop)))]?.f0 || 0;
  const peakIn = (a, b) => { let best = a, v = -Infinity; for (let i = Math.max(0,a); i < Math.min(x.length,b); i++) if (x[i] > v) { v = x[i]; best = i; } return best; };
  let p = 0, prevVoiced = false;
  while (p < x.length) {
    const f0 = f0At(p);
    if (!f0) { const T = hop; marks.push({ pos: p, T, voiced: false }); p += T; prevVoiced = false; continue; }
    const T = Math.round(sr / f0);
    let pos;
    if (!prevVoiced) pos = peakIn(p, p + T);
    else { // correlación con el periodo anterior
      const ref = marks[marks.length-1].pos, r = Math.round(T * 0.2), h = T >> 1;
      let best = -Infinity; pos = ref + T;
      for (let c = ref + T - r; c <= ref + T + r; c++) {
        let s = 0, e = 1e-12;
        for (let k = -h; k < h; k += 2) { const a = x[ref+k] || 0, b = x[c+k] || 0; s += a*b; e += b*b; }
        const n = s / Math.sqrt(e); if (n > best) { best = n; pos = c; }
      }
    }
    if (pos >= x.length) break;
    marks.push({ pos, T, voiced: true }); prevVoiced = true; p = pos + T;
  }
  return marks;
}

// TD-PSOLA con tono plano (equivalente a "Replace pitch tier" + overlap-add de Praat)
// Estilo UTAU: estira la vocal hasta outLen (repitiendo su zona estable), aplica subida inicial,
// vibrato tardío y cambio de formantes ("gender")
export function utauPlan(x, sr, marks, outLen, o, region) {
  const voiced = marks.filter(m => m.voiced);
  const first = voiced[0]?.pos ?? 0, last = voiced.at(-1)?.pos ?? x.length - 1, span = last - first;
  const a = region?.a ?? first + span * 0.3, b = region?.b ?? first + span * 0.6;   // tramo sostenido
  const head = a, tail = x.length - b, body = Math.max(0, outLen - head - tail);
  const srcAt = t => {
    if (t < head) return t;                                        // ataque original
    if (t >= outLen - tail) return x.length - (outLen - t);        // final original
    return a + (t - head) / body * (b - a);                        // avanza una sola vez, sin repetir
  };
  const cents = sec => {
    const scoop = -o.scoop * Math.exp(-sec / 0.045) + o.scoop * 0.12 * Math.exp(-(((sec - 0.11) / 0.04) ** 2));
    const depth = o.vibrato * Math.max(0, Math.min(1, (sec - 0.3) / 0.25));
    return scoop + depth * Math.sin(2 * Math.PI * o.vibRate * (sec - 0.3));
  };
  return { outLen, srcAt, cents, formant: 2 ** (o.gender / 100 * 0.35) };
}

export function psola(x, sr, marks, targetHz, plan) {
  const outLen = plan?.outLen ?? x.length, g = plan?.formant ?? 1;
  const out = new Float32Array(outLen);
  if (!marks.length) { out.set(x.subarray(0, outLen)); return out; }
  const read = p => { const i = Math.floor(p), f = p - i; return i >= 0 && i + 1 < x.length ? x[i] * (1-f) + x[i+1] * f : 0; };
  let t = plan ? 0 : marks[0].pos, j = 0;
  while (t < outLen) {
    const src = plan ? plan.srcAt(t) : t;
    while (j + 1 < marks.length && Math.abs(marks[j+1].pos - src) <= Math.abs(marks[j].pos - src)) j++;
    while (j > 0 && Math.abs(marks[j-1].pos - src) < Math.abs(marks[j].pos - src)) j--;
    const m = marks[j], c = Math.floor(t), fr = t - c; // colocación con precisión de submuestra
    if (m.voiced) {
      const L = Math.max(2, Math.round(m.T / g));
      for (let k = -L; k < L; k++) {
        const d = c + k;
        if (d >= 0 && d < outLen) out[d] += read(m.pos + (k - fr) * g) * (0.5 + 0.5*Math.cos(Math.PI*(k-fr)/L));
      }
      t += sr / (targetHz * 2 ** ((plan ? plan.cents(t / sr) : 0) / 1200));
    } else {
      const L = m.T, at = Math.round(src);
      for (let k = -L; k < L; k++) {
        const s = at + k, d = c + k; // el tramo sordo se copia sin cambiar el tono
        if (s >= 0 && s < x.length && d >= 0 && d < outLen) out[d] += x[s] * (0.5 + 0.5*Math.cos(Math.PI*k/L));
      }
      t += L;
    }
  }
  return out;
}

export function detectSilences(chs, sr, { thresholdDb = -45, minSilenceMs = 60, minNoteMs = 30 } = {}) {
  const x = toMono(chs), win = Math.max(1, Math.round(sr*0.005)), th = 10 ** (thresholdDb/20);
  const minSil = Math.round(minSilenceMs*sr/1000), minNote = Math.round(minNoteMs*sr/1000);
  const regions = []; let start = -1, last = 0;
  for (let i = 0; i < x.length; i += win) {
    let p = 0; for (let k = i; k < Math.min(x.length, i+win); k++) p = Math.max(p, Math.abs(x[k]));
    if (p > th) { if (start < 0) start = i; last = Math.min(x.length, i+win); }
    else if (start >= 0 && i - last >= minSil) { if (last-start >= minNote) regions.push({ start, end: last }); start = -1; }
  }
  if (start >= 0 && last-start >= minNote) regions.push({ start, end: last });
  return regions;
}
export function detectTransients(chs, sr, { sensitivity = 2.5, minGapMs = 80 } = {}) {
  const x = toMono(chs), win = Math.round(sr*0.01), e = [];
  for (let i = 0; i < x.length; i += win) { let s = 0; for (let k = i; k < Math.min(x.length,i+win); k++) s += x[k]*x[k]; e.push(Math.sqrt(s/win)); }
  const floor = Math.max(...e, 0) * 0.08, gap = Math.round(minGapMs/10), at = []; let last = -gap;
  for (let i = 0; i < e.length; i++) {
    const prev = i ? (e[i-1] + (e[i-2] || 0)) / 2 : 0;
    if (e[i] > floor && e[i] > prev * sensitivity && i - last >= gap) { at.push(i*win); last = i; }
  }
  return at.map((s, i) => ({ start: s, end: at[i+1] ?? x.length }));
}
export function trimSilenceEnd(chs, start, end, th = 1e-4) {
  let e = end; while (e > start + 1 && chs.every(c => Math.abs(c[e-1]) <= th)) e--;
  return e;
}
