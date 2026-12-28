// Lưu toàn bộ ứng dụng vào máy. Khi cập nhật tệp nào, đổi số phiên bản ở dòng dưới.
const VER = 'xem-kmz-app-7', TILES = 'xem-kmz-nen', MAX = 4000;
const FILES = ['./', 'index.html', 'app.js', 'geo.js', 'kml.js', 's2.js', 'nb.js', 'sample.js', 'leaflet.js', 'leaflet.css', 'manifest.webmanifest', 'logo-180.png', 'logo-192.png', 'logo-512.png'];
const TILE = /^https:\/\/((server|services)\.arcgisonline\.com|tile\.openstreetmap\.org|[abc]\.tile\.opentopomap\.org)\//;
self.addEventListener('install', e => e.waitUntil(caches.open(VER).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('xem-kmz-app-') && n !== VER).map(n => caches.delete(n)))).then(() => self.clients.claim())));

// Ảnh nền đã xem được giữ lại để dùng khi mất mạng; quá số lượng thì bỏ ảnh cũ nhất.
// iPhone hay tắt tiến trình này nên đếm lại từ đầu mỗi lần chạy: dọn ngay ở lần ghi đầu tiên.
// Trả ảnh cho bản đồ ngay khi tải về, việc ghi xuống máy làm sau
let puts = 0;
async function tile(e) {
  const url = e.request.url, key = url.replace('://services.', '://server.'), c = await caches.open(TILES), hit = await c.match(key); if (hit) return hit;
  const o = { credentials: 'omit', signal: e.request.signal }; let r;
  try { r = await fetch(url, { ...o, mode: 'cors' }); } catch (_) { if (!/opentopomap/.test(url)) return Response.error(); r = await fetch(url, { ...o, mode: 'no-cors' }); } // Esri trả lỗi 404 không kèm quyền CORS: coi là không có ảnh, không hỏi lại lần hai
  if (r.ok) e.waitUntil(c.put(key, r.clone()).then(async () => { if (++puts % 200 === 1) { const k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - MAX)).map(q => c.delete(q))); } }).catch(() => {}));
  return r;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return; if (TILE.test(e.request.url)) return e.respondWith(tile(e));
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VER).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
