// Lưu toàn bộ ứng dụng vào máy. Khi cập nhật tệp nào, đổi số phiên bản ở dòng dưới.
const VER = 'xem-kmz-app-8', TILES = 'xem-kmz-nen', MAX = 4000;
const FILES = ['./', 'index.html', 'app.js', 'geo.js', 'kml.js', 's2.js', 'nb.js', 'sample.js', 'leaflet.js', 'leaflet.css', 'manifest.webmanifest', 'logo-180.png', 'logo-192.png', 'logo-512.png'];
const TILE = /^https:\/\/((server|services)\.arcgisonline\.com|tile\.openstreetmap\.org|[abc]\.tile\.opentopomap\.org)\//;
self.addEventListener('install', e => e.waitUntil(caches.open(VER).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('xem-kmz-app-') && n !== VER).map(n => caches.delete(n)))).then(() => self.clients.claim())));

// Ảnh nền đã xem được giữ lại để dùng khi mất mạng; quá số lượng thì bỏ ảnh cũ nhất.
// iPhone hay tắt tiến trình này nên đếm lại từ đầu mỗi lần chạy: dọn ngay ở lần ghi đầu tiên.
// Trả ảnh cho bản đồ ngay khi tải về, việc ghi xuống máy làm sau
// Ảnh giữ quá 14 ngày vẫn hiện ngay, đồng thời tải lại ngầm để lần xem sau có ảnh mới nếu nơi cung cấp đã thay
const OLD = 14 * 864e5, busy = new Set(); let puts = 0;
const save = async (c, key, r) => { await c.put(key, new Response(await r.blob(), { headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/jpeg', 'x-luc': Date.now() } })); if (++puts % 200 === 1) { const k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - MAX)).map(q => c.delete(q))); } };
async function renew(c, key, url) { if (busy.has(key)) return; busy.add(key); try { const r = await fetch(url, { credentials: 'omit', mode: 'cors', priority: 'low' }); if (r.ok) await save(c, key, r); } catch (_) {} busy.delete(key); }
async function tile(e) {
  const url = e.request.url, key = url.replace('://services.', '://server.'), c = await caches.open(TILES), hit = await c.match(key); if (hit) { if (Date.now() - (+hit.headers.get('x-luc') || 0) > OLD) e.waitUntil(renew(c, key, url)); return hit; }
  const o = { credentials: 'omit', signal: e.request.signal }; let r;
  try { r = await fetch(url, { ...o, mode: 'cors' }); } catch (_) { if (!/opentopomap/.test(url)) return Response.error(); r = await fetch(url, { ...o, mode: 'no-cors' }); } // Esri trả lỗi 404 không kèm quyền CORS: coi là không có ảnh, không hỏi lại lần hai
  if (r.ok) e.waitUntil(save(c, key, r.clone()).catch(() => {}));
  return r;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return; if (TILE.test(e.request.url)) return e.respondWith(tile(e));
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VER).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
