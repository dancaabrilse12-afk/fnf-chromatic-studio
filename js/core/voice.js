// Motor de voz cantada: resíntesis WORLD a partir de las cinco vocales de /voz
export const PRESETS = {
  suave:   { breath: .30, intensity: .45, tension: -.25, vibDepth: 30, vibRate: 5.4, vibDelay: .45, portamento: 130 },
  natural: { breath: .18, intensity: .60, tension: 0,    vibDepth: 40, vibRate: 5.6, vibDelay: .40, portamento: 100 },
  emotiva: { breath: .12, intensity: .85, tension: .25,  vibDepth: 65, vibRate: 5.8, vibDelay: .30, portamento: 90 },
  susurro: { breath: .80, intensity: .25, tension: -.6,  vibDepth: 15, vibRate: 5.0, vibDelay: .60, portamento: 140 },
};
const HOP = 0.005;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = x => (1 - Math.cos(Math.PI * clamp(x, 0, 1))) / 2;
const midiHz = m => 440 * 2 ** ((m - 69) / 12);

// ruido lento y suave, repetible: las pequeñas variaciones de una persona
function drift(seed) {
  let s = seed;
  const p = Array.from({ length: 512 }, () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1);
  return t => { const i = Math.floor(t), k = ease(t - i); return p[i & 511] * (1 - k) + p[(i + 1) & 511] * k; };
}

export function createVoice(world, vowels, sampleRate) {
  const an = {};
  for (const [v, x] of Object.entries(vowels)) {
    const a = world.analyze(x, sampleRate);
    let e = 0, n = 0;
    for (let i = Math.floor(a.nf * .2); i < a.nf * .8; i++, n++) for (let k = 0; k < a.bins; k++) e += a.sp[i * a.bins + k];
    for (let i = 0; i < a.sp.length; i++) a.sp[i] *= n / e;   // todas las vocales con la misma fuerza
    an[v] = a;
  }
  const { bins } = Object.values(an)[0];
  const binHz = sampleRate / 2 / (bins - 1);

  function frame(a, where, sp, ap) {   // where: -1..1 dentro de la parte estable
    const p = clamp(a.nf * (.5 + .3 * where), 0, a.nf - 1.001), i = Math.floor(p), k = p - i;
    for (let j = 0; j < bins; j++) {
      sp[j] = Math.log(a.sp[i * bins + j] + 1e-20) * (1 - k) + Math.log(a.sp[(i + 1) * bins + j] + 1e-20) * k;
      ap[j] = a.ap[i * bins + j] * (1 - k) + a.ap[(i + 1) * bins + j] * k;
    }
  }

  /** notes: [{vowel:'a'|'e'|'i'|'o'|'u'|null, midi, dur}]; opts: ver PRESETS + curve:[{t,cents}] */
  function sing(notes, opts = {}) {
    const o = { ...PRESETS.natural, curve: [], ...opts };
    if (!notes.length) throw new Error('No hay notas que cantar.');
    let t = 0;
    const list = notes.map(n => { const r = { ...n, start: t, end: t += n.dur }; return r; });
    if (t > 30) throw new Error('Máximo 30 segundos por frase.');
    const nf = Math.floor(t / HOP) + 1, sp = new Float64Array(nf * bins), ap = new Float64Array(nf * bins);
    const f0 = new Float64Array(nf), gain = new Float64Array(nf);
    const wander = drift(11), jitter = drift(23), shimmer = drift(37), vibVar = drift(51);
    const porta = Math.max(.02, o.portamento / 1000);
    const s1 = new Float64Array(bins), a1 = new Float64Array(bins), s2 = new Float64Array(bins), a2 = new Float64Array(bins);
    let idx = 0, phase = 0;
    for (let i = 0; i < nf; i++) {
      const s = i * HOP;
      while (idx < list.length - 1 && s >= list[idx].end) idx++;
      const n = list[idx], prev = list[idx - 1], next = list[idx + 1];
      if (!n.vowel) continue;
      // mezcla con la nota vecina alrededor del cambio
      let other = n, mix = 0;
      if (prev?.vowel && s - n.start < porta / 2) { other = prev; mix = 1 - ease(.5 + (s - n.start) / porta); }
      else if (next?.vowel && n.end - s < porta / 2) { other = next; mix = ease(.5 - (n.end - s) / porta); }
      const onset = prev?.vowel ? Infinity : s - n.start, release = next?.vowel ? Infinity : n.end - s;
      frame(an[n.vowel], wander(s * 2.1), s1, a1);
      if (mix) frame(an[other.vowel], wander(s * 2.1), s2, a2);

      // tono
      let midi = n.midi * (1 - mix) + other.midi * mix;
      const since = s - n.start;
      const vib = clamp((since - o.vibDelay) / .35, 0, 1) * clamp((n.end - s) / .1, 0, 1);
      phase += 2 * Math.PI * o.vibRate * (1 + .07 * vibVar(s * 1.3)) * HOP;
      let cents = o.vibDepth * vib * (1 + .2 * vibVar(s * .9 + 40)) * Math.sin(phase) + 7 * wander(s * 1.7 + 9) + 4 * jitter(s * 14);
      if (onset < .2) cents -= 60 * Math.exp(-onset / .055);
      if (release < .2) cents -= 30 * (1 - release / .2) ** 2;
      for (let c = 0; c + 1 < o.curve.length; c++) {
        const p = o.curve[c], q = o.curve[c + 1];
        if (s >= p.t && s < q.t) cents += p.cents + (q.cents - p.cents) * (s - p.t) / (q.t - p.t);
      }
      const hz = midiHz(midi + cents / 100);
      f0[i] = hz;

      // timbre: identidad estable al cambiar de tono, aire, fuerza y tensión
      const warp = 1.07 * clamp(hz / 350, .5, 2.2) ** .06;
      const breathNow = clamp(o.breath + (onset < .09 ? .5 * (1 - onset / .09) : 0) + (release < .15 ? .4 * (1 - release / .15) : 0), 0, 1);
      const force = clamp(o.intensity + .08 * Math.sin(Math.PI * clamp(since / n.dur, 0, 1)) - .05, 0, 1);
      for (let j = 0; j < bins; j++) {
        const x = j / warp, k = Math.min(bins - 2, Math.floor(x)), f = Math.min(1, x - k), q = j * binHz;
        let lg = s1[k] * (1 - f) + s1[k + 1] * f, air = a1[k] * (1 - f) + a1[k + 1] * f;
        if (mix) { lg = lg * (1 - mix) + (s2[k] * (1 - f) + s2[k + 1] * f) * mix; air = air * (1 - mix) + (a2[k] * (1 - f) + a2[k + 1] * f) * mix; }
        let db = q > 800 ? (force - .6) * 9 * Math.log2(q / 800) : 0;
        db += o.tension * 8 * Math.exp(-(((q - 3000) / 1200) ** 2));
        if (o.tension > 0) air *= 1 - .5 * o.tension;
        air += (1 - air) * breathNow * .75 * clamp((q - 1200) / 4500, 0, 1);
        sp[i * bins + j] = Math.exp(lg) * 10 ** (db / 10);
        ap[i * bins + j] = clamp(air, .001, .999);
      }
      gain[i] = ease(onset / .07) * ease(release / .16) * (1 - .12 * Math.sin(Math.PI * mix))
        * (.88 + .24 * force * Math.sin(Math.PI * clamp(since / n.dur * .8 + .1, 0, 1))) * (1 + .04 * shimmer(s * 5));
    }
    const length = Math.round(t * sampleRate);
    const pos = Float64Array.from({ length: nf }, (_, i) => i);
    const y = world.synth({ sp, ap, nf, bins, fs: sampleRate }, pos, f0, 1, length);
    let rms = 0, count = 0, peak = 0;
    for (let i = 0; i < length; i++) {
      const p = i / (sampleRate * HOP), k = Math.min(nf - 2, Math.floor(p)), f = Math.min(1, p - k);
      y[i] *= gain[k] * (1 - f) + gain[k + 1] * f;
      if (gain[k] > .5) { rms += y[i] * y[i]; count++; }
      peak = Math.max(peak, Math.abs(y[i]));
    }
    const g = Math.min((.07 + .13 * o.intensity) / Math.sqrt(rms / Math.max(1, count) || 1), .97 / (peak || 1));
    for (let i = 0; i < length; i++) y[i] *= g;
    return { y, f0, sampleRate };
  }
  return { sing };
}
