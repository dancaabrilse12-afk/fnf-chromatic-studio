import { $, el, guard, play, decodeFile, download, drawWave, runTask } from './common.js';
import { state } from './state.js';
import { midiName, flName } from '../core/music.js';
import { regionsFromMarkers, identify, slice } from '../core/regions.js';
import { safeName } from '../core/dwp.js';

export function setDwpZones(zones) { state.dwpZones = zones; $('#dwpStatus').textContent = `${zones.length} zonas`; render(); }
export function zonesFromAudio(audio, regions) {
  return regions.map(r => ({ midi: r.midi, sampleRate: audio.sampleRate, channels: slice(audio, r), label: r.label || r.name }));
}
function render() {
  const table = el('table', {}, el('tr', {}, ...['Zona','Nota raíz','En FL Studio','Duración',''].map(t => el('th', { textContent: t }))));
  state.dwpZones.forEach((z, i) => {
    const sel = el('select', { onchange: e => { z.midi = +e.target.value; render(); } });
    for (let m = 0; m < 128; m++) sel.append(new Option(midiName(m), m));
    sel.value = z.midi;
    table.append(el('tr', {}, el('td', { textContent: i+1 }), el('td', {}, sel), el('td', { textContent: flName(z.midi) }),
      el('td', { textContent: (z.channels[0].length/z.sampleRate).toFixed(3) + ' s' }),
      el('td', {}, el('button', { textContent: '▶', onclick: () => play(z.channels, z.sampleRate) }), ' ',
        el('button', { textContent: '✕', onclick: () => { state.dwpZones.splice(i, 1); render(); } }))));
  });
  $('#dwpList').replaceChildren(table);
  drawKeys();
}
// Teclado: en azul las teclas que van a tener sonido
function drawKeys() {
  const c = $('#dwpKeys'); if (!c.clientWidth) return;
  const low = +$('#lowNote').value, high = +$('#highNote').value, per = Math.max(1, +$('#keysPerZone').value);
  const on = new Set();
  state.dwpZones.filter(z => z.midi >= low && z.midi <= high).sort((a,b) => a.midi - b.midi)
    .forEach((z, i) => { if (i % per === 0) for (let k = 0; k < per; k++) on.add(z.midi + k); });
  const { g, w, h } = drawWave(c, null), black = m => [1,3,6,8,10].includes(m % 12);
  const whites = [...Array(128).keys()].filter(m => !black(m)), kw = w / whites.length;
  whites.forEach((m, i) => { g.fillStyle = on.has(m) ? '#7db8ff' : '#dfe4e8'; g.fillRect(i*kw, 12, Math.max(1, kw-1), h-12); });
  for (let m = 0; m < 128; m++) if (black(m)) { g.fillStyle = on.has(m) ? '#1f5fb0' : '#2b3035'; g.fillRect(whites.filter(k => k < m).length*kw - kw*.3, 12, kw*.6, (h-12)*.6); }
  g.fillStyle = '#c3ced5'; g.font = '9px system-ui';
  whites.forEach((m, i) => { if (m % 12 === 0) g.fillText(flName(m), i*kw, 9); });
}
const NUMS = ['velLow','velHigh','loopStart','loopEnd','release','lowNote','highNote','keysPerZone','maxBars','bpm','dwpBits','xfadeMs'];
const CHECKS = { extendEdges: 'extend', loopOn: 'loopOn', declickIn: 'declickIn', declickOut: 'declickOut', normalize: 'dwpNormalize', crossfade: 'crossfade', snap: 'snap' };
export const dwpOptions = () => {
  const o = {};
  NUMS.forEach(k => o[k === 'dwpBits' ? 'bits' : k] = +$('#'+k).value);
  Object.entries(CHECKS).forEach(([k, id]) => o[k] = $('#'+id).checked);
  o.loop = o.loopOn ? 'forward' : 'off';
  o.stopOnSilence = $('#stopOn').value === 'silence';
  return o;
};
export function writeDwpOptions(o, name) {
  if (name) $('#dwpName').value = name;
  if (!o) return;
  NUMS.forEach(k => { const v = o[k === 'dwpBits' ? 'bits' : k]; if (v != null) $('#'+k).value = v; });
  Object.entries(CHECKS).forEach(([k, id]) => { if (o[k] != null) $('#'+id).checked = o[k]; });
  if (o.loop) $('#loopOn').checked = o.loop !== 'off';
  if (o.stopOnSilence != null) $('#stopOn').value = o.stopOnSilence ? 'silence' : 'none';
  $('#xfadeOut').textContent = `${$('#xfadeMs').value} ms`;
}
export function initDwp() {
  for (let m = 0; m < 128; m++) for (const id of ['#lowNote','#highNote']) $(id).append(new Option(flName(m), m));
  $('#highNote').value = 127;
  for (const id of ['#lowNote','#highNote','#keysPerZone']) $(id).addEventListener('change', drawKeys);
  $('#xfadeMs').oninput = e => $('#xfadeOut').textContent = `${e.target.value} ms`;
  document.querySelector('[data-tab=dwp]').addEventListener('click', drawKeys);
  addEventListener('resize', drawKeys);
  $('#dwpFile').onchange = guard(async e => {
    const audio = await decodeFile(e.target.files[0]); e.target.value = '';
    const regions = regionsFromMarkers(audio);
    if (!regions.length) throw new Error('El WAV no tiene marcadores: pásalo por el extractor y pulsa "Convertir a DWP".');
    setDwpZones(zonesFromAudio(audio, identify(audio, regions)));
  });
  $('#dwpExport').onclick = guard(async () => {
    if (!state.dwpZones.length) throw new Error('No hay zonas. Genera o carga una cromática.');
    $('#dwpStatus').textContent = 'Construyendo…';
    const name = safeName($('#dwpName').value);
    let r;
    const button = $('#dwpExport'); button.disabled = true;
    try { r = await runTask('dwp', { name, zones: state.dwpZones, opts: dwpOptions() }, p => $('#dwpStatus').textContent = `Construyendo ${p.done}/${p.total}…`); }
    catch (e) { $('#dwpStatus').textContent = 'No creado'; throw e; }
    finally { button.disabled = false; }
    download(r.dwp, `${r.name}.dwp`);
    $('#dwpStatus').textContent = `Estructura verificada (${r.zones} zonas, ${(r.dwp.length/1048576).toFixed(1)} MB). Falta probarlo en DirectWave.`;
  });
}
