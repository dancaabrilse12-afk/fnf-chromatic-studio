import { $, guard, play, download, toast } from './common.js';
import { state } from './state.js';
import { createVoice, PRESETS } from '../core/voice.js';
import { loadWorld } from '../core/world.js';
import { decodeWav, encodeWav } from '../core/wav.js';
import { parseNotes } from '../core/notes.js';
import { renderSlots } from './generator-ui.js';

const SLIDERS = ['breath','intensity','tension','vibDepth','vibRate','vibDelay','portamento'];
let voicePromise, curve = [], last = null;

const bytes = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`No se pudo cargar ${url}`); return r.arrayBuffer(); };
const loadVoice = () => voicePromise ??= (async () => {
  const world = await loadWorld(await bytes('vendor/world.wasm')), vowels = {};
  for (const v of 'aeiou') vowels[v] = decodeWav(await bytes(`voz/${v}.wav`)).channels[0];
  return createVoice(world, vowels, 44100);
})().catch(e => { voicePromise = null; throw e; });

const options = () => ({ ...Object.fromEntries(SLIDERS.map(k => [k, +$('#v_' + k).value])), curve });
function labels() { SLIDERS.forEach(k => $('#o_' + k).textContent = $('#v_' + k).value); }

async function render() {
  const notes = parseNotes($('#vNotes').value, +$('#vDur').value);
  $('#vStatus').textContent = 'Cantando…';
  const voice = await loadVoice();
  await new Promise(r => setTimeout(r, 30)); // deja pintar el aviso
  last = voice.sing(notes, options());
  $('#vStatus').textContent = `${(last.y.length / 44100).toFixed(1)} s listos`;
  return last;
}

// Curva de tono: se dibuja con el dedo; arriba = +200 cents, abajo = −200
function drawCurve() {
  const c = $('#vCurve'), w = c.width = c.clientWidth, h = c.height = c.clientHeight;
  if (!w) return;
  const g = c.getContext('2d'), total = totalSeconds();
  g.strokeStyle = '#555'; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.strokeStyle = '#ff8a3d'; g.lineWidth = 2; g.beginPath();
  curve.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.t / total * w, h / 2 - p.cents / 200 * h / 2));
  g.stroke();
}
function totalSeconds() { try { return parseNotes($('#vNotes').value, +$('#vDur').value).reduce((s, n) => s + n.dur, 0); } catch { return 1; } }

export function initVoice() {
  const preset = () => { const p = PRESETS[$('#vPreset').value]; SLIDERS.forEach(k => $('#v_' + k).value = p[k]); labels(); };
  $('#vPreset').onchange = preset; preset();
  SLIDERS.forEach(k => $('#v_' + k).oninput = labels);
  const c = $('#vCurve'); let drawing = false;
  const point = e => {
    const r = c.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * totalSeconds();
    const cents = Math.max(-200, Math.min(200, (1 - (e.clientY - r.top) / r.height * 2) * 200));
    if (t >= 0 && (!curve.length || t > curve.at(-1).t + .02)) { curve.push({ t, cents }); drawCurve(); }
  };
  c.onpointerdown = e => { drawing = true; curve = []; c.setPointerCapture(e.pointerId); point(e); };
  c.onpointermove = e => drawing && point(e);
  c.onpointerup = c.onpointercancel = () => drawing = false;
  $('#vCurveClear').onclick = () => { curve = []; drawCurve(); };
  $('#vPlay').onclick = guard(async () => { const r = await render(); play([r.y], r.sampleRate); });
  $('#vSave').onclick = guard(async () => { const r = await render(); download(encodeWav({ sampleRate: r.sampleRate, channels: [r.y] }, 16), 'mi voz.wav', 'audio/wav'); });
  $('#vToSamples').onclick = guard(async () => {
    const voice = await loadVoice();
    [...'aeiou'].forEach((v, i) => {
      const r = voice.sing([{ vowel: v, midi: 65, dur: 2 }], { ...options(), vibDepth: 0, curve: [] });
      state.slots[i] = { name: v, fileName: `${v}.wav`, sampleRate: r.sampleRate, channels: [r.y] };
    });
    state.count = 5; $('#count').value = 5;
    $('#voice').value = 'utau'; $('#voice').dispatchEvent(new Event('change'));
    renderSlots();
    document.querySelector('[data-tab=gen]').click();
    toast('Las 5 vocales ya están cargadas. Pulsa Generate Chromatic.');
  });
  document.querySelector('[data-tab=voz]').addEventListener('click', drawCurve);
  addEventListener('resize', drawCurve);
}
