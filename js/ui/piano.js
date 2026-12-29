import { $, el, audioCtx, toBuffer } from './common.js';
import { on } from './state.js';
import { NOTES } from '../core/music.js';

let chrom = null, buffers = new Map(), base = 36;
const LOW = ['KeyZ','KeyS','KeyX','KeyD','KeyC','KeyV','KeyG','KeyB','KeyH','KeyN','KeyJ','KeyM'];
const HIGH = ['KeyQ','Digit2','KeyW','Digit3','KeyE','KeyR','Digit5','KeyT','Digit6','KeyY','Digit7','KeyU'];
const held = new Map();

function noteOn(midi, id) {
  const n = chrom?.notes.find(x => x.midi === midi); if (!n) return;
  noteOff(id);
  if (!buffers.has(midi)) buffers.set(midi, toBuffer(n.channels, chrom.sampleRate));
  const ctx = audioCtx(), s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = buffers.get(midi); s.connect(g).connect(ctx.destination); s.start();
  const key = $(`#piano [data-midi="${midi}"]`); key?.classList.add('down');
  held.set(id, { s, g, key });
  $('#pianoInfo').textContent = `${n.name} · muestra: ${n.sourceName}`;
}
function noteOff(id) {
  const h = held.get(id); if (!h) return; held.delete(id);
  const t = audioCtx().currentTime;
  h.g.gain.setTargetAtTime(0, t, 0.03); h.s.stop(t + 0.2); h.key?.classList.remove('down');
}
function build() {
  const box = $('#piano'); box.textContent = ''; buffers = new Map(); held.clear();
  if (!chrom) { $('#pianoInfo').textContent = 'Genera o carga una cromática.'; return; }
  let x = 0;
  chrom.notes.forEach(n => {
    const black = NOTES[n.midi % 12].includes('#');
    const k = el('div', { className: 'key ' + (black ? 'b' : 'w'), title: `${n.name} ← ${n.sourceName}` }, el('b', { textContent: n.name }), el('small', { textContent: n.sourceName }));
    k.dataset.midi = n.midi;
    k.style.left = (black ? Math.max(0, x - 14) : x) + 'px';
    if (!black) x += 38;
    k.onpointerdown = e => { k.releasePointerCapture(e.pointerId); noteOn(n.midi, 'mouse'); };
    k.onpointerenter = e => { if (e.buttons === 1) noteOn(n.midi, 'mouse'); };
    box.append(k);
  });
  base = Math.floor(chrom.notes[0].midi / 12) * 12;
  $('#pianoInfo').textContent = `${chrom.notes.length} notas: ${chrom.notes[0].name} – ${chrom.notes.at(-1).name}`;
}
export function initPiano() {
  on('chromatic', c => { chrom = c; build(); });
  addEventListener('pointerup', () => noteOff('mouse'));
  $('#pianoToggle').onclick = () => { const p = $('#piano'); p.hidden = !p.hidden; document.body.style.paddingBottom = p.hidden ? '80px' : '230px'; };
  addEventListener('keydown', e => {
    if (!chrom || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { base = Math.max(0, Math.min(108, base + (e.code === 'ArrowLeft' ? -12 : 12))); $('#pianoInfo').textContent = `Teclado desde C${base/12 - 1}`; $(`#piano [data-midi="${base}"]`)?.scrollIntoView({ inline: 'start', block: 'nearest' }); return; }
    const i = LOW.indexOf(e.code), j = HIGH.indexOf(e.code);
    if (i < 0 && j < 0) return;
    e.preventDefault(); if (!e.repeat) noteOn(base + (i >= 0 ? i : 12 + j), e.code);
  });
  addEventListener('keyup', e => noteOff(e.code));
}
