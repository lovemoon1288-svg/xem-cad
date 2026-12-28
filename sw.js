// Lưu toàn bộ ứng dụng vào máy. Khi cập nhật tệp nào, đổi số phiên bản ở dòng dưới.
const VER = 'xem-cad-13';
const FILES = ['./', 'index.html', 'app.js', 'worker.js', 'proxy.js', 'sample.js', 'libredwg.js', 'libredwg-glue.js', 'libredwg-wasm.js', 'manifest.webmanifest', 'logo-180.png', 'logo-192.png', 'logo-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VER).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('xem-cad-') && n !== VER).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VER).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
