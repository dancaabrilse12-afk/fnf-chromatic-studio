import { $, el, toast, guard, play, decodeFile, download, downloadZip, drawWave, dropZone, runTask } from './common.js';
import { state, emit } from './state.js';
import { NOTES, midiName, toMidi, validateRange } from '../core/music.js';
import { encodeWav } from '../core/wav.js';
import { assemble } from '../core/generator.js';

const DEFAULT_NAMES = ['A','E','I','O','U','Sample 6','Sample 7'];
const NUM = ['noteIndex','octave','range','gap','fixedLength','fadeIn','fadeOut','vibrato','vibRate','scoop','gender','sampleRate','channels','bits'];
const STR = ['voice','engine','order','algorithm'], BOOL = ['pitched','normalize','dump'];

export function readOptions() {
  const o = {};
  NUM.forEach(k => o[k] = Number($('#'+k).value)); STR.forEach(k => o[k] = $('#'+k).value); BOOL.forEach(k => o[k] = $('#'+k).checked);
  o.seed = state.seed;
  return o;
}
const PRESETS = {
  utau: { engine: 'world', algorithm: 'psola', pitched: true, normalize: true, fixedLength: 1, fadeIn: 5, fadeOut: 35, vibrato: 0, vibRate: 5.5, scoop: 35, gender: 0 },
  normal: { normalize: false, fixedLength: 0, fadeIn: 0, fadeOut: 0, gender: 0 },
};
function applyVoice() {
  const voice = $('#voice').value;
  writeOptions(PRESETS[voice]);
  $('#utauBox').hidden = voice !== 'utau';
  $('#loopEnd').value = voice === 'utau' ? 85 : 100; // que el bucle del DWP no incluya el fundido final
}
export function writeOptions(o = {}) {
  [...NUM, ...STR].forEach(k => { if (o[k] != null) $('#'+k).value = o[k]; });
  BOOL.forEach(k => { if (o[k] != null) $('#'+k).checked = o[k]; });
  $('#randomize').checked = $('#order').value === 'random';
  $('#utauBox').hidden = $('#voice').value !== 'utau';
  updateSummary();
}
function updateSummary() {
  const o = readOptions(), box = $('#summary'), filled = state.slots.slice(0, state.count).filter(Boolean).length;
  $('#folderInfo').value = filled ? `${filled} de ${state.count} muestras` : '';
  try {
    const end = validateRange(o.noteIndex, o.octave, o.range);
    box.className = 'summary';
    box.textContent = `Muestras originales: ${filled} de ${state.count}\nNotas a generar: ${o.range}\nNota inicial: ${midiName(toMidi(o.noteIndex,o.octave))}   Nota final: ${midiName(end)}\nExtensión: ${(o.range/12).toFixed(2).replace(/\.00$/,'')} octavas`;
    $('#generate').disabled = filled !== state.count;
  } catch (e) { box.className = 'summary bad'; box.textContent = e.message; $('#generate').disabled = true; }
}

async function load(files, start) {
  let i = start;
  for (const f of files) {
    if (start == null) i = state.slots.findIndex((s, k) => k < state.count && !s);
    if (i < 0 || i >= state.count) { toast('No quedan ranuras libres: aumenta el número de muestras.', true); break; }
    const a = await decodeFile(f);
    state.slots[i] = { name: state.slots[i]?.name || f.name.replace(/\.[^.]+$/, ''), fileName: f.name, sampleRate: a.sampleRate, channels: a.channels };
    if (start != null) i++;
    renderSlots();
  }
}
function swap(a, b) { const s = state.slots; const [x] = s.splice(a, 1); s.splice(b, 0, x); renderSlots(); }

export function renderSlots() {
  $('#count').value = state.count;
  const box = $('#slots'); box.textContent = '';
  for (let i = 0; i < state.count; i++) {
    const s = state.slots[i];
    const input = el('input', { type: 'file', accept: 'audio/*,.wav', hidden: true, onchange: guard(e => load([...e.target.files], i)) });
    const grip = el('span', { className: 'grip', textContent: `⠿ ${i+1}`, draggable: true, title: 'Arrastrar para reordenar',
      ondragstart: e => e.dataTransfer.setData('text/slot', i) });
    const card = el('div', { className: 'slot' + (s ? ' full' : '') }, grip);
    card.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/slot')) e.preventDefault(); });
    card.addEventListener('drop', e => { const from = e.dataTransfer.getData('text/slot'); if (from !== '') { e.preventDefault(); swap(+from, i); } });
    dropZone(card, guard(files => load(files, i)));
    if (s) {
      const canvas = el('canvas', { height: 56 });
      card.append(el('input', { className: 'name', value: s.name, onchange: e => s.name = e.target.value.trim() || DEFAULT_NAMES[i] }), canvas,
        el('div', { className: 'hint', textContent: `${s.fileName} · ${(s.channels[0].length/s.sampleRate).toFixed(3)} s · ${s.sampleRate} Hz` }),
        el('div', { className: 'row' },
          el('button', { textContent: '▶', onclick: () => play(s.channels, s.sampleRate) }),
          el('label', { className: 'btn' }, 'Sustituir', input),
          el('button', { textContent: '✕', title: 'Eliminar', onclick: () => { state.slots[i] = null; renderSlots(); } })));
      box.append(card); drawWave(canvas, s.channels[0]);
    } else {
      card.append(el('p', { textContent: `${DEFAULT_NAMES[i]} — vacía` }), el('label', { className: 'btn' }, 'Importar', input));
      box.append(card);
    }
  }
  updateSummary();
}

const noteWav = (n, r) => encodeWav({ sampleRate: r.sampleRate, channels: n.channels }, r.bits);
const zipNotes = r => downloadZip(r.notes.map((n, i) => ({ path: `${String(i+1).padStart(3,'0')}_${n.name}.wav`, data: noteWav(n, r) })), 'chromatic_notes.zip');

export function showResult() {
  const r = state.result;
  $('#result').hidden = !r;
  emit('chromatic', r ? { sampleRate: r.sampleRate, notes: r.notes } : null);
  if (!r) return;
  drawWave($('#resultWave'), r.channels[0]);
  const table = el('table', {}, el('tr', {}, ...['#','Nota','Muestra','Duración',''].map(t => el('th', { textContent: t }))));
  r.notes.forEach((n, i) => table.append(el('tr', {},
    ...[i+1, n.name, n.sourceName, (n.channels[0].length/r.sampleRate).toFixed(3)+' s'].map(t => el('td', { textContent: t })),
    el('td', {}, el('button', { textContent: '▶', onclick: () => play(n.channels, r.sampleRate) }), ' ',
      el('button', { textContent: 'WAV', onclick: () => download(noteWav(n, r), `${String(i+1).padStart(3,'0')}_${n.name}.wav`, 'audio/wav') })))));
  $('#noteList').replaceChildren(table);
}
/** Reconstruye el resultado a partir de notas guardadas en un proyecto. */
export function restoreResult(notes, sampleRate, gap, bits) {
  state.result = notes?.length ? { ...assemble(notes, sampleRate, gap), notes, bits, warnings: [] } : null;
  showResult();
}

export function initGenerator() {
  NOTES.forEach((n, i) => $('#noteIndex').append(new Option(n, i)));
  for (let o = 0; o <= 8; o++) $('#octave').append(new Option(o, o));
  $('#octave').value = 2;
  $('#voice').onchange = applyVoice;
  $('#randomize').onchange = e => { $('#order').value = e.target.checked ? 'random' : 'sequential'; state.seed = null; updateSummary(); };
  $('#order').addEventListener('change', e => $('#randomize').checked = e.target.value === 'random');
  const theme = v => { $('#genWin').classList.toggle('plus-theme', v === 'plus'); try { localStorage.setItem('theme', v); } catch {} };
  try { $('#theme').value = localStorage.getItem('theme') || 'plus'; } catch {}
  $('#theme').onchange = e => theme(e.target.value); theme($('#theme').value);
  $('#count').onchange = e => { state.count = +e.target.value; renderSlots(); };
  $('#multi').onchange = guard(async e => { await load([...e.target.files]); e.target.value = ''; });
  dropZone($('#slots'), guard(files => load(files)));
  [...NUM, ...STR, ...BOOL].forEach(k => $('#'+k).addEventListener('input', () => { if (k === 'order') state.seed = null; updateSummary(); }));
  let task;
  $('#generate').onclick = guard(async () => {
    const options = readOptions();
    // semilla nueva en cada generación; se guarda en el proyecto para reproducir Shuffle/Random
    options.seed = state.seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const samples = state.slots.slice(0, state.count);
    $('#generate').disabled = true; $('#cancel').hidden = false;
    task = runTask('generate', { samples, options }, p => { $('#progress').max = p.total; $('#progress').value = p.done; $('#status').textContent = `${p.done}/${p.total} · ${p.label}`; });
    try {
      state.result = await task;
      $('#status').textContent = `Listo: ${state.result.notes.length} notas`;
      showResult();
      state.result.warnings.forEach(w => toast(w, true));
      if (options.dump) await zipNotes(state.result);
    } finally { $('#cancel').hidden = true; updateSummary(); }
  });
  $('#cancel').onclick = () => { task?.cancel(); $('#status').textContent = 'Cancelado'; };
  const r = () => state.result;
  $('#playChrom').onclick = () => play(r().channels, r().sampleRate);
  $('#dlMarked').onclick = guard(() => download(encodeWav(r(), r().bits), 'chromatic.wav', 'audio/wav'));
  $('#dlPlain').onclick = guard(() => download(encodeWav({ ...r(), markers: [] }, r().bits), 'chromatic_sin_marcadores.wav', 'audio/wav'));
  $('#dlZip').onclick = guard(() => zipNotes(r()));
  renderSlots();
}
