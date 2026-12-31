import { $, guard, stopAll, toast } from './common.js';
import { state } from './state.js';
import { initGenerator } from './generator-ui.js';
import { initExtractor, setExtractorAudio } from './extractor-ui.js';
import { initEditor, openInEditor, redrawEditor } from './editor-ui.js';
import { initDwp, setDwpZones, zonesFromAudio } from './dwp-ui.js';
import { initPiano } from './piano.js';
import { initProjects } from './projects.js';
import { initVoice } from './voice-ui.js';

export function show(tab) {
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === tab));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  dispatchEvent(new Event('resize')); // los lienzos se redibujan al hacerse visibles
  if (tab === 'edit') redrawEditor();
}
initPiano(); initGenerator(); initExtractor(); initEditor(); initDwp(); initProjects(); initVoice();
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));
$('#stopAll').onclick = stopAll;
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());

const send = {
  edit: () => { show('edit'); openInEditor(state.result); },
  dwp: () => { const r = state.result; if (!r) throw new Error('Primero genera una cromática.'); show('dwp'); setDwpZones(r.notes.map(n => ({ midi: n.midi, sampleRate: r.sampleRate, channels: n.channels, label: n.name }))); },
  'dwp-ext': () => { const x = state.ext; if (!x?.regions.length) throw new Error('El extractor no tiene regiones.'); show('dwp'); setDwpZones(zonesFromAudio(x.audio, x.regions)); },
  'ext-ed': guard(async () => { if (!state.editor) throw new Error('El editor está vacío.'); show('ext'); await setExtractorAudio({ ...state.editor, markers: state.editor.markers.map(m => ({ ...m })) }, 'desde el editor'); }),
};
document.querySelectorAll('[data-send]').forEach(b => b.onclick = guard(() => send[b.dataset.send]()));
$('#extEdit').onclick = guard(() => {
  const x = state.ext; if (!x) throw new Error('Carga primero un WAV.');
  const markers = x.regions.length ? x.regions.map(r => ({ pos: r.start, label: r.name, length: r.end - r.start })) : x.audio.markers;
  show('edit'); openInEditor({ ...x.audio, markers });
  toast('Ajusta los marcadores y pulsa "Enviar al extractor".');
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW:', e.message));
let prompt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('#install').hidden = false; });
$('#install').onclick = async () => { prompt?.prompt(); $('#install').hidden = true; };
