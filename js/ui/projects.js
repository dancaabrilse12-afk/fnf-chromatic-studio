import { $, el, toast, guard, download } from './common.js';
import { state } from './state.js';
import { encodeWav, decodeWav } from '../core/wav.js';
import { readOptions, writeOptions, renderSlots, restoreResult } from './generator-ui.js';
import { openInEditor } from './editor-ui.js';
import { setDwpZones, dwpOptions, writeDwpOptions } from './dwp-ui.js';

const db = () => new Promise((res, rej) => {
  const r = indexedDB.open('fnf-chromatic-studio', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'name' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('projects', mode), req = fn(t.objectStore('projects'));
    t.oncomplete = () => { d.close(); res(req.result); }; t.onerror = t.onabort = () => { d.close(); rej(t.error); };
  });
}
function snapshot() {
  const r = state.result;
  return { version: 1, name: $('#projName').value.trim() || 'Sin nombre', saved: Date.now(), count: state.count, options: readOptions(),
    slots: state.slots, editor: state.editor, dwp: { name: $('#dwpName').value, options: dwpOptions(), zones: state.dwpZones },
    result: r && { sampleRate: r.sampleRate, gap: r.markers.length > 1 ? (r.markers[1].pos - r.markers[0].pos - r.markers[0].length) / r.sampleRate : 0, bits: r.bits, notes: r.notes, markers: r.markers } };
}
function apply(p) {
  if (p.version !== 1) throw new Error('Versión de proyecto no compatible.');
  state.count = p.count; state.slots = Array.from({ length: 7 }, (_, i) => p.slots[i] || null); state.seed = p.options.seed;
  $('#projName').value = p.name; writeOptions({ voice: 'normal', ...p.options }); renderSlots();
  restoreResult(p.result?.notes, p.result?.sampleRate, p.result?.gap, p.result?.bits);
  if (p.editor) openInEditor(p.editor); else state.editor = null;
  writeDwpOptions(p.dwp?.options, p.dwp?.name); setDwpZones(p.dwp?.zones || []);
  toast(`Proyecto "${p.name}" abierto.`);
}
// Archivo .fnfcs = ZIP con project.json + WAV float de cada audio
async function toFile(p) {
  const zip = new JSZip(); let n = 0;
  const pack = a => { if (!a) return a; const file = `audio/${n++}.wav`; zip.file(file, encodeWav({ sampleRate: a.sampleRate, channels: a.channels }, 32)); const { channels, ...rest } = a; return { ...rest, file }; };
  const json = { ...p, slots: p.slots.map(pack), editor: pack(p.editor), dwp: { ...p.dwp, zones: p.dwp.zones.map(pack) },
    result: p.result && { ...p.result, notes: p.result.notes.map(x => pack({ ...x, sampleRate: p.result.sampleRate })) } };
  zip.file('project.json', JSON.stringify(json, null, 2));
  return zip.generateAsync({ type: 'blob' });
}
async function fromFile(file) {
  const zip = await JSZip.loadAsync(file), entry = zip.file('project.json');
  if (!entry) throw new Error('No es un proyecto .fnfcs válido.');
  const p = JSON.parse(await entry.async('string'));
  const unpack = async a => { if (!a) return a; const w = decodeWav(await zip.file(a.file).async('arraybuffer')); return { ...a, channels: w.channels }; };
  const all = list => Promise.all(list.map(unpack));
  p.slots = await all(p.slots); p.editor = await unpack(p.editor); p.dwp.zones = await all(p.dwp.zones);
  if (p.result) p.result.notes = await all(p.result.notes);
  return p;
}
async function list() {
  const items = (await tx('readonly', s => s.getAll())).sort((a,b) => b.saved - a.saved);
  const table = el('table', {}, el('tr', {}, ...['Nombre','Guardado','Contenido',''].map(t => el('th', { textContent: t }))));
  items.forEach(p => table.append(el('tr', {}, el('td', { textContent: p.name }), el('td', { textContent: new Date(p.saved).toLocaleString() }),
    el('td', { textContent: `${p.slots.slice(0,p.count).filter(Boolean).length} muestras · Range ${p.options.range}` }),
    el('td', {}, el('button', { textContent: 'Abrir', onclick: guard(() => apply(p)) }), ' ',
      el('button', { textContent: 'Borrar', onclick: guard(async () => { if (confirm(`¿Borrar "${p.name}"?`)) { await tx('readwrite', s => s.delete(p.name)); await list(); } }) })))));
  $('#projList').replaceChildren(items.length ? table : el('p', { className: 'hint', textContent: 'No hay proyectos guardados.' }));
}
export function initProjects() {
  $('#projSave').onclick = guard(async () => {
    const p = snapshot();
    const exists = await tx('readonly', s => s.count(p.name));
    if (exists && !confirm(`Ya existe "${p.name}". ¿Sobrescribir?`)) return;
    await tx('readwrite', s => s.put(p)); await list(); toast('Proyecto guardado.');
  });
  $('#projExport').onclick = guard(async () => { const p = snapshot(); download(await toFile(p), `${p.name.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'proyecto'}.fnfcs`); });
  $('#projImport').onchange = guard(async e => { const f = e.target.files[0]; e.target.value = ''; apply(await fromFile(f)); });
  $('#projNew').onclick = () => { if (confirm('¿Descartar el trabajo no guardado?')) location.reload(); };
  list().catch(e => toast('No se pudo abrir IndexedDB: ' + e.message, true));
}
