// Xem bản vẽ CAD: giao diện, vẽ canvas, đo, chọn, tìm. Phần đọc DWG/DXF nằm trong worker.js
{
const $ = i => document.getElementById(i), stage = $('stage'), ov = $('ov'), o = ov.getContext('2d');
const nf = (v, d = 3) => (Math.abs(v) < 5e-7 ? 0 : v).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cad.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('cad.' + k, JSON.stringify(v)); } catch (_) {} } };
const opt = { bg: 'd', enc: 'a', un: '1', kx: '1', ky: '1', sn: '1', ...store.get('opt', {}) };
const num = s => { const v = parseFloat(String(s).replace(',', '.')); return v > 0 ? v : 1; };
let doc = null, sp = null, views = [], V = { x: 0, y: 0, k: 1 }, W = 1, H = 1, D = 1, tool = '', mode = 'len', pts = [], sel = [], mark = null, name = '';

// ---------- Tiếng Việt: TCVN3 và VNI sang Unicode ----------
const TC = {}; {
  const u = 'àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵĂÂĐÊÔƠƯ', b = [0xB5,0xB8,0xB6,0xB7,0xB9,0xA8,0xBE,0xBB,0xBC,0xBD,0xC6,0xA9,0xCA,0xC7,0xC8,0xC9,0xCB,0xAE,0xCC,0xD0,0xCE,0xCF,0xD1,0xAA,0xD5,0xD2,0xD3,0xD4,0xD6,0xD7,0xDD,0xD8,0xDC,0xDE,0xDF,0xE3,0xE1,0xE2,0xE4,0xAB,0xE8,0xE5,0xE6,0xE7,0xE9,0xAC,0xED,0xEA,0xEB,0xEC,0xEE,0xEF,0xF3,0xF1,0xF2,0xF4,0xAD,0xF8,0xF5,0xF6,0xF7,0xF9,0xFA,0xFD,0xFB,0xFC,0xFE,0xA1,0xA2,0xA7,0xA3,0xA4,0xA5,0xA6];
  [...u].forEach((c, i) => TC[String.fromCharCode(b[i])] = c);
}
// Bản vẽ lưu mã trang 1258: đưa các ký tự về lại byte gốc trước khi tra bảng
const B1258 = { 'Ă': 0xC3, '\u0300': 0xCC, 'Đ': 0xD0, '\u0309': 0xD2, 'Ơ': 0xD5, 'Ư': 0xDD, '\u0303': 0xDE, 'ă': 0xE3, '\u0301': 0xEC, 'đ': 0xF0, '\u0323': 0xF2, 'ơ': 0xF5, 'ư': 0xFD, '₫': 0xFE };
const raw = s => s.replace(/[ĂĐƠƯăđơư₫\u0300\u0301\u0303\u0309\u0323]/g, c => String.fromCharCode(B1258[c]));
const tcvn = (s, up) => { const r = raw(s).replace(/[\xa1-\xfe]/g, c => TC[c] || c); return up ? r.toUpperCase() : r; };
const VM = { 'ù': '\u0301', 'ø': '\u0300', 'û': '\u0309', 'õ': '\u0303', 'ï': '\u0323', 'ê': '\u0306', 'â': '\u0302', 'é': '\u0306\u0301', 'è': '\u0306\u0300', 'ú': '\u0306\u0309', 'ü': '\u0306\u0303', 'ë': '\u0306\u0323', 'á': '\u0302\u0301', 'à': '\u0302\u0300', 'å': '\u0302\u0309', 'ã': '\u0302\u0303', 'ä': '\u0302\u0323' };
const V1 = { 'ñ': 'đ', 'í': 'í', 'ì': 'ì', 'æ': 'ỉ', 'ó': 'ĩ', 'ò': 'ị', 'ô': 'ơ', 'ö': 'ư', 'î': 'ỵ' };
const vni = s => raw(s).replace(/([aeouyôö])([ùøûõïêâéèúüëáàåãä])|[ñíìæóòôöî]/gi, (m, a, b) => { if (!a) { const l = m.toLowerCase(), r = V1[l] || m; return l === m ? r : r.toUpperCase(); } const L = a.toLowerCase(), z = V1[L] || L; return ((a === L ? z : z.toUpperCase()) + VM[b.toLowerCase()]).normalize('NFC'); });
const SIG = /[\xa8\xa9\xaa\xab\xac\xad\xae\xb5\xb6\xb8\xb9\xbb\xbe]/, UNI = /[\u0102-\u01b0\u1ea0-\u1ef9]/;
const fontEnc = f => /vni/i.test(f) ? 'v' : /(^|[|\\/])\.vn/i.test(f) ? 't' : '';
function prepEnc() { // Kiểu chữ không rõ bảng mã: xét nội dung các chữ dùng kiểu đó
  const n = doc.styles.map(() => [0, 0]);
  for (const s of doc.spaces) for (const t of s.txt) { const c = n[t.y]; if (!c) continue; const q = t.s.replace(/\\[fF][^;]*;/g, ''); if (SIG.test(q)) c[0]++; if (/[ạ-ỹ]/.test(q)) c[1]++; }
  doc.styles.forEach((s, i) => { s.enc = fontEnc(s.font) || fontEnc(s.name) || (n[i][0] && n[i][0] > n[i][1] ? 't' : 'u'); s.up = /^\.?vn\w*h(\.|\||$)/i.test(s.font); s.ser = /time|roman|serif/i.test(s.font); });
}
const conv = (s, e, up) => { const m = opt.enc === 'a' ? e : opt.enc; return m === 't' ? tcvn(s, up) : m === 'v' ? vni(s) : s; };
const pct = s => s.replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%(\d{3}|.)/g, (m, c) => { const l = c.toLowerCase(); return l === 'd' ? '°' : l === 'c' ? 'Ø' : l === 'p' ? '±' : l === '%' ? '%' : /^\d{3}$/.test(c) ? String.fromCharCode(+c) : 'uok'.includes(l) ? '' : m; });
const FS = 20, CAP = FS * .716, SANS = `${FS}px Arial,Helvetica,sans-serif`, SER = `${FS}px "Times New Roman",Times,serif`;
const mg = document.createElement('canvas').getContext('2d');
const wid = (s, f) => { mg.font = f; return mg.measureText(s).width / CAP; };

// Phân tích chữ thành các dòng, mỗi dòng gồm các đoạn {s,h,f,c,x,w}; đơn vị là chiều cao chữ
function lines(t) {
  if (t.L && t.Le === opt.enc) return t.L;
  const st = doc.styles[t.y] || { enc: 'u' }, out = [[]], bf = st.ser ? SER : SANS;
  if (!t.m) { const s = conv(pct(t.s), st.enc, st.up); out[0].push({ s, h: 1, f: bf, w: wid(s, bf) }); }
  else {
    let cur = { h: 1, f: bf, e: st.enc, up: st.up, c: null }, stack = [], buf = ''; const s = t.s;
    const flush = () => { if (buf) { const q = conv(pct(buf), cur.e, cur.up); out[out.length - 1].push({ s: q, h: cur.h, f: cur.f, c: cur.c }); buf = ''; } };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{') { flush(); stack.push({ ...cur }); } else if (c === '}') { flush(); cur = stack.pop() || cur; } else if (c === '\n') { flush(); out.push([]); }
      else if (c === '^' && /[IJM]/.test(s[i + 1] || '')) { if (s[++i] === 'J') { flush(); out.push([]); } else buf += ' '; }
      else if (c === '\\') {
        const k = s[++i]; if (k === undefined) break;
        if (k === 'P' || k === 'N' || k === 'X') { flush(); out.push([]); } else if ('\\{}'.includes(k)) buf += k; else if (k === '~') buf += '\u00a0';
        else if (k === 'U' && s[i + 1] === '+') { buf += '\\U'; } else if ('LlOoKk'.includes(k)) {}
        else if ('fFHCcSAWTQpM'.includes(k)) {
          let e = s.indexOf(';', i); if (e < 0) e = s.length; const a = s.slice(i + 1, e); i = e;
          if (k === 'S') buf += a.replace(/[#^]/, '/').replace(/\/$/, '').replace(/^\//, ''); else flush();
          if (k === 'f' || k === 'F') { cur.f = /time|roman|serif/i.test(a) ? SER : SANS; cur.e = fontEnc(a) || (/\.shx/i.test(a) ? cur.e : 'u'); cur.up = /^\.vn\w*h(\||$)/i.test(a); }
          else if (k === 'H') { const v = parseFloat(a); if (v > 0) cur.h = /x$/i.test(a) ? cur.h * v : v / (t.hh || v); }
          else if (k === 'C') { const v = parseInt(a); cur.c = { 1: 0xff0000, 2: 0xffff00, 3: 0xff00, 4: 0xffff, 5: 0xff, 6: 0xff00ff, 7: -1 }[v] ?? null; }
        } else buf += k;
      } else buf += c;
    }
    flush();
    if (t.w > 0) for (let i = 0; i < out.length; i++) { // Tự xuống dòng theo bề rộng khung chữ
      let x = 0; const L = out[i];
      for (let j = 0; j < L.length; j++) { const r = L[j], w = wid(r.s, r.f) * r.h; if (x + w <= t.w * 1.06) { x += w; continue; } const a = r.s.split(/(?<= )/); let n = 0, q = ''; while (n < a.length && x + wid((q + a[n]).trimEnd(), r.f) * r.h <= t.w * 1.06) q += a[n++]; if (!n) { if (x > 0) { out.splice(i + 1, 0, L.splice(j)); break; } q = a[n++]; } const rest = a.slice(n).join(''); if (!rest && j === L.length - 1) break; r.s = q; out.splice(i + 1, 0, [...(rest ? [{ ...r, s: rest }] : []), ...L.splice(j + 1)]); break; }
      if (out.length > 400) break;
    }
  }
  for (const L of out) { let x = 0; for (const r of L) { r.x = x; r.w = wid(r.s, r.f) * r.h; x += r.w; } L.w = x; }
  t.Le = opt.enc; t.P = out.map(L => L.map(r => r.s).join('')).join('\n'); return t.L = out;
}

// ---------- Vẽ ----------
const FG = () => opt.bg === 'w' ? '#000' : '#fff', memo = new Map();
function css(c) { const k = c + opt.bg; let v = memo.get(k); if (v) return v; if (c < 0) v = FG(); else { let r = c >> 16 & 255, G = c >> 8 & 255, b = c & 255; const l = (r * .3 + G * .59 + b * .11) / 255; if (opt.bg === 'w' && l > .62) { const q = .55 / l; r *= q; G *= q; b *= q; } if (opt.bg === 'd' && l < .14) { const q = 60; r += q; G += q; b += q; } v = `rgb(${r | 0},${G | 0},${b | 0})`; } memo.set(k, v); return v; }
// Vẽ một không gian với ma trận M (tọa độ nội bộ -> điểm ảnh); là generator để chia nhỏ công việc
function* draw(c, s, M, R, F) {
  const { pts: p, kind, st, lay, pl, col, lt, ls, w, aux, bb } = s, n = kind.length, [a, b, d, e, tx, ty] = M, k = Math.sqrt(Math.abs(a * e - b * d)), L = doc.layers, vis = L.map((l, i) => l.on && !l.fz && !F?.includes(i)), fz = L.map((l, i) => l.fz || !!F?.includes(i));
  let kc = null, kd = -1, kw = -1, kls = 0, cnt = 0, open = false;
  const flush = () => { if (open) { c.stroke(); open = false; } cnt = 0; };
  const path = i => { for (let j = st[i], z = st[i + 1], up = true; j < z; j += 2) { const x = p[j]; if (x !== x) { c.closePath(); up = true; continue; } const y = p[j + 1], X = a * x + d * y + tx, Y = b * x + e * y + ty; if (up) { c.moveTo(X, Y); up = false; } else { if (j + 2 < z && Math.abs(X - lx) < .7 && Math.abs(Y - ly) < .7 && p[j + 2] === p[j + 2]) continue; c.lineTo(X, Y); } lx = X; ly = Y; } }; let lx = 0, ly = 0; c.font_ = null;
  c.lineCap = 'butt'; c.lineJoin = 'round'; c.setLineDash([]);
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 255) yield;
    if (!vis[lay[i]] || fz[pl[i]]) continue;
    const q = kind[i]; let sx = 0;
    if (q !== 5) {
      const x0 = bb[i * 4], y0 = bb[i * 4 + 1], x1 = bb[i * 4 + 2], y1 = bb[i * 4 + 3]; if (!(x0 <= x1)) continue;
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, X = a * mx + d * my + tx, Y = b * mx + e * my + ty, ex = Math.abs(a) * hx + Math.abs(d) * hy + w[i] * k, ey = Math.abs(b) * hx + Math.abs(e) * hy + w[i] * k;
      if (X + ex < R[0] || X - ex > R[2] || Y + ey < R[1] || Y - ey > R[3]) continue;
      sx = Math.max(ex, ey) * 2;
      if (sx < 1.2 && q !== 3) { if (q === 2) continue; flush(); c.fillStyle = css(col[i]); c.fillRect(X, Y, 1.2, 1.2); continue; }
    }
    const cc = css(col[i]);
    if (q === 0) {
      let dl = lt[i]; const lw = Math.max(1.1, w[i] * k); if (dl) { let t = 0; for (const z of doc.lts[dl]) t += z; if (t * ls[i] * k < 6 || sx / (t * ls[i] * k) > 1500) dl = 0; }
      if (cc !== kc || dl !== kd || lw !== kw || (dl && kls !== ls[i])) { flush(); c.strokeStyle = cc; c.lineWidth = lw; c.setLineDash(dl ? doc.lts[dl].map(z => Math.max(z * ls[i] * k, 1.2)) : []); kc = cc; kd = dl; kw = lw; kls = ls[i]; }
      if (!open) { c.beginPath(); open = true; } path(i); if (++cnt > 300) flush();
    } else if (q === 1) { flush(); c.fillStyle = cc; c.beginPath(); path(i); c.fill('evenodd'); }
    else if (q === 2) { flush(); if (text(c, s, i, M, k, cc)) { kc = null; kd = kw = -1; } }
    else if (q === 3) { flush(); const x = p[st[i]], y = p[st[i] + 1]; c.fillStyle = cc; c.fillRect(a * x + d * y + tx - 1.5, b * x + e * y + ty - 1.5, 3, 3); }
    else if (q === 4) { flush(); kc = null; kd = -1; hatch(c, s, i, M, k, cc, path, R); }
    else if (q === 5) { flush(); const j = st[i], X = a * p[j] + d * p[j + 1] + tx, Y = b * p[j] + e * p[j + 1] + ty, ux = a * p[j + 2] + d * p[j + 3], uy = b * p[j + 2] + e * p[j + 3], z = Math.hypot(ux, uy) || 1, f = (Math.hypot(X, Y) + R[2] + R[3]) / z; c.strokeStyle = cc; c.lineWidth = 1.1; c.setLineDash([]); kc = null; kd = -1; c.beginPath(); aux[i] ? c.moveTo(X, Y) : c.moveTo(X - ux * f, Y - uy * f); c.lineTo(X + ux * f, Y + uy * f); c.stroke(); }
  }
  flush();
}
function text(c, s, i, M, k, cc) {
  const p = s.pts, j = s.st[i], t = s.txt[s.aux[i]], [a, b, d, e, tx, ty] = M, ux = a * p[j + 2] + d * p[j + 3], uy = b * p[j + 2] + e * p[j + 3], vx = a * p[j + 4] + d * p[j + 5], vy = b * p[j + 4] + e * p[j + 5], h = Math.hypot(vx, vy);
  if (h < 2.2) return; if (h < 5.5) { // Chữ quá nhỏ để đọc: vẽ vạch mờ cho nhẹ
    const X = a * p[j] + d * p[j + 1] + tx, Y = b * p[j] + e * p[j + 1] + ty, Q = t.m ? lines(t) : [{ w: t.fit || t.s.length * .75 }], gp = 1.667 * (t.ls || 1); let z = t.m ? (t.va === 3 ? -.5 : t.va === 2 ? (Q.length - 1) * gp / 2 : (Q.length - 1) * gp + .5) : t.va === 3 ? -.5 : t.va === 2 ? 0 : .5;
    c.globalAlpha = .5; c.strokeStyle = cc; c.lineWidth = Math.max(1, h * .35); c.setLineDash([]); c.beginPath();
    for (const q of Q) { const r = -t.ha / 2 * q.w; c.moveTo(X + ux * r + vx * z, Y + uy * r + vy * z); c.lineTo(X + ux * (r + q.w) + vx * z, Y + uy * (r + q.w) + vy * z); z -= gp; }
    c.stroke(); c.globalAlpha = 1; return 1; } const X = a * p[j] + d * p[j + 1] + tx, Y = b * p[j] + e * p[j + 1] + ty, L = lines(t), S = 1 / CAP, gapv = 1.667 * (t.ls || 1), tot = (L.length - 1) * gapv + 1, z = t.fit && L[0].w ? t.fit / L[0].w : 1;
  let y = t.m ? (t.va === 3 ? -1 : t.va === 2 ? tot / 2 - 1 : tot - 1) : (t.va === 3 ? -1 : t.va === 2 ? -.5 : t.va === 1 ? .25 : 0);
  if (t.m && t.va === 3 && L[0].length) y = -Math.max(...L[0].map(r => r.h));
  c.textBaseline = 'alphabetic';
  for (const l of L) { const x0 = -t.ha * l.w / 2; for (const r of l) { if (!r.s.trim()) continue; const q = S * r.h, x = (x0 + r.x) * z; c.setTransform(ux * q * z, uy * q * z, -vx * q, -vy * q, X + ux * x + vx * y, Y + uy * x + vy * y); c.fillStyle = r.c != null ? css(r.c) : cc; if (c.font_ !== r.f) { c.font = r.f; c.font_ = r.f; } c.fillText(r.s, 0, 0); } y -= gapv; }
  c.setTransform(1, 0, 0, 1, 0, 0);
}
function hatch(c, s, i, M, k, cc, path, R) {
  const D0 = s.pat[s.aux[i]], [a, b, d, e, tx, ty] = M, B = s.bb, x0 = B[i * 4], y0 = B[i * 4 + 1], x1 = B[i * 4 + 2], y1 = B[i * 4 + 3];
  const gapOf = l => Math.abs(l[4] * l[3] - l[5] * l[2]) / (Math.hypot(l[2], l[3]) || 1) * k;
  c.save(); c.beginPath(); path(i);
  if (D0.some(l => gapOf(l) < 3)) { c.globalAlpha = .28; c.fillStyle = cc; c.fill('evenodd'); c.restore(); return; }
  c.clip('evenodd'); c.strokeStyle = cc; c.lineWidth = 1;
  // Chỉ vẽ phần nằm trong màn hình
  const det = a * e - b * d, inv = (X, Y) => [(e * (X - tx) - d * (Y - ty)) / det, (-b * (X - tx) + a * (Y - ty)) / det], co = [inv(R[0], R[1]), inv(R[2], R[1]), inv(R[2], R[3]), inv(R[0], R[3])];
  const lx = Math.max(x0, Math.min(...co.map(q => q[0]))), hx = Math.min(x1, Math.max(...co.map(q => q[0]))), ly = Math.max(y0, Math.min(...co.map(q => q[1]))), hy = Math.min(y1, Math.max(...co.map(q => q[1])));
  for (const l of D0) {
    const [bx, by, ux, uy, ox, oy] = l, ul = Math.hypot(ux, uy), Ux = ux / ul, Uy = uy / ul, dn = ox * -Uy + oy * Ux, du = ox * Ux + oy * Uy; if (!dn) continue;
    let n0 = Infinity, n1 = -Infinity, u0 = Infinity, u1 = -Infinity; for (const [x, y] of [[lx, ly], [hx, ly], [hx, hy], [lx, hy]]) { const q = ((x - bx) * -Uy + (y - by) * Ux) / dn, u = (x - bx) * Ux + (y - by) * Uy; n0 = Math.min(n0, q); n1 = Math.max(n1, q); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    n0 = Math.ceil(n0); n1 = Math.floor(n1); if (n1 - n0 > 1500) continue; const ds = l.slice(6).map(z => z * ul), per = ds.reduce((z, q) => z + Math.abs(q), 0);
    c.setLineDash(per ? ds.map(z => Math.max(Math.abs(z) * k, .8)) : []); c.beginPath();
    for (let q = n0; q <= n1; q++) { const sx = bx + ox * q, sy = by + oy * q, base = du * q; let f = u0 - base, t = u1 - base; if (per) f = Math.floor(f / per) * per; const X0 = sx + Ux * f, Y0 = sy + Uy * f, X1 = sx + Ux * t, Y1 = sy + Uy * t; c.moveTo(a * X0 + d * Y0 + tx, b * X0 + e * Y0 + ty); c.lineTo(a * X1 + d * Y1 + tx, b * X1 + e * Y1 + ty); }
    c.stroke();
  }
  c.restore();
}
const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
function vpM(v, mo) { const c = Math.cos(v.r) * v.k, s = Math.sin(v.r) * v.k, x = mo.ox - v.tx, y = mo.oy - v.ty; return [c, s, -s, c, v.x - v.dx * v.k + c * x - s * y, v.y - v.dy * v.k + s * x + c * y]; }
// Hai canvas thay phiên: một đang hiện, một vẽ ngầm. Mỗi canvas rộng hơn màn hình để khi kéo không bị hở mép.
// Lúc kéo/phóng chỉ đổi CSS transform (GPU xử lý) nên không phải vẽ lại từng khung hình.
const PADV = .25, ptr = new Map(), mk = id => { const e = $(id); return { e, c: e.getContext('2d', { alpha: false }), V: null, w: 0, h: 0 }; };
let front = mk('cv'), back = mk('cv2'), job = null, tm = 0, raf = 0, cost = 0, anim = null;
const busy = () => ptr.size > 0 || !!anim, same = (a, b) => a.x === b.x && a.y === b.y && a.k === b.k;
function place(L) { // Đặt ảnh đã vẽ theo khung nhìn hiện tại
  if (L.V) L.e.style.transform = `translate3d(${(W - L.w) / 2 + (L.V.x - V.x) * V.k}px,${(H - L.h) / 2 - (L.V.y - V.y) * V.k}px,0) scale(${V.k / L.V.k})`;
}
function* frame(c, v, w, h, d) {
  const R = [0, 0, c.canvas.width, c.canvas.height], M = [v.k * d, 0, 0, -v.k * d, (w / 2 - v.x * v.k) * d, (h / 2 + v.y * v.k) * d]; c.globalAlpha = 1; c.fillStyle = opt.bg === 'w' ? '#fff' : '#000'; c.fillRect(...R); if (!sp) return;
  for (const p of sp.vps) { const X = M[0] * (p.x - p.w / 2) + M[4], Y = M[3] * (p.y + p.h / 2) + M[5], a = p.w * M[0], b = p.h * M[0]; if (X > R[2] || Y > R[3] || X + a < 0 || Y + b < 0) continue; const r = [Math.max(0, X), Math.max(0, Y), Math.min(R[2], X + a), Math.min(R[3], Y + b)]; c.save(); c.beginPath(); if (p.clip) for (let i = 0; i < p.clip.length; i += 2) c.lineTo(M[0] * p.clip[i] + M[4], M[3] * p.clip[i + 1] + M[5]); else c.rect(X, Y, a, b); c.clip(); yield* draw(c, doc.spaces[0], mul(M, vpM(p, doc.spaces[0])), r, p.fz); c.restore(); c.font_ = null; }
  yield* draw(c, sp, M, R);
}
const chn = new MessageChannel(), kick = () => chn.port2.postMessage(0);
function start() { // Bắt đầu vẽ ngầm cho khung nhìn hiện tại
  const d = Math.min(devicePixelRatio || 1, sp && sp.kind.length > 60000 ? 2 : 2.5), w = Math.round(W * (1 + 2 * PADV)), h = Math.round(H * (1 + 2 * PADV)), pw = Math.round(w * d), ph = Math.round(h * d), L = back;
  if (L.e.width !== pw || L.e.height !== ph) { L.e.width = pw; L.e.height = ph; L.e.style.width = w + 'px'; L.e.style.height = h + 'px'; } L.w = w; L.h = h; L.V = null;
  L.c.restore(); L.c.setTransform(1, 0, 0, 1, 0, 0); const idle = !job; job = { V: { ...V }, L, it: null, cost: 0 }; job.it = frame(L.c, job.V, w, h, d); if (idle) kick();
}
function slice() { // Vẽ từng lát ngắn; đang chạm tay thì lát ngắn hơn để không giành việc với cử chỉ
  const q = job; if (!q) return; const t = performance.now(), lim = busy() ? 5 : 12; let r; do r = q.it.next(); while (!r.done && performance.now() - t < lim); q.cost += performance.now() - t;
  if (!r.done) return void (busy() ? requestAnimationFrame(kick) : kick());
  job = null; cost = q.cost; q.L.V = q.V; place(q.L); q.L.e.style.zIndex = 1; q.L.e.style.visibility = 'visible'; back = front; back.e.style.zIndex = 0; front = q.L; stage.style.background = opt.bg === 'w' ? '#fff' : '#000'; over();
  if (busy() ? worn() : !same(V, q.V)) later();
}
chn.port1.onmessage = slice;
function render() { clearTimeout(tm); tm = 0; if (W > 1) start(); } // Nội dung đổi: vẽ lại ngay
function later(now) { if (now) { clearTimeout(tm); tm = 0; } if (!tm) tm = setTimeout(() => { tm = 0; if (!job && !(front.V && same(V, front.V))) start(); }, now ? 20 : Math.min(400, 60 + cost * 2)); }
function moved() { if (!raf) raf = requestAnimationFrame(tick); }
function tick() {
  raf = 0; if (anim) anim(); place(front); over(); if (anim) moved();
  if (job) { const f = V.k / job.V.k; if (f > 2.5 || f < .4 || Math.abs(V.x - job.V.x) * V.k > W * .6 || Math.abs(V.y - job.V.y) * V.k > H * .6) start(); } else if (!front.V || (busy() ? worn() : !same(V, front.V))) later();
}
// Đang kéo/phóng: chỉ vẽ lại khi ảnh sắp hở mép hoặc đã phóng quá nhiều
function worn() { const L = front, f = V.k / L.V.k, m = 24; return f > 1.8 || Math.abs(V.x - L.V.x) * V.k > (L.w * f - W) / 2 - m || Math.abs(V.y - L.V.y) * V.k > (L.h * f - H) / 2 - m; }
const w2s = (x, y) => [W / 2 + (x - V.x) * V.k, H / 2 - (y - V.y) * V.k], s2w = (x, y) => [V.x + (x - W / 2) / V.k, V.y - (y - H / 2) / V.k];

let ovd = true, selK = '', selI = [];
function over() { // Lớp phủ: nét đo, đối tượng đang chọn, vị trí tìm thấy
  const has = !!(sel.length || mark || (tool === 'mea' && pts.length)); if (!has && !ovd) return; o.setTransform(D, 0, 0, D, 0, 0); o.clearRect(0, 0, W, H); ovd = has; if (!sp || !has) return; o.lineJoin = 'round';
  if (sel.length) { o.strokeStyle = '#ff3b9a'; o.lineWidth = 3; o.beginPath(); const kk = doc.spaces.indexOf(sp) + ':' + sel.join(); if (kk !== selK || selI.d !== doc) { const S = new Set(sel); selK = kk; selI = []; selI.d = doc; for (let i = 0; i < sp.kind.length && selI.length < 2e4; i++) if (S.has(sp.ent[i])) selI.push(i); } for (const i of selI) { const q = sp.kind[i]; if (q === 5) continue; if (q === 2) { const e = tbox(sp, i); e.forEach((r, j) => { const z = w2s(...r); j ? o.lineTo(...z) : o.moveTo(...z); }); o.closePath(); continue; } for (let j = sp.st[i], up = 1; j < sp.st[i + 1]; j += 2) { if (sp.pts[j] !== sp.pts[j]) { up = 1; continue; } const z = w2s(sp.pts[j], sp.pts[j + 1]); up ? o.moveTo(...z) : o.lineTo(...z); up = 0; } } o.stroke(); }
  if (mark) { const z = w2s(...mark); o.strokeStyle = '#ff3b9a'; o.lineWidth = 3; o.beginPath(); o.arc(...z, 26, 0, 7); o.stroke(); }
  if (tool === 'mea' && pts.length) {
    const P = pts.map(p => w2s(p.x, p.y)); o.beginPath(); P.forEach((z, i) => i ? o.lineTo(...z) : o.moveTo(...z)); if (mode === 'area' && P.length > 2) { o.closePath(); o.fillStyle = '#d8232a44'; o.fill(); }
    if (mode !== 'xy') for (const [c, w] of [['#fff', 5], ['#d8232a', 2.5]]) { o.strokeStyle = c; o.lineWidth = w; o.stroke(); }
    if (mode === 'rad' && pts.length === 3) { const q = circ(); if (q) { const z = w2s(q.x, q.y); o.setLineDash([6, 5]); o.beginPath(); o.arc(...z, q.r0 * V.k, 0, 7); o.stroke(); o.setLineDash([]); } }
    o.font = '700 13px system-ui,sans-serif'; P.forEach((z, i) => { o.beginPath(); o.arc(...z, 6, 0, 7); o.fillStyle = '#d8232a'; o.fill(); o.strokeStyle = '#fff'; o.lineWidth = 2; o.stroke(); if (P.length > 1 || mode === 'xy') { o.lineWidth = 4; o.strokeStyle = '#fff'; o.strokeText(i + 1, z[0] + 9, z[1] - 8); o.fillStyle = '#d8232a'; o.fillText(i + 1, z[0] + 9, z[1] - 8); } });
  }
}
function tbox(s, i) { const p = s.pts, j = s.st[i], t = s.txt[s.aux[i]], L = lines(t), gv = 1.667 * (t.ls || 1), w = t.fit || Math.max(...L.map(l => l.w)), h = (L.length - 1) * gv + 1, x = -t.ha * w / 2, top = t.m ? (t.va === 3 ? 0 : t.va === 2 ? h / 2 : h) : (t.va === 3 ? 0 : t.va === 2 ? .5 : 1), q = (u, v) => [p[j] + p[j + 2] * u + p[j + 4] * v, p[j + 1] + p[j + 3] * u + p[j + 5] * v]; return [q(x, top), q(x + w, top), q(x + w, top - h), q(x, top - h)]; }

// ---------- Chọn và bắt điểm ----------
const shown = i => { const L = doc.layers; return L[sp.lay[i]].on && !L[sp.lay[i]].fz && !L[sp.pl[i]].fz; };
function near(x, y, r) { // Đối tượng gần điểm chạm nhất
  let best = r, hit = -1, at = null, fill = -1, fa = Infinity; const p = sp.pts, B = sp.bb;
  for (let i = 0; i < sp.kind.length; i++) {
    if (!shown(i) || x < B[i*4] - r || x > B[i*4+2] + r || y < B[i*4+1] - r || y > B[i*4+3] + r) continue; const q = sp.kind[i];
    if (q === 2) { const b = tbox(sp, i); if (inside(b, x, y)) { best = 0; hit = i; } continue; }
    if (q === 3) { const d = Math.hypot(p[sp.st[i]] - x, p[sp.st[i] + 1] - y); if (d < best) { best = d; hit = i; at = [p[sp.st[i]], p[sp.st[i] + 1]]; } continue; }
    let ins = false; for (let j = sp.st[i], e = sp.st[i + 1] - 2; j < e; j += 2) { const a = p[j], b = p[j+1], c = p[j+2], d = p[j+3]; if (a !== a || c !== c) continue; const ux = c - a, uy = d - b, l = ux*ux + uy*uy, t = l ? Math.max(0, Math.min(1, ((x-a)*ux + (y-b)*uy) / l)) : 0, X = a + ux*t, Y = b + uy*t, z = Math.hypot(X - x, Y - y); if (z < best) { best = z; hit = i; at = [X, Y]; } if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) ins = !ins; }
    if ((q === 1 || q === 4) && ins) { const ar = (B[i*4+2]-B[i*4]) * (B[i*4+3]-B[i*4+1]); if (ar < fa) { fa = ar; fill = i; } }
  }
  return { i: hit >= 0 ? hit : fill, at };
}
const inside = (v, x, y) => { let r = false; for (let i = 0, j = v.length - 1; i < v.length; j = i++) if ((v[i][1] > y) !== (v[j][1] > y) && x < (v[j][0] - v[i][0]) * (y - v[i][1]) / (v[j][1] - v[i][1]) + v[i][0]) r = !r; return r; };
const SNN = ['đầu mút', 'điểm giữa', 'tâm'];
function snap(x, y) {
  if (opt.sn === '1' ) { const r = 24 / V.k, S = sp.snap; let b = r, h = -1; for (let i = 0; i < S.length; i += 5) { const dx = Math.abs(S[i] - x); if (dx > r) continue; const d = Math.hypot(dx, S[i+1] - y) * (S[i+2] ? 1.25 : 1); if (d < b && shown(Math.min(S[i+4], sp.kind.length - 1))) { b = d; h = i; } } if (h >= 0) return { x: S[h], y: S[h+1], n: SNN[S[h+2]] }; const q = near(x, y, 14 / V.k); if (q.at) return { x: q.at[0], y: q.at[1], n: 'trên nét' }; }
  return { x, y, n: 'tự do' };
}
function tap(px, py) {
  if (!sp) return; const [x, y] = s2w(px, py); mark = null;
  if (tool === 'mea') { if (mode === 'rad' && pts.length >= 3) pts = []; pts.push(snap(x, y)); measure(); }
  else if (tool === 'sel') { const h = near(x, y, 16 / V.k); if (h.i >= 0) { const e = sp.ent[h.i], j = sel.indexOf(e); j >= 0 ? sel.splice(j, 1) : sel.push(e); } picked(); }
  over();
}

// ---------- Kết quả đo ----------
const K = () => { const u = sp === doc.spaces[0] ? +opt.un : .001; return [num(opt.kx) * u, num(opt.ky) * u]; }; // Layout luôn tính theo mm giấy
function circ() { const [kx, ky] = K(), q = pts.map(p => [p.x * kx, p.y * ky]), f = q => { const [[a, b], [c, d], [e, h]] = q, D = 2 * (a * (d - h) + c * (h - b) + e * (b - d)); if (Math.abs(D) < 1e-9) return null; const A = a*a+b*b, B = c*c+d*d, C = e*e+h*h, x = (A*(d-h)+B*(h-b)+C*(b-d))/D, y = (A*(e-c)+B*(a-e)+C*(c-a))/D; return [x, y, Math.hypot(a - x, b - y)]; }; const o0 = pts[0], z = f(q.map(p => [p[0] - q[0][0], p[1] - q[0][1]])), w = f(pts.map(p => [p.x - o0.x, p.y - o0.y])); return z && { r: z[2], x: w[0] + o0.x, y: w[1] + o0.y, r0: w[2] }; }
function measure() {
  const [kx, ky] = K(), n = pts.length, seg = pts.slice(1).map((p, i) => { const dx = (p.x - pts[i].x) * kx, dy = (p.y - pts[i].y) * ky; return { dx, dy, l: Math.hypot(dx, dy) }; }), sum = seg.reduce((a, b) => a + b.l, 0), last = seg[seg.length - 1];
  let B = '', T = ''; const hint = { len: 'Chạm vào điểm đầu', area: 'Chạm lần lượt các đỉnh', xy: 'Chạm vào điểm cần lấy tọa độ', rad: 'Chạm 3 điểm trên đường cong' }[mode];
  if (!n) { B = hint; T = 'Kéo để di chuyển, chụm hai ngón để phóng. Điểm tự bắt vào đầu mút, điểm giữa, tâm.'; }
  else if (mode === 'xy') { const p = pts[n - 1]; B = 'X ' + nf(p.x + sp.ox) + '\nY ' + nf(p.y + sp.oy); T = `Điểm ${n}, bắt ${p.n}. X, Y theo trục AutoCAD (hệ VN-2000: X là hướng Đông, Y là hướng Bắc).`; }
  else if (n < 2) { B = 'Chạm điểm tiếp theo'; T = `Điểm 1: bắt ${pts[0].n}`; }
  else if (mode === 'len') { B = nf(sum) + ' m'; const i = Math.abs(last.dx) > 1e-9 ? last.dy / Math.abs(last.dx) * 100 : null; T = `${n > 2 ? 'Đoạn cuối ' + nf(last.l) + ' m\n' : ''}ΔX ${nf(last.dx)} m, ΔY ${nf(last.dy)} m\n${i === null ? 'Thẳng đứng' : 'Dốc ' + nf(i, 2) + ' %' + (Math.abs(last.dy) > 1e-9 ? ' (1:' + nf(Math.abs(last.dx / last.dy), 2) + ')' : '')}`; }
  else if (mode === 'area') { let a = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % n]; a += (p.x - pts[0].x) * (q.y - pts[0].y) - (q.x - pts[0].x) * (p.y - pts[0].y); }); const z = pts[0], e = pts[n - 1]; B = nf(Math.abs(a) / 2 * kx * ky) + ' m²'; T = `Chu vi ${nf(sum + Math.hypot((z.x - e.x) * kx, (z.y - e.y) * ky))} m, ${n} đỉnh`; }
  else { if (n < 3) { B = 'Chạm điểm thứ ba'; } else { const c = circ(); B = c ? 'R ' + nf(c.r) + ' m' : 'Ba điểm thẳng hàng'; T = c ? `Dây cung giữa hai điểm xa nhất ${nf(Math.max(...[[0, 1], [1, 2], [0, 2]].map(([i, j]) => Math.hypot((pts[j].x - pts[i].x) * kx, (pts[j].y - pts[i].y) * ky))))} m` : ''; } }
  if (kx !== ky && n) T += '\nĐang áp hệ số ngang và đứng khác nhau.'; if (sp !== doc.spaces[0] && n) T += '\nĐo trên layout là kích thước giấy. Muốn đo thực địa, chuyển sang Model.';
  $('big').textContent = B; $('big').style.whiteSpace = 'pre-line'; $('det').textContent = T;
}
const TN = { LINE: 'Đoạn thẳng', LWPOLYLINE: 'Đa tuyến', POLYLINE2D: 'Đa tuyến', POLYLINE3D: 'Đa tuyến 3D', ARC: 'Cung tròn', CIRCLE: 'Đường tròn', ELLIPSE: 'Elip', SPLINE: 'Spline', TEXT: 'Chữ', MTEXT: 'Chữ nhiều dòng', INSERT: 'Block', ACAD_PROXY_ENTITY: 'Đối tượng riêng', HATCH: 'Mặt cắt vật liệu', DIMENSION: 'Kích thước', POINT: 'Điểm', SOLID: 'Solid', LEADER: 'Đường dẫn', MULTILEADER: 'Đường dẫn', ACAD_TABLE: 'Bảng', MLINE: 'Mline' };
function picked() {
  const E = sel.map(i => sp.ents[i]), u = sp === doc.spaces[0] ? +opt.un : .001; let B, T = '';
  if (!E.length) { B = 'Chạm vào đối tượng'; T = 'Chạm thêm đối tượng khác để cộng dồn chiều dài và diện tích. Chạm lại để bỏ chọn.'; }
  else if (E.length === 1) { const e = E[0], r = [...new Set((e.rs || []).map(q => nf(q * u, 2)))]; B = e.len ? nf(e.len * u) + ' m' : TN[e.t] || e.t; T = [`${TN[e.t] || e.t}, lớp ${doc.layers[e.l].name}`, e.b && 'Tên block: ' + e.b, e.pat && 'Mẫu: ' + e.pat, r.length && 'R = ' + r.slice(0, 8).join('; ') + ' m', e.ang && 'Góc ở tâm ' + nf(e.ang * 180 / Math.PI, 4) + '°', e.area && 'Diện tích ' + nf(e.area * u * u) + ' m²', e.z?.some(q => q) && 'Cao độ Z: ' + e.z.map(q => nf(q)).join(' → '), e.dim && 'Khoảng cách gốc ' + nf(e.dim * u), e.txt >= 0 && sp.txt[e.txt] && (lines(sp.txt[e.txt]), sp.txt[e.txt].P)].filter(Boolean).join('\n'); }
  else { const L = E.reduce((a, e) => a + (e.len || 0), 0) * u, A = E.reduce((a, e) => a + (e.area || 0), 0) * u * u; B = 'Tổng ' + nf(L) + ' m'; T = `${E.length} đối tượng${A ? '\nTổng diện tích đường kín ' + nf(A) + ' m²' : ''}`; const c = {}; E.forEach(e => c[TN[e.t] || e.t] = (c[TN[e.t] || e.t] || 0) + 1); T += '\n' + Object.entries(c).map(([k, v]) => v + ' ' + k.toLowerCase()).join(', '); }
  $('big').textContent = B; $('det').textContent = T;
}
const MO = [['len', 'Dài'], ['area', 'Diện tích'], ['xy', 'Tọa độ'], ['rad', 'Bán kính']];
$('modes').innerHTML = MO.map(([k, t]) => `<button data-m="${k}">${t}</button>`).join('');
function setTool(t) { tool = t; $('panel').hidden = !t; $('modes').parentNode.hidden = t !== 'mea'; $('undo').textContent = t === 'sel' ? 'Bỏ chọn cuối' : 'Bỏ điểm cuối'; document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', b.dataset.n === t)); document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === mode)); if (t !== 'sel') sel = []; if (sp && t === 'mea') measure(); if (sp && t === 'sel') picked(); size(); }
$('modes').onclick = e => { const m = e.target.dataset.m; if (m) { mode = m; pts = []; setTool('mea'); over(); } };
$('undo').onclick = () => { if (tool === 'sel') { sel.pop(); picked(); } else { pts.pop(); measure(); } over(); };
$('clr').onclick = () => { pts = []; sel = []; tool === 'sel' ? picked() : measure(); over(); };
$('copy').onclick = async () => { let s = $('big').textContent + '\n' + $('det').textContent; if (tool === 'mea' && pts.length) s = (mode === 'xy' ? '' : s + '\n') + 'Điểm\tX\tY\n' + pts.map((p, i) => `${i + 1}\t${nf(p.x + sp.ox)}\t${nf(p.y + sp.oy)}`).join('\n'); try { await navigator.clipboard.writeText(s); toast('Đã sao chép'); } catch (_) { toast('Không sao chép được. Hãy nhấn giữ vào kết quả để chọn.'); } };

// ---------- Khung nhìn ----------
function fit() { if (!sp) return; const B = sp.bb, xs = [], ys = [], st = Math.max(1, sp.kind.length / 2e4 | 0); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; const use = i => shown(i) && sp.kind[i] !== 5 && B[i*4] === B[i*4];
  const few = sp.txt.length < 3000, at = i => { if (sp.kind[i] === 2 && few) { const q = tbox(sp, i), X = q.map(r => r[0]), Y = q.map(r => r[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; } return at0(i); }, at0 = i => sp.kind[i] === 2 ? [sp.pts[sp.st[i]], sp.pts[sp.st[i]+1], sp.pts[sp.st[i]], sp.pts[sp.st[i]+1]] : [B[i*4], B[i*4+1], B[i*4+2], B[i*4+3]];
  for (let i = 0; i < sp.kind.length; i++) if (use(i)) { const q = at(i); a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[2]); d = Math.max(d, q[3]); if (i % st === 0) { xs.push((q[0] + q[2]) / 2); ys.push((q[1] + q[3]) / 2); } }
  for (const v of sp.vps) { a = Math.min(a, v.x - v.w / 2); c = Math.max(c, v.x + v.w / 2); b = Math.min(b, v.y - v.h / 2); d = Math.max(d, v.y + v.h / 2); }
  if (!(a <= c)) return; // Bỏ qua vài đối tượng rác nằm rất xa phần chính
  if (xs.length > 40) { xs.sort((p, q) => p - q); ys.sort((p, q) => p - q); const f = (v, q) => v[Math.floor(q * (v.length - 1))], x0 = f(xs, .02), x1 = f(xs, .98), y0 = f(ys, .02), y1 = f(ys, .98), s = Math.max(x1 - x0, y1 - y0); if (s > 0 && Math.max(c - a, d - b) > 25 * s) { a = x0 - s * .1; c = x1 + s * .1; b = y0 - s * .1; d = y1 + s * .1; toast('Có đối tượng nằm rất xa phần chính của bản vẽ, đã bỏ qua khi căn khung nhìn.'); } }
  sp.ext = [a, b, c, d];
  V = { x: (a + c) / 2, y: (b + d) / 2, k: Math.min(W / (c - a || 1), H / (d - b || 1)) * .94 }; FV = { ...V }; render(); }
$('fit').onclick = fit;
let FV = null; // khung nhìn "vừa màn hình" gần nhất
function setFull(on, tapped) { // iPhone không cho web ẩn thanh Safari; Android, iPad và máy tính thì ẩn được
  const was = FV && same(V, FV); document.body.classList.toggle('full', on); $('full').setAttribute('aria-pressed', on); $('full').setAttribute('aria-label', on ? 'Thoát toàn màn hình' : 'Toàn màn hình');
  document.querySelector('meta[name=theme-color]').content = on ? '#000000' : '#00509e';
  if (tapped) { store.set('full', on); const d = document.documentElement; try { if (on) d.requestFullscreen?.()?.catch?.(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); } catch (_) {} }
  size(); if (was) fit();
}
$('full').onclick = () => setFull(!document.body.classList.contains('full'), true);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('full')) setFull(false); });
function size() { const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return; const nd = Math.min(devicePixelRatio || 1, 2.5), w = Math.round(r.width * nd), h = Math.round(r.height * nd); W = r.width; H = r.height; D = nd; if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; ovd = true; place(front); over(); render(); } else over(); }
const ro = new ResizeObserver(size); ro.observe(stage);

// Cử chỉ: một ngón kéo, hai ngón phóng, chạm để chọn, chạm đúp để phóng to
let t0 = null, mv = false, lastTap = 0, tr = [];
const loc = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
ov.addEventListener('pointerdown', e => { anim = null; tr = []; clearTimeout(tm); tm = 0; if (job && front.V && cost > 60) job = null; try { ov.setPointerCapture(e.pointerId); } catch (_) {} ptr.set(e.pointerId, loc(e)); if (ptr.size === 1) { t0 = loc(e); mv = false; } else mv = true; });
ov.addEventListener('pointermove', e => { const p = ptr.get(e.pointerId); if (!p) return; const q = loc(e); if (ptr.size === 1) { if (!mv && Math.hypot(q[0] - t0[0], q[1] - t0[1]) < 8) return; mv = true; V.x -= (q[0] - p[0]) / V.k; V.y += (q[1] - p[1]) / V.k; ptr.set(e.pointerId, q); const n = performance.now(); tr.push([n, ...q]); while (tr.length > 2 && n - tr[0][0] > 90) tr.shift(); moved(); }
  else if (ptr.size === 2) { const r = [...ptr].find(([i]) => i !== e.pointerId)[1], a = Math.hypot(p[0] - r[0], p[1] - r[1]), b = Math.hypot(q[0] - r[0], q[1] - r[1]), m0 = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], m1 = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]; ptr.set(e.pointerId, q); zoom(b / (a || 1), m0, m1); } });
const up = e => { const had = ptr.delete(e.pointerId); if (!had) return; if (ptr.size) { tr = []; return; } if (mv) glide(); else later(true); if (e.type === 'pointercancel') return; if (!mv && !ptr.size) { const p = loc(e), n = Date.now(); if (!tool && n - lastTap < 320) { zoomTo(2.5, p); lastTap = 0; } else { lastTap = n; tap(...p); } } };
ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
ov.addEventListener('wheel', e => { e.preventDefault(); const p = loc(e); zoom(Math.exp(-e.deltaY * .0016), p, p); }, { passive: false });
function zoom(f, a, b) { const [x, y] = s2w(...a); V.k = Math.max(1e-7, Math.min(1e6, V.k * f)); V.x = x - (b[0] - W / 2) / V.k; V.y = y + (b[1] - H / 2) / V.k; moved(); }
// Trượt theo đà khi nhấc tay
function glide() {
  const a = tr[0], b = tr[tr.length - 1], n = performance.now(); if (!a || a === b || n - b[0] > 60) return later(true);
  const dt = Math.max(8, b[0] - a[0]); let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt, l = n; const v = Math.hypot(vx, vy); if (v < .15) return later(true); if (v > 2.5) { vx *= 2.5 / v; vy *= 2.5 / v; }
  anim = () => { const t = performance.now(), d = Math.min(40, t - l); l = t; V.x -= vx * d / V.k; V.y += vy * d / V.k; const q = Math.exp(-d / 260); vx *= q; vy *= q; const E = sp?.ext; if (E) { if ((V.x < E[0] && vx > 0) || (V.x > E[2] && vx < 0)) vx = 0; if ((V.y < E[1] && vy < 0) || (V.y > E[3] && vy > 0)) vy = 0; } if (Math.hypot(vx, vy) < .02) { anim = null; later(true); } }; moved();
}
function zoomTo(f, p) { const t0 = performance.now(); let done = 1; anim = () => { const u = Math.min(1, (performance.now() - t0) / 220), z = Math.pow(f, 1 - (1 - u) ** 3); if (u >= 1) anim = null; zoom(z / done, p, p); done = z; if (!anim) later(true); }; moved(); }
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault());

// ---------- Bảng nổi ----------
let sheet = null; const show = id => { if (sheet) sheet.hidden = true; sheet = id ? $('s-' + id) : null; if (sheet) sheet.hidden = false; $('shade').hidden = !sheet; };
$('shade').onclick = () => show(); document.addEventListener('click', e => { if (e.target.closest('[data-x]')) show(); }); document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!sheet && document.body.classList.contains('full')) setFull(false, true); show(); } });
let tt; function toast(s) { $('toast').textContent = s; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 5000); }
document.querySelector('nav').onclick = e => { const n = e.target.closest('button')?.dataset.n; if (!n) return; if (n === 'mea' || n === 'sel') { pts = []; return setTool(tool === n ? '' : n); } if (n === 'open') recents(); if (n === 'lay') { $('lq').value = ''; layers(); } if (n === 'find') find(); show(n); };
function layers() { if (!doc) return; const q = $('lq').value.toLowerCase(); $('ll').innerHTML = doc.layers.map((l, i) => ({ l, i })).filter(({ l }) => l.name.toLowerCase().includes(q)).sort((a, b) => a.l.name.localeCompare(b.l.name, 'vi', { numeric: true })).map(({ l, i }) => `<label class="it"><i class="sw" style="background:${l.col < 0 ? '#888' : css(l.col)}"></i><span>${esc(l.name)}<small>${l.n.toLocaleString('vi-VN')} nét</small></span><input type="checkbox" data-l="${i}" ${l.on && !l.fz ? 'checked' : ''}></label>`).join('') || '<p>Không có lớp nào khớp.</p>'; }
$('lq').oninput = layers; $('ll').onchange = e => { const l = doc.layers[e.target.dataset.l]; l.on = e.target.checked; if (l.on) l.fz = false; render(); };
const all = f => () => { doc?.layers.forEach(f); layers(); render(); }; $('lon').onclick = all(l => { l.on = true; l.fz = false; }); $('loff').onclick = all(l => l.on = false); $('lres').onclick = all(l => { l.on = l.on0; l.fz = l.fz0; });
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); let hits = [];
function find() { const q = plain($('fq').value.trim()); hits = []; if (!sp) return; if (q) for (let i = 0; i < sp.kind.length && hits.length < 200; i++) if (sp.kind[i] === 2) { const t = sp.txt[sp.aux[i]]; lines(t); if (plain(t.P).includes(q)) hits.push(i); } $('fl').innerHTML = hits.map((i, j) => `<button class="it" data-h="${j}"><span>${esc(sp.txt[sp.aux[i]].P.slice(0, 140))}<small>Lớp ${esc(doc.layers[sp.lay[i]].name)}</small></span></button>`).join('') || (q ? '<p>Không tìm thấy trong không gian đang xem.</p>' : '<p style="color:var(--dim)">Gõ có dấu hoặc không dấu đều được.</p>'); }
$('fq').oninput = find; $('fl').onclick = e => { const b = e.target.closest('[data-h]'); if (!b) return; const i = hits[b.dataset.h], q = tbox(sp, i), h = Math.hypot(sp.pts[sp.st[i] + 4], sp.pts[sp.st[i] + 5]); document.activeElement?.blur(); mark = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]; V = { x: mark[0], y: mark[1], k: 16 / h }; const l = doc.layers[sp.lay[i]]; if (!l.on || l.fz) { l.on = true; l.fz = false; } show(); render(); };
for (const k of ['bg', 'enc', 'un', 'kx', 'ky', 'sn']) { const e = $('o-' + k); e.value = opt[k]; e.onchange = () => { opt[k] = e.value; if (k[0] === 'k') { opt[k] = String(num(e.value)); e.value = opt[k].replace('.', ','); } store.set('opt', opt); if (tool === 'mea') measure(); if (tool === 'sel') picked(); render(); }; if (k[0] === 'k') e.value = opt[k].replace('.', ','); }
$('bInfo').onclick = () => { if (!doc) return show('open'); const V0 = { AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' }, r = [['Tệp', name], ['Định dạng', doc.ver === 'DXF' ? 'DXF' : 'DWG ' + (V0[doc.ver] || doc.ver)], ['Số lớp', doc.layers.length], ['Số đối tượng Model', doc.spaces[0].ents.length.toLocaleString('vi-VN')], ['Số layout', doc.spaces.length - 1], ['Khung nhìn trong các layout', doc.spaces.reduce((a, s) => a + s.vps.length, 0)], ...(doc.prox ? [['Đối tượng riêng vẽ theo hình đại diện', doc.prox.toLocaleString('vi-VN')]] : []), ...doc.xrefs.map(x => ['Xref chưa kèm theo', x])], m = Object.entries(doc.miss); $('inf').innerHTML = r.map(([a, b]) => `<div class="it"><span><small>${esc(a)}</small>${esc(b)}</span></div>`).join('') + (m.length ? `<h2 style="font-size:16px;color:var(--red)">Chưa hiển thị được</h2>` + m.map(([a, b]) => `<div class="it"><span>${esc(a)}</span><b>${b}</b></div>`).join('') + '<p style="font-size:14px">Trên AutoCAD, hãy xuất bản sao sang đối tượng thường (lệnh EXPORTTOAUTOCAD hoặc phá khối) rồi mở lại.</p>' : '<p>Mọi đối tượng đều đã được hiển thị.</p>'); show('info'); };

// ---------- Tệp gần đây (IndexedDB trên máy) ----------
const idb = (f, db = 'cad') => new Promise((ok, no) => { try { const r = indexedDB.open(db, 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'name' }); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('f', 'readwrite'), q = f(t.objectStore('f')); t.oncomplete = () => { ok(q?.result); r.result.close(); }; t.onerror = t.onabort = () => no(t.error); }; } catch (e) { no(e); } });
const index = () => store.get('files', []);
async function keep(n, buf) { if (buf.byteLength > 60e6) return; try { await idb(s => s.put({ name: n, buf })); let l = [{ n, s: buf.byteLength, t: Date.now() }, ...index().filter(f => f.n !== n)]; for (const f of l.slice(8)) await idb(s => s.delete(f.n)); store.set('files', l.slice(0, 8)); } catch (_) {} }
function recents() { $('rec').innerHTML = index().map((f, i) => `<div class="it"><button data-r="${i}" style="flex:1;text-align:left;padding:0;overflow-wrap:anywhere">${esc(f.n)}<small>${nf(f.s / 1048576, 2)} MB, ${new Date(f.t).toLocaleDateString('vi-VN')}</small></button><button class="b" data-d="${i}" aria-label="Xóa ${esc(f.n)}">Xóa</button></div>`).join('') + '<button class="it" data-s><span>Bản vẽ mẫu<small>Bình đồ và trắc ngang tự sinh để xem thử</small></span></button>'; }
$('rec').onclick = async e => { const b = e.target.closest('button'); if (!b) return; const f = index(); if ('s' in b.dataset) return sample(); if (b.dataset.d) { const x = f.splice(b.dataset.d, 1)[0]; store.set('files', f); try { await idb(s => s.delete(x.n)); } catch (_) {} return recents(); } const x = f[b.dataset.r]; try { const r = await idb(s => s.get(x.n)); if (!r) throw 0; load(r.buf, x.n); } catch (_) { toast('Không còn tệp này trong máy, hãy chọn lại.'); show('open'); } };
$('pick').onclick = () => $('file').click();
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); };
// Nhận tệp do phím tắt (Shortcuts) chép vào bộ nhớ tạm dưới dạng Base64
function fromText(s) {
  const b = s.replace(/^data:[^,]*,/, '').replace(/\s+/g, ''); if (b.length < 40 || !/^[A-Za-z0-9+/]+=*$/.test(b)) return false;
  let r; try { r = atob(b); } catch (_) { return false; }
  if (!/^AC\d{4}|^PK\x03\x04/.test(r) && !/^(\xef\xbb\xbf)?\s*((0|999)\s|<\?xml|<kml)|^AutoCAD Binary DXF/.test(r.slice(0, 40))) return false;
  const u = new Uint8Array(r.length); for (let i = 0; i < u.length; i++) u[i] = r.charCodeAt(i);
  const t = new Date(), z = n => String(n).padStart(2, '0'); load(u.buffer, `Bản vẽ nhận ${z(t.getHours())}.${z(t.getMinutes())} ngày ${z(t.getDate())}-${z(t.getMonth() + 1)}`, true); return true;
}
// Tệp gửi kèm ngay trong địa chỉ (#f=Base64), dùng cho phím tắt mở thẳng bản vẽ
const fromHash = () => {
  const m = location.hash.match(/^#(?:n=([^&]*)&)?f=/); if (!m) return false; let s = location.hash.slice(m[0].length); try { s = decodeURIComponent(s); } catch (_) {}
  const n = m[1] ? +decodeURIComponent(m[1]).replace(/\D/g, '') : 0; history.replaceState(null, '', location.pathname);
  // Thiếu ký tự nghĩa là địa chỉ đã bị cắt: không mở bản vẽ dở dang mà chuyển sang cách dán
  s = s.replace(/\s+/g, ''); const L = s.length;
  // Phím tắt có thể đếm cả dấu xuống dòng (mỗi 64 hoặc 76 ký tự), và iPhone có thể bỏ dấu "=" ở cuối
  const full = l => n === l || [64, 76].some(w => [Math.floor((l - 1) / w), Math.ceil(l / w)].some(b => n === l + b || n === l + 2 * b));
  const pad = (4 - L % 4) % 4, ok = !n || full(L) || (pad && pad < 3 && full(L + pad)); if (ok) s += '='.repeat(pad % 3);
  const k = v => v.toLocaleString('vi-VN');
  if (ok && fromText(s)) setFull(store.get('full', true)); else receive(true, !L ? 'Mã A: địa chỉ không kèm dữ liệu' + (n ? ` (cần ${k(n)} ký tự).` : '.') : ok ? `Mã B: dữ liệu ${k(L)} ký tự không phải DWG hoặc DXF.` : `Mã C: iPhone chỉ chuyển ${k(L)} trong ${k(n)} ký tự.`);
  return true;
};
// Ứng dụng iPhone gọi hàm này khi người dùng mở tệp từ Zalo, Tệp, Mail...
self.openNative = async (url, n) => { try { load(await (await fetch(url)).arrayBuffer(), n, true); } catch (_) { toast('Không đọc được tệp ' + n); } };
const noPaste = 'Bộ nhớ tạm chưa có bản vẽ. Hãy chia sẻ file DWG sang phím tắt trước, rồi bấm lại nút này.';
$('guide').onclick = () => show('guide');
// Màn hình nhận bản vẽ: iPhone chỉ cho đọc bộ nhớ tạm sau một lần chạm
const receive = (on, why) => { $('recv').hidden = !on; $('why').textContent = why || 'Mã D: phím tắt cũ, hoặc tệp lớn hơn 6 MB.'; if (on) show(); else if (location.hash === '#dan') history.replaceState(null, '', location.pathname); };
let recvNo = 0; // chưa bấm Dán hai lần liền thì thoát màn hình này
$('recv').onclick = async () => { let s; const F = store.get('full', true); try { s = await navigator.clipboard.readText(); } catch (_) { if (!recvNo++) return; s = ''; } recvNo = 0; receive(false); if (fromText(s)) setFull(F); else { toast(noPaste); if (!doc) sample(); recents(); show('open'); } };
$('paste').onclick = async () => { let s; try { s = await navigator.clipboard.readText(); } catch (_) { return toast('Chưa được phép đọc bộ nhớ tạm. Bấm lại nút này, rồi chọn Dán.'); } if (!fromText(s)) toast(noPaste); };
document.addEventListener('paste', e => { if (/INPUT|TEXTAREA/.test(e.target.tagName)) return; const f = e.clipboardData?.files?.[0]; if (f) take(f); else if (fromText(e.clipboardData?.getData('text') || '')) e.preventDefault(); });
const byHash = () => { if (fromHash()) return; if (location.hash === '#dan') receive(true); }; addEventListener('hashchange', byHash);
async function take(f) { try { const b = await f.arrayBuffer(); load(b, f.name, true); } catch (_) { toast('Không đọc được tệp. Nếu tệp ở iCloud, hãy tải về máy trước.'); } }
stage.addEventListener('dragover', e => e.preventDefault()); stage.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
const sample = () => load(new TextEncoder().encode(self.SAMPLE_DXF).buffer, 'Bản vẽ mẫu');

// ---------- Nạp bản vẽ ----------
let wk = null, warm = null;
const prep = () => { if (!warm && !wk) try { warm = new Worker('worker.js'); warm.onerror = () => { warm = null; }; warm.postMessage({ warm: 1 }); } catch (_) { warm = null; } }; // Nạp sẵn bộ đọc để lần mở tệp sau nhanh hơn
// Tệp KMZ, KML (tệp nén PK hoặc XML): chuyển sang ứng dụng xem bản đồ trong thư mục kmz
const isMap = buf => { const s = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(80, buf.byteLength))); return s.startsWith('PK\x03\x04') || /^(\xef\xbb\xbf|\xff\xfe|\xfe\xff)?\s*<(\?xml|kml)/.test(s.replace(/\0/g, '')); };
async function toMap(buf, n) { show(); try { await idb(s => s.put({ name: '#nhan', n: n.replace(/^Bản vẽ nhận/, 'KMZ nhận'), buf }), 'kmz'); location.href = 'kmz/#nhan'; } catch (_) { toast('Không chuyển được tệp sang ứng dụng xem bản đồ. Hãy mở Linh_KMZ rồi chọn tệp.'); } }
function load(buf, n, save) {
  if (!self.NATIVE && isMap(buf)) return toMap(buf, n);
  show(); $('wait').hidden = false; $('wt').textContent = 'Đang chuẩn bị'; if (wk) wk.terminate();
  const fail = m => { $('wait').hidden = true; wk?.terminate(); wk = null; toast(m); };
  try { wk = warm || new Worker('worker.js'); warm = null; } catch (_) { return fail('Trình duyệt không cho chạy bộ đọc bản vẽ.'); }
  wk.onerror = e => { e.preventDefault(); fail('Bộ đọc bản vẽ gặp lỗi. Bản vẽ có thể quá lớn hoặc máy cần iOS 16.4 trở lên.'); };
  wk.onmessage = ({ data: d }) => {
    if (d.step) $('wt').textContent = d.step; if (d.error) fail(d.error);
    if (d.done) { $('wait').hidden = true; wk.terminate(); wk = null; doc = d.done; name = n; doc.layers.forEach(l => { l.on0 = l.on; l.fz0 = l.fz; }); prepEnc(); views = []; sel = []; pts = []; mark = null; $('name').firstChild.data = n; if (save) keep(n, buf);
      $('tabs').innerHTML = doc.spaces.map((s, i) => `<button data-t="${i}">${esc(s.name)}</button>`).join(''); $('tabs').hidden = doc.spaces.length < 2; go(0); const m = Object.values(doc.miss).reduce((a, b) => a + b, 0); $('sub').textContent = m ? `${m.toLocaleString('vi-VN')} đối tượng chưa hiển thị được` : `${doc.spaces[0].ents.length.toLocaleString('vi-VN')} đối tượng`; if (doc.spaces[0].kind.length < 150000) setTimeout(prep, 1500); if (doc.cut) toast('Bản vẽ rất lớn, chỉ hiển thị một phần.'); }
  };
  wk.postMessage({ buf });
}
function go(i) { const k = doc.spaces.indexOf(sp); if (k >= 0) views[k] = V; sp = doc.spaces[i]; pts = []; sel = []; mark = null; document.querySelectorAll('#tabs button').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); setTool(tool); if (views[i]) { V = views[i]; render(); } else fit(); }
$('tabs').onclick = e => { const t = e.target.dataset.t; if (t) go(+t); };
if (store.get('full', false)) setFull(true); size();
if (self.NATIVE) { const n = self.webkit?.messageHandlers?.ready; $('paste').hidden = $('guide').hidden = $('map').hidden = true; $('off').textContent = 'Ứng dụng chạy được khi không có mạng.'; if (!self.HAS_FILE) sample(); n?.postMessage('ready'); }
else if (location.hash === '#dan') { receive(true); prep(); }
else if (!fromHash()) { sample(); if (index().length) { recents(); show('open'); } }
self.__cad = { get s() { return { doc, sp, V, pts, sel, front, job, cost, same: !!front.V && same(V, front.V) }; }, w2s, set(v) { V = v; render(); }, load, setTool, opt, render, lines, vpM };
}
