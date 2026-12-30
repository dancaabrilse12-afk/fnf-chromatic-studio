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
    return r;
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
      f0[i] = a.f0[Math.round(pos[i])] > 0 ? hz * 2 ** (plan.cents(i*0.005) / 1200) : 0;
    }
    return synth(a, pos, f0, plan.formant, plan.outLen);
  }
  return { analyze, render };
}
