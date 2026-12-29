import { decodeWav } from '../core/wav.js';
export const $ = s => document.querySelector(s);
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let toastT;
export function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => t.className = '', err ? 7000 : 3500);
}
export const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e.message || String(e), true); } };

let ctx;
const playing = new Set();
export const audioCtx = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
export function toBuffer(channels, sampleRate) {
  const b = audioCtx().createBuffer(channels.length, Math.max(1, channels[0].length), sampleRate);
  channels.forEach((c, i) => b.getChannelData(i).set(c));
  return b;
}
export function play(channels, sampleRate, { loop = false } = {}) {
  const s = audioCtx().createBufferSource();
  s.buffer = toBuffer(channels, sampleRate); s.loop = loop; s.connect(ctx.destination);
  s.onended = () => playing.delete(s); playing.add(s); s.start();
  return s;
}
export const stopAll = () => { playing.forEach(s => { try { s.stop(); } catch {} }); playing.clear(); };

export async function decodeFile(file) {
  const buf = await file.arrayBuffer();
  try { return decodeWav(buf.slice(0)); }
  catch (wavError) { // MP3, OGG, FLAC… y variantes que el lector propio no admite
    try {
      const b = await audioCtx().decodeAudioData(buf);
      return { sampleRate: b.sampleRate, markers: [], channels: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice()) };
    } catch { throw new Error(`No se pudo leer "${file.name}": ${wavError.message}`); }
  }
}
export function download(data, name, type = 'application/octet-stream') {
  const a = el('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export async function downloadZip(files, name) {
  const zip = new JSZip(); files.forEach(f => zip.file(f.path, f.data));
  download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), name);
}
export function drawWave(canvas, data, { from = 0, to = data?.length ?? 0, color = '#37e0c8', clear = true } = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth || 300, h = canvas.clientHeight || +canvas.getAttribute('height') || 60;
  canvas.width = w*dpr; canvas.height = h*dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  if (clear) g.clearRect(0,0,w,h);
  if (data && to > from) {
    g.fillStyle = color; const step = (to-from)/w;
    for (let x = 0; x < w; x++) {
      let lo = 0, hi = 0; const a = Math.floor(from + x*step), b = Math.max(a+1, Math.floor(from + (x+1)*step)), inc = Math.max(1, (b-a) >> 9);
      for (let i = a; i < b && i < data.length; i += inc) { const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      g.fillRect(x, h/2 - hi*h/2, 1, Math.max(1, (hi-lo)*h/2));
    }
  }
  return { g, w, h };
}
export function dropZone(node, onFiles) {
  node.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); node.classList.add('over'); } });
  node.addEventListener('dragleave', () => node.classList.remove('over'));
  node.addEventListener('drop', e => { node.classList.remove('over'); if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); onFiles([...e.dataTransfer.files]); });
}
export function runTask(task, args, onProgress) {
  const worker = new Worker(new URL('../workers/generate.worker.js', import.meta.url), { type: 'module' });
  let reject;
  const promise = new Promise((res, rej) => {
    reject = rej;
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') return onProgress?.(data);
      worker.terminate(); data.type === 'done' ? res(data.result) : rej(new Error(data.message));
    };
    worker.onerror = e => { worker.terminate(); rej(new Error(e.message || 'Error en el worker.')); };
    worker.postMessage({ task, args });
  });
  promise.cancel = () => { worker.terminate(); reject(new Error('Operación cancelada.')); };
  return promise;
}
