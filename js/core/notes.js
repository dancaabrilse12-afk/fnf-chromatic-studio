// "a:F4 e:G4:1.2 - o:A#4" → notas para el motor de voz. "-" es silencio
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function parseNotes(text, dur = .8) {
  if (!(dur > .1 && dur <= 10)) throw new Error('La duración por nota debe estar entre 0.1 y 10 s.');
  const items = text.trim().split(/\s+/).filter(Boolean);
  if (!items.length) throw new Error('Escribe al menos una nota, por ejemplo a:F4');
  return items.map(item => {
    const [v, note, d] = item.split(':'), len = d ? +d : dur;
    if (!(len > .05 && len <= 20)) throw new Error(`Duración no válida en "${item}"`);
    if (v === '-') return { vowel: null, midi: 60, dur: note ? +note || dur : dur };
    const m = /^([A-Ga-g])(#?)(\d)$/.exec(note || '');
    if (!/^[aeiou]$/i.test(v) || !m) throw new Error(`No entiendo "${item}". Formato: vocal:nota, por ejemplo a:F4`);
    return { vowel: v.toLowerCase(), midi: (+m[3] + 1) * 12 + NAMES[m[1].toUpperCase()] + (m[2] ? 1 : 0), dur: len };
  });
}
