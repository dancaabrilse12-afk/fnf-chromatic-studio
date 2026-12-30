import { generate } from '../core/generator.js';
import { detectSilences, detectTransients } from '../core/dsp.js';
import { loadWorld } from '../core/world.js';
import { identify } from '../core/regions.js';
import { buildDwp, verifyDwp } from '../core/dwp.js';

const world = async () => loadWorld(await (await fetch(new URL('../../vendor/world.wasm', import.meta.url))).arrayBuffer());
const tasks = {
  generate: async ({ samples, options }, post) => generate(samples, options.voice === 'utau' && options.engine === 'world' ? { ...options, world: await world() } : options, (done, total, label) => post({ type: 'progress', done, total, label })),
  detect: ({ audio, method, opts }) => (method === 'transients' ? detectTransients : detectSilences)(audio.channels, audio.sampleRate, opts),
  identify: ({ audio, regions, opts }) => identify(audio, regions, opts),
  dwp: ({ name, zones, opts }, post) => { const r = buildDwp(name, zones, opts, (done, total) => post({ type: 'progress', done, total })); verifyDwp(r, zones); return r; },
};
self.onmessage = async ({ data }) => {
  try {
    const result = await tasks[data.task](data.args, m => self.postMessage(m));
    self.postMessage({ type: 'done', result });
  } catch (e) { self.postMessage({ type: 'error', message: e.message }); }
};
