// Motor WORLD (M. Morise, BSD) compilado a WebAssembly: ver wasm/bridge.cpp
export async function loadWorld(bytes) {
  const env = { sin: Math.sin, cos: Math.cos, exp: Math.exp, log: Math.log, log10: Math.log10, pow: Math.pow, atan: Math.atan, fmod: (a, b) => a % b };
  const { instance } = await WebAssembly.instantiate(bytes, { env });
  const w = instance.exports;
  const alloc = n => w.walloc(n * 8);
  const f64 = (p, n) => new Float64Array(w.memory.buffer, p, n); // crear tras cada llamada: la memoria puede crecer

  function analyze(x, fs) {
    const n = x.length, nf = w.frames(fs, n), bins = w.fft_size(fs) / 2 + 1;
    const px = alloc(n), pf = alloc(nf), ps = alloc(nf*bins), pa = alloc(nf*bins);
    f64(px, n).set(x);
    w.analyze(px, n, fs, pf, ps, pa);
    const r = { fs, n, nf, bins, f0: f64(pf, nf).slice(), sp: f64(ps, nf*bins).slice(), ap: f64(pa, nf*bins).slice() };
    [px, pf, ps, pa].forEach(w.wfree);
    return smooth(r);
  }

  // Deja el análisis listo para alargar sin vibraciones: busca el tramo más estable de la vocal,
  // suaviza la envolvente espectral en el tiempo y le da volumen parejo
  function smooth(a) {
    const { nf, bins, f0 } = a, hop = a.fs * 0.005;
    let lo = 0, hi = nf - 1;
    while (lo < nf - 1 && !(f0[lo] > 0)) lo++;
    while (hi > lo && !(f0[hi] > 0)) hi--;
    if (hi - lo < 6) return a;
    const lg = a.sp.map(v => Math.log(v + 1e-20)), energy = new Float64Array(nf), flux = new Float64Array(nf);
    for (let i = 0; i < nf; i++) {
      for (let k = 0; k < bins; k++) energy[i] += a.sp[i*bins+k];
      if (i) { for (let k = 0; k < bins/4; k++) flux[i] += Math.abs(lg[i*bins+k] - lg[(i-1)*bins+k]); }
    }
    const span = hi - lo, width = Math.min(Math.max(4, Math.round(span * 0.25)), 40), peak = Math.max(...energy.subarray(lo, hi+1));
    let best = lo + Math.round(span * 0.3), score = Infinity;
    for (let s = lo + Math.round(span * 0.2); s + width <= lo + Math.round(span * 0.85); s++) {
      let c = 0;
      for (let i = s; i <= s + width; i++) c += flux[i] / (bins/4) + 0.6 * Math.max(0, -Math.log10(energy[i] / peak + 1e-9));
      if (c < score) { score = c; best = s; }
    }
    const from = best, to = best + width;
    // media móvil (en logaritmo) de cada banda: radio corto en todo, largo dentro del tramo sostenido
    const sp = new Float64Array(a.sp.length), ap = new Float64Array(a.ap.length);
    for (let i = 0; i < nf; i++) {
      const inside = Math.max(0, Math.min(1, (i - from + width/2) / (width/2), (to + width/2 - i) / (width/2)));
      const r = 1 + Math.round(inside * width / 2), i0 = Math.max(lo, i - r), i1 = Math.min(hi, i + r);
      if (i < lo || i > hi) { for (let k = 0; k < bins; k++) { sp[i*bins+k] = a.sp[i*bins+k]; ap[i*bins+k] = a.ap[i*bins+k]; } continue; }
      for (let k = 0; k < bins; k++) {
        let s = 0, p = 0;
        for (let j = i0; j <= i1; j++) { s += lg[j*bins+k]; p += a.ap[j*bins+k]; }
        sp[i*bins+k] = Math.exp(s / (i1-i0+1)); ap[i*bins+k] = p / (i1-i0+1);
      }
    }
    const sum = i => { let e = 0; for (let k = 0; k < bins; k++) e += sp[i*bins+k]; return e; };
    const e0 = sum(from), e1 = sum(to);
    for (let i = from; i <= to; i++) {
      const g = (e0 + (e1 - e0) * (i - from) / width) / sum(i);
      for (let k = 0; k < bins; k++) sp[i*bins+k] *= g;
    }
    a.sp = sp; a.ap = ap;
    a.region = { a: from * hop, b: to * hop };
    a.voicedSpan = [lo, hi];
    return a;
  }

  // Resíntesis: pos = cuadro de origen por cuadro de salida; f0 = tono pedido (0 = sordo)
  function synth(a, pos, f0, warp, length) {
    const nout = pos.length;
    const ps = alloc(a.nf*a.bins), pa = alloc(a.nf*a.bins), pp = alloc(nout), pf = alloc(nout), py = alloc(length);
    f64(ps, a.sp.length).set(a.sp); f64(pa, a.ap.length).set(a.ap); f64(pp, nout).set(pos); f64(pf, nout).set(f0);
    w.synth(ps, pa, a.nf, pp, pf, nout, a.fs, warp, py, length);
    const y = Float32Array.from(f64(py, length));
    [ps, pa, pp, pf, py].forEach(w.wfree);
    return y;
  }

  /** Una nota estilo UTAU. plan = utauPlan() en muestras */
  function render(a, hz, plan) {
    const hop = a.fs * 0.005, nout = Math.floor(plan.outLen / hop) + 1;
    const pos = new Float64Array(nout), f0 = new Float64Array(nout);
    for (let i = 0; i < nout; i++) {
      pos[i] = Math.max(0, Math.min(a.nf - 1, plan.srcAt(i*hop) / hop));
      const j = Math.round(pos[i]), inSpan = a.voicedSpan && j >= a.voicedSpan[0] && j <= a.voicedSpan[1]; // sin huecos sordos dentro de la vocal
      f0[i] = inSpan || a.f0[j] > 0 ? hz * 2 ** (plan.cents(i*0.005) / 1200) : 0;
    }
    return synth(a, pos, f0, plan.formant, plan.outLen);
  }
  return { analyze, render, synth };
}
