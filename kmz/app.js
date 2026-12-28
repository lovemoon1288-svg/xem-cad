// Xem KMZ, KML trên bản đồ: giao diện, lớp vẽ canvas, chọn, đo, định vị. Phần đọc tệp nằm trong kml.js
{
const $ = i => document.getElementById(i), stage = $('stage');
const nf = (v, d = 2) => (Math.abs(v) < 5e-7 ? 0 : v).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('kmz.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('kmz.' + k, JSON.stringify(v)); } catch (_) {} } };
const opt = { base: 'sat', adm: '1', cm: '', lb: 'a', op: '1', sn: '1', veh: 'auto', vo: '1', ...store.get('opt', {}) };
let doc = null, tool = '', mode = 'len', pts = [], sel = null, me = null, name = '';

// ---------- Bản đồ và ảnh nền ----------
const map = L.map('map', { zoomControl: false, attributionControl: false, fadeAnimation: false, zoomSnap: 0, minZoom: 3, maxZoom: 22, wheelPxPerZoomLevel: 90 }).setView([20.27, 106.06], 9); // tỉnh Ninh Bình
L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map); L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
for (const [n, z] of [['mea', 620], ['gps', 640]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none'; }
const esri = s => (z, y, x) => `https://${(x + y) % 2 ? 'services' : 'server'}.arcgisonline.com/ArcGIS/rest/services/${s}/MapServer/tile/${z}/${y}/${x}?blankTile=false`, eA = 'Ảnh: Esri, Maxar, Earthstar Geographics, GIS User Community', oA = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const SAT = { url: esri('World_Imagery'), max: 19, by: eA, fine: 1 };
const BASE = {
  sat: ['Vệ tinh', 'Esri World Imagery', [SAT]],
  hyb: ['Vệ tinh kèm tên đường', 'Esri', [SAT, { url: esri('Reference/World_Transportation'), max: 19 }]], // không dùng lớp địa danh của Esri: còn tên huyện, xã trước 1/7/2025
  s2: ['Vệ tinh mới nhất, 10 m', 'Sentinel-2, chụp lại sau vài ngày. Có thanh kéo để so với ảnh Esri nét ở cùng chỗ. Tải khoảng 3 đến 10 MB mỗi vùng', []],
  osm: ['Bản đồ đường', 'OpenStreetMap', [{ url: (z, y, x) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, max: 19, by: oA }]],
  top: ['Địa hình, đường đồng mức', 'OpenTopoMap', [{ url: (z, y, x) => `https://${'abc'[(x + y) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`, max: 17, by: oA + ', SRTM, © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)' }]],
  none: ['Không nền', 'Không tải gì từ mạng', []]
};
// Hàng đợi tải ảnh nền. Esri chỉ chạy HTTP/1.1 nên mỗi tên miền tải được 6 ô một lúc: xếp ô mờ phủ kín màn hình trước,
// ô vừa sau, ô nét sau cùng; ô đã trôi khỏi màn hình thì bỏ khỏi hàng đợi, không tải nữa
const wait = []; let flying = 0;
function pump() { while (flying < 12 && wait.length) { let b = 0; for (let i = 1; i < wait.length; i++) if (wait[i].rank < wait[b].rank) b = i; const j = wait.splice(b, 1)[0]; if (j.d.gone) continue; flying++; j.go(() => { flying--; pump(); }); } }
// Khu vực 4 x 4 ô mà mức chi tiết không có ảnh: trong 10 phút không hỏi lại, đi thẳng tới mức thấp hơn
const gaps = new Map(), gapKey = (z, x, y) => `${z}/${x >> 2}/${y >> 2}`, isGap = (z, x, y) => { const g = gaps.get(gapKey(z, x, y)); return !!g && g.no > 2 && !g.yes && Date.now() - g.t < 6e5; };
const tell = (z, x, y, ok) => { const k = gapKey(z, x, y); let g = gaps.get(k); if (!g || Date.now() - g.t > 6e5) gaps.set(k, g = { no: 0, yes: 0, t: Date.now() }); ok ? g.yes++ : g.no++; };
addEventListener('online', () => gaps.clear());
const Tiles = L.GridLayer.extend({
  createTile(c, done) {
    const d = L.DomUtil.create('div'), i = new Image(), o = this.options, Z = c.z + o.off, key = k => [Z - k, c.x >> k, c.y >> k]; let k = 0, free = null; i.alt = ''; i.decoding = 'async'; d.appendChild(i);
    const end = () => { const f = free; free = null; if (f) f(); };
    // Ô không tải được thì phóng tạm ô của mức nhỏ hơn; riêng lớp nét thì để trống vì bên dưới đã có lớp vừa
    const next = () => { if (o.rank < 2 && k < 6 && Z - k > 0) { k++; ask(); } else { i.remove(); done(new Error('nền'), d); } };
    const ask = () => { while (o.rank < 2 && k < 3 && isGap(...key(k))) k++; if (o.rank === 2 && isGap(...key(0))) return setTimeout(next); wait.push({ rank: o.rank, d, go: f => { free = f; const n = 1 << k; i.style.cssText = `width:${n * 100}%;height:${n * 100}%;left:${-(c.x % n) * 100}%;top:${-(c.y % n) * 100}%`; i.src = o.url(Z - k, c.y >> k, c.x >> k); } }); pump(); };
    i.onload = () => { end(); tell(...key(k), true); done(null, d); }; i.onerror = () => { end(); if (navigator.onLine) tell(...key(k), false); next(); };
    d.stop = () => { d.gone = 1; i.onload = i.onerror = null; if (free) { i.src = L.Util.emptyImageUrl; end(); } }; ask(); return d;
  },
  _initTile(t) { L.GridLayer.prototype._initTile.call(this, t); const s = this.getTileSize(); t.style.width = s.x + .6 + 'px'; t.style.height = s.y + .6 + 'px'; } // chồng mép để không hở vạch giữa các ô
});
let base = [], mix = 1;
const add = (b, rank, off, more) => { const l = new Tiles({ url: b.url, rank, off, tileSize: 256 / 2 ** off, maxNativeZoom: b.max - off, maxZoom: 22, attribution: rank === 1 ? b.by : '', updateWhenIdle: false, updateWhenZooming: false, keepBuffer: 2, ...more }); l.on('tileunload', e => e.tile.stop()); return l.addTo(map); };
const fine = b => devicePixelRatio > 1 ? [add(b, 2, 1, { updateWhenIdle: true, keepBuffer: 1, maxZoom: b.max - 1 })] : [];
function setBase(k) {
  if (!BASE[k]) k = 'sat'; opt.base = k; store.set('opt', opt); base.forEach(l => l.remove()); $('map').className = $('map').className.replace(/\b(sat|hyb|s2|osm|top|none)\b/g, '').trim() + ' ' + k;
  // Ảnh vệ tinh gồm ba lớp chồng nhau: mờ (1 đến 4 ô phủ kín màn hình), vừa, và nét cho màn hình Retina khi bản đồ đứng yên
  base = BASE[k][2].flatMap(b => b.fine ? [add(b, 0, -2, { updateWhenZooming: true }), add(b, 1, 0), ...fine(b)] : [add(b, 1, 0)]);
  if (k === 's2') { // thu nhỏ quá thì dùng ảnh Esri; bên dưới lớp 10 m để ảnh Esri mờ cho biết chỗ chưa tải xong
    const dim = add(SAT, 0, -2, { updateWhenZooming: true }), z = () => dim.setOpacity(map.getZoom() < S2.MIN || mix < 1 ? 1 : .35); mix = 1; $('mixR').value = 100; map.on('zoomend', z); dim.on('remove', () => map.off('zoomend', z)); z();
    base = [dim, add(SAT, 1, 0, { maxZoom: S2.MIN - 1 }), new S2.Layer({ minZoom: S2.MIN, maxZoom: 22, zIndex: 5, updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1, attribution: `Chứa dữ liệu Copernicus Sentinel ${new Date().getFullYear()} đã xử lý` }).on('tileunload', e => { e.tile.gone = 1; }).addTo(map)];
  }
  adm(); capt();
}
// Thanh Nét – Mới của nền Sentinel-2: kéo về Nét thì ảnh mới mờ dần, lộ ảnh Esri nét ở cùng chỗ. Chỉ tải ảnh nét khi kéo
$('mixR').oninput = e => { if (opt.base !== 's2') return; mix = e.target.value / 100; if (mix < 1 && base.length < 4) { base.push(add({ ...SAT, by: '' }, 1, 0, { minZoom: S2.MIN }), ...fine(SAT)); } base[0].setOpacity(mix < 1 ? 1 : .35); base[2].setOpacity(mix); };
$('mixR').onchange = () => { if (opt.base === 's2' && mix === 1) base.splice(3).forEach(l => l.remove()); };

// ---------- Địa giới xã, phường tỉnh Ninh Bình (nb.js) ----------
const arc = NB.a.map(s => { const r = []; let i = 0, a = 0, b = 0; const n = () => { let v = 0, k = 0, c; do { c = s.charCodeAt(i++) - 63; v |= (c & 31) << k; k += 5; } while (c >= 32); return v & 1 ? ~(v >> 1) : v >> 1; }; while (i < s.length) { a += n(); b += n(); r.push([a / 1e5, b / 1e5]); } return r; });
const units = NB.u.map(([n, la, lo, old, e, xua]) => ({ n, at: L.latLng(la, lo), old, xua, e, bb: L.latLngBounds(e.flatMap(i => arc[i])) }));
function unitAt(lon, lat) { // xã, phường chứa điểm này: đếm số lần tia ngang cắt ranh giới
  return units.find(u => { if (!u.bb.contains([lat, lon])) return false; let c = false; for (const i of u.e) for (let q = arc[i], j = 1; j < q.length; j++) { const [y1, x1] = q[j - 1], [y2, x2] = q[j]; if (y1 > lat !== y2 > lat && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) c = !c; } return c; });
}
for (const [n, z] of [['adm', 350], ['admL', 360]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none'; }
const admR = L.canvas({ pane: 'adm', padding: .2 }), admG = L.layerGroup().addTo(map), admL = L.layerGroup().addTo(map), admH = L.layerGroup().addTo(map), line = (q, o) => L.polyline(q, { renderer: admR, pane: 'adm', interactive: false, smoothFactor: 1.2, ...o });
let admZ = false; map.on('zoomend', () => { if (opt.adm === '1' && admZ !== map.getZoom() >= 10) adm(); }); // thu nhỏ thì chỉ còn ranh giới tỉnh
function adm() {
  admG.clearLayers(); if (opt.adm === '1') { const k = /osm|top|none/.test(opt.base), out = NB.o.map(i => arc[i]), halo = k ? '#fff' : '#000'; [...(admZ = map.getZoom() >= 10) ? [line(arc, { color: halo, opacity: .5, weight: 3.5 }), line(arc, { color: k ? '#a03080' : '#ffe48a', weight: 1.4, dashArray: '7 4' })] : [], line(out, { color: halo, opacity: .5, weight: 5.5 }), line(out, { color: k ? '#8a1c6b' : '#ffc400', weight: 3, attribution: 'Địa giới ' + oA })].forEach(l => l.addTo(admG)); } admNames();
}
function admNames() { // chỉ hiện nhãn không đè nhau, xã rộng được ưu tiên
  admL.clearLayers(); const z = map.getZoom(); if (opt.adm !== '1' || z < 7) return; const put = (at, s, c = '') => L.marker(at, { pane: 'admL', interactive: false, keyboard: false, icon: L.divIcon({ className: 'xa', html: `<span class="${c}">${s}</span>` }) }).addTo(admL);
  if (z < 10) return put([20.27, 106.02], 'TỈNH NINH BÌNH', 'tinh'); const b = map.getBounds(), B = [];
  for (const u of units) { if (!b.contains(u.at)) continue; const s = z < 11.5 ? u.n.replace(/^(Xã|Phường) /, '') : u.n, p = map.latLngToContainerPoint(u.at), w = s.length * 4 + 6, r = [p.x - w, p.y - 10, p.x + w, p.y + 10]; if (B.some(q => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1])) continue; B.push(r); put(u.at, s); }
}
units.sort((a, b) => (b.bb.getEast() - b.bb.getWest()) * (b.bb.getNorth() - b.bb.getSouth()) - (a.bb.getEast() - a.bb.getWest()) * (a.bb.getNorth() - a.bb.getSouth())); map.on('moveend', admNames);
let admT; function goUnit(u) { show(); if (R?.go) R.free = true; map.fitBounds(u.bb, { padding: [20, 20], animate: false }); admH.clearLayers(); line(u.e.map(i => arc[i]), { color: '#00d5ff', weight: 4 }).addTo(admH); clearTimeout(admT); admT = setTimeout(() => admH.clearLayers(), 15000); toast(`${u.n}, tỉnh Ninh Bình\nTrước 1/7/2025: ${u.old}`); }

// ---------- Ngày chụp ảnh vệ tinh ----------
const dmy = s => `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}`, here = () => { const c = map.getCenter(); return opt.adm === '1' && !R?.go && map.getZoom() >= 10 ? unitAt(c.lng, c.lat) : null; }, cap = s => { capS = s; const t = [here()?.n, s].filter(Boolean).join('\n'); $('cap').hidden = !t; $('cap').textContent = t; }; // nhãn góc trên: xã đang xem, ngày chụp ảnh
let capS = '', capT, capN = 0, shot = null; const shots = new Map(); // shot: ảnh Esri ở giữa màn hình {d, r}
async function esriShot() {
  const c = map.getCenter(), b = map.getBounds(), s = map.getSize(), k = `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`; if (shots.has(k)) return shots.get(k);
  const r = await fetch('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/identify?' + new URLSearchParams({ f: 'json', geometry: `${c.lng.toFixed(5)},${c.lat.toFixed(5)}`, geometryType: 'esriGeometryPoint', sr: 4326, layers: 'all:0', tolerance: 0, mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(5)).join(), imageDisplay: `${s.x},${s.y},96`, returnGeometry: false }), { credentials: 'omit', signal: AbortSignal.timeout(15000) }).then(r => r.json());
  const a = r.results?.find(x => /^\d{8}$/.test(x.attributes?.['DATE (YYYYMMDD)']))?.attributes, v = a ? { d: a['DATE (YYYYMMDD)'], r: +a['RESOLUTION (M)'] } : null; if (r.results) shots.set(k, v); return v;
}
function capt() { // chờ bản đồ đứng yên rồi mới hỏi; đang dẫn đường thì không hiện
  clearTimeout(capT); cap(capS); const n = ++capN, k = opt.base, z = map.getZoom(); $('mix').hidden = !(k === 's2' && z >= S2.MIN && !R?.go); $('mixL').textContent = $('mixN').textContent = ''; if (R?.go || !(k === 's2' || (k === 'sat' || k === 'hyb') && z >= 12)) return cap('');
  if (k === 's2' && z < S2.MIN) return cap('Phóng to để xem ảnh mới nhất'); if (k === 's2' && !base[2]?.picked) cap('Đang tìm ngày ít mây');
  capT = setTimeout(async () => {
    try {
      if (k !== 's2') { shot = await esriShot(); if (n === capN) cap(shot && `Ảnh chụp ${dmy(shot.d)}${Date.now() - Date.UTC(+shot.d.slice(0, 4), +shot.d.slice(4, 6) - 1, 1) > 4e10 ? '. Xem ảnh mới hơn' : ''}`); return; }
      S2.look(map); const { c, cl } = await S2.current(); if (n !== capN) return; base[2].picked = true; const t = cl => `Ảnh mới chụp ${dmy(c.d)}${cl > 10 ? `, mây che ${cl} %` : ''}`; cap(t(cl)); $('mixN').textContent = dmy(c.d); if (await S2.again() && n === capN) { base[2].redraw(); return capt(); }
      const o = z < 12 ? null : await esriShot().catch(() => null); if (n === capN) $('mixL').textContent = o ? dmy(o.d) : '';
    } catch (_) { if (n === capN) cap(k === 's2' ? 'Chưa tải được ảnh mới. Chạm để thử lại' : ''); }
  }, k === 's2' ? 250 : 700);
}
map.on('moveend', () => { tries = 0; capt(); });
// Ô ảnh 10 m tải hỏng: thử lại sau 2, 4, 8 giây; có mạng trở lại thì thử ngay
let tries = 0, again = 0; const refetch = () => { clearTimeout(again); again = 0; if (opt.base === 's2') { base[2]?.redraw(); capt(); } };
S2.onfail = () => { if (opt.base !== 's2') return; capN++; clearTimeout(capT); cap('Chưa tải được ảnh mới. Chạm để thử lại'); if (!again && tries < 3) again = setTimeout(() => { again = 0; if (navigator.onLine) refetch(); }, 2000 * 2 ** tries++); };
addEventListener('online', () => { tries = 0; refetch(); capt(); });
let kmzF = null; $('cap').onclick = () => { if (/thử lại/.test($('cap').textContent)) { tries = 0; return refetch(); } if (opt.base === 's2' && map.getZoom() < S2.MIN) return map.setZoom(S2.MIN + 2); capSheet(); show('cap'); };
async function capSheet(n) {
  const s2 = opt.base === 's2', c = map.getCenter(), u = here(); $('capU').hidden = !u; if (u) $('capU').innerHTML = `<b>${u.n}, tỉnh Ninh Bình</b>\nTrước 1/7/2025: ${esc(u.old)}`; $('capI').hidden = !/sat|hyb|s2/.test(opt.base); $('capG').href = `https://www.google.com/maps/@?api=1&map_action=map&center=${c.lat.toFixed(6)}%2C${c.lng.toFixed(6)}&zoom=${Math.round(map.getZoom())}&basemap=satellite`;
  $('capB').textContent = s2 ? 'Về ảnh Esri nét hơn' : 'Xem ảnh mới nhất (10 m)'; $('capM').hidden = true; if (!n) $('capL').innerHTML = '';
  $('capI').textContent = s2 ? 'Sentinel-2, 10 m mỗi điểm ảnh. Kéo thanh Nét – Mới trên bản đồ để so với ảnh Esri nét. Chọn ngày khác ở dưới để so sánh tiến độ. Phần trăm mây tính cho khu vực đang xem; sương mù có thể không được đếm.' : `Giữa màn hình: ảnh Esri chụp ngày ${shot ? `${dmy(shot.d)}, ${nf(shot.r, 1)} m mỗi điểm ảnh` : 'chưa rõ'}. Muốn ảnh mới hơn, dùng Sentinel-2: chụp lại sau vài ngày nhưng chỉ nét 10 m, thấy tuyến đường và khu đất, không rõ từng nhà.`;
  kmzF = null; $('capE').hidden = true; if (name && navigator.canShare) idb(s => s.get(name)).then(r => { const f = r && new File([r.buf], name, { type: /\.kml$/i.test(name) ? 'application/vnd.google-earth.kml+xml' : 'application/vnd.google-earth.kmz' }); if (f && navigator.canShare({ files: [f] })) { kmzF = f; $('capE').hidden = false; } }).catch(() => {}); // đọc sẵn: iPhone chỉ cho chia sẻ ngay trong lần chạm
  if (!s2) return; $('capM').disabled = true; $('capM').hidden = false; $('capM').textContent = 'Đang tìm';
  try {
    S2.look(map); const { c: now } = await S2.current(), { s, back, list } = await S2.days(n), ok = list.filter(c => c.cl <= 60 || c === now), hid = list.length - ok.length;
    $('capL').innerHTML = ok.map(c => `<label class="it"><span>${dmy(c.d)}<small>${c.cl ? `Mây che ${c.cl} %` : 'Không mây'}</small></span><input type="radio" name="day" value="${esc(c.key)}" ${c.d === now.d ? 'checked' : ''}></label>`).join('') + (hid ? `<p style="font-size:14px;color:var(--dim)">Đã ẩn ${hid} ngày bị mây che trên 60 % trong ${back} tháng gần nhất.</p>` : '');
    $('capL').onchange = e => { S2.use(s, list.find(c => c.key === e.target.value), true); base[2].redraw(); show(); capt(); };
    $('capM').disabled = false; $('capM').textContent = 'Tìm ngày cũ hơn'; $('capM').onclick = () => capSheet(back + 2);
  } catch (_) { $('capM').disabled = false; $('capM').textContent = 'Thử lại'; $('capM').onclick = () => capSheet(n); }
}
$('capB').onclick = () => { setBase(opt.base === 's2' ? 'sat' : 's2'); show(); };
$('capE').onclick = () => { if (kmzF) navigator.share({ files: [kmzF] }).catch(e => { if (e.name !== 'AbortError') toast('Máy không cho gửi tệp này. Hãy mở ứng dụng Tệp, giữ vào tệp KMZ, chọn Chia sẻ rồi chọn Google Earth.'); }); };

// ---------- Biểu tượng điểm ----------
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${c[3] * a})`, YEL = [255, 212, 0, 1], WHITE = [255, 255, 255, 1], lum = c => (c[0] * 3 + c[1] * 6 + c[2]) / 2550;
const PIN = { ylw: '#ffd400', red: '#e8323a', blue: '#2f7de1', ltblu: '#6fc3ff', grn: '#2fb457', pink: '#ff7ac8', purple: '#9b59d0', wht: '#ffffff', orange: '#ff8c1a' };
const icons = new Map(); // địa chỉ ảnh + màu -> ảnh đã tô màu
function iconOf(l) {
  const s = l.st.icon || {}, k = s.scale ?? 1; if (l.ic) return l.ic; const o = l.ic = { k, col: s.color || null, w: 0, h: 0, ax: 0, ay: 0, a: s.color ? s.color[3] : 1 };
  const pin = () => { const m = /(ylw|red|ltblu|blue|grn|pink|purple|wht|orange)/.exec((s.href || '').split('/').pop()); o.dot = false; o.pin = m && (!o.col || lum(o.col) > .98) ? PIN[m[1]] : rgba(o.col ? [...o.col.slice(0, 3), 1] : YEL); o.h = Math.min(60, Math.max(16, 32 * k)); o.w = o.h * .7; o.ax = o.w / 2; o.ay = o.h; };
  if (k <= 0) return o; if (s.href === '') { o.dot = rgba(o.col || YEL); o.w = o.h = 9; o.ax = o.ay = 4.5; return o; } pin(); if (!s.href) return o; // chưa có ảnh thì vẽ ghim
  const key = [s.href, doc.isNet(s.href) ? '' : l.st.file, o.col ? o.col.slice(0, 3) : ''].join('|'); let e = icons.get(key);
  if (!e) {
    e = { wait: [] }; icons.set(key, e); const D = doc;
    D.image(s.href, l.st.file).then(u => { if (!u) return; const i = new Image(); i.onload = () => { let g = i; const w = i.naturalWidth || 32, h = i.naturalHeight || 32; if (o.col && lum(o.col) < .98) { g = document.createElement('canvas'); g.width = w; g.height = h; const c = g.getContext('2d'); c.drawImage(i, 0, 0, w, h); c.globalCompositeOperation = 'multiply'; c.fillStyle = rgba([...o.col.slice(0, 3), 1]); c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'destination-in'; c.drawImage(i, 0, 0, w, h); } e.g = g; e.w = w; e.h = h; e.wait.forEach(f => f()); e.wait = []; if (doc === D) soon(); }; i.src = u; });
  }
  const use = () => {
    const f = Math.min(80, Math.max(8, 32 * k)) / Math.max(e.w, e.h); o.g = e.g; o.pin = null; o.w = e.w * f; o.h = e.h * f; const t = s.hot, at = (v, u, z) => u === 'pixels' ? v * f : u === 'insetPixels' ? z - v * f : v * z;
    if (t) { o.ax = at(+t[0] || 0, t[2] || 'fraction', o.w); o.ay = o.h - at(+t[1] || 0, t[3] || 'fraction', o.h); } else { o.ax = o.w / 2; o.ay = o.h / 2; } o.rot = (s.rot || 0) * Math.PI / 180;
  };
  if (e.g) use(); else e.wait.push(use); return o;
}
// Ghim và chấm vẽ sẵn một lần ra ảnh nhỏ rồi dùng lại, nhanh hơn nhiều khi tệp có hàng nghìn điểm
const stamps = new Map();
function stamp(o, dpr) {
  const k = [o.pin || o.dot, o.w, o.h, dpr].join('|'); let e = stamps.get(k); if (e) return e; const p = 2, w = o.pin ? o.w : 11, h = o.pin ? o.h : 11; e = { g: document.createElement('canvas'), w: w + 2 * p, h: h + 2 * p, ax: o.pin ? o.ax + p : p + 5.5, ay: o.pin ? o.ay + p : p + 5.5 };
  e.g.width = Math.ceil(e.w * dpr); e.g.height = Math.ceil(e.h * dpr); const c = e.g.getContext('2d'); c.scale(e.g.width / e.w, e.g.height / e.h);
  if (o.pin) drawPin(c, e.ax, e.ay, o); else { c.beginPath(); c.arc(e.ax, e.ay, 4, 0, 7); c.fillStyle = o.dot; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#000b'; c.stroke(); } if (stamps.size > 200) stamps.clear(); stamps.set(k, e); return e;
}
function drawPin(c, x, y, o) { const r = o.w / 2, cy = y - o.h + r; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - r * .25, y - o.h * .38, x - r * .86, cy + r * .5); c.arc(x, cy, r, Math.PI * .833, Math.PI * .167); c.quadraticCurveTo(x + r * .25, y - o.h * .38, x, y); c.closePath(); c.fillStyle = o.pin; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#0009'; c.stroke(); c.beginPath(); c.arc(x, cy, r * .36, 0, 7); c.fillStyle = '#fff'; c.fill(); c.stroke(); }

// ---------- Ảnh phủ: chỉ giải nén ảnh đang nhìn thấy, bỏ bớt ảnh cũ khi quá nhiều điểm ảnh ----------
const pics = new Map(); let picPx = 0, tick = 0;
function picOf(l) {
  const k = l.file + '|' + l.href; let e = pics.get(k); if (e) { e.t = tick; return e.i; } e = { t: tick, px: 0 }; pics.set(k, e); const D = doc;
  (D.isNet(l.href) ? D.image(l.href, l.file) : D.bytes(l.href, l.file).then(b => b && URL.createObjectURL(b))).then(u => {
    const bad = () => { if (doc === D && !l.bad) { l.bad = 1; D.notes['Ảnh phủ không tải được'] = (D.notes['Ảnh phủ không tải được'] || 0) + 1; } }; if (!u) return bad();
    const i = new Image(), off = () => { if (u.startsWith('blob:')) URL.revokeObjectURL(u); }; i.onload = () => { off(); if (doc !== D) return; e.i = i; picPx += e.px = i.naturalWidth * i.naturalHeight; for (const [q, x] of [...pics].sort((a, b) => a[1].t - b[1].t)) { if (picPx < 48e6 || x.t >= tick - 1) break; if (x.i) { picPx -= x.px; pics.delete(q); } } soon(); }; i.onerror = () => { off(); bad(); }; i.src = u;
  }, () => {});
}
const lod = (r, W) => { if (!r) return true; const s = Math.sqrt((r.bb[2] - r.bb[0]) * (r.bb[3] - r.bb[1])) * W * 1.4; return s >= r.min && (r.max < 0 || s <= r.max * 1.4); };

// ---------- Lớp vẽ ----------
let raf = 0; const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw._update(); }); };
const Draw = L.Renderer.extend({
  options: { padding: .25 }, cost: 0,
  getEvents() { return { ...L.Renderer.prototype.getEvents.call(this), move: this._slide }; },
  _initContainer() { this._container = document.createElement('canvas'); this._container.style.pointerEvents = 'none'; }, _destroyContainer() { this._container.remove(); this._container = null; }, _updatePaths() {},
  _onZoom() { if (this.cost < 14) this._update(); else L.Renderer.prototype._onZoom.call(this); }, // tệp nhẹ thì vẽ lại ngay trong lúc chụm ngón
  _slide() { if (this.cost > 30 || this._map._animatingZoom || !this._bounds) return; const a = this._map.containerPointToLayerPoint([0, 0]), s = this._map.getSize(), b = this._bounds; if (a.x < b.min.x || a.y < b.min.y || a.x + s.x > b.max.x || a.y + s.y > b.max.y) this._update(); },
  _update() {
    if (!this._map || (this._map._animatingZoom && this._bounds)) return; L.Renderer.prototype._update.call(this); const c = this._container, b = this._bounds, s = b.getSize(), d = Math.min(devicePixelRatio || 1, 2.5), w = Math.round(s.x * d), h = Math.round(s.y * d);
    L.DomUtil.setTransform(c, b.min, 1); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.width = s.x + 'px'; c.style.height = s.y + 'px'; }
    const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, s.x, s.y); if (doc) { const t = performance.now(); this.paint(x, s, d); this.cost = performance.now() - t; }
  },
  paint(c, s, dpr) {
    tick++; const W = 256 * 2 ** this._zoom, o = this._map.getPixelOrigin(), ox = o.x + this._bounds.min.x, oy = o.y + this._bounds.min.y, m = 90, V = [(ox - m) / W, (oy - m) / W, (ox + s.x + m) / W, (oy + s.y + m) / W], see = b => b[0] <= V[2] && b[2] >= V[0] && b[1] <= V[3] && b[3] >= V[1];
    const path = (r, close) => { const a = r.m, n = a.length; let p = NaN, q = NaN; for (let i = 0; i < n; i += 2) { const x = a[i] * W - ox, y = a[i + 1] * W - oy; if (i && i < n - 2 && Math.abs(x - p) < .6 && Math.abs(y - q) < .6) continue; if (i) c.lineTo(x, y); else c.moveTo(x, y); p = x; q = y; } if (close) c.closePath(); };
    c.lineJoin = c.lineCap = 'round';
    for (const l of doc.over) if (l.on && see(l.bb) && lod(l.reg, W)) { const i = picOf(l); if (i) { c.globalAlpha = l.alpha * +opt.op; image(c, i, l.quad.map(p => [p[0] * W - ox, p[1] * W - oy]), dpr); c.globalAlpha = 1; } }
    const P = [], small = b => (b[2] - b[0]) * W < 1.5 && (b[3] - b[1]) * W < 1.5, stroke = (l, k) => { const t = l.st.line || {}, col = t.color || YEL, w = Math.max(1.2, Math.min(24, t.width ?? 2.5)); if (t.width === 0 || !col[3]) return; if (lum(col) > .7) { c.lineWidth = w + 2; c.strokeStyle = `rgba(0,0,0,${.45 * col[3]})`; c.stroke(); } c.lineWidth = w; c.strokeStyle = rgba(col); c.stroke(); };
    for (const pass of [2, 1]) for (const l of doc.leaves) if (l.on && l.g && see(l.bb)) for (const g of l.g) {
      if (g.t === 0) { if (pass === 1) P.push([l, g]); continue; } if (g.t !== pass || !see(g.bb)) continue;
      if (small(g.bb)) { c.fillStyle = rgba((g.t === 2 && l.st.poly?.color) || l.st.line?.color || YEL); c.fillRect(g.bb[0] * W - ox - .7, g.bb[1] * W - oy - .7, 1.6, 1.6); continue; }
      c.beginPath(); for (const r of g.r) path(r, g.t === 2); if (g.t === 2) { const q = l.st.poly || {}; if (q.fill !== false) { c.fillStyle = q.color ? rgba(q.color) : 'rgba(255,212,0,.3)'; c.fill('evenodd'); } if (q.outline === false) continue; } stroke(l);
    }
    if (sel && sel.l.on) halo(c, sel.l, W, ox, oy, path);
    const at = g => [g.r[0].m[0] * W - ox, g.r[0].m[1] * W - oy];
    const busy = P.length > 2000 ? new Set() : null; // quá nhiều điểm: điểm trùng chỗ nhau chỉ vẽ một
    for (const [l, g] of P) if (see(g.bb)) { const i = iconOf(l), [x, y] = at(g); if (i.k <= 0) continue; if (busy) { const k = (x >> 3) * 8192 + (y >> 3); if (busy.has(k)) continue; busy.add(k); } if (i.g) { c.globalAlpha = i.a; if (i.rot) { c.save(); c.translate(x, y); c.rotate(i.rot); c.drawImage(i.g, -i.ax, -i.ay, i.w, i.h); c.restore(); } else c.drawImage(i.g, x - i.ax, y - i.ay, i.w, i.h); c.globalAlpha = 1; } else { const e = stamp(i, dpr); c.drawImage(e.g, x - e.ax, y - e.ay, e.w, e.h); } }
    if (opt.lb !== '0') { // Tên điểm; chế độ tự động bỏ tên bị đè lên nhau
      const G = new Map(), free = b => { const K = []; for (let i = Math.floor(b[0] / 64); i <= b[2] / 64; i++) for (let j = Math.floor(b[1] / 64); j <= b[3] / 64; j++) { const k = i * 4096 + j, a = G.get(k); if (a) for (const q of a) if (q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1]) return false; K.push(k); } for (const k of K) { const a = G.get(k); a ? a.push(b) : G.set(k, [b]); } return true; };
      c.textBaseline = 'middle'; // Thứ tự ưu tiên: đối tượng đang chọn, điểm có biểu tượng lớn, điểm chấm nhỏ
      const big = p => iconOf(p[0]).w > 12, Q = [...P.filter(p => sel && p[0] === sel.l), ...P.filter(p => !(sel && p[0] === sel.l) && big(p)), ...P.filter(p => !(sel && p[0] === sel.l) && !big(p))];
      if (opt.lb === 'a' && P.length < 4000) for (const p of P) if (big(p) && see(p[1].bb)) { const i = iconOf(p[0]), [x, y] = at(p[1]); free([x - i.ax + 2, y - i.ay + 2, x - i.ax + i.w - 2, y - i.ay + i.h - 2]); }
      for (const [l, g] of Q) { if (!l.name || !see(g.bb)) continue; const t = l.st.lab || {}, k = t.scale ?? 1; if (k <= 0) continue; const f = Math.round(13 * Math.min(1.7, Math.max(.75, k))), F = `600 ${f}px system-ui,-apple-system,sans-serif`; c.font = F; l.lw ??= c.measureText(l.name).width; const i = iconOf(l), [x, y] = at(g), X = x - i.ax + i.w + 3, Y = y - i.ay + i.h / 2; if (X > s.x || X + l.lw < 0) continue; if (opt.lb === 'a' && !free([X, Y - f * .6, X + l.lw + 4, Y + f * .6])) continue; c.lineWidth = 3; c.strokeStyle = '#000c'; c.strokeText(l.name, X, Y); c.fillStyle = rgba(t.color || WHITE); c.fillText(l.name, X, Y); }
    }
  }
});
function halo(c, l, W, ox, oy, path) { // Làm nổi đối tượng đang chọn
  if (l.quad) return; for (const g of l.g) { if (g.t === 0) { const i = iconOf(l); c.beginPath(); c.arc(g.r[0].m[0] * W - ox - i.ax + i.w / 2, g.r[0].m[1] * W - oy - i.ay + i.h / 2, Math.max(i.w, i.h, 12) / 2 + 6, 0, 7); c.fillStyle = 'rgba(0,229,255,.35)'; c.fill(); c.lineWidth = 3; } else { c.beginPath(); for (const r of g.r) path(r, g.t === 2); c.lineWidth = 3; } c.strokeStyle = '#00e5ff'; c.stroke(); }
}
function image(c, i, q, dpr) { // Vẽ ảnh vào tứ giác: trái dưới, phải dưới, phải trên, trái trên
  const w = i.naturalWidth, h = i.naturalHeight, [A, B, C, D] = q, tri = (a, b, d, f) => { c.save(); if (f) { c.beginPath(); f.forEach((p, j) => j ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.clip(); } c.transform((b[0] - a[0]) / w, (b[1] - a[1]) / w, (d[0] - a[0]) / h, (d[1] - a[1]) / h, a[0], a[1]); c.drawImage(i, 0, 0, w, h); c.restore(); };
  if (Math.hypot(D[0] + B[0] - A[0] - C[0], D[1] + B[1] - A[1] - C[1]) < 1) { if (Math.abs(D[1] - C[1]) < .01 && Math.abs(D[0] - A[0]) < .01) { const s = v => Math.round(v * dpr) / dpr, x = s(D[0]), y = s(D[1]); c.drawImage(i, x, y, s(B[0]) - x, s(B[1]) - y); } else tri(D, C, A); }
  else { tri(D, C, [D[0] + B[0] - C[0], D[1] + B[1] - C[1]], [D, C, B]); tri(D, [D[0] + B[0] - A[0], D[1] + B[1] - A[1]], A, [D, B, A]); }
}
const draw = new Draw().addTo(map);

// ---------- Tìm đối tượng gần điểm chạm ----------
function near(ll, forSnap) {
  if (!doc) return null; const W = 256 * 2 ** map.getZoom(), x = Geo.mx(ll.lng), y = Geo.my(ll.lat), T = 26 / W; let bp = null, bl = null, bv = null, ba = null, dp = T, dl = 14 / W, dv = 16 / W, aa = Infinity;
  for (let k = doc.leaves.length - 1; k >= 0; k--) { const l = doc.leaves[k]; if (!l.on || !l.g || x < l.bb[0] - T || x > l.bb[2] + T || y < l.bb[1] - T || y > l.bb[3] + T) continue; for (const g of l.g) {
    if (g.t === 0) { const m = g.r[0].m, i = iconOf(l); let d = Math.hypot(m[0] - x, m[1] - y); if (!forSnap && i.w) d = Math.min(d, Math.hypot(m[0] + (i.w / 2 - i.ax) / W - x, m[1] + (i.h / 2 - i.ay) / W - y)); if (d < dp) { dp = d; bp = { l, r: g.r[0], i: 0, t: 0 }; } continue; }
    if (x < g.bb[0] - T || x > g.bb[2] + T || y < g.bb[1] - T || y > g.bb[3] + T) continue; let ins = false;
    for (const r of g.r) { const m = r.m, n = m.length; for (let i = 0; i < n; i += 2) {
      const d = Math.hypot(m[i] - x, m[i + 1] - y); if (d < dv) { dv = d; bv = { l, r, i, t: 0 }; } const j = i + 2; if (j >= n) break; const a = m[i], b = m[i + 1], e = m[j], f = m[j + 1], ux = e - a, uy = f - b, q = ux * ux + uy * uy, t = q ? Math.max(0, Math.min(1, ((x - a) * ux + (y - b) * uy) / q)) : 0, z = Math.hypot(a + ux * t - x, b + uy * t - y);
      if (z < dl) { dl = z; bl = { l, r, i, t }; } if (g.t === 2 && (b > y) !== (f > y) && x < (e - a) * (y - b) / (f - b) + a) ins = !ins;
    } }
    if (ins) { const s = (g.bb[2] - g.bb[0]) * (g.bb[3] - g.bb[1]); if (s < aa) { aa = s; ba = { l, r: null }; } }
  } }
  return forSnap ? bp && dp < 18 / W ? bp : bv || bl : bp || bl || ba;
}
const onSeg = h => { const a = h.r.ll, i = h.i; return h.t ? [a[i] + (a[i + 2] - a[i]) * h.t, a[i + 1] + (a[i + 3] - a[i + 1]) * h.t] : [a[i], a[i + 1]]; };

// ---------- Tọa độ ----------
const CM3 = [102, 103, 104, 104.5, 104.75, 105, 105.5, 105.75, 106, 106.25, 106.5, 107, 107.25, 107.5, 107.75, 108, 108.25, 108.5, 111], dm = v => `${Math.floor(v)}°${String(Math.round(v % 1 * 60)).padStart(2, '0')}'`;
$('o-cm').innerHTML = '<option value="">Không dùng</option><optgroup label="Múi 3°, k0 = 0,9999">' + CM3.map(v => `<option value="${v}/3">${dm(v)}</option>`).join('') + '</optgroup><optgroup label="Múi 6°, k0 = 0,9996">' + [105, 111].map(v => `<option value="${v}/6">${dm(v)} (múi 6°)</option>`).join('') + '</optgroup>';
const deg = (lon, lat) => `${lat.toFixed(7)}, ${lon.toFixed(7)}`; // dấu chấm thập phân để dán được vào Google Maps
const vn = (lon, lat) => { if (!opt.cm) return null; const [c, m] = opt.cm.split('/'); return Geo.vn2000(lon, lat, +c, m === '6' ? .9996 : .9999); };
const vnName = () => { const [c, m] = opt.cm.split('/'); return `VN-2000, kinh tuyến trục ${dm(+c)}, múi ${m}°`; };
const pos = (lon, lat, z) => { const v = vn(lon, lat); const u = unitAt(lon, lat); return [u && `${u.n}, tỉnh Ninh Bình`, `WGS-84 (vĩ độ, kinh độ):\n${deg(lon, lat)}`, v && `${vnName()}:\nN ${nf(v[0])} m, E ${nf(v[1])} m`, z && `Cao độ trong tệp: ${nf(z)} m`].filter(Boolean).join('\n'); };

// ---------- Chọn đối tượng ----------
const kind = l => l.quad ? 'Ảnh phủ' : l.g.length > 1 && l.g.some(g => g.t !== l.g[0].t) ? 'Nhóm hình' : ['Điểm', 'Đường', 'Vùng'][l.g[0].t] + (l.g.length > 1 ? ` (${l.g.length} phần)` : ''), title = l => l.name || kind(l) + ' không tên', trail = l => { const o = []; for (let p = l.par; p && p !== doc.root; p = p.par) if (p.name) o.unshift(p.name); return o.join(' / '); };
const mid = b => L.latLng(Geo.lat((b[1] + b[3]) / 2), Geo.lon((b[0] + b[2]) / 2));
function pick(l, h) {
  sel = { l, h }; if (tool) setTool('', true); const T = [kind(l) + (trail(l) ? ', ' + trail(l) : '')]; let go = h && h.r ? onSeg(h) : null;
  if (l.quad) { const c = mid(l.bb); go = [c.lng, c.lat]; } else {
    const L1 = l.g.filter(g => g.t === 1), A = l.g.filter(g => g.t === 2); if (l.g[0].t === 0 && !L1.length && !A.length) { const r = l.g[0].r[0]; go = [r.ll[0], r.ll[1]]; T.push(pos(go[0], go[1], r.z && r.z[0])); }
    if (L1.length) { T.push(`Dài ${nf(L1.reduce((s, g) => s + g.r.reduce((a, r) => a + Geo.len(r.ll), 0), 0))} m`); if (h && h.r && L1.some(g => g.r.includes(h.r))) { const e = h.r.ll.slice(0, h.i + 2), z = h.r.z; T.push(`Điểm chạm cách đầu đường ${nf(Geo.len(e) + Geo.dist(e[h.i], e[h.i + 1], ...go))} m`, pos(go[0], go[1], z && z[h.i / 2] + (h.t ? (z[h.i / 2 + 1] - z[h.i / 2]) * h.t : 0))); } }
    if (A.length) { const s = A.reduce((s, g) => s + g.r.reduce((a, r, i) => a + (i ? -1 : 1) * Geo.area(r.ll), 0), 0), p = A.reduce((a, g) => a + Geo.len(g.r[0].ll, true), 0); T.push(`Diện tích ${nf(s)} m² (${nf(s / 1e4, 4)} ha)\nChu vi ${nf(p)} m`); }
    if (!go) { const g = l.g[0]; if (g.t === 2) { const c = mid(g.bb); go = [c.lng, c.lat]; } else go = [g.r[0].ll[0], g.r[0].ll[1]]; }
  }
  if (me) T.push(`Cách vị trí của bạn ${far(Geo.dist(me.lng, me.lat, ...go))}`);
  sel.at = L.latLng(go[1], go[0]); $('big').textContent = title(l); $('det').textContent = T.join('\n');
  $('desc').replaceChildren(rich(l.desc, l.file)); const D = l.data || []; $('data').replaceChildren(); if (D.length) { const t = document.createElement('table'); for (const [k, v] of D) { const r = t.insertRow(), a = document.createElement('th'); a.textContent = k; r.append(a); r.insertCell().append(rich(v, l.file)); } $('data').append(t); }
  panel(); $('panel').scrollTop = 0; soon();
}
const far = d => d < 1000 ? nf(d, 0) + ' m' : nf(d / 1000, 2) + ' km';
function unpick() { sel = null; panel(); soon(); }
$('closeS').onclick = () => tool ? setTool('') : unpick(); $('zoomS').onclick = () => { if (sel) zoomTo([sel.l.bb], 18); };
$('copyS').onclick = () => { if (!sel) return; const l = sel.l; clip([title(l), $('det').textContent, $('desc').innerText.trim(), ...(l.data || []).map(r => r.join('\t'))].filter(Boolean).join('\n')); };
async function clip(s) { try { await navigator.clipboard.writeText(s); toast('Đã sao chép'); } catch (_) { toast('Không sao chép được. Hãy nhấn giữ vào nội dung để chọn.'); } }

// Phần mô tả trong KML là HTML bất kỳ: chỉ dựng lại các thẻ trình bày, bỏ hết mã chạy được
const OKT = new Set('B STRONG I EM U BR P DIV SPAN FONT CENTER TABLE TBODY THEAD TFOOT TR TD TH UL OL LI H1 H2 H3 H4 H5 H6 HR SMALL SUB SUP PRE DL DT DD'.split(' '));
function rich(s, file) {
  const out = document.createDocumentFragment(); if (!s) return out; const link = (p, t) => { let i = 0; for (const m of t.matchAll(/https?:\/\/[^\s<>"']+/g)) { p.append(t.slice(i, m.index)); const a = document.createElement('a'); a.href = m[0]; a.textContent = m[0]; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); i = m.index + m[0].length; } p.append(t.slice(i)); };
  if (!/<[a-z!/]/i.test(s)) { const d = document.createElement('div'); d.className = 't'; const t = document.createElement('textarea'); t.innerHTML = s; link(d, t.value); out.append(d); return out; }
  const walk = (a, b, inA) => { for (const n of a.childNodes) {
    if (n.nodeType === 3) { if (inA) b.append(n.data); else link(b, n.data); continue; } if (n.nodeType !== 1) continue; const t = n.tagName;
    if (/^(SCRIPT|STYLE|TITLE|HEAD|IFRAME|OBJECT|TEMPLATE|NOSCRIPT)$/.test(t)) continue;
    if (t === 'A') { const h = (n.getAttribute('href') || '').trim(), e = document.createElement(/^(https?|mailto|tel):/i.test(h) ? 'a' : 'span'); if (e.tagName === 'A') { e.href = h; e.target = '_blank'; e.rel = 'noopener noreferrer'; } walk(n, e, true); b.append(e); }
    else if (t === 'IMG') { const h = (n.getAttribute('src') || '').trim(), e = document.createElement('img'); e.alt = n.getAttribute('alt') || 'Ảnh'; e.referrerPolicy = 'no-referrer'; if (h) { doc.image(h, file).then(u => { if (u) e.src = u; else e.replaceWith('(Ảnh không kèm trong tệp)'); }); e.onclick = () => { if (e.naturalWidth) { $('pic').firstChild.src = e.src; $('pic').hidden = false; } }; b.append(e); } }
    else if (OKT.has(t)) { const e = document.createElement(t); if (t === 'TD' || t === 'TH') for (const k of ['colspan', 'rowspan']) { const v = parseInt(n.getAttribute(k)); if (v > 1 && v < 100) e.setAttribute(k, v); } walk(n, e, inA); b.append(e); } else walk(n, b, inA);
  } };
  walk(new DOMParser().parseFromString(s, 'text/html').body, out, false); return out;
}
$('pic').onclick = () => { $('pic').hidden = true; $('pic').firstChild.removeAttribute('src'); };

// ---------- Đo ----------
const MO = [['len', 'Dài'], ['area', 'Diện tích'], ['xy', 'Tọa độ']], mg = L.layerGroup().addTo(map), sv = L.svg({ pane: 'mea', padding: .5 });
$('modes').innerHTML = MO.map(([k, t]) => `<button data-m="${k}">${t}</button>`).join('');
function measure() {
  mg.clearLayers(); const n = pts.length, q = pts.map(p => [p.lat, p.lng]), flat = pts.flatMap(p => [p.lng, p.lat]); let B, T;
  if (tool === 'mea' && n) { const s = { renderer: sv, pane: 'mea', interactive: false }; if (n > 1 && mode !== 'xy') for (const [c, w] of [['#fff', 6], ['#e0007a', 3]]) (mode === 'area' && n > 2 ? L.polygon : L.polyline)(q, { ...s, color: c, weight: w, fillOpacity: w > 3 ? 0 : .2 }).addTo(mg); q.forEach((p, i) => L.circleMarker(p, { ...s, radius: i === n - 1 ? 7 : 5, color: '#fff', weight: 2, fillColor: '#e0007a', fillOpacity: 1 }).addTo(mg)); }
  if (!n) { B = { len: 'Chạm vào điểm đầu', area: 'Chạm lần lượt các đỉnh', xy: 'Chạm vào điểm cần lấy tọa độ' }[mode]; T = 'Kéo để di chuyển, chụm hai ngón để phóng.'; }
  else if (mode === 'xy') { const p = pts[n - 1]; B = `Điểm ${n}`; T = `Bắt ${p.n}\n${pos(p.lng, p.lat, p.z)}`; if (!opt.cm) T += '\nMuốn có tọa độ VN-2000: vào Cài đặt, chọn kinh tuyến trục.'; }
  else if (n < 2) { B = 'Chạm điểm tiếp theo'; T = `Điểm 1: bắt ${pts[0].n}`; }
  else if (mode === 'len') { const l = Geo.dist(...flat.slice(-4)); B = nf(Geo.len(flat)) + ' m'; T = `${n > 2 ? `Đoạn cuối ${nf(l)} m\n` : ''}Chiều dài ngang trên elipxoit WGS-84, chưa kể chênh cao.`; }
  else { const a = Geo.area(flat); B = nf(a) + ' m²'; T = `${nf(a / 1e4, 4)} ha\nChu vi ${nf(Geo.len(flat, true))} m, ${n} đỉnh`; }
  $('big').textContent = B; $('det').textContent = T;
}
function snap(ll) { if (opt.sn === '1') { const h = near(ll, true); if (h) { const p = onSeg(h), z = h.r.z; return { lng: p[0], lat: p[1], n: h.l.g[0].t === 0 ? `điểm ${h.l.name || ''}`.trim() : h.t ? 'trên đường' : 'đỉnh', z: z ? z[h.i / 2] : 0 }; } } return { lng: ll.lng, lat: ll.lat, n: 'tự do' }; }
function panel() { $('panel').hidden = !tool && !sel; $('mrow').hidden = $('mbtn').hidden = tool !== 'mea'; $('dbox').hidden = $('dbtn').hidden = tool !== 'dir'; if (tool !== 'dir') $('drow').hidden = $('alts').hidden = $('arr').hidden = true; $('closeS').hidden = tool === 'mea'; $('sbtn').hidden = $('desc').hidden = $('data').hidden = !!tool; }
function setTool(t, keep) { tool = t; if (t) sel = null; if (t !== 'mea') pts = []; if (t !== 'dir') dirEnd(); $('dirB').setAttribute('aria-pressed', t === 'dir'); document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', b.dataset.n === t)); document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === mode)); map.doubleClickZoom[t === 'mea' ? 'disable' : 'enable'](); measure(); if (t === 'dir') { way(); road(); } if (!keep) { panel(); soon(); } }
$('modes').onclick = e => { const m = e.target.dataset.m; if (m) { mode = m; pts = []; setTool('mea'); } };
$('undo').onclick = () => { pts.pop(); measure(); }; $('clr').onclick = () => { pts = []; measure(); };
$('copyM').onclick = () => { const v = !!opt.cm; clip((mode === 'xy' ? '' : $('big').textContent + '\n' + $('det').textContent + '\n') + `Điểm\tVĩ độ\tKinh độ${v ? '\tN (m)\tE (m)' : ''}\n` + pts.map((p, i) => { const q = vn(p.lng, p.lat); return [i + 1, p.lat.toFixed(7), p.lng.toFixed(7), ...(q ? [nf(q[0]), nf(q[1])] : [])].join('\t'); }).join('\n') + (v ? '\n' + vnName() : '')); };
map.on('click', e => { if (tool === 'dir') return dirTap(e); if (tool === 'mea') { pts.push(snap(e.latlng)); return measure(); } const h = near(e.latlng); if (h) pick(h.l, h); else if (sel) unpick(); });

// ---------- Định vị ----------
const gg = L.layerGroup().addTo(map), sg = L.svg({ pane: 'gps', padding: .5 }); let watch = null, first = false, seen = 0;
function gps(on) { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; me = null; gg.clearLayers(); $('gps').setAttribute('aria-pressed', on); if (!on) return;
  if (!navigator.geolocation) { gps(false); return toast('Máy này không hỗ trợ định vị.'); } first = true; follow(); }
function follow() { // gọi lại khi đang dẫn đường mà lâu không có vị trí mới
  if (watch !== null) navigator.geolocation.clearWatch(watch); seen = Date.now();
  watch = navigator.geolocation.watchPosition(p => { const c = p.coords; seen = Date.now(); me = L.latLng(c.latitude, c.longitude); gg.clearLayers(); const s = { renderer: sg, pane: 'gps', interactive: false }; L.circle(me, { ...s, radius: c.accuracy, color: '#2f7de1', weight: 1, fillOpacity: .15 }).addTo(gg); L.circleMarker(me, { ...s, radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(gg); if (tool === 'dir') { first = false; onFix(c.accuracy, c.speed, c.heading); } if (first) { first = false; map.setView(me, Math.max(map.getZoom(), 16)); toast(`Sai số định vị khoảng ${nf(c.accuracy, 0)} m\n${pos(me.lng, me.lat)}`); } },
    e => { if (e.code === 1) { gps(false); if (R?.need) { R.need = false; R.err = 'Chưa được phép dùng vị trí của bạn.'; way(); } toast('Chưa được phép dùng vị trí. Trên iPhone, vào Cài đặt, Quyền riêng tư và bảo mật, Dịch vụ định vị, Trang web Safari, chọn Khi dùng ứng dụng.'); } else if (!me) toast('Chưa bắt được vị trí. Hãy ra chỗ thoáng và chờ thêm.'); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }); }
$('gps').onclick = () => { if (watch === null) return gps(true); if (R?.go) { R.free = false; if (me) map.setView(me, Math.max(map.getZoom(), 16)); return way(); } if (me && map.latLngToContainerPoint(me).distanceTo(map.getSize().divideBy(2)) > 40) return map.setView(me, Math.max(map.getZoom(), 16)); gps(false); };

// ---------- Chỉ đường từ vị trí của tôi ----------
// Tìm đường bằng máy chủ Valhalla của FOSSGIS (dữ liệu OpenStreetMap). Chỉ gửi tọa độ hiện tại và điểm đến, và chỉ khi người dùng yêu cầu
map.createPane('dir').style.zIndex = 610; map.getPane('dir').style.pointerEvents = 'none';
const RT = 'https://valhalla1.openstreetmap.de/route', dg = L.layerGroup().addTo(map), sd = L.svg({ pane: 'dir', padding: .5 }), VEH = [['auto', 'Ô tô', 'driving'], ['motor_scooter', 'Xe máy', 'two-wheeler'], ['pedestrian', 'Đi bộ', 'walking']];
let R = null, lastAsk = 0, lock = null; // R: { to, list, i: tuyến đang chọn, go: đang dẫn đường, k, s: vị trí trên tuyến }
$('veh').innerHTML = VEH.map(([k, t]) => `<button data-v="${k}">${t}</button>`).join('');
const halt = () => { R.go = false; awake(false); store.set('go', null); };
const km = d => d < 995 ? nf(Math.round(d / 10) * 10, 0) + ' m' : nf(d / 1000, d < 1e5 ? 1 : 0) + ' km', dur = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' phút' : `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}`; }, clock = s => { const t = new Date(Date.now() + s * 1000); return t.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + (t.toDateString() === new Date().toDateString() ? '' : ` ngày ${t.getDate()}/${t.getMonth() + 1}`); };
// Lời chỉ dẫn theo mã rẽ của Valhalla: [câu, góc mũi tên]; góc null là ký hiệu riêng
const SAY = { 4: ['Đến nơi', 'x'], 5: ['Đến nơi, điểm đến ở bên phải', 'x'], 6: ['Đến nơi, điểm đến ở bên trái', 'x'], 7: ['Đi tiếp', 0], 8: ['Đi thẳng', 0], 9: ['Rẽ chếch phải', 45], 10: ['Rẽ phải', 90], 11: ['Rẽ ngoặt phải', 135], 12: ['Quay đầu', 180], 13: ['Quay đầu', 180], 14: ['Rẽ ngoặt trái', -135], 15: ['Rẽ trái', -90], 16: ['Rẽ chếch trái', -45], 17: ['Đi thẳng lên đường nhánh', 0], 18: ['Lên đường nhánh bên phải', 45], 19: ['Lên đường nhánh bên trái', -45], 20: ['Ra lối rẽ bên phải', 45], 21: ['Ra lối rẽ bên trái', -45], 22: ['Đi thẳng ở chỗ đường tách', 0], 23: ['Đi theo nhánh bên phải', 45], 24: ['Đi theo nhánh bên trái', -45], 25: ['Nhập làn', 0], 26: ['Vào vòng xuyến', 'o'], 27: ['Ra khỏi vòng xuyến', 45], 28: ['Lên phà', 0], 29: ['Rời phà', 0], 37: ['Nhập làn sang phải', 45], 38: ['Nhập làn sang trái', -45], 39: ['Đi thang máy', 0], 40: ['Đi cầu thang', 0], 41: ['Đi thang cuốn', 0], 42: ['Vào tòa nhà', 0], 43: ['Ra khỏi tòa nhà', 0] };
function say(m, next, one) { // one: câu để đọc, chỉ lấy một tên đường
  const max = one ? 1 : 2, all = q => q?.begin_street_names || q?.street_names || [], names = q => all(q).filter(s => !/^đi /i.test(s)).slice(0, max).join(' / '), sign = k => (m.sign?.[k] || []).map(e => e.text).slice(0, max).join(', '), n = names(m), to = sign('exit_toward_elements') || all(m).filter(s => /^đi /i.test(s)).slice(0, 1).map(s => s.slice(3)).join(), /* đường nhánh hay được đặt tên kiểu "Đi Hưng Yên" */ ex = sign('exit_name_elements'), [t, a] = SAY[m.type] || (m.type < 4 ? ['Xuất phát', 0] : ['Đi tiếp', 0]);
  if (m.type >= 4 && m.type <= 6) return [t, a];
  if (m.type === 26) { const o = next?.type === 27 ? names(next) : ''; return [t + (n ? ` ${n}` : '') + (m.roundabout_exit_count ? `, ra ở lối thứ ${m.roundabout_exit_count}` : '') + (o ? ` vào ${o}` : ''), a]; } // tên đi kèm mã này là tên nút giao; đường đi ra nằm ở bước sau
  return [t + (ex ? ` (${ex})` : '') + (n ? (m.type < 9 || [12, 13, 22].includes(m.type) ? ' theo ' : ' vào ') + n : '') + (to ? `, hướng ${to}` : ''), a];
}
const arrow = a => `<svg viewBox="0 0 24 24"${typeof a === 'number' ? ` style="transform:rotate(${a}deg)"` : ''}>${a === 'x' ? '<path d="M12 21c-4-6-6-9-6-12a6 6 0 0 1 12 0c0 3-2 6-6 12z"/><circle cx="12" cy="9" r="1.6"/>' : a === 'o' ? '<path d="M12 22v-5a5.5 5.5 0 1 0-5.5-5.5M3.5 9.5l3 3.5 3-3.5"/>' : '<path d="M12 21V4M5.5 10.5 12 4l6.5 6.5"/>'}</svg>`;
function trace(t) { // Một tuyến của máy chủ: giải mã đường (polyline 6 số lẻ), cộng dồn chiều dài
  const ll = [], st = []; for (const g of t.legs) { const b = ll.length, s = g.shape; let i = 0, x = 0, y = 0; const v = () => { let r = 0, h = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << h; h += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += v(); x += v(); ll.push([y / 1e6, x / 1e6]); } for (const [i, m] of g.maneuvers.entries()) { const [n, a] = say(m, g.maneuvers[i + 1]); st.push({ n, a, v: say(m, g.maneuvers[i + 1], true)[0], c: (SAY[m.type] || ['Đi tiếp'])[0], t: m.type, at: b + m.begin_shape_index, sec: m.time }); } }
  const cum = new Float64Array(ll.length); for (let i = 1; i < ll.length; i++) cum[i] = cum[i - 1] + Geo.dist(ll[i - 1][1], ll[i - 1][0], ll[i][1], ll[i][0]); const q = t.summary; return { ll, st, cum, len: cum[cum.length - 1], sec: q.time, tag: [q.has_toll && 'có trạm thu phí', q.has_highway && 'có đường cao tốc', q.has_ferry && 'có phà'].filter(Boolean) };
}
function dirTo(to) { dirEnd(); $('toast').hidden = true; R = { to, i: 0, off: 0 }; setTool('dir'); if (to) ask(); }
function dirEnd() { if (R) { R.ctl?.abort(); clearTimeout(R.tm); if (R.go) { hush(); halt(); } } R = null; dg.clearLayers(); }
async function awake(on) { try { if (on) { lock = await navigator.wakeLock?.request('screen'); if (!R?.go) awake(false); } else { lock?.release(); lock = null; } } catch (_) { lock = null; } return !!lock; } // giữ màn hình sáng khi dẫn đường
document.addEventListener('visibilitychange', () => { if (!document.hidden && R?.go) { hush(); awake(true); seen = Date.now(); } });
// Lâu không có vị trí mới (hầm, tầng hầm, máy tạm ngắt định vị): báo trên bảng và xin định vị lại
setInterval(() => { if (!R?.go || document.hidden) return; store.set('go', { ...R.to, t: Date.now() }); if (watch !== null && Date.now() - seen > 15000) { R.stall = true; way(); follow(); } }, 5000);
async function ask(re) { // re: đang dẫn đường mà đi chệch tuyến nên tìm lại
  const r = R; if (!r?.to) return; r.tm = clearTimeout(r.tm); if (!me) { r.need = true; r.err = ''; if (watch === null) gps(true); return way(); }
  r.need = false; r.ctl?.abort(); const c = r.ctl = new AbortController(), live = () => R === r && r.ctl === c; r.busy = true; r.err = ''; if (!re) { r.list = null; r.go = r.done = false; dg.clearLayers(); } way(); let late = false, tm;
  try {
    const w = 1100 - (Date.now() - lastAsk); if (w > 0) await new Promise(q => setTimeout(q, w)); if (!live()) return; lastAsk = Date.now(); tm = setTimeout(() => { late = true; c.abort(); }, 20000); // máy chủ cho tối đa 1 yêu cầu mỗi giây
    const f = v => +v.toFixed(6), q = { locations: [{ lat: f(me.lat), lon: f(me.lng), ...(re && r.hd >= 0 && r.spd > 3 ? { heading: Math.round(r.hd) % 360 } : {}) }, { lat: f(r.to.lat), lon: f(r.to.lng) }], costing: opt.veh, units: 'kilometers', ...(opt.veh === 'pedestrian' ? {} : { costing_options: { [opt.veh]: { country_crossing_penalty: 43200, ...(opt.veh === 'auto' ? {} : { top_speed: 60 }) } } }), ...(re ? {} : { alternates: 2 }) };
    const a = await fetch(`${RT}?json=${encodeURIComponent(JSON.stringify(q))}`, { signal: c.signal, credentials: 'omit' }), j = await a.json().catch(() => null); if (!live()) return;
    if (!a.ok || !j?.trip) throw new Kml.Bad(a.status === 429 ? 'Máy chủ tìm đường đang bận. Hãy chờ vài giây rồi thử lại.' : { 171: 'Trên bản đồ không có đường nào ở gần vị trí của bạn hoặc gần điểm đến.', 442: `Không có đường nối tới điểm này bằng ${VEH.find(v => v[0] === opt.veh)[1].toLowerCase()}.`, 154: `Điểm đến quá xa. ${VEH.find(v => v[0] === opt.veh)[1]} chỉ tìm được trong khoảng ${km(+(/limit: (\d+)/.exec(j?.error) || [])[1] || 1e5)}.${opt.veh === 'auto' ? '' : ' Hãy chọn Ô tô hoặc mở bằng Google Maps.'}` }[j?.error_code] || 'Máy chủ tìm đường báo lỗi. Hãy thử lại sau.');
    const T = [j.trip, ...(j.alternates || []).map(x => x.trip)].filter(t => !abroad(t)).map(trace); if (!T.length) throw new Kml.Bad('Không có đường đi trong nước tới điểm này.');
    const far0 = Math.min(...T.map(gapEnd)); if (far0 > 1e4) throw new Kml.Bad(`Đường gần nhất trên bản đồ còn cách điểm đến ${far(far0)}.`);
    r.list = T; r.i = r.k = r.s = r.top = r.off = 0; r.v = null; r.busy = false; way(); road(); if (!re) frame(); else if (r.go) lead('Đã có đường mới. ');
  } catch (x) { if (!live() || (c.signal.aborted && !late)) return; r.busy = false; const m = x instanceof Kml.Bad ? x.message : late ? 'Máy chủ tìm đường trả lời quá lâu. Hãy thử lại.' : 'Không kết nối được máy chủ tìm đường. Chức năng này cần có mạng.'; if (!(x instanceof Kml.Bad) && !(x instanceof TypeError) && !late) console.error(x); if (r.list) { toast('Chưa tìm lại được đường. ' + m); if (r.go && !r.fail) speak('Chưa tìm lại được đường.'); r.fail = true; } else r.err = m; way(); }
  finally { clearTimeout(tm); }
}
// Tuyến đi vòng qua nước láng giềng: nhận biết bằng tên đường viết chữ Hán, Lào, Khmer, Thái
const abroad = t => t.legs.some(g => g.maneuvers.some(m => /[\u0e00-\u0eff\u1780-\u17ff\u3400-\u9fff]/.test((m.street_names || []).join() + (m.begin_street_names || []).join())));
const gapEnd = w => { const e = w.ll[w.ll.length - 1]; return Geo.dist(e[1], e[0], R.to.lng, R.to.lat); };
function road() { // Vẽ các tuyến; đoạn chưa có đường nối bằng nét chấm
  dg.clearLayers(); if (!R?.to) return; const s = { renderer: sd, pane: 'dir', interactive: false, lineCap: 'round', lineJoin: 'round', smoothFactor: 1.2 }, dot = { ...s, color: '#1a73e8', weight: 5, dashArray: '1 9' }, to = [R.to.lat, R.to.lng], w = R.list?.[R.i];
  R.list?.forEach((q, i) => { if (i !== R.i && !R.go) for (const [c, k] of [['#fff', 9], ['#8494a3', 6]]) L.polyline(q.ll, { ...s, color: c, weight: k }).addTo(dg); });
  if (w) { for (const [c, k] of [['#fff', 11], ['#1a73e8', 7]]) L.polyline(w.ll, { ...s, color: c, weight: k, opacity: 1 }).addTo(dg); if (gapEnd(w) > 15) L.polyline([w.ll[w.ll.length - 1], to], dot).addTo(dg); if (me && !R.go && Geo.dist(me.lng, me.lat, w.ll[0][1], w.ll[0][0]) > 15) L.polyline([me, w.ll[0]], dot).addTo(dg); }
  L.marker(to, { pane: 'dir', interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [30, 40], iconAnchor: [15, 39], html: '<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C5 25 1.5 20 1.5 14a13.5 13.5 0 0 1 27 0c0 6-3.5 11-13.5 25z" fill="#d8232a" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>' }) }).addTo(dg);
}
function frame() { map.invalidateSize({ pan: false, animate: false }); const w = R?.list?.[R.i]; if (w) map.fitBounds(L.latLngBounds(w.ll).extend(me || w.ll[0]).extend([R.to.lat, R.to.lng]), { paddingTopLeft: [30, Math.min(46, map.getSize().y * .36)], paddingBottomRight: [92, Math.min(30, map.getSize().y * .1)], maxZoom: 18, animate: false }); }
function rest() { // Phần còn lại của tuyến tính từ vị trí hiện tại
  const w = R.list[R.i], s = R.s || 0; let j = 0; while (j < w.st.length - 1 && w.cum[w.st[j + 1].at] <= s) j++; const a = w.cum[w.st[j].at], b = j < w.st.length - 1 ? w.cum[w.st[j + 1].at] : w.len, f = b > a ? Math.min(1, Math.max(0, (s - a) / (b - a))) : 1;
  return { j, next: w.st[j + 1], to: b - s, after: w.st[j + 2], len: Math.max(0, w.len - s), sec: w.st[j].sec * (1 - f) + w.st.slice(j + 1).reduce((t, q) => t + q.sec, 0) };
}
function way() { // Nội dung bảng chỉ đường
  if (!R || tool !== 'dir') return; const w = R.list?.[R.i], put = (i, h) => { if ($(i).was !== h) $(i).innerHTML = $(i).was = h; }, /* chỉ dựng lại khi nội dung đổi, nếu không lần chạm đang dở sẽ bị mất */ set = (b, t, a) => { $('big').textContent = b; $('det').textContent = t; put('arr', a === undefined ? '' : arrow(a)); $('arr').hidden = a === undefined; }, to = R.to && `Đến: ${R.to.n}`;
  document.querySelectorAll('#veh button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === opt.veh)); $('drow').hidden = $('closeS').hidden = !!R.go; $('gps').setAttribute('aria-pressed', watch !== null && !(R.go && R.free)); $('goD').hidden = !w && !R.err; $('goD').textContent = R.err ? 'Thử lại' : R.go ? 'Dừng' : R.done ? 'Tìm lại đường' : 'Bắt đầu'; $('stepD').hidden = !w; $('stepD').setAttribute('aria-pressed', !!R.open); $('stepD').textContent = R.open ? 'Ẩn các bước' : 'Các bước'; $('toD').hidden = !R.to || !!R.go; $('volD').hidden = !R.go || !SS; $('volD').textContent = opt.vo === '1' ? 'Tắt tiếng' : 'Bật tiếng'; $('gmD').hidden = !R.to || !!R.go;
  if (R.to) $('gmD').href = `https://www.google.com/maps/dir/?api=1&destination=${R.to.lat.toFixed(7)},${R.to.lng.toFixed(7)}&travelmode=${VEH.find(v => v[0] === opt.veh)[2]}`;
  const L2 = w && !R.go && R.list.length > 1; $('alts').hidden = !L2; put('alts', L2 ? R.list.map((q, i) => `<button data-a="${i}" aria-pressed="${i === R.i}">${dur(q.sec)}<small>${km(q.len)}</small></button>`).join('') : '');
  if (!R.to) set('Chọn điểm đến', doc ? 'Chạm vào bản đồ, hoặc bấm Tìm để chọn theo tên trong tệp.' : 'Chạm vào điểm cần đến trên bản đồ.');
  else if (R.need) set('Đang bắt vị trí của bạn', to); else if (R.err) set('Chưa tìm được đường', `${to}\n${R.err}`); else if (!w) set('Đang tìm đường', to);
  else if (R.done) set('Đã hết đường đi', `${to}\n${me ? `Điểm đến cách bạn ${far(Geo.dist(me.lng, me.lat, R.to.lng, R.to.lat))} theo đường thẳng.` : ''}`, 'x');
  else if (R.go) { const q = rest(); set(q.next ? `${km(q.to)} nữa: ${q.next.n}` : 'Sắp đến nơi', `${q.after ? `Sau đó: ${q.after.n}\n` : ''}Còn ${km(q.len)}, ${dur(q.sec)}, đến lúc ${clock(q.sec)}${R.stall ? '\nĐang chờ tín hiệu định vị.' : R.poor ? `\nTín hiệu định vị yếu, sai số khoảng ${nf(R.poor, 0)} m.` : R.off ? '\nBạn đang ở ngoài tuyến.' : ''}${R.busy ? '\nĐang tìm lại đường.' : ''}`, q.next ? q.next.a : 'x'); }
  else { const g = gapEnd(w); set(`${dur(w.sec)} (${km(w.len)})`, [`${to}, lúc ${clock(w.sec)}`, w.tag.length && w.tag.join(', ').replace(/^./, c => c.toUpperCase()), g > 30 && `Cuối đường còn cách điểm đến ${far(g)}, bản đồ chưa có đường vào tận nơi.`].filter(Boolean).join('\n')); }
  $('steps').hidden = !w || !R.open; if (w && R.open) { const j = R.go ? rest().j : -1; put('steps', w.st.map((q, i) => i < j ? '' : `<button class="it" data-s="${i}">${arrow(q.a)}<span>${esc(q.n)}${i < w.st.length - 1 ? `<small>${km(w.cum[w.st[i + 1].at] - w.cum[q.at])}</small>` : ''}</span></button>`).join('')); }
}
function where(w, k0) { // Hình chiếu của vị trí hiện tại lên tuyến; ưu tiên đoạn ngay phía trước để không nhảy sang nhánh khác
  const X = 111320 * Math.cos(me.lat * Math.PI / 180), Y = 110574, n = w.ll.length, s0 = R.s || 0, run = (a, b, z) => { let o = { d: Infinity, c: Infinity, k: a, s: w.cum[a] }; for (let i = a; i < b; i++) { const p = w.ll[i], q = w.ll[i + 1], x = (p[1] - me.lng) * X, y = (p[0] - me.lat) * Y, u = (q[1] - p[1]) * X, v = (q[0] - p[0]) * Y, l = u * u + v * v, t = l ? Math.max(0, Math.min(1, -(x * u + y * v) / l)) : 0, d = Math.hypot(x + u * t, y + v * t), s = w.cum[i] + (w.cum[i + 1] - w.cum[i]) * t, c = d + z * (s > s0 ? .02 * (s - s0) : .05 * (s0 - s)); if (c < o.c) o = { d, c, k: i, s }; } return o; }; // z: chỗ đi và về trùng nhau thì chọn đoạn gần với vị trí trước đó
  const a = Math.max(0, k0 - 5); let b = a; while (b < n - 1 && w.cum[b] < w.cum[k0] + 3000) b++; const o = run(a, b, 1); return o.d <= 60 ? o : run(0, n - 1, 0);
}
function onFix(acc, spd, hd, p) { // Mỗi lần có vị trí mới. p: vừa bấm Bắt đầu, phải đọc ngay
  if (!R) return; R.spd = spd >= 0 && spd !== null ? spd : undefined; R.hd = hd >= 0 && hd !== null ? hd : undefined; if (R.need) { // vị trí đầu tiên thường lấy theo trạm phát sóng, sai hàng trăm mét: chờ thêm tối đa 6 giây
    if (acc <= 100) return ask(); const r = R; r.tm ||= setTimeout(() => { if (R === r && r.need && me) ask(); }, 6000); return way(); }
  if (R.done) return way(); if (!R.go || !R.list) return; R.stall = false; R.poor = acc > 100 ? acc : 0; if (R.poor && p === undefined) return way(); const w = R.list[R.i], f = where(w, R.k || 0);
  if (f.d <= Math.max(60, acc * 1.5) && f.s > (R.top || 0) - Math.max(80, acc * 2)) { R.off = 0; R.lost = R.fail = false; R.k = f.k; R.s = f.s; R.top = Math.max(R.top || 0, f.s); } else if (++R.off >= 3 && !R.busy && Date.now() - lastAsk > 20000) { if (!R.lost) speak('Bạn đã đi chệch tuyến. Đang tìm đường mới.', true); R.lost = true; ask(true); } // chệch tuyến, hoặc đi ngược tuyến quá 80 m
  if (!R.off && w.len - R.s < 30) { halt(); R.done = true; const g = Geo.dist(me.lng, me.lat, R.to.lng, R.to.lat), t = w.st[w.st.length - 1].t; speak(gapEnd(w) > 30 ? `Đã hết đường đi. Điểm đến còn cách bạn ${kmV(g)}.` : `Bạn đã đến nơi.${t === 5 ? ' Điểm đến ở bên phải.' : t === 6 ? ' Điểm đến ở bên trái.' : ''}`, true); } else if (!R.off && !R.busy) lead(p); else if (p !== undefined) speak('Hãy đi vào tuyến đường màu xanh trên bản đồ.', true); if (!R.free && !map.touchZoom?._zooming) map.setView(me, map.getZoom()); way();
}
function dirTap(e) { // Chạm bản đồ: chọn điểm đến, hoặc chọn tuyến khác
  if (!R.to) { const s = snap(e.latlng); return dirTo({ lat: s.lat, lng: s.lng, n: /^điểm ./.test(s.n) ? s.n.slice(5) : 'Điểm đã chọn' }); } if (!R.list || R.go || R.list.length < 2) return;
  const c = e.layerPoint; let b = 18, h = -1; R.list.forEach((w, i) => { const P = w.ll.map(p => map.latLngToLayerPoint(p)); for (let k = 1; k < P.length; k++) { const d = L.LineUtil.pointToSegmentDistance(c, P[k - 1], P[k]); if (d < b - (i === R.i ? 0 : .5)) { b = d; h = i; } } }); if (h >= 0 && h !== R.i) { R.i = h; road(); way(); }
}
$('dir').onclick = () => { if (sel) dirTo({ lat: sel.at.lat, lng: sel.at.lng, n: title(sel.l) }); };
const NOGO = 'Đang dẫn đường. Bấm Dừng nếu muốn kết thúc.';
$('dirB').onclick = () => R?.go ? toast(NOGO) : tool === 'dir' ? setTool('') : dirTo(sel ? { lat: sel.at.lat, lng: sel.at.lng, n: title(sel.l) } : null);
$('veh').onclick = e => { const v = e.target.dataset.v; if (v && R && (v !== opt.veh || !R.list)) { opt.veh = v; store.set('opt', opt); R.to ? ask() : way(); } };
$('alts').onclick = e => { const b = e.target.closest('[data-a]'); if (b) { R.i = +b.dataset.a; road(); way(); frame(); } };
$('steps').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { const w = R.list[R.i]; R.free = true; map.setView(w.ll[w.st[b.dataset.s].at], Math.max(17, map.getZoom())); way(); } };
$('stepD').onclick = () => { R.open = !R.open; way(); }; $('toD').onclick = () => dirTo(null);
$('goD').onclick = () => { if (R.err || R.done) return ask(); if (R.go) { hush(); halt(); way(); road(); return frame(); } R.go = true; R.done = R.free = R.lost = false; R.k = R.s = R.top = R.off = R.poor = 0; R.stall = false; R.v = null; seen = Date.now(); store.set('go', { ...R.to, t: seen }); awake(true).then(ok => { const t = [opt.vo === '1' && SS && noVoice() && NOVO, !ok && 'Máy này không tự giữ màn hình sáng được. Vào Cài đặt của iPhone, Màn hình & Độ sáng, đặt Tự động khóa thành Không khi dẫn đường.'].filter(Boolean); if (t.length && R?.go) toast(t.join('\n')); }); if (watch === null) gps(true); way(); road(); map.invalidateSize({ pan: false, animate: false }); if (me) { map.setView(me, 17, { animate: false }); onFix(0, null, null, R.list[R.i].st[0].v + '. '); } else speak('Đang bắt vị trí của bạn.'); };
$('volD').onclick = () => { opt.vo = $('o-vo').value = opt.vo === '1' ? '0' : '1'; store.set('opt', opt); if (opt.vo !== '1') hush(); else if (noVoice()) toast(NOVO); else if (me && !R.off) lead(''); way(); };
$('big').onclick = () => { if (tool === 'dir' && R?.go && me && !R.off) lead(''); }; // chạm vào chỉ dẫn để nghe lại
map.on('dragstart', () => { if (R?.go) { R.free = true; way(); } });
function resume() { // iPhone có thể đóng ứng dụng khi chuyển sang ứng dụng khác: mở lại trong 30 phút thì tìm lại đường tới điểm cũ
  const g = store.get('go', null); store.set('go', null); if (g && !R && Date.now() - g.t < 18e5) { show(); dirTo({ lat: g.lat, lng: g.lng, n: g.n }); toast('Chuyến đi trước bị ngắt. Bấm Bắt đầu để đi tiếp.'); }
}

// ---------- Giọng đọc khi dẫn đường ----------
// Dùng giọng tiếng Việt có sẵn trong máy, không cần mạng. iPhone chỉ cho đọc sau khi người dùng đã bấm nút, nên câu đầu phải phát ngay trong lần bấm Bắt đầu
const SS = self.speechSynthesis, NOVO = 'Máy chưa có giọng đọc tiếng Việt. Vào Cài đặt của iPhone, Trợ năng, mục đọc nội dung, Giọng nói, Tiếng Việt để tải về.'; let utt = []; SS?.getVoices();
const voice = () => { const v = (SS?.getVoices() || []).filter(v => /^vi([-_]|$)/i.test(v.lang)); return v.find(v => /enhanced|premium|nâng cao|cao cấp/i.test(v.name)) || v[0]; }, noVoice = () => !SS || (!voice() && SS.getVoices().length > 0);
const ROAD = { QL: 'quốc lộ', CT: 'cao tốc', 'ĐT': 'đường tỉnh', DT: 'đường tỉnh', TL: 'tỉnh lộ', HL: 'hương lộ', 'ĐH': 'đường huyện', 'ĐX': 'đường xã' }, low = s => s.charAt(0).toLowerCase() + s.slice(1);
const aloud = t => t.normalize('NFC').replace(/(^|[^\p{L}\d])(QL|CT|ĐT|DT|TL|HL|ĐH|ĐX)[.\s]*(?=\d)/gu, (_, a, k) => a + ROAD[k] + ' ').replace(/(^|\s)TP\.\s*/g, '$1thành phố ').replace(/(^|\s)TX\.\s*/g, '$1thị xã ').replace(/đường đường/gi, 'đường').replace(/\s[-–/]\s|[()]/g, ' ').replace(/\s+/g, ' ').replace(/\s([,.])/g, '$1').trim();
const kmV = d => d >= 950 ? `${String(d >= 9500 ? Math.round(d / 1000) : Math.round(d / 100) / 10).replace('.', ',')} ki lô mét` : `${Math.max(10, d >= 100 ? Math.round(d / 50) * 50 : Math.round(d / 10) * 10)} mét`;
function speak(t, pri, test) { // pri: câu gấp (tới chỗ rẽ) được cắt câu thường; hai câu gấp thì đọc nối nhau
  if ((opt.vo !== '1' && !test) || noVoice()) return; const last = utt[utt.length - 1], cut = (SS.speaking || SS.pending) && !(last?.pri && Date.now() - last.t0 < 12000); if (cut) SS.cancel();
  const u = new SpeechSynthesisUtterance(aloud(t)), v = voice(); u.lang = 'vi-VN'; if (v) u.voice = v; u.pri = pri; u.t0 = Date.now(); u.onerror = e => { if (e.error === 'not-allowed') toast('iPhone đang chặn tiếng. Chạm vào dòng chỉ dẫn lớn để bật lại.'); }; if (cut) utt = []; u.w = cut || utt.some(x => x.w); utt = [...utt.slice(-3), u]; if (u.w) setTimeout(() => utt.forEach(x => { if (x.w) { x.w = false; SS.speak(x); } }), 120); else SS.speak(u); // vừa ngắt câu cũ thì chờ một chút rồi mới đọc; giữ tham chiếu trong utt, nếu không Safari có thể bỏ câu giữa chừng
}
const hush = () => { utt = []; SS?.cancel(); };
function lead(p) { // Đọc chỉ dẫn theo khoảng cách tới chỗ rẽ. p: câu mở đầu, có p thì đọc ngay chỉ dẫn đầy đủ
  const w = R.list[R.i], s = R.s || 0, real = i => { while (w.st[i]?.t === 7) i++; return i; }, n = real(rest().j + 1), m = w.st[n], full = p !== undefined, T = R.v || (R.v = { n: -1, lv: 9 }); if (!m || (!full && n < T.n)) return; // vị trí dao động lùi qua chỗ rẽ vừa đi: không đọc lại
  const walk = opt.veh === 'pedestrian', v = R.spd ?? { auto: 11, motor_scooter: 9, pedestrian: 1.3 }[opt.veh], d = w.cum[m.at] - s, near = walk ? 20 : Math.min(180, Math.max(40, v * 6)), [mid, far] = walk ? [80, 0] : v > 18 ? [500, 2000] : [300, 1000], end = m.t >= 4 && m.t <= 6; // near: còn chừng 6 giây
  let lv = d <= near ? 0 : d <= mid ? 1 : d <= far ? 2 : 3; const fresh = n > T.n, act = end ? 'bạn sẽ đến nơi' : low(m.v); if (!full && !fresh && (lv >= T.lv || (lv && d > T.d * .55))) return; // không nhắc lại khi mới đi được một đoạn ngắn
  if (lv === 1 && d < near * 1.7) lv = 0.5; T.n = n; T.d = d; T.lv = Math.floor(lv); if (m.t === 27 && lv && !full) return void (T.lv = 1); // trong vòng xuyến chỉ nhắc khi tới lối ra
  if (full) return speak(p + (d < 15 ? m.v : `Sau ${kmV(d)}, ${act}`), true); if (lv === 3) return speak(`Đi tiếp ${kmV(d)}`); if (lv) return speak(`Sau ${kmV(d)}, ${act}`, lv < 1); if (end) return;
  const k = real(n + 1), q = w.st[k]; speak(m.v + (q && m.t !== 26 && q.t !== 27 && w.cum[q.at] - w.cum[m.at] <= (walk ? 25 : 120) ? `, rồi ${q.t >= 4 && q.t <= 6 ? 'đến nơi' : low(q.c)}` : ''), true);
}

// ---------- Khung nhìn ----------
function zoomTo(B, max = 19) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const q of B) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[2]); d = Math.max(d, q[3]); } if (a <= c) map.fitBounds([[Geo.lat(d), Geo.lon(a)], [Geo.lat(b), Geo.lon(c)]], { padding: [34, Math.min(34, map.getSize().y / 5)], maxZoom: max, animate: false }); }
const fit = () => { if (!doc) return map.fitBounds(L.latLngBounds(NB.o.flatMap(i => arc[i])), { padding: [16, 16], animate: false }); // chưa mở tệp thì về toàn tỉnh Ninh Bình
  const v = doc.leaves.filter(l => l.on); zoomTo((v.length ? v : doc.leaves).map(l => l.bb)); }; $('fit').onclick = fit;
function setFull(on, tapped) { // iPhone không cho web ẩn thanh Safari; Android, iPad và máy tính thì ẩn được
  document.body.classList.toggle('full', on); $('full').setAttribute('aria-pressed', on); $('full').setAttribute('aria-label', on ? 'Thoát toàn màn hình' : 'Toàn màn hình'); document.querySelector('meta[name=theme-color]').content = on ? '#000000' : '#00509e';
  if (tapped) { store.set('full', on); const d = document.documentElement; try { if (on) d.requestFullscreen?.()?.catch?.(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); } catch (_) {} }
}
$('full').onclick = () => setFull(!document.body.classList.contains('full'), true);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('full')) setFull(false); });
new ResizeObserver(() => { map.invalidateSize({ pan: false, animate: false }); if (sel && map.getSize().y > 120) map.panInside(sel.at, { padding: [50, 50], animate: false }); }).observe(stage);
map.on('moveend', () => { if (doc && name) { const c = map.getCenter(); store.set('view', { n: name, c: [c.lat, c.lng], z: map.getZoom() }); } });

// ---------- Bảng nổi ----------
let sheet = null; const show = id => { if (sheet) sheet.hidden = true; sheet = id ? $('s-' + id) : null; if (sheet) sheet.hidden = false; $('shade').hidden = !sheet; };
$('shade').onclick = () => show(); document.addEventListener('click', e => { if (e.target.closest('[data-x]')) show(); }); document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('pic').hidden) return $('pic').click(); if (!sheet && document.body.classList.contains('full')) setFull(false, true); show(); } });
let tt, act; function toast(s, f) { $('toast').textContent = s; $('toast').hidden = false; act = f; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, f ? 20000 : 6000); } $('toast').onclick = () => { $('toast').hidden = true; act?.(); };
document.querySelector('nav').onclick = e => { const n = e.target.closest('button')?.dataset.n; if (!n) return; if (n === 'mea') { if (R?.go) return toast(NOGO); pts = []; return setTool(tool === 'mea' ? '' : 'mea'); } if (n === 'open') recents(); if (n === 'lay' && !doc) { recents(); toast('Hãy mở một tệp trước.'); return show('open'); } if (n === 'lay') tree(); if (n === 'base') bases(); if (n === 'find') find(); if (n === 'set') version(); show(n); };
function bases() { $('bl').innerHTML = Object.entries(BASE).map(([k, [n, s]]) => `<label class="it"><span>${n}<small>${s}</small></span><input type="radio" name="base" value="${k}" ${opt.base === k ? 'checked' : ''}></label>`).join(''); $('admC').checked = opt.adm === '1'; }
$('admC').onchange = e => { opt.adm = e.target.checked ? '1' : ''; store.set('opt', opt); adm(); capt(); };
$('bl').onchange = e => { setBase(e.target.value); show(); };

// Danh mục: cây thư mục, chỉ dựng phần đang mở
let nodes = []; const state = n => n.kids ? n.kids.reduce((a, k) => { const s = state(k); return [a[0] + s[0], a[1] + s[1]]; }, [0, 0]) : [1, n.on ? 1 : 0];
const mark = l => { const c = rgba((l.g?.[0].t === 0 ? l.st.icon?.color : l.g?.[0].t === 2 ? l.st.poly?.color && [...l.st.poly.color.slice(0, 3), 1] : l.st?.line?.color) || YEL), t = l.quad ? 3 : l.g[0].t; return `<svg viewBox="0 0 24 24" fill="${c}" stroke="#7a8794" stroke-width="1.2">${['<path d="M12 22C8 15 6 12 6 9a6 6 0 0 1 12 0c0 3-2 6-6 13z"/>', `<path d="M3 18 9 8l6 7 6-11" fill="none" stroke="#7a8794" stroke-width="5"/><path d="M3 18 9 8l6 7 6-11" fill="none" stroke="${c}" stroke-width="3"/>`, '<path d="M4 8 13 4l7 7-5 9-9-2z"/>', '<path d="M3 5h18v14H3z" fill="none" stroke-width="2"/><path d="m4 17 5-6 4 4 3-3 4 5z" stroke="none"/>'][t]}</svg>`; };
function tree() {
  nodes = []; const H = [], row = (n, d) => { const [t, o] = state(n); if (!t) return; const i = nodes.push(n) - 1; H.push(`<div class="nd" style="padding-left:${Math.min(d, 6) * 14}px">${n.kids ? `<button class="ar${n.open ? ' op' : ''}" data-o="${i}" aria-label="${n.open ? 'Thu gọn' : 'Mở rộng'}">›</button>` : mark(n)}<button data-g="${i}">${esc(n.kids ? n.name || 'Thư mục' : title(n))}${n.kids ? ` <small>${t.toLocaleString('vi-VN')}</small>` : ''}</button><label><input type="checkbox" data-c="${i}" aria-label="Hiện ${esc(n.name || '')}" ${o ? 'checked' : ''} ${o && o < t ? 'data-half' : ''}></label></div>`); if (n.kids && n.open) list(n, d + 1); };
  const list = (n, d) => { const m = n.lim || 200; n.kids.slice(0, m).forEach(k => row(k, d)); if (n.kids.length > m) { const i = nodes.push(n) - 1; H.push(`<button class="it" data-m="${i}" style="color:var(--act);font-weight:600;padding-left:${d * 14}px">Xem thêm ${(n.kids.length - m).toLocaleString('vi-VN')} mục</button>`); } };
  list(doc.root, 0); $('ll').innerHTML = H.join(''); $('ll').querySelectorAll('[data-half]').forEach(e => e.indeterminate = true);
}
const turn = (n, on) => { if (n.kids) n.kids.forEach(k => turn(k, on)); else n.on = on; }, redo = () => { if (sel && !sel.l.on) unpick(); tree(); soon(); };
const boxes = n => n.kids ? n.kids.flatMap(boxes) : [n.bb];
$('ll').onclick = e => { const b = e.target.closest('button'); if (!b) return; const s = b.dataset; if (s.o) { const n = nodes[s.o]; n.open = !n.open; tree(); } else if (s.m) { const n = nodes[s.m]; n.lim = (n.lim || 200) + 500; tree(); } else if (s.g) { const n = nodes[s.g]; if (n.kids) { zoomTo(boxes(n)); show(); } else open(n); } };
$('ll').onchange = e => { const i = e.target.dataset.c; if (i) { turn(nodes[i], e.target.checked); redo(); } };
$('lon').onclick = () => { turn(doc.root, true); redo(); }; $('loff').onclick = () => { turn(doc.root, false); redo(); }; $('lres').onclick = () => { doc.leaves.forEach(l => l.on = l.on0); redo(); };
function open(l) { document.activeElement?.blur(); if (R?.go) { l.on = true; show(); R.free = true; zoomTo([l.bb], 18); way(); soon(); return toast(`${title(l)}\nĐang dẫn đường. Bấm nút định vị để quay lại vị trí của bạn.`); } const d = tool === 'dir' && !R.to; l.on = true; show(); zoomTo([l.bb], 18); pick(l); if (d) $('dir').click(); } // đang chọn điểm đến thì dùng luôn đối tượng vừa tìm

const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); let hits = [];
function find() { const q = plain($('fq').value.trim()); hits = []; if (q && doc) { const b = []; for (const l of doc.leaves) { l.pn ??= plain(l.name); if (l.pn.includes(q)) hits.push(l); else if (b.length < 200 && ((l.desc && plain(l.desc.replace(/<[^>]*>/g, ' ')).includes(q)) || l.data.some(r => plain(r[1]).includes(q)))) b.push(l); if (hits.length >= 200) break; } hits = [...hits, ...b].slice(0, 200); } const U = q.length < 2 ? [] : units.filter(u => (u.pn ??= plain(u.n)).includes(q) || (u.po ??= plain(u.old + ', ' + u.xua)).includes(q)).sort((a, b) => b.pn.includes(q) - a.pn.includes(q)), ub = L => L.map(u => `<button class="it" data-u="${units.indexOf(u)}"><span>${u.n}<small>Tỉnh Ninh Bình. Trước 1/7/2025: ${esc(u.old)}${u.xua && plain(u.xua).includes(q) ? `. Tên đã bỏ trước đó: ${esc(u.xua)}` : ''}</small></span></button>`).join('');
  $('fl').innerHTML = ub(U.slice(0, 4)) + hits.map((l, j) => `<button class="it" data-h="${j}"><span>${esc(title(l))}<small>${esc(kind(l) + (trail(l) ? ', ' + trail(l) : ''))}</small></span></button>`).join('') + ub(U.slice(4, 24)) || (q ? '<p>Không tìm thấy.</p>' : '<p style="color:var(--dim)">Gõ có dấu hoặc không dấu đều được.</p>'); }
$('fq').oninput = find; $('fl').onclick = e => { const c = e.target.closest('[data-u]'); if (c) return goUnit(units[c.dataset.u]); const b = e.target.closest('[data-h]'); if (b) open(hits[b.dataset.h]); };
$('voT').onclick = () => { if (noVoice()) return toast(SS ? NOVO : 'Trình duyệt này không có chức năng đọc.'); speak('Sau 300 mét, rẽ phải vào QL.10.', true, true); toast(`Đang đọc thử${voice() ? ` bằng giọng ${voice().name}` : ''}. Nếu không nghe thấy, hãy tắt chế độ im lặng và tăng âm lượng.`); };
for (const k of ['cm', 'lb', 'op', 'sn', 'vo']) { const e = $('o-' + k); e.value = opt[k]; if (e.selectedIndex < 0) { e.selectedIndex = 0; opt[k] = e.value; } e.onchange = () => { opt[k] = e.value; store.set('opt', opt); if (k === 'vo') { if (opt.vo !== '1') hush(); way(); } if (tool === 'mea') measure(); else if (sel) pick(sel.l, sel.h); soon(); }; }
async function version() { try { const v = (await caches.keys()).map(k => +(/^xem-kmz-app-(\d+)$/.exec(k) || [])[1] || 0); const n = Math.max(0, ...v); $('ver').textContent = n ? `Đang dùng phiên bản ${n}` : 'Chưa lưu ứng dụng vào máy'; } catch (_) { $('ver').textContent = ''; } }
$('upd').onclick = async () => { toast('Đang kiểm tra bản mới.'); try { const g = await navigator.serviceWorker.getRegistration(); await g.update(); if (!g.installing && !g.waiting) toast('Bạn đang dùng bản mới nhất.'); } catch (_) { toast('Chưa kiểm tra được. Hãy thử lại khi có mạng.'); } };
$('wipe').onclick = async () => { try { await caches.delete('xem-kmz-nen'); toast('Đã xóa ảnh nền đã lưu.'); } catch (_) { toast('Không xóa được.'); } show(); };
$('bInfo').onclick = () => { if (!doc) { recents(); return show('open'); } const n = [0, 0, 0]; doc.leaves.forEach(l => l.g?.forEach(g => n[g.t]++)); const r = [['Tệp', name], ['Tên trong tệp', doc.title], ['Số điểm', n[0].toLocaleString('vi-VN')], ['Số đường', n[1].toLocaleString('vi-VN')], ['Số vùng', n[2].toLocaleString('vi-VN')], ['Số ảnh phủ', doc.over.length.toLocaleString('vi-VN')], ['Hệ tọa độ', 'WGS-84, kinh độ và vĩ độ']], m = Object.entries(doc.notes); $('inf').innerHTML = r.filter(q => q[1]).map(([a, b]) => `<div class="it"><span><small>${esc(a)}</small>${esc(b)}</span></div>`).join('') + (m.length ? '<h2 style="font-size:16px;color:var(--red)">Chưa hiển thị được</h2>' + m.map(([a, b]) => `<div class="it"><span>${esc(a)}</span><b>${b.toLocaleString('vi-VN')}</b></div>`).join('') : '<p>Mọi đối tượng đều đã được hiển thị.</p>') + '<div class="rich" id="rd"></div>'; $('rd').append(rich(doc.root.desc, '')); show('info'); };

// ---------- Tệp gần đây (IndexedDB trên máy) ----------
const idb = f => new Promise((ok, no) => { try { const r = indexedDB.open('kmz', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'name' }); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('f', 'readwrite'), q = f(t.objectStore('f')); t.oncomplete = () => { ok(q?.result); r.result.close(); }; t.onerror = t.onabort = () => no(t.error); }; } catch (e) { no(e); } });
const index = () => store.get('files', []);
async function keep(n, buf) { if (buf.byteLength > 80e6) return; try { await idb(s => s.put({ name: n, buf })); const l = [{ n, s: buf.byteLength, t: Date.now() }, ...index().filter(f => f.n !== n)]; for (const f of l.slice(12)) await idb(s => s.delete(f.n)); store.set('files', l.slice(0, 12)); } catch (_) {} }
function recents() { $('rec').innerHTML = index().map((f, i) => `<div class="it"><button data-r="${i}" style="flex:1;text-align:left;padding:0;overflow-wrap:anywhere">${esc(f.n)}<small>${nf(f.s / 1048576, 2)} MB, ${new Date(f.t).toLocaleDateString('vi-VN')}</small></button><button class="b" data-d="${i}" aria-label="Xóa ${esc(f.n)}">Xóa</button></div>`).join('') + '<button class="it" data-s><span>Dữ liệu mẫu<small>Tuyến đường tự sinh để xem thử</small></span></button>'; }
async function reopen(n) { try { const r = await idb(s => s.get(n)); if (!r) throw 0; const l = index(), i = l.findIndex(f => f.n === n); if (i > 0) store.set('files', [l.splice(i, 1)[0], ...l]); await load(r.buf, n, false); } catch (_) { toast('Không còn tệp này trong máy, hãy chọn lại.'); recents(); show('open'); } }
$('rec').onclick = async e => { const b = e.target.closest('button'); if (!b) return; const f = index(); if ('s' in b.dataset) return load(new TextEncoder().encode(self.SAMPLE_KML()).buffer, 'Dữ liệu mẫu'); if (b.dataset.d) { const x = f.splice(b.dataset.d, 1)[0]; store.set('files', f); try { await idb(s => s.delete(x.n)); } catch (_) {} return recents(); } reopen(f[b.dataset.r].n); };
$('pick').onclick = () => $('file').click(); $('guide').onclick = () => show('guide');
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); };
async function take(f) { let b; try { b = await f.arrayBuffer(); } catch (_) { return toast('Không đọc được tệp. Nếu tệp ở iCloud, hãy tải về máy trước.'); } load(b, f.name, true); }
stage.addEventListener('dragover', e => e.preventDefault()); stage.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
document.addEventListener('paste', e => { const f = e.clipboardData?.files?.[0]; if (f) { e.preventDefault(); take(f); } });

// ---------- Nạp tệp ----------
let turnNo = 0;
async function load(buf, n, save, view) {
  const my = ++turnNo, step = async s => { $('wt').textContent = s; await new Promise(r => setTimeout(r, 20)); }; show(); $('wait').hidden = false; store.set('opening', n);
  try {
    await step('Đang chuẩn bị'); const d = await Kml.load(buf, n, step); if (my !== turnNo) return d.free();
    doc?.free(); icons.clear(); pics.clear(); picPx = 0; sel = null; name = ''; doc = d; d.leaves.forEach(l => l.on0 = l.on); d.root.kids.forEach(k => { if (k.kids && d.root.kids.length < 4) k.open = true; }); if (R?.go) { R.free = true; way(); } else setTool(''); // đang dẫn đường thì giữ nguyên
    $('name').firstChild.data = n; const off = d.leaves.filter(l => !l.on).length, m = Object.values(d.notes).reduce((a, b) => a + b, 0); $('sub').textContent = d.leaves.length.toLocaleString('vi-VN') + ' đối tượng' + (m ? `, ${m.toLocaleString('vi-VN')} mục chưa hiển thị được` : '');
    if (view && view.n === n) { if (map.getZoom() !== view.z || !map.getCenter().equals(view.c)) map.setView(view.c, view.z, { animate: false }); } else fit(); ground(); name = n; map.fire('moveend'); if (off) toast(off === d.leaves.length ? 'Mọi đối tượng trong tệp đang tắt. Vào Danh mục để bật.' : `${off.toLocaleString('vi-VN')} đối tượng đang tắt theo thiết lập trong tệp. Vào Danh mục để bật.`); if (save) keep(n, buf); // ghi vào máy làm sau, không bắt người dùng chờ
  } catch (x) { if (my === turnNo) toast(x instanceof Kml.Bad ? x.message : 'Không đọc được tệp ' + n + '.'); if (!(x instanceof Kml.Bad)) console.error(x); }
  finally { ground(); if (my === turnNo) { $('wait').hidden = true; store.set('opening', null); if (!doc) { recents(); show('open'); } } }
}

// ---------- Khởi động ----------
// Chỉ tải ảnh nền khi đã biết khu vực cần xem, khỏi phí lượt tải bản đồ toàn quốc
let grounded = false; function ground() { if (!grounded) { grounded = true; setBase(opt.base); } }
if (store.get('full', false)) setFull(true); setTool('');
// Tệp do ứng dụng Linh_Tc chuyển sang (chia sẻ từ Zalo bằng phím tắt, hoặc chọn nhầm tệp KMZ bên đó)
async function inbox() { history.replaceState(null, '', location.pathname); let r; try { r = await idb(s => s.get('#nhan')); await idb(s => s.delete('#nhan')); } catch (_) {} if (r) { setFull(store.get('full', true)); load(r.buf, r.n, true); } else { ground(); recents(); show('open'); toast('Chưa nhận được tệp. Hãy chia sẻ lại từ Zalo.'); } }
addEventListener('hashchange', () => { if (location.hash === '#nhan') inbox(); });
const bad = store.get('opening', null), last = index()[0], view = store.get('view', null);
if (location.hash === '#nhan') inbox();
else if (last && !bad) { if (view && view.n === last.n) { map.setView(view.c, view.z, { animate: false }); ground(); } idb(s => s.get(last.n)).then(r => r ? load(r.buf, last.n, false, view).then(resume) : Promise.reject()).catch(() => { ground(); recents(); show('open'); }); }
else { ground(); recents(); show('open'); if (!bad) resume(); if (bad) { store.set('opening', null); toast(`Lần trước ứng dụng bị tắt khi đang mở ${bad}. Tệp có thể quá lớn so với bộ nhớ máy.`); } }
self.__kmz = { unitAt, get s() { return { doc, sel, pts, tool, me, R, cost: draw.cost }; }, map, load, near, opt, soon, setBase, fresh: () => { if (!R?.go) toast('Đã có bản mới. Chạm vào đây để dùng ngay.', () => location.reload()); } };
}
