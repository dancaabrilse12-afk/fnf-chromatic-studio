import { $, el, toast, guard, play, decodeFile, download, downloadZip, drawWave, dropZone, runTask } from './common.js';
import { state } from './state.js';
import { midiName } from '../core/music.js';
import { regionsFromMarkers, slice, noteFile } from '../core/regions.js';
import { encodeWav } from '../core/wav.js';

export function setExtractorAudio(audio, fileName) {
  state.ext = { audio, fileName, regions: [] };
  const n = audio.markers.length;
  $('#extInfo').textContent = `${fileName} · ${(audio.channels[0].length/audio.sampleRate).toFixed(2)} s · ${audio.sampleRate} Hz · ${n} marcadores`;
  $('#extMethod').value = n ? 'markers' : 'silence';
  return detect();
}
async function detect() {
  const x = state.ext; if (!x) throw new Error('Carga primero un WAV.');
  const method = $('#extMethod').value;
  let regions;
  if (method === 'markers') {
    regions = regionsFromMarkers(x.audio);
    if (!regions.length) throw new Error('Este WAV no tiene marcadores: usa silencios, transitorios o el editor.');
  } else regions = await runTask('detect', { audio: x.audio, method, opts: { thresholdDb: +$('#extDb').value, minSilenceMs: +$('#extMin').value, sensitivity: +$('#extSens').value } });
  x.regions = await runTask('identify', { audio: x.audio, regions, opts: { mode: $('#extIdent').value, startMidi: +$('#extStart').value } });
  render();
  if (!x.regions.length) toast('No se detectaron regiones; ajusta el umbral.', true);
}
function render() {
  const x = state.ext, sr = x.audio.sampleRate;
  const table = el('table', {}, el('tr', {}, ...['#','Nota','Inicio (s)','Fin (s)',''].map(t => el('th', { textContent: t }))));
  x.regions.forEach((r, i) => {
    const sel = el('select', { onchange: e => { r.midi = +e.target.value; r.name = midiName(r.midi); } });
    for (let m = 0; m < 128; m++) sel.append(new Option(midiName(m), m));
    sel.value = r.midi;
    const time = key => el('input', { type: 'number', step: 0.001, value: (r[key]/sr).toFixed(3), onchange: e => {
      const v = Math.round(+e.target.value * sr), len = x.audio.channels[0].length;
      r[key] = key === 'start' ? Math.max(0, Math.min(v, r.end-1)) : Math.min(len, Math.max(v, r.start+1));
      e.target.value = (r[key]/sr).toFixed(3); } });
    table.append(el('tr', {}, el('td', { textContent: i+1 }), el('td', {}, sel), el('td', {}, time('start')), el('td', {}, time('end')),
      el('td', {}, el('button', { textContent: '▶', onclick: () => play(slice(x.audio, r), sr) }), ' ',
        el('button', { textContent: 'WAV', onclick: () => download(encodeWav({ sampleRate: sr, channels: slice(x.audio, r) }, 16), noteFile(r, i), 'audio/wav') }), ' ',
        el('button', { textContent: '✕', onclick: () => { x.regions.splice(i, 1); render(); } }))));
  });
  $('#extList').replaceChildren(table);
  drawSlices();
}
function drawSlices() {
  const x = state.ext, c = $('#extWave'); if (!x || !c.clientWidth) return;
  const len = x.audio.channels[0].length, { g, w, h } = drawWave(c, x.audio.channels[0], { color: '#c9d3da' });
  g.font = '10px system-ui';
  x.regions.forEach((r, i) => {
    const a = r.start / len * w, b = r.end / len * w;
    if (i % 2) { g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(a, 0, b - a, h); }
    g.fillStyle = '#ff8a3d'; g.fillRect(a, 0, 1, h); g.fillRect(a, 0, Math.min(b - a, 26), 12);
    if (b - a > 16) { g.fillStyle = '#1d1206'; g.fillText(r.name, a + 2, 10); }
  });
}

export function initExtractor() {
  $('#extWave').onclick = e => {
    const x = state.ext; if (!x) return;
    const s = e.offsetX / $('#extWave').clientWidth * x.audio.channels[0].length;
    const r = x.regions.find(k => s >= k.start && s < k.end);
    if (r) play(slice(x.audio, r), x.audio.sampleRate);
  };
  addEventListener('resize', drawSlices);
  document.querySelector('[data-tab=ext]').addEventListener('click', drawSlices);
  for (let m = 0; m < 128; m++) $('#extStart').append(new Option(midiName(m), m));
  $('#extStart').value = 36;
  const open = guard(async files => setExtractorAudio(await decodeFile(files[0]), files[0].name));
  $('#extFile').onchange = e => { open([...e.target.files]); e.target.value = ''; };
  dropZone($('#extDrop'), open);
  $('#extRun').onclick = guard(detect);
  $('#extZip').onclick = guard(async () => {
    const x = state.ext; if (!x?.regions.length) throw new Error('No hay regiones que extraer.');
    const bits = [16,24,32].includes(x.audio.bits) ? x.audio.bits : 16;
    await downloadZip(x.regions.map((r, i) => ({ path: noteFile(r, i), data: encodeWav({ sampleRate: x.audio.sampleRate, channels: slice(x.audio, r) }, bits) })), 'extraidas.zip');
  });
}
