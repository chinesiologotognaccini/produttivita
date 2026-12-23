// Tiene una copia dell'app sul dispositivo, così si apre anche senza rete.
const CACHE = 'prod-1.0.7593bcc';
const FILES = ["./","./app.js","./budget.js","./codice.js","./diario.js","./icone/egeria2-180.png","./icone/egeria2-192.png","./icone/egeria2-512.png","./icone/egeria2-512m.png","./index.html","./lib/LICENZE.txt","./lib/archivo.woff2","./lib/qrcode.mjs","./lib/xlsx.full.min.js","./manifest.webmanifest","./stile.css","./store.js","./ui.js"];
self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(l => Promise.all(l.filter(k => k.startsWith('prod-') && k != CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method != 'GET' || u.origin != location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request.mode == 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
