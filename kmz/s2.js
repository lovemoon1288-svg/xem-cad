// Ảnh vệ tinh Sentinel-2 (10 m mỗi điểm ảnh, chụp lại sau 2 đến 5 ngày), đọc thẳng từ kho mở "Sentinel-2 Cloud-Optimized GeoTIFFs" trên AWS.
// Ảnh chia theo ô lưới UTM 100 km. Với mỗi ô: liệt kê các ngày chụp, đếm mây ở đúng khu vực đang xem, chọn ngày mới nhất ít mây.
const S2 = { MIN: 10, onfail: null };
{
const B = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/', P = 'sentinel-s2-l2a-cogs/', CLEAR = 10;

// ---------- Tải từng đoạn của tệp ----------
const q = []; let fly = 0;
function pump() {
  while (fly < 6 && q.length) {
    let b = 0; for (let i = 1; i < q.length; i++) if (q[i].rank < q[b].rank) b = i; const j = q.splice(b, 1)[0];
    if (!j.live()) { j.no(new Error('bỏ')); continue; } // ô đã trôi khỏi màn hình thì không tải nữa
    fly++; j.run().then(j.ok, j.no).finally(() => { fly--; pump(); });
  }
}
const get = (path, a, b, rank = 0, live = () => true) => new Promise((ok, no) => {
  q.push({ rank, live, ok, no, run: async () => { for (let i = 0; ; i++) try {
    const r = await fetch(B + path, { credentials: 'omit', signal: AbortSignal.timeout(30000), headers: a === undefined ? {} : { Range: `bytes=${a}-${b}` } });
    if (!r.ok) throw new Error('Máy chủ ảnh báo lỗi ' + r.status); return await r.arrayBuffer();
  } catch (e) { if (i) throw e; await new Promise(f => setTimeout(f, 500)); } } }); pump();
});
const inflate = d => new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();

// ---------- Đọc GeoTIFF: phần đầu tệp, rồi từng khối ảnh ----------
function parse(buf) {
  const v = new DataView(buf), T = { 3: [2, 'getUint16'], 4: [4, 'getUint32'], 12: [8, 'getFloat64'] }; if (v.getUint32(0, true) !== 0x2a4949) throw new Error('Không đọc được ảnh');
  const L = []; let o = v.getUint32(4, true), ox, oy, r0;
  while (o) {
    const n = v.getUint16(o, true), d = {};
    for (let i = 0; i < n; i++) { const p = o + 2 + 12 * i, t = T[v.getUint16(p + 2, true)], c = v.getUint32(p + 4, true); if (!t) continue; const a = c * t[0] > 4 ? v.getUint32(p + 8, true) : p + 8; d[v.getUint16(p, true)] = Array.from({ length: c }, (_, k) => v[t[1]](a + k * t[0], true)); }
    if (!L.length) { [, , , ox, oy] = d[33922]; r0 = d[33550][0]; }
    const w = d[256][0], tw = d[322][0]; L.push({ w, h: d[257][0], tw, th: d[323][0], cols: Math.ceil(w / tw), at: d[324], len: d[325], pre: d[317]?.[0] === 2, n: d[277]?.[0] || 1, zip: d[259][0] });
    o = v.getUint32(o + 2 + 12 * n, true);
  }
  L.forEach(l => { l.res = r0 * L[0].w / l.w; }); return { L, ox, oy, buf };
}
const open = (s, f, n) => s[f] ||= get(`${s.key}/${f}.tif`, 0, n - 1).then(parse).catch(e => { s[f] = null; throw e; });
async function block(s, f, T, l, i, live) {
  const a = l.at[i], n = l.len[i]; if (!n) return new Uint8Array(l.tw * l.th * l.n);
  const u = new Uint8Array(await inflate(a + n <= T.buf.byteLength ? T.buf.slice(a, a + n) : await get(`${s.key}/${f}.tif`, a, a + n - 1, 1, live)));
  if (l.pre) for (let y = 0, W = l.tw * l.n; y < l.th; y++) for (let x = y * W + l.n, e = (y + 1) * W; x < e; x++) u[x] += u[x - l.n];
  return u;
}
// Khối ảnh màu đã giải nén giữ trong bộ nhớ, tối đa 72 MB
const mem = new Map(); let size = 0;
function tci(s, T, l, i, live) {
  const k = `${s.key}|${l.w}|${i}`; let e = mem.get(k);
  if (e) { mem.delete(k); mem.set(k, e); e.live.push(live); return e.p; }
  e = { live: [live], n: l.tw * l.th * l.n }; mem.set(k, e); size += e.n; const drop = k => { const e = mem.get(k); if (e) { mem.delete(k); size -= e.n; } };
  e.p = block(s, 'TCI', T, l, i, () => e.live.some(f => f())).then(u => { e.live = []; return u; }, x => { if (mem.get(k) === e) drop(k); throw x; });
  for (const o of mem.keys()) { if (size <= 72e6) break; if (o !== k && !mem.get(o).live.length) drop(o); } return e.p;
}

// ---------- Ô lưới và danh sách ngày chụp ----------
const utm = (lon, lat, z) => Geo.tm(lon, lat, z * 6 - 183, .9996); // [N, E]
function names(lon, lat) { // tên ô theo thứ tự nên thử: đúng múi trước, múi bên cạnh sau; ô nằm vắt qua ranh giới 8 độ có thể mang chữ của băng kề bên
  const z0 = Math.floor((lon + 180) / 6) + 1, r = [], b = Math.min(19, Math.max(0, Math.floor((lat + 80) / 8))), f = (lat + 80) / 8 - b, near = (lon + 180) / 6 % 1;
  for (const z of [z0, near < .5 ? z0 - 1 : z0 + 1]) { const [N, E] = utm(lon, lat, z), c = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'][z % 3][Math.floor(E / 1e5) - 1], w = 'ABCDEFGHJKLMNPQRSTUV'[(((Math.floor(N / 1e5) + (z % 2 ? 0 : 5)) % 20) + 20) % 20]; if (c && z > 0 && z < 61) for (const i of [b, f < .13 ? b - 1 : f > .87 ? b + 1 : b]) { const k = `${z}/${'CDEFGHJKLMNPQRSTUVWX'[i]}/${c}${w}`; if (!r.some(x => x.k === k)) r.push({ k, z }); } }
  return r;
}
const sets = new Map(), homes = new Map();
const month = async (k, i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); const t = new TextDecoder().decode(await get(`?list-type=2&delimiter=/&prefix=${P}${k}/${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/`)); return [...t.matchAll(/<Prefix>([^<]*\/S2[^<]*?_(\d{8})_[^<]*)\/<\/Prefix>/g)].map(m => ({ key: m[1], d: m[2] })); };
function more(s, n) { // nạp danh sách đến n tháng gần nhất
  return s.more = (s.more || Promise.resolve()).catch(() => {}).then(async () => { if (s.back >= n) return; const L = (await Promise.all(Array.from({ length: n - s.back }, (_, i) => month(s.k, s.back + i)))).flat(); s.back = n; s.list = [...s.list, ...L].sort((a, b) => b.d < a.d ? -1 : b.d > a.d ? 1 : b.key < a.key ? -1 : 1); });
}
function home(lon, lat) { // ô lưới có ảnh chứa điểm này
  const c = names(lon, lat), id = c.map(x => x.k).join(); let p = homes.get(id); if (p) return p;
  p = (async () => { for (const { k, z } of c) { let s = sets.get(k); if (!s) sets.set(k, s = { k, z, list: [], back: 0, sel: null }); await more(s, 2); if (s.list.length) return s; } throw new Error('Khu vực này không có ảnh Sentinel-2'); })();
  homes.set(id, p); p.catch(() => homes.delete(id)); return p;
}

// ---------- Đếm mây trong khu vực đang xem ----------
let view = null; // {c: tâm, b: khung nhìn}
function box(s, main) { // khung nhìn đổi sang UTM, từ 3 km đến 20 km quanh tâm với ô chính
  const b = view.b, p = [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()], [b.getWest(), b.getNorth()], [b.getEast(), b.getSouth()]].map(x => utm(...x, s.z)), N = p.map(x => x[0]), E = p.map(x => x[1]), r = [Math.min(...E), Math.min(...N), Math.max(...E), Math.max(...N)];
  if (!main) return r; const [n, e] = utm(view.c.lng, view.c.lat, s.z), h = Math.min(1e4, Math.max(1500, (r[2] - r[0]) / 2)), v = Math.min(1e4, Math.max(1500, (r[3] - r[1]) / 2)); return [e - h, n - v, e + h, n + v];
}
// Lớp phân loại SCL, bản thu nhỏ 320 m, giữ lại 1 bit mỗi điểm ảnh: 0, 1 không có dữ liệu; 3 bóng mây; 8, 9 mây; 10 mây mỏng
const mask = c => c.mask ||= (async () => { const T = await open(c, 'SCL', 32768), l = T.L[T.L.length - 1], px = new Uint8Array(l.w * l.h); for (let i = 0; i < l.at.length; i++) { const u = await block(c, 'SCL', T, l, i, () => true), X = i % l.cols * l.tw, Y = Math.floor(i / l.cols) * l.th; for (let y = 0; y < l.th && Y + y < l.h; y++) px.set(u.subarray(y * l.tw, y * l.tw + Math.min(l.tw, l.w - X)), (Y + y) * l.w + X); } T.buf = null; c.SCL = null; const bit = new Uint8Array(px.length + 7 >> 3); px.forEach((v, i) => { if (v < 2 || v === 3 || v > 7 && v < 11) bit[i >> 3] |= 1 << (i & 7); }); return c.m = { bit, w: l.w, h: l.h, res: l.res, ox: T.ox, oy: T.oy }; })().catch(e => { c.mask = null; throw e; });
function cloud(c, r) { // phần trăm bị che trong khung r
  const m = c.m; if (!m) return null; let x0 = Math.floor((r[0] - m.ox) / m.res), x1 = Math.ceil((r[2] - m.ox) / m.res), y0 = Math.floor((m.oy - r[3]) / m.res), y1 = Math.ceil((m.oy - r[1]) / m.res), n = 0, b = 0; x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(m.w, x1); y1 = Math.min(m.h, y1);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * m.w + x; n++; b += m.bit[i >> 3] >> (i & 7) & 1; } return n ? Math.round(100 * b / n) : 100;
}
const rate = (L, r) => Promise.all(L.map(c => mask(c).then(() => { c.cl = cloud(c, r); }, () => { c.cl = 100; })));
async function choose(s, near) { // near: ngày của ô chính, để các ô cạnh nhau cùng một ngày chụp
  const r = box(s, !near); if (near) { const L = s.list.filter(c => c.d === near.d); await rate(L, r); const g = L.filter(c => c.cl <= 40).sort((a, b) => a.cl - b.cl)[0]; if (g) return g; }
  for (let m = 2, i = 0; m <= 12; m += 2) { await more(s, m); for (; i < s.list.length; i += 8) { const L = s.list.slice(i, i + 8); await rate(L, r); const g = L.find(c => c.cl <= CLEAR); if (g) return g; } }
  return s.list.filter(c => c.m).sort((a, b) => a.cl - b.cl)[0] || Promise.reject(new Error('Chưa tải được ảnh Sentinel-2'));
}
// Ô bên cạnh chờ ô chính chọn xong ngày; dep để không có hai ô chờ lẫn nhau
const pick = (s, main) => s.sel ||= (async () => { let near = null; if (!main) { const m = await home(view.c.lng, view.c.lat); let x = m; while (x && x !== s) x = x.dep; if (!x) { s.dep = m; near = await pick(m, true).finally(() => { s.dep = null; }); } } return s.now = await choose(s, near); })().catch(e => { s.sel = null; throw e; });

// ---------- Vẽ ô bản đồ ----------
const LIT = Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * (v / 255) ** .8)); // nâng sáng vùng tối (rừng, ruộng)
async function paint(cv, c, map) {
  const live = () => !cv.gone, K = 8, W = 256 / K, ll = []; for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++) ll.push(map.unproject([c.x * 256 + i * W, c.y * 256 + j * W], c.z));
  const S = new Set(); for (const i of [40, 0, K, 72, 80]) S.add(await home(ll[i].lng, ll[i].lat).catch(e => { if (!/không có ảnh/.test(e.message)) throw e; })); S.delete(undefined); if (!live()) return;
  const mpp = 40075016.7 * Math.cos(ll[40].lat * Math.PI / 180) / 256 / 2 ** c.z, g = cv.getContext('2d'), im = g.createImageData(256, 256), D = im.data;
  for (const s of S) {
    const sc = await pick(s); if (!live()) return; const T = await open(sc, 'TCI', 16384), l = T.L.filter(l => l.res <= Math.max(10, mpp * 1.25)).pop() || T.L[0], G = ll.map(p => { const [N, E] = utm(p.lng, p.lat, s.z); return [(E - T.ox) / l.res - .5, (T.oy - N) / l.res - .5]; });
    const U = G.map(p => p[0]), V = G.map(p => p[1]), a = Math.max(0, Math.floor(Math.min(...U) / l.tw)), b = Math.min(l.cols - 1, Math.floor((Math.max(...U) + 1) / l.tw)), e = Math.max(0, Math.floor(Math.min(...V) / l.th)), f = Math.min(Math.ceil(l.h / l.th) - 1, Math.floor((Math.max(...V) + 1) / l.th)), M = [], J = [];
    for (let y = e; y <= f; y++) for (let x = a; x <= b; x++) J.push(tci(sc, T, l, y * l.cols + x, live).then(u => { M[y * l.cols + x] = u; })); await Promise.all(J); if (!live()) return;
    const tw = l.tw, th = l.th;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const o = (y * 256 + x) * 4; if (D[o + 3]) continue; const i = Math.floor(x / W), j = Math.floor(y / W), h = x / W - i, k = y / W - j, n = j * (K + 1) + i, w0 = (1 - h) * (1 - k), w1 = h * (1 - k), w2 = (1 - h) * k, w3 = h * k;
      const u = U[n] * w0 + U[n + 1] * w1 + U[n + K + 1] * w2 + U[n + K + 2] * w3, v = V[n] * w0 + V[n + 1] * w1 + V[n + K + 1] * w2 + V[n + K + 2] * w3, X = Math.floor(u), Y = Math.floor(v); if (X < 0 || Y < 0 || X >= l.w - 1 || Y >= l.h - 1) continue;
      const bx = Math.floor(X / tw), by = Math.floor(Y / th), m = M[by * l.cols + bx]; if (!m) continue; const px = X - bx * tw, py = Y - by * th, p = (py * tw + px) * 3, R = px < tw - 1 ? 3 : 0, Q = py < th - 1 ? tw * 3 : 0, fx = u - X, fy = v - Y; if (!(m[p] | m[p + 1] | m[p + 2])) continue;
      for (let t = 0; t < 3; t++) D[o + t] = LIT[Math.round((m[p + t] * (1 - fx) + m[p + R + t] * fx) * (1 - fy) + (m[p + Q + t] * (1 - fx) + m[p + Q + R + t] * fx) * fy)]; D[o + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
}
S2.Layer = L.GridLayer.extend({
  createTile(c, done) { const cv = L.DomUtil.create('canvas'); cv.width = cv.height = 256; S2.look(this._map); paint(cv, c, this._map).then(() => done(null, cv), e => { if (!cv.gone) { done(e, cv); S2.onfail?.(); } }); return cv; },
  _initTile(t) { L.GridLayer.prototype._initTile.call(this, t); t.style.width = t.style.height = '256.6px'; }
});

// ---------- Dùng từ giao diện ----------
S2.look = map => { view = { c: map.getCenter(), b: map.getBounds() }; };
S2.current = async () => { const s = await home(view.c.lng, view.c.lat), c = await pick(s, true); return { s, c, cl: cloud(c, box(s, true)) }; };
S2.again = async () => { // dời đến chỗ bị mây che thì tìm ngày khác; ngày do người dùng tự chọn thì giữ nguyên
  const { s, c, cl } = await S2.current(); if (s.hand || cl === null || cl <= 25) return false; const n = await choose(s); if (n === c || n.cl >= cl) return false; S2.use(s, n); return true;
};
S2.use = (s, c, hand) => { for (const o of sets.values()) { o.sel = null; o.now = null; o.hand = false; } s.sel = Promise.resolve(c); s.now = c; s.hand = !!hand; };
S2.days = async n => { const s = await home(view.c.lng, view.c.lat); await more(s, n || Math.max(2, s.back)); const r = box(s, true); await rate(s.list, r); const D = new Map(); for (const c of s.list) if (c.m && (!D.has(c.d) || c.cl < D.get(c.d).cl)) D.set(c.d, c); return { s, back: s.back, list: [...D.values()] }; }; // mỗi ngày giữ cảnh ít mây nhất
S2.names = names; S2.home = home;
}
