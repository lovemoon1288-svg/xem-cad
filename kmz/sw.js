// Lưu toàn bộ ứng dụng vào máy. Khi cập nhật tệp nào, đổi số phiên bản ở dòng dưới.
const VER = 'xem-kmz-app-1', TILES = 'xem-kmz-nen', MAX = 4000;
const FILES = ['./', 'index.html', 'app.js', 'geo.js', 'kml.js', 'sample.js', 'leaflet.js', 'leaflet.css', 'manifest.webmanifest', 'logo-180.png', 'logo-192.png', 'logo-512.png'];
const TILE = /^https:\/\/(server\.arcgisonline\.com|tile\.openstreetmap\.org|[abc]\.tile\.opentopomap\.org)\//;
self.addEventListener('install', e => e.waitUntil(caches.open(VER).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('xem-kmz-app-') && n !== VER).map(n => caches.delete(n)))).then(() => self.clients.claim())));

// Ảnh nền đã xem được giữ lại để dùng khi mất mạng; quá số lượng thì bỏ ảnh cũ nhất
let puts = 0;
async function tile(url) {
  const c = await caches.open(TILES), hit = await c.match(url); if (hit) return hit;
  let r; try { r = await fetch(url, { mode: 'cors', credentials: 'omit' }); } catch (_) { r = await fetch(url, { mode: 'no-cors', credentials: 'omit' }); }
  if (r.ok) { try { await c.put(url, r.clone()); if (++puts % 100 === 0) { const k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - MAX)).map(q => c.delete(q))); } } catch (_) {} }
  return r;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return; if (TILE.test(e.request.url)) return e.respondWith(tile(e.request.url));
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VER).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
