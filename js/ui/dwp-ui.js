import { $, el, guard, play, decodeFile, download, runTask } from './common.js';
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
}
export const dwpOptions = () => ({ velLow: +$('#velLow').value, velHigh: +$('#velHigh').value,
  loop: $('#loop').value, loopStart: +$('#loopStart').value, loopEnd: +$('#loopEnd').value, release: +$('#release').value, extendEdges: $('#extend').checked });
export function writeDwpOptions(o, name) {
  if (name) $('#dwpName').value = name;
  if (!o) return;
  $('#extend').checked = o.extendEdges;
  for (const k of ['velLow','velHigh','loop','loopStart','loopEnd','release']) if (o[k] != null) $('#'+k).value = o[k];
}
export function initDwp() {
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
    $('#dwpStatus').textContent = `Estructura verificada (${state.dwpZones.length} zonas, ${(r.dwp.length/1048576).toFixed(1)} MB). Falta probarlo en DirectWave.`;
  });
}
