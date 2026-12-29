export const NOTES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
// Notación científica (como el generador original): C4 = MIDI 60, C1 = 32.703 Hz
export const toMidi = (noteIndex, octave) => 12 * (octave + 1) + noteIndex;
export const midiName = m => NOTES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const midiHz = m => 440 * 2 ** ((m - 69) / 12);
// FL Studio / DirectWave: C5 = MIDI 60
export const flName = m => NOTES[m % 12] + Math.floor(m / 12);
export function parseNoteName(text) {
  const m = /(?:^|[^A-Za-z])([A-G](?:#|b)?)(-?\d)(?!\d)/.exec(text || '');
  if (!m) return null;
  let n = NOTES.indexOf(m[1][0]);
  if (m[1][1] === '#') n++; else if (m[1][1] === 'b') n--;
  return toMidi(n, +m[2]);
}
export function noteList(noteIndex, octave, range) {
  const start = toMidi(noteIndex, octave);
  return Array.from({ length: range }, (_, i) => start + i);
}
export function validateRange(noteIndex, octave, range) {
  if (!Number.isInteger(range) || range < 1) throw new Error('Range debe ser un entero mayor que 0.');
  const end = toMidi(noteIndex, octave) + range - 1;
  if (end > 127) throw new Error(`Range demasiado grande: la última nota superaría MIDI 127 (${midiName(127)}).`);
  return end;
}
