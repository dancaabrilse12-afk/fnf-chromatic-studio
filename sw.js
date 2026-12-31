// Caché completa para funcionar sin Internet. Sube VERSION al publicar cambios.
const VERSION = 'fnfcs-1.7.0';
const FILES = ['./','./css/style.css','./icons/icon-192.png','./icons/icon-512.png','./index.html','./js/core/dsp.js','./js/core/dwp-templates.js','./js/core/dwp.js','./js/core/generator.js','./js/core/music.js','./js/core/regions.js','./js/core/wav.js','./js/ui/app.js','./js/ui/common.js','./js/ui/dwp-ui.js','./js/ui/editor-ui.js','./js/ui/extractor-ui.js','./js/ui/generator-ui.js','./js/ui/piano.js','./js/ui/projects.js','./js/ui/state.js','./js/workers/generate.worker.js','./manifest.webmanifest','./vendor/jszip.min.js','./vendor/world.wasm','./js/core/world.js','./js/core/voice.js','./js/core/notes.js','./js/ui/voice-ui.js','./voz/a.wav','./voz/e.wav','./voz/i.wav','./voz/o.wav','./voz/u.wav','./voz/LICENCIA.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION && n.startsWith('fnfcs-')).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
