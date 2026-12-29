import { parseNoteName, midiName, midiHz } from './music.js';
import { toMono, pitchTrack, medianF0, trimSilenceEnd } from './dsp.js';

export function regionsFromMarkers(audio, { trim = true } = {}) {
  const len = audio.channels[0].length, m = [...audio.markers].sort((a,b) => a.pos-b.pos);
  return m.map((x, i) => {
    const next = m[i+1]?.pos ?? len;
    let end = x.length ? Math.min(x.pos + x.length, next) : next;
    if (!x.length && trim) end = trimSilenceEnd(audio.channels, x.pos, end);
    return { start: x.pos, end, label: x.label };
  }).filter(r => r.end > r.start);
}

// mode: 'auto' (etiqueta, si no tono detectado), 'sequential', 'pitch'
export function identify(audio, regions, { mode = 'auto', startMidi = 36 } = {}) {
  return regions.map((r, i) => {
    let midi = mode === 'auto' ? parseNoteName(r.label) : null;
    if (midi == null && mode !== 'sequential') {
      const x = toMono(audio.channels.map(c => c.subarray(r.start, Math.min(r.end, r.start + audio.sampleRate))));
      const f = medianF0(pitchTrack(x, audio.sampleRate));
      if (f) midi = Math.round(69 + 12*Math.log2(f/440));
    }
    if (midi == null) midi = startMidi + i;
    midi = Math.max(0, Math.min(127, midi));
    return { ...r, midi, name: midiName(midi) };
  });
}
export const slice = (audio, r) => audio.channels.map(c => c.slice(r.start, r.end));
export const noteFile = (r, i) => `${String(i+1).padStart(3,'0')}_${r.name}.wav`;
