import { generate } from '../core/generator.js';
import { detectSilences, detectTransients } from '../core/dsp.js';
import { identify } from '../core/regions.js';
import { buildDwp, verifyDwp } from '../core/dwp.js';

const tasks = {
  generate: ({ samples, options }, post) => generate(samples, options, (done, total, label) => post({ type: 'progress', done, total, label })),
  detect: ({ audio, method, opts }) => (method === 'transients' ? detectTransients : detectSilences)(audio.channels, audio.sampleRate, opts),
  identify: ({ audio, regions, opts }) => identify(audio, regions, opts),
  dwp: ({ name, zones, opts }, post) => { const r = buildDwp(name, zones, opts, (done, total) => post({ type: 'progress', done, total })); verifyDwp(r, zones); return r; },
};
self.onmessage = ({ data }) => {
  try {
    const result = tasks[data.task](data.args, m => self.postMessage(m));
    self.postMessage({ type: 'done', result });
  } catch (e) { self.postMessage({ type: 'error', message: e.message }); }
};
