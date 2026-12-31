import { $, el, guard, play, decodeFile, download, drawWave, toast } from './common.js';
import { state } from './state.js';
import { normalize } from '../core/dsp.js';
import { encodeWav } from '../core/wav.js';

let undo = [], redo = [], view = { from: 0, to: 0 }, sel = { a: 0, b: 0 }, drag = null, src = null;
const ed = () => state.editor, len = () => ed()?.channels[0].length ?? 0;
const snap = () => ({ channels: ed().channels, markers: ed().markers.map(m => ({ ...m })) });

export function openInEditor(audio) {
  state.editor = { sampleRate: audio.sampleRate, channels: audio.channels, markers: audio.markers.map(m => ({ ...m })) };
  undo = []; redo = []; view = { from: 0, to: len() }; sel = { a: 0, b: len() };
  render();
}
function commit(next) { undo.push(snap()); if (undo.length > 30) undo.shift(); redo = []; Object.assign(ed(), next); ed().markers.sort((a,b) => a.pos-b.pos); clampView(); render(); }
function history(from, to) { if (!from.length) return; to.push(snap()); Object.assign(ed(), from.pop()); clampView(); render(); }
function clampView() {
  const n = len(); let span = Math.min(n, Math.max(64, view.to - view.from));
  view.from = Math.max(0, Math.min(n - span, view.from)); view.to = view.from + span;
  sel.a = Math.min(sel.a, n); sel.b = Math.min(sel.b, n);
}
const x2s = x => Math.round(view.from + x / $('#edWave').clientWidth * (view.to - view.from));
const s2x = (s, w) => (s - view.from) / (view.to - view.from) * w;

function draw() {
  const c = $('#edWave'); if (!ed() || !c.clientWidth) return;
  const { g, w, h } = drawWave(c, ed().channels[0], { ...view, color: '#c9d3da' });
  g.fillStyle = 'rgba(255,138,61,.28)'; g.fillRect(s2x(sel.a,w), 0, Math.max(1, s2x(sel.b,w) - s2x(sel.a,w)), h);
  g.font = '11px system-ui';
  ed().markers.forEach(m => { const x = s2x(m.pos, w); if (x < -40 || x > w) return; g.fillStyle = '#ff8a3d'; g.fillRect(x, 0, 1, h); g.fillRect(x, 0, 30, 14); g.fillStyle = '#000'; g.fillText(m.label.slice(0,5), x+2, 11); });
}
function render() {
  if (!ed()) return;
  const sr = ed().sampleRate;
  draw();
  $('#selStart').value = (sel.a/sr).toFixed(3); $('#selEnd').value = (sel.b/sr).toFixed(3);
  const rest = len() - (view.to - view.from);
  $('#edScroll').value = rest ? view.from / rest * 1000 : 0;
  $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  const table = el('table', {}, el('tr', {}, ...['Marcador','Posición (s)',''].map(t => el('th', { textContent: t }))));
  ed().markers.forEach((m, i) => table.append(el('tr', {},
    el('td', {}, el('input', { value: m.label, onchange: e => edit(i, { label: e.target.value }) })),
    el('td', {}, el('input', { type: 'number', step: 0.001, value: (m.pos/sr).toFixed(3), onchange: e => edit(i, { pos: Math.max(0, Math.min(len()-1, Math.round(e.target.value*sr))), length: 0 }) })),
    el('td', {}, el('button', { textContent: '▶', onclick: () => { const [a,b] = region(i); play(part(a,b), sr); } }), ' ',
      el('button', { textContent: '✕', onclick: () => commit({ markers: snap().markers.filter((_, k) => k !== i) }) })))));
  $('#edMarkers').replaceChildren(table);
}
function edit(i, patch) { const markers = snap().markers; Object.assign(markers[i], patch); commit({ markers }); }
function region(i) { const m = ed().markers[i], next = ed().markers[i+1]?.pos ?? len(); return [m.pos, m.length ? Math.min(next, m.pos + m.length) : next]; }
const part = (a, b) => ed().channels.map(c => c.slice(a, b));
function zoom(f, center = (view.from+view.to)/2) {
  const span = (view.to - view.from) * f, rel = (center - view.from) / (view.to - view.from);
  view.from = Math.round(center - span*rel); view.to = view.from + Math.round(span); clampView(); render();
}
function splice(a, b) { // elimina [a,b)
  const channels = ed().channels.map(c => { const o = new Float32Array(c.length - (b-a)); o.set(c.subarray(0,a)); o.set(c.subarray(b), a); return o; });
  const markers = snap().markers.filter(m => m.pos < a || m.pos >= b).map(m => ({ ...m, pos: m.pos >= b ? m.pos - (b-a) : m.pos, length: 0 }));
  return { channels, markers };
}
const needSel = () => { if (sel.b - sel.a < 2) throw new Error('Selecciona primero una región.'); };
function onRange(fn) { needSel(); const piece = fn(part(sel.a, sel.b)); return { channels: ed().channels.map((c, i) => { const o = c.slice(); o.set(piece[i], sel.a); return o; }) }; }
const ramp = (p, out) => p.map(c => c.map((v, i) => v * (out ? c.length-1-i : i) / Math.max(1, c.length-1)));
const ops = {
  addMarker: () => commit({ markers: [...snap().markers, { pos: Math.min(sel.a, len()-1), label: `M${ed().markers.length+1}`, length: 0 }] }),
  regionMarker: () => { needSel(); commit({ markers: [...snap().markers.filter(m => m.pos !== sel.a), { pos: sel.a, label: `M${ed().markers.length+1}`, length: sel.b - sel.a }] }); },
  cut: () => { needSel(); if (sel.b - sel.a >= len()) throw new Error('No puedes cortar todo el audio.'); const n = splice(sel.a, sel.b); sel.b = sel.a; commit(n); },
  trim: () => { needSel(); const { a, b } = sel; const markers = snap().markers.filter(m => m.pos >= a && m.pos < b).map(m => ({ ...m, pos: m.pos - a })); sel = { a: 0, b: b-a }; view = { from: 0, to: b-a }; commit({ channels: part(a,b), markers }); },
  fadeIn: () => commit(onRange(p => ramp(p, false))),
  fadeOut: () => commit(onRange(p => ramp(p, true))),
  normalize: () => commit(onRange(p => normalize(p))),
};
export function initEditor() {
  const c = $('#edWave');
  $('#edFile').onchange = guard(async e => { openInEditor(await decodeFile(e.target.files[0])); e.target.value = ''; });
  c.onpointerdown = e => {
    if (!ed()) return; c.setPointerCapture(e.pointerId);
    const x = e.offsetX, hit = ed().markers.findIndex(m => { const d = x - s2x(m.pos, c.clientWidth); return Math.abs(d) < 4 || (e.offsetY < 14 && d >= 0 && d < 30); });
    if (hit >= 0) drag = { marker: hit, before: snap() };
    else { const s = Math.max(0, Math.min(len(), x2s(x))); drag = { anchor: s }; sel = { a: s, b: s }; render(); }
  };
  c.onpointermove = e => {
    if (!drag) return; const s = Math.max(0, Math.min(len(), x2s(e.offsetX)));
    if (drag.marker != null) { const m = ed().markers[drag.marker]; m.pos = Math.min(s, len()-1); m.length = 0; drag.moved = true; }
    else sel = { a: Math.min(s, drag.anchor), b: Math.max(s, drag.anchor) };
    draw();
  };
  c.onpointerup = () => {
    if (drag?.moved) { undo.push(drag.before); redo = []; ed().markers.sort((a,b) => a.pos-b.pos); }
    drag = null; render();
  };
  c.ondblclick = e => { if (!ed()) return; const s = x2s(e.offsetX), m = ed().markers; let i = m.findLastIndex(k => k.pos <= s); const [a,b] = i < 0 ? [0, m[0]?.pos ?? len()] : region(i); sel = { a, b }; render(); };
  c.addEventListener('wheel', e => { if (!ed()) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.3 : 1/1.3, x2s(e.offsetX)); }, { passive: false });
  $('#edScroll').oninput = e => { const span = view.to - view.from; view.from = Math.round((len()-span) * e.target.value/1000); view.to = view.from + span; draw(); };
  $('#zoomIn').onclick = () => ed() && zoom(0.5); $('#zoomOut').onclick = () => ed() && zoom(2);
  $('#zoomSel').onclick = () => { if (ed() && sel.b > sel.a) { view = { from: sel.a, to: sel.b }; clampView(); render(); } };
  $('#zoomAll').onclick = () => { if (ed()) { view = { from: 0, to: len() }; render(); } };
  for (const [id, k] of [['#selStart','a'], ['#selEnd','b']]) $(id).onchange = e => {
    if (!ed()) return; sel[k] = Math.max(0, Math.min(len(), Math.round(e.target.value * ed().sampleRate)));
    if (sel.a > sel.b) sel = { a: sel.b, b: sel.a }; render();
  };
  $('#edPlay').onclick = () => { if (!ed()) return; try { src?.stop(); } catch {} const [a,b] = sel.b > sel.a ? [sel.a, sel.b] : [sel.a, len()]; src = play(part(a,b), ed().sampleRate, { loop: $('#edLoop').checked }); };
  $('#edLoop').onchange = e => { if (src) src.loop = e.target.checked; };
  document.querySelectorAll('[data-op]').forEach(b => b.onclick = guard(() => { if (!ed()) throw new Error('Abre un audio primero.'); ops[b.dataset.op](); }));
  $('#undo').onclick = () => history(undo, redo); $('#redo').onclick = () => history(redo, undo);
  $('#edSave').onclick = guard(() => { if (!ed()) throw new Error('Nada que exportar.'); download(encodeWav(ed(), 16), 'editado.wav', 'audio/wav'); toast('WAV exportado con marcadores.'); });
  addEventListener('keydown', e => {
    if (!$('#edit').classList.contains('on') || !(e.ctrlKey || e.metaKey) || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); history(undo, redo); } else if (k === 'y' || k === 'z') { e.preventDefault(); history(redo, undo); }
  });
  addEventListener('resize', draw);
}
export const redrawEditor = () => render();
