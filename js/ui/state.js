export const state = {
  count: 5,
  slots: Array.from({ length: 7 }, () => null), // {name, fileName, sampleRate, channels}
  result: null,   // salida del generador
  ext: null,      // {audio, fileName, regions}
  editor: null,   // {sampleRate, channels, markers}
  dwpZones: [],   // {midi, channels, sampleRate, label}
};
export const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => bus.addEventListener(name, e => fn(e.detail));
