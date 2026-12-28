// Đọc KMZ, KML thành cây thư mục và danh sách đối tượng. Chạy hoàn toàn trên máy.
const Kml = {};
{
const kids = function* (e) { for (let c = e.firstElementChild; c; c = c.nextElementSibling) yield c; };
const kid = (e, n) => { for (let c = e.firstElementChild; c; c = c.nextElementSibling) if (c.localName === n) return c; return null; };
const txt = (e, n) => { const c = n ? kid(e, n) : e; return c ? c.textContent.trim() : ''; };
const num = (s, d) => { const v = parseFloat(s); return isFinite(v) ? v : d; };
class Bad extends Error {} // lỗi có lời giải thích cho người dùng
Kml.Bad = Bad;

// ---------- Tệp nén ZIP: chỉ đọc mục lục, giải nén từng tệp khi cần ----------
const norm = s => { const o = []; for (const p of s.replace(/\\/g, '/').split('/')) { if (p === '..') o.pop(); else if (p && p !== '.') o.push(p); } return o.join('/').toLowerCase(); };
function zipIndex(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), cut = () => new Bad('Tệp KMZ bị hỏng hoặc tải chưa xong. Hãy tải lại tệp.');
  let e = u8.length - 22; const lo = Math.max(0, e - 65535); while (e >= lo && v.getUint32(e, true) !== 0x06054b50) e--; if (e < lo) throw cut();
  let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); const big = o => Number(v.getBigUint64(o, true)), M = new Map();
  try {
    if (p === 0xffffffff || n === 0xffff) { if (e >= 20 && v.getUint32(e - 20, true) === 0x07064b50) { const q = big(e - 12); n = big(q + 32); p = big(q + 48); } }
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw cut();
      const fl = v.getUint16(p + 8, true), m = v.getUint16(p + 10, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      let cs = v.getUint32(p + 20, true), us = v.getUint32(p + 24, true), at = v.getUint32(p + 42, true); const nb = u8.subarray(p + 46, p + 46 + nl);
      for (let x = p + 46 + nl, z = x + xl; x + 4 <= z;) { const id = v.getUint16(x, true), l = v.getUint16(x + 2, true); if (id === 1) { let q = x + 4; if (us === 0xffffffff) { us = big(q); q += 8; } if (cs === 0xffffffff) { cs = big(q); q += 8; } if (at === 0xffffffff) at = big(q); } x += 4 + l; }
      let name; try { name = new TextDecoder('utf-8', { fatal: true }).decode(nb); } catch (_) { name = new TextDecoder('windows-1258').decode(nb).normalize('NFC'); }
      if (!/[\\/]$/.test(name)) M.set(norm(name), { name, m, cs, us, at, lock: fl & 1 });
      p += 46 + nl + xl + cl;
    }
  } catch (x) { throw x instanceof Bad ? x : cut(); }
  return M;
}
async function unzip(u8, e) {
  if (e.lock) throw new Bad('Tệp KMZ có đặt mật khẩu nên không mở được.');
  if (e.us > 6e8) throw new Bad('Tệp bên trong KMZ quá lớn so với bộ nhớ điện thoại.');
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), s = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true), d = u8.subarray(s, s + e.cs);
  if (e.m === 0) return d; if (e.m !== 8) throw new Bad('Tệp KMZ dùng kiểu nén chưa hỗ trợ.'); if (!self.DecompressionStream) throw new Bad('Cần iOS 16.4 trở lên để mở tệp KMZ. Hãy cập nhật iPhone, hoặc dùng tệp KML.');
  try { return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
  catch (_) { throw new Bad('Tệp KMZ bị hỏng hoặc tải chưa xong. Hãy tải lại tệp.'); }
}

// ---------- Chữ và XML ----------
function decode(u8) {
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8); if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  const m = /encoding\s*=\s*["']([\w.-]+)["']/i.exec(new TextDecoder('latin1').decode(u8.subarray(0, 200)));
  for (const c of [m && !/^utf-?16/i.test(m[1]) ? m[1] : 'utf-8', 'utf-8']) try { return new TextDecoder(c, { fatal: true }).decode(u8); } catch (_) {}
  return new TextDecoder('windows-1258').decode(u8).normalize('NFC');
}
function xml(s) {
  const parse = t => { const d = new DOMParser().parseFromString(t, 'text/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  s = s.slice(Math.max(0, s.indexOf('<'))); let d = parse(s); if (d) return d;
  // Một số phần mềm xuất KML sai chuẩn: ký tự điều khiển, dấu & trần, thiếu khai báo tiền tố (gx:, xsi:)
  s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map((t, i) => i % 2 ? t : t.replace(/&nbsp;/gi, '\u00a0').replace(/&(?!(?:#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);)/gi, '&amp;')).join('');
  const P = new Set(); for (const m of s.matchAll(/<\/?([A-Za-z_][\w.-]*):|\s([A-Za-z_][\w.-]*):[\w.-]+\s*=\s*["']/g)) { const p = m[1] || m[2]; if (p !== 'xml' && p !== 'xmlns' && !new RegExp(`xmlns:${p}\\s*=`).test(s)) P.add(p); }
  s = s.replace(/<[A-Za-z_][\w.:-]*/, m => m + [...P].map(p => ` xmlns:${p}="urn:${p}"`).join(''));
  if (d = parse(s)) return d; throw new Bad('Nội dung KML bị lỗi cấu trúc hoặc bị cắt cụt nên không đọc được.');
}
const color = s => { const h = s.trim().replace('#', ''); if (!/^[\da-f]{6}([\da-f]{2})?$/i.test(h)) return null; const v = h.padStart(8, 'f'), q = i => parseInt(v.substr(i, 2), 16); return [q(6), q(4), q(2), q(0) / 255]; }; // KML ghi màu theo thứ tự aabbggrr

// ---------- Đọc toàn bộ tệp ----------
Kml.load = async (buf, name, step = () => {}) => {
  const u8 = new Uint8Array(buf), notes = {}, note = (k, n = 1) => { notes[k] = (notes[k] || 0) + n; }, leaves = [], files = new Map(), queue = []; let Z = null, first, seq = 0;
  if (u8[0] === 0x50 && u8[1] === 0x4b) {
    Z = zipIndex(u8); const k = [...Z.keys()].filter(n => /\.kml$/.test(n)); first = k.find(n => n === 'doc.kml') || k.find(n => !n.includes('/')) || k[0];
    if (!first) throw new Bad('Trong tệp nén này không có nội dung KML.');
  } else if (!/^[\s\ufeff]*</.test(decode(u8.subarray(0, 400)))) throw new Bad('Đây không phải tệp KMZ hoặc KML.');
  // Tìm tệp nằm trong KMZ theo đường dẫn ghi trong KML
  const find = (href, base) => {
    if (!Z) return null; let h = href.replace(/[?#].*$/, ''); try { h = decodeURIComponent(h); } catch (_) {} const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '';
    for (const c of [norm(dir + h), norm(h)]) if (Z.has(c)) return c;
    const b = norm(h).split('/').pop(); return b ? [...Z.keys()].find(k => k.split('/').pop() === b) || null : null;
  };
  const isNet = h => /^https?:/i.test(h);

  async function open(key) { // Mở một tệp KML, lập bảng kiểu dùng chung
    const f = { key, dom: xml(decode(Z ? await unzip(u8, Z.get(key)) : u8)), st: new Map() }; files.set(key, f);
    for (const t of ['Style', 'StyleMap']) for (const e of f.dom.getElementsByTagNameNS('*', t)) { const id = e.getAttribute('id'); if (id) f.st.set(id, e); } return f;
  }
  const readStyle = e => {
    const o = {}; for (const c of kids(e)) {
      const n = c.localName, col = color(txt(c, 'color')), q = {}; if (col) q.color = col;
      if (n === 'IconStyle') { const s = txt(c, 'scale'), i = kid(c, 'Icon'), h = kid(c, 'hotSpot'), a = txt(c, 'heading'); if (s) q.scale = num(s, 1); if (a) q.rot = num(a, 0); if (i) q.href = txt(i, 'href'); if (h) q.hot = ['x', 'y', 'xunits', 'yunits'].map(k => h.getAttribute(k)); o.icon = q; }
      else if (n === 'LabelStyle') { const s = txt(c, 'scale'); if (s) q.scale = num(s, 1); o.lab = q; }
      else if (n === 'LineStyle') { const s = txt(c, 'width'); if (s) q.width = num(s, 1); o.line = q; }
      else if (n === 'PolyStyle') { const a = txt(c, 'fill'), b = txt(c, 'outline'); if (a) q.fill = !/^(0|false)$/i.test(a); if (b) q.outline = !/^(0|false)$/i.test(b); o.poly = q; }
    } return o;
  };
  const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = { ...o[k], ...b[k] }; return o; }, memo = new Map();
  function shared(url, f, deep = 0) { // Kiểu theo styleUrl; StyleMap lấy trạng thái thường (normal)
    const [p, id] = url.includes('#') ? url.split('#') : ['', url], g = p ? files.get(find(p, f.key)) || f : f, e = g.st.get(id); if (!e || deep > 6) return {};
    if (memo.has(e)) return memo.get(e); let o;
    if (e.localName === 'Style') o = { ...readStyle(e), file: g.key };
    else { const P = [...kids(e)].filter(c => c.localName === 'Pair'), n = P.find(c => txt(c, 'key') !== 'highlight') || P[0]; o = {}; if (n) { const u = txt(n, 'styleUrl'), s = kid(n, 'Style'); if (u) o = shared(u, g, deep + 1); if (s) o = { ...merge(o, readStyle(s)), file: g.key }; } }
    memo.set(e, o); return o;
  }

  // Tọa độ: "kinh,vĩ,cao kinh,vĩ,cao". Bỏ đỉnh sai và đếm lại để báo
  function ring(a) {
    const n = a.length, ll = [], z = []; let any = false;
    for (let i = 0; i < n; i++) { let [x, y, h] = a[i]; x = +x; y = +y; if (!isFinite(x) || !isFinite(y) || Math.abs(y) > 90 || Math.abs(x) > 360 || a[i].length < 2) { note('Đỉnh có tọa độ không hợp lệ'); continue; } if (x > 180) x -= 360; else if (x < -180) x += 360; h = num(h, 0); if (h) any = true; ll.push(x, y); z.push(h); }
    if (!ll.length) return null; const m = new Float64Array(ll.length), bb = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ll.length; i += 2) { const x = m[i] = Geo.mx(ll[i]), y = m[i + 1] = Geo.my(ll[i + 1]); if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; }
    return { ll: Float64Array.from(ll), z: any ? Float32Array.from(z) : null, m, bb };
  }
  const coords = e => { const s = txt(e, 'coordinates').replace(/\s*,\s*/g, ','); return s ? ring(s.split(/\s+/).map(t => t.split(','))) : null; };
  function geoms(e, out) {
    const add = (t, r) => { r = r.filter(Boolean); if (r.length) out.push({ t: t === 1 && r[0].ll.length < 4 ? 0 : t, r, bb: r[0].bb }); }, n = e.localName;
    if (n === 'Point') add(0, [coords(e)]); else if (n === 'LineString' || n === 'LinearRing') add(1, [coords(e)]);
    else if (n === 'Polygon') { const q = k => [...kids(e)].filter(c => c.localName === k).flatMap(c => [...kids(c)].filter(r => r.localName === 'LinearRing')).map(coords), o = q('outerBoundaryIs')[0]; if (o) add(2, [o, ...q('innerBoundaryIs')]); }
    else if (n === 'MultiGeometry' || n === 'MultiTrack') for (const c of kids(e)) geoms(c, out);
    else if (n === 'Track') { const a = [...kids(e)].filter(c => c.localName === 'coord').map(c => txt(c).split(/\s+/)); if (a.length) add(1, [ring(a)]); }
    else if (n === 'Model') { const l = kid(e, 'Location'); note('Mô hình 3D (chỉ hiện vị trí)'); if (l) add(0, [ring([[txt(l, 'longitude'), txt(l, 'latitude'), txt(l, 'altitude')]])]); }
  }
  const box = e => { const [n, s, a, b] = ['north', 'south', 'west', 'east'].map(k => num(txt(e, k), NaN)); return [n, s, a, b].every(isFinite) ? [Geo.mx(a), Geo.my(n), Geo.mx(b < a ? b + 360 : b), Geo.my(s)] : null; };
  const region = (e, up) => { const r = kid(e, 'Region'); if (!r) return up; const b = kid(r, 'LatLonAltBox') || kid(r, 'LatLonBox'), l = kid(r, 'Lod'), q = b && box(b); return q ? { bb: q, min: l ? num(txt(l, 'minLodPixels'), 0) : 0, max: l ? num(txt(l, 'maxLodPixels'), -1) : -1 } : up; };
  const rows = e => {
    const o = [], x = kid(e, 'ExtendedData'), a = (k, v) => { if (v) o.push([k, v]); };
    if (x) for (const c of kids(x)) { if (c.localName === 'Data') a(txt(c, 'displayName') || c.getAttribute('name') || '', txt(c, 'value')); else if (c.localName === 'SchemaData') for (const s of kids(c)) if (s.localName === 'SimpleData') a(s.getAttribute('name') || '', txt(s)); }
    a('Địa chỉ', txt(e, 'address')); const t = kid(e, 'TimeStamp'), s = kid(e, 'TimeSpan'); if (t) a('Thời gian', txt(t, 'when')); if (s) a('Thời gian', [txt(s, 'begin'), txt(s, 'end')].filter(Boolean).join(' đến ')); return o;
  };

  function walk(e, par, f, on, reg) {
    const n = e.localName, q = { name: txt(e, 'name'), par, on: on && txt(e, 'visibility') !== '0' }; reg = region(e, reg);
    if (n === 'Document' || n === 'Folder') { q.kids = []; q.desc = txt(e, 'description'); par.kids.push(q); for (const c of kids(e)) walk(c, q, f, q.on, reg); return; }
    if (n === 'NetworkLink') { const l = kid(e, 'Link') || kid(e, 'Url'), h = l ? txt(l, 'href') : ''; if (isNet(h)) return note('Liên kết mạng (nội dung nằm trên máy chủ, không nằm trong tệp)'); const k = h && find(h, f.key); if (!k || !/\.kml$/.test(k)) return note('Liên kết tới tệp không kèm theo'); q.kids = []; par.kids.push(q); queue.push([k, q, reg]); return; }
    if (n === 'ScreenOverlay') return note('Ảnh gắn cố định trên màn hình (chú giải, logo)'); if (n === 'PhotoOverlay') return note('Ảnh toàn cảnh (PhotoOverlay)'); if (n === 'Tour') return note('Chuyến bay (Tour)');
    if (n !== 'Placemark' && n !== 'GroundOverlay') return;
    q.file = f.key; q.desc = txt(e, 'description'); q.data = rows(e); q.i = leaves.length;
    if (n === 'GroundOverlay') {
      const ic = kid(e, 'Icon'), b = kid(e, 'LatLonBox'), u = kid(e, 'LatLonQuad'), h = ic ? txt(ic, 'href') : ''; let c = null; // bốn góc theo thứ tự KML: trái dưới, phải dưới, phải trên, trái trên
      if (u) { const r = coords(u); if (r && r.ll.length >= 8) c = [0, 1, 2, 3].map(i => [r.m[2 * i], r.m[2 * i + 1]]); }
      else if (b) { const r = box(b); if (r) { const a = num(txt(b, 'rotation'), 0) * Math.PI / 180, x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; c = [[r[0], r[3]], [r[2], r[3]], [r[2], r[1]], [r[0], r[1]]].map(([p, q]) => { const s = p - x, t = q - y; return [x + s * Math.cos(a) + t * Math.sin(a), y - s * Math.sin(a) + t * Math.cos(a)]; }); } }
      if (!c || !h) return note('Ảnh phủ thiếu vị trí hoặc thiếu ảnh'); const X = c.map(p => p[0]), Y = c.map(p => p[1]), col = color(txt(e, 'color'));
      Object.assign(q, { quad: c, href: h, reg, ord: num(txt(e, 'drawOrder'), 0), seq: seq++, alpha: col ? col[3] : 1, bb: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] });
    } else {
      const g = []; for (const c of kids(e)) geoms(c, g); if (!g.length) return note('Đối tượng không có hình học'); let s = { file: f.key }; const u = txt(e, 'styleUrl'), il = [...kids(e)].filter(c => c.localName === 'Style'); if (u) s = { file: f.key, ...shared(u, f) };
      for (const c of il) { const r = readStyle(c); s = { ...merge(s, r), file: r.icon?.href ? f.key : s.file }; }
      const bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const { bb: b } of g) { bb[0] = Math.min(bb[0], b[0]); bb[1] = Math.min(bb[1], b[1]); bb[2] = Math.max(bb[2], b[2]); bb[3] = Math.max(bb[3], b[3]); }
      Object.assign(q, { g, st: s, bb });
    }
    leaves.push(q); par.kids.push(q);
  }
  const root = { name: '', kids: [], on: true }, start = async (key, par, reg) => { const f = files.get(key) || await open(key), k = f.dom.documentElement; if (k.localName === 'kml') for (const c of kids(k)) walk(c, par, f, par.on, reg); else walk(k, par, f, par.on, reg); };
  await step('Đang đọc đối tượng'); await start(first || '', root, null);
  const seen = new Set([first]); let done = 0;
  while (queue.length) { const [k, p, r] = queue.shift(); if (seen.has(k)) continue; seen.add(k); try { await start(k, p, r); } catch (x) { note('Tệp con bị lỗi'); } if (++done % 200 === 0) await step(`Đang đọc ${done.toLocaleString('vi-VN')} tệp con`); }
  files.forEach(f => { f.dom = null; f.st = null; }); // trả bộ nhớ của cây XML
  if (!leaves.length) { if (notes['Đỉnh có tọa độ không hợp lệ']) throw new Bad('Tọa độ trong tệp không phải kinh độ, vĩ độ WGS-84 (có thể đang là tọa độ VN-2000 tính bằng mét).'); throw new Bad(notes['Liên kết mạng (nội dung nằm trên máy chủ, không nằm trong tệp)'] ? 'Tệp này chỉ chứa liên kết tới dữ liệu trên mạng. Hãy xuất lại KMZ kèm đủ dữ liệu.' : 'Tệp không có đối tượng nào để hiển thị.'); }
  // Bỏ các cấp thư mục chỉ bọc ngoài
  let top = root; while (top.kids.length === 1 && top.kids[0].kids) top = top.kids[0]; top.par = null;

  // Địa chỉ ảnh: ảnh trong KMZ thành blob, ảnh trên mạng giữ nguyên nhưng đổi sang https
  const urls = new Map(), MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml' };
  const image = (href, base) => { // trả về Promise địa chỉ, hoặc null khi không có ảnh
    if (isNet(href)) return Promise.resolve(href.replace(/^http:/i, 'https:')); if (/^data:image\//i.test(href)) return Promise.resolve(href); const k = find(href, base); if (!k) return Promise.resolve(null);
    if (!urls.has(k)) urls.set(k, unzip(u8, Z.get(k)).then(d => URL.createObjectURL(new Blob([d], { type: MIME[k.split('.').pop()] || '' })), () => null)); return urls.get(k);
  };
  const bytes = (href, base) => { const k = find(href, base); return k ? unzip(u8, Z.get(k)).then(d => new Blob([d], { type: MIME[k.split('.').pop()] || '' })) : Promise.resolve(null); };
  return { name, title: top.name, root: top, leaves, over: leaves.filter(l => l.quad).sort((a, b) => a.ord - b.ord || a.seq - b.seq), notes, isNet, image, bytes, free() { urls.forEach(p => p.then(u => u && URL.revokeObjectURL(u))); urls.clear(); } };
};
}
