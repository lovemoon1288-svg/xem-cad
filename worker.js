// Worker: đọc DWG/DXF bằng LibreDWG rồi "trải phẳng" thành các mảng hình học để vẽ nhanh trên canvas.
importScripts('proxy.js', 'libredwg-glue.js', 'libredwg.js', 'libredwg-wasm.js');
const post = (m, t) => self.postMessage(m, t || []);
let lib, pending;

const loadLib = () => pending ||= loadOnce();
async function loadOnce() {
  const bin = Uint8Array.from(atob(self.DWG_WASM_GZ), c => c.charCodeAt(0));
  self.DWG_WASM_GZ = null;
  const raw = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const mod = await self.createModule({ wasmBinary: raw, instantiateWasm(imp, ok) { WebAssembly.instantiate(raw, imp).then(r => ok(r.instance, r.module)); return {}; } });
  lib = self['libredwg-web'].LibreDwg.createByWasmInstance(mod);
  return lib;
}

self.onmessage = async e => {
  if (e.data.warm) { try { await loadLib(); } catch (_) {} return; }
  try {
    post({ step: 'Đang nạp bộ đọc bản vẽ' });
    const l = await loadLib();
    post({ step: 'Đang đọc tệp' });
    const buf = e.data.buf, head = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(6, buf.byteLength)));
    const isDwg = /^AC\d/.test(head);
    if (!isDwg && !/^\s*(0|999)\s|^AutoCA/.test(head)) throw Error('Tệp này không phải DWG hoặc DXF.');
    const p = l.dwg_read_data(buf, isDwg ? 0 : 1);
    if (!p) throw Error('Không đọc được tệp. Hãy lưu lại bản vẽ về định dạng AutoCAD 2013 hoặc 2018 rồi thử lại.');
    post({ step: 'Đang giải mã đối tượng' });
    const { database: db, stats } = l.convertEx(p);
    try { l.dwg_free(p); } catch (_) {}
    post({ step: 'Đang dựng hình' });
    const out = build(db, isDwg ? head : 'DXF');
    if (stats.unknownEntityCount) out.miss['Đối tượng riêng của phần mềm khác'] = (out.miss['Đối tượng riêng của phần mềm khác'] || 0) + stats.unknownEntityCount;
    const tr = [];
    for (const s of out.spaces) for (const k in s) if (ArrayBuffer.isView(s[k])) tr.push(s[k].buffer);
    post({ done: out }, tr);
  } catch (err) {
    const m = String(err && err.message || err);
    post({ error: /memory|OOM|allocation/i.test(m) ? 'Bản vẽ quá lớn so với bộ nhớ của điện thoại.' : m });
  }
};

// ---------- Mảng tự giãn ----------
class Buf {
  constructor(T, n = 1024) { this.T = T; this.a = new T(n); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.T(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  done() { return this.a.slice(0, this.n); }
}
// ---------- Ma trận affine [a,b,c,d,e,f] ----------
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
const TAU = Math.PI * 2, MAXP = 12e6;

function aci(i) { // Bảng màu ACI; -1 = màu 7 (đen/trắng theo nền)
  if (i === 7) return -1;
  const base = { 1: 0xff0000, 2: 0xffff00, 3: 0x00ff00, 4: 0x00ffff, 5: 0x0000ff, 6: 0xff00ff, 8: 0x808080, 9: 0xc0c0c0, 250: 0x333333, 251: 0x505050, 252: 0x696969, 253: 0x828282, 254: 0xbebebe, 255: -1 };
  if (i in base) return base[i];
  if (i < 10 || i > 255) return -1;
  const h = ((i / 10 | 0) - 1) * 15, v = [1, .65, .5, .3, .15][(i % 10) >> 1], s = i % 2 ? .5 : 1;
  const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return f(5) << 16 | f(3) << 8 | f(1);
}

function build(db, ver) {
  const T = db.tables, H = db.header || {}, miss = {}, xrefs = [];
  const layers = (T.LAYER?.entries || []).map(l => ({ h: String(l.handle).toUpperCase(), name: l.name, col: l.colorIndex > 0 && l.colorIndex < 256 ? aci(l.colorIndex) : l.colorIndex < 0 ? aci(-l.colorIndex) : l.color === 16777215 ? -1 : l.color ?? -1, on: !l.off && !(l.colorIndex < 0), fz: !!l.frozen, lt: l.lineType, n: 0 }));
  const layIx = new Map(layers.map((l, i) => [l.name.toUpperCase(), i]));
  const layOf = n => { const k = (n || '0').toUpperCase(); let i = layIx.get(k); if (i === undefined) { i = layers.length; layers.push({ name: n || '0', col: -1, on: true, fz: false, lt: '', n: 0 }); layIx.set(k, i); } return i; };
  const L0 = layOf('0');
  const styles = (T.STYLE?.entries || []).map(s => ({ name: s.name || '', font: (s.font || '') + '|' + (s.bigFont || ''), wf: s.widthFactor || 1 }));
  const styIx = new Map(styles.map((s, i) => [s.name.toUpperCase(), i]));
  const styOf = n => styIx.get((n || 'STANDARD').toUpperCase()) ?? styIx.get('STANDARD') ?? 0;
  const lts = [null], ltIx = new Map();
  for (const t of T.LTYPE?.entries || []) {
    const d = (t.pattern || []).map(p => p.elementLength);
    if (d.length > 1 && d.some(x => x < 0)) { const o = []; for (const x of d) { const pen = x >= 0; if (o.length && (o.length % 2 === 1) === pen) o[o.length - 1] += Math.abs(x); else { if (!o.length && !pen) o.push(0); o.push(Math.abs(x)); } } if (o.length % 2) o.push(0); ltIx.set(t.name.toUpperCase(), lts.push(o) - 1); }
  }
  const recs = T.BLOCK_RECORD?.entries || [], byName = new Map(), byHandle = new Map();
  for (const r of recs) { byName.set((r.name || '').toUpperCase(), r); byHandle.set(String(r.handle).toUpperCase(), r); if (r.flags & 4 && r.name) xrefs.push(r.name); }
  let total = 0, prox = 0;
  const pfont = f => { const k = 'PROXY ' + f.toUpperCase(); if (!styIx.has(k)) { styIx.set(k, styles.length); styles.push({ name: k, font: f + '|', wf: 1 }); } return k; };
  // Khung nhìn "tổng" của mỗi layout chính là tờ giấy (tỷ lệ 1, tâm trùng nhau), không phải khung nhìn vào Model
  const paperView = e => { const k = e.height / (e.viewHeight || 1), c = e.viewportCenter, d = e.displayCenter, t = e.targetPoint || { x: 0, y: 0 }, z = (e.height + e.width) * 1e-3; return Math.abs(k - 1) < 1e-3 && !t.x && !t.y && Math.abs(c.x - d.x) < z && Math.abs(c.y - d.y) < z; };

  function flat(rec, name) {
    const s = { name, pts: new Buf(Float64Array, 8192), kind: new Buf(Uint8Array), st: new Buf(Uint32Array), lay: new Buf(Uint16Array), pl: new Buf(Uint16Array), col: new Buf(Int32Array), lt: new Buf(Uint16Array), ls: new Buf(Float32Array), w: new Buf(Float32Array), ent: new Buf(Int32Array), aux: new Buf(Int32Array), bb: new Buf(Float64Array), snap: new Buf(Float64Array), ents: [], txt: [], pat: [], vps: [] };
    let ox = null, oy = 0, cur = -1, x0, y0, x1, y1;
    const P = (m, x, y) => {
      let X = m[0]*x + m[2]*y + m[4], Y = m[1]*x + m[3]*y + m[5];
      if (ox === null && isFinite(X) && isFinite(Y)) { ox = Math.round(X / 1000) * 1000; oy = Math.round(Y / 1000) * 1000; }
      X -= ox; Y -= oy; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      s.pts.push(X); s.pts.push(Y); total++;
    };
    const SN = (m, x, y, t) => { if (s.snap.n < 6e6 && ox !== null) { s.snap.push(m[0]*x+m[2]*y+m[4]-ox); s.snap.push(m[1]*x+m[3]*y+m[5]-oy); s.snap.push(t); s.snap.push(cur); s.snap.push(s.kind.n - 1); } };
    const begin = (kind, c, w = 0, aux = -1) => {
      x0 = y0 = Infinity; x1 = y1 = -Infinity;
      s.kind.push(kind); s.st.push(s.pts.n); s.lay.push(c.lay); s.pl.push(c.pl); s.col.push(c.col); s.lt.push(c.lt); s.ls.push(c.ls); s.w.push(w); s.ent.push(cur); s.aux.push(aux); layers[c.lay].n++;
    };
    const end = () => { if (!(x0 <= x1)) x0 = y0 = x1 = y1 = NaN; s.bb.push(x0); s.bb.push(y0); s.bb.push(x1); s.bb.push(y1); };
    const gap = () => { s.pts.push(NaN); s.pts.push(NaN); };
    const steps = (r, sw) => Math.max(2, Math.min(720, Math.ceil(Math.abs(sw) / (r > 50 ? .009 : .1))));
    // Cung tròn theo góc, bỏ điểm đầu khi nối tiếp
    const arc = (m, cx, cy, r, a, sw, skip) => { const n = steps(r, sw); for (let i = skip ? 1 : 0; i <= n; i++) { const t = a + sw * i / n; P(m, cx + r * Math.cos(t), cy + r * Math.sin(t)); } };
    const ell = (m, c, M, k, a, sw, skip) => { const n = Math.max(4, Math.min(256, Math.ceil(Math.abs(sw) / .06))); for (let i = skip ? 1 : 0; i <= n; i++) { const t = a + sw * i / n, u = Math.cos(t), v = Math.sin(t) * k; P(m, c.x + M.x * u - M.y * v, c.y + M.y * u + M.x * v); } };
    const bul = (p, q, b) => { const dx = q.x - p.x, dy = q.y - p.y, ch = Math.hypot(dx, dy), sw = 4 * Math.atan(b), r = ch / 2 / Math.sin(Math.abs(sw) / 2), h = (1 - b * b) / (4 * b); const cx = (p.x + q.x) / 2 - dy * h, cy = (p.y + q.y) / 2 + dx * h; return { cx, cy, r, sw, a: Math.atan2(p.y - cy, p.x - cx) }; };
    const spl = (m, e, skip) => {
      const cp = e.controlPoints || [], fp = e.fitPoints || e.fitDatum || [], d = e.degree || 3, k = e.knots || [];
      if (cp.length > d && k.length >= cp.length + d + 1) {
        const w = e.weights?.length === cp.length ? e.weights : cp.map(p => p.weight || 1), a = k[d], b = k[cp.length], n = Math.min(600, Math.max(12, cp.length * 8));
        for (let i = skip ? 1 : 0; i <= n; i++) {
          const t = a + (b - a) * i / n; let j = d; while (j < cp.length - 1 && t >= k[j + 1]) j++;
          const v = []; for (let q = 0; q <= d; q++) { const c = cp[j - d + q], z = w[j - d + q]; v.push([c.x * z, c.y * z, z]); }
          for (let r = 1; r <= d; r++) for (let q = d; q >= r; q--) { const lo = k[j - d + q], den = k[q + 1 + j - r] - lo, al = den ? (t - lo) / den : 0; for (let z = 0; z < 3; z++) v[q][z] = (1 - al) * v[q - 1][z] + al * v[q][z]; }
          P(m, v[d][0] / v[d][2], v[d][1] / v[d][2]);
        }
      } else { const f = fp.length ? fp : cp; f.forEach((p, i) => { if (!i) { if (!skip) P(m, p.x, p.y); return; } const a = f[i - 2] || f[i - 1], b = f[i - 1], q = f[i + 1] || p; for (let j = 1; j <= 10; j++) { const t = j / 10, t2 = t * t, t3 = t2 * t, g = z => .5 * (2 * b[z] + (p[z] - a[z]) * t + (2 * a[z] - 5 * b[z] + 4 * p[z] - q[z]) * t2 + (3 * b[z] - a[z] - 3 * p[z] + q[z]) * t3); P(m, g('x'), g('y')); } }); }
    };
    // Đường đa tuyến có cung (bulge) và bề rộng; trả về chiều dài, diện tích, bán kính từng cung
    const poly = (m, v, closed, c, w) => {
      const n = v.length; if (!n) return {}; let len = 0, ar = 0; const rs = [];
      const vary = v.some(p => (p.startWidth || 0) !== (p.endWidth || 0)), W = vary ? 0 : w || v[0].startWidth || 0;
      begin(0, c, W * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))); P(m, v[0].x, v[0].y);
      const segs = closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const p = v[i], q = v[(i + 1) % n], b = p.bulge || 0; ar += (p.x * (q.y - v[0].y) - q.x * (p.y - v[0].y)) / 2;
        if (Math.abs(b) > 1e-7 && (p.x !== q.x || p.y !== q.y)) { const A = bul(p, q, b); arc(m, A.cx, A.cy, A.r, A.a, A.sw, true); len += A.r * Math.abs(A.sw); ar += A.r * A.r / 2 * (A.sw - Math.sin(A.sw)); rs.push(A.r); }
        else { P(m, q.x, q.y); len += Math.hypot(q.x - p.x, q.y - p.y); }
      }
      end();
      for (let i = 0; i < n; i++) { const p = v[i], q = v[(i + 1) % n]; SN(m, p.x, p.y, 0); if (i < segs) { const b = p.bulge || 0; if (Math.abs(b) > 1e-7) { const A = bul(p, q, b), t = A.a + A.sw / 2; SN(m, A.cx + A.r * Math.cos(t), A.cy + A.r * Math.sin(t), 1); SN(m, A.cx, A.cy, 2); } else SN(m, (p.x + q.x) / 2, (p.y + q.y) / 2, 1); } }
      if (vary) for (let i = 0; i < segs; i++) { const p = v[i], q = v[(i + 1) % n], a = (p.startWidth || 0) / 2, b = (p.endWidth || 0) / 2, d = Math.hypot(q.x - p.x, q.y - p.y); if (!d || !(a || b)) continue; const nx = -(q.y - p.y) / d, ny = (q.x - p.x) / d; begin(1, c); P(m, p.x + nx * a, p.y + ny * a); P(m, q.x + nx * b, q.y + ny * b); P(m, q.x - nx * b, q.y - ny * b); P(m, p.x - nx * a, p.y - ny * a); end(); }
      return { len, area: closed ? Math.abs(ar) : 0, closed, rs };
    };
    const line = (m, c, v) => { begin(0, c); v.forEach(p => P(m, p.x, p.y)); end(); v.forEach(p => SN(m, p.x, p.y, 0)); };
    // Chữ: 3 điểm (gốc, vectơ ngang, vectơ đứng) + chỉ số nội dung
    const text = (m, c, x, y, rot, h, wf, o) => {
      if (!o.s || !(h > 0)) return; const ix = s.txt.push(o) - 1; begin(2, c, 0, ix);
      const u = [Math.cos(rot) * h * wf, Math.sin(rot) * h * wf], q = o.ob || 0, v = [Math.cos(rot + Math.PI / 2 - q) * h, Math.sin(rot + Math.PI / 2 - q) * h]; if (o.fx) { u[0] *= -1; u[1] *= -1; } if (o.fy) { v[0] *= -1; v[1] *= -1; }
      P(m, x, y); const ax = x0, ay = y0;
      s.pts.push(m[0]*u[0]+m[2]*u[1]); s.pts.push(m[1]*u[0]+m[3]*u[1]); s.pts.push(m[0]*v[0]+m[2]*v[1]); s.pts.push(m[1]*v[0]+m[3]*v[1]);
      const k = Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])) * h, r = o.m ? Math.max(o.w || 0, 2 + Math.min(o.s.length, 200) * .9) * k + k * 2 * (o.s.split('\\P').length + (o.w ? o.s.length / Math.max(4, o.w) : 0)) : (o.fit || o.s.length * 1.0 * wf + 1) * k + k;
      x0 = ax - r; x1 = ax + r; y0 = ay - r; y1 = ay + r; end();
    };
    const TX = (m, c, t) => {
      if (!t?.text) return; let a = t.startPoint, ha = t.halign || 0, va = t.valign || 0, fit = 0, rot = t.rotation || 0; const h = t.textHeight, E = t.endPoint || a;
      if ((ha === 3 || ha === 5) && (E.x || E.y)) { fit = Math.hypot(E.x - a.x, E.y - a.y) / h; rot = Math.atan2(E.y - a.y, E.x - a.x); ha = 0; va = 0; }
      else if ((ha || va) && (E.x || E.y)) a = E;
      const g = t.generationFlag || 0; if (ha === 4) { ha = 1; va = 2; }
      text(m, c, a.x, a.y, rot, h, t.xScale || 1, { s: t.text, y: styOf(t.styleName), ha, va, fit, ob: t.obliqueAngle || 0, fx: !!(g & 2), fy: !!(g & 4) });
    };
    const face = (m, c, v, fill) => { begin(fill ? 1 : 0, c); v.forEach(p => P(m, p.x, p.y)); if (!fill) P(m, v[0].x, v[0].y); end(); v.forEach(p => SN(m, p.x, p.y, 0)); };

    function ctx(e, par) { // Lớp, màu, kiểu đường có xét ByLayer / ByBlock
      let lay = layOf(e.layer); if (par && lay === L0) lay = par.lay;
      const L = layers[lay], ci = e.colorIndex;
      const col = e.color != null ? e.color : ci === 0 ? (par ? par.col : -1) : ci > 0 && ci < 256 ? aci(ci) : L.col;
      const ln = (e.lineType || 'BYLAYER').toUpperCase(), lt = ln === 'BYLAYER' ? ltIx.get((L.lt || '').toUpperCase()) || 0 : ln === 'BYBLOCK' ? (par ? par.lt : 0) : ltIx.get(ln) || 0;
      return { lay, pl: par ? par.pl : lay, col, lt, ls: (e.lineTypeScale || 1) * (H.LTSCALE || 1) };
    }
    function ent(e, m, par, depth) {
      if (e.isVisible === false || total > MAXP) return;
      const c = ctx(e, par), top = depth === 0;
      if (top) { cur = s.ents.length; s.ents.push({ t: e.type, h: e.handle, l: c.lay }); }
      const E = s.ents[cur], ez = e.extrusionDirection?.z ?? e.text?.extrusionDirection?.z; if (ez < -.5 && !['LINE', 'POINT', 'MTEXT', 'ELLIPSE', 'SPLINE', 'POLYLINE3D', '3DFACE', 'DIMENSION'].includes(e.type)) m = mul(m, [-1, 0, 0, 1, 0, 0]);
      switch (e.type) {
        case 'LINE': { const a = e.startPoint, b = e.endPoint; begin(0, c); P(m, a.x, a.y); P(m, b.x, b.y); end(); SN(m, a.x, a.y, 0); SN(m, b.x, b.y, 0); SN(m, (a.x + b.x) / 2, (a.y + b.y) / 2, 1); if (top) { E.len = Math.hypot(b.x - a.x, b.y - a.y); E.z = [a.z || 0, b.z || 0]; } break; }
        case 'LWPOLYLINE': { const r = poly(m, e.vertices || [], !!(e.flag & 512), c, e.constantWidth); if (top) Object.assign(E, r, { z: [e.elevation || 0] }); break; }
        case 'POLYLINE2D': case 'POLYLINE3D': {
          if (e.flag & 80) { miss['Lưới 3D'] = (miss['Lưới 3D'] || 0) + 1; break; }
          const sm = e.flag & 4, v = (e.vertices || []).filter(p => !(sm ? p.flag & 16 : 0)); const r = poly(m, v.map(p => ({ x: p.x, y: p.y, bulge: p.bulge, startWidth: p.startWidth || e.startWidth, endWidth: p.endWidth || e.endWidth })), !!(e.flag & 1), c, 0); if (top) Object.assign(E, r, { z: [e.type === 'POLYLINE2D' ? e.elevation || 0 : v[0]?.z || 0] }); break; }
        case 'CIRCLE': begin(0, c); arc(m, e.center.x, e.center.y, e.radius, 0, TAU); end(); SN(m, e.center.x, e.center.y, 2); for (let i = 0; i < 4; i++) SN(m, e.center.x + e.radius * Math.cos(i * Math.PI / 2), e.center.y + e.radius * Math.sin(i * Math.PI / 2), 0); if (top) Object.assign(E, { len: TAU * e.radius, area: Math.PI * e.radius ** 2, rs: [e.radius] }); break;
        case 'ARC': { let sw = e.endAngle - e.startAngle; while (sw <= 1e-9) sw += TAU; const { x, y } = e.center, r = e.radius; begin(0, c); arc(m, x, y, r, e.startAngle, sw); end(); [[0, 0], [1, 0], [.5, 1]].forEach(([k, t]) => SN(m, x + r * Math.cos(e.startAngle + sw * k), y + r * Math.sin(e.startAngle + sw * k), t)); SN(m, x, y, 2); if (top) Object.assign(E, { len: r * sw, rs: [r], ang: sw }); break; }
        case 'ELLIPSE': { let sw = e.endAngle - e.startAngle; while (sw <= 1e-9) sw += TAU; begin(0, c); ell(m, e.center, e.majorAxisEndPoint, e.axisRatio * (ez < 0 ? -1 : 1), e.startAngle, sw); end(); SN(m, e.center.x, e.center.y, 2); break; }
        case 'SPLINE': { begin(0, c); const i = s.pts.n; spl(m, e); end(); if (top) { let l = 0; for (let j = i + 2; j < s.pts.n; j += 2) l += Math.hypot(s.pts.a[j] - s.pts.a[j - 2], s.pts.a[j + 1] - s.pts.a[j - 1]); E.len = l; } const f = [...(e.fitPoints || [])]; f.forEach(p => SN(m, p.x, p.y, 0)); break; }
        case 'POINT': begin(3, c); P(m, e.position.x, e.position.y); end(); SN(m, e.position.x, e.position.y, 0); if (top) E.z = [e.position.z || 0]; break;
        case 'SOLID': case 'TRACE': { const v = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3]; face(m, c, v, true); break; }
        case '3DFACE': face(m, c, [e.corner1, e.corner2, e.corner3, e.corner4 || e.corner3]); break;
        case 'TEXT': TX(m, c, e); if (top) E.txt = s.txt.length - 1; break;
        case 'ATTDEF': if (top) TX(m, c, { ...e.text, text: e.tag }); break;
        case 'ATTRIB': if (!(e.flags & 1)) TX(m, c, e.text); break;
        case 'MTEXT': { const d = e.direction, rot = d && (d.x || d.y) ? Math.atan2(d.y, d.x) : e.rotation || 0, a = (e.attachmentPoint || 1) - 1, y = styOf(e.styleName), wf = styles[y]?.wf || 1; text(m, c, e.insertionPoint.x, e.insertionPoint.y, rot, e.textHeight, wf, { s: e.text, m: 1, y, ha: a % 3, va: 3 - (a / 3 | 0), w: e.rectWidth > 0 ? e.rectWidth / e.textHeight / wf : 0, ls: e.lineSpacing || 1 }); if (top) E.txt = s.txt.length - 1; break; }
        case 'INSERT': {
          const b = byName.get((e.name || '').toUpperCase()); if (top) E.b = e.name; if (depth > 24) break;
          if (b) { const o = b.basePoint || { x: 0, y: 0 }, co = Math.cos(e.rotation || 0), si = Math.sin(e.rotation || 0), sx = e.xScale || 1, sy = e.yScale || 1;
            const nc = Math.min(200, e.columnCount || 1), nr = Math.min(200, e.rowCount || 1);
            for (let i = 0; i < nc; i++) for (let j = 0; j < nr; j++) { const M = mul(m, mul([co, si, -si, co, e.insertionPoint.x, e.insertionPoint.y], mul([1, 0, 0, 1, i * (e.columnSpacing || 0), j * (e.rowSpacing || 0)], [sx, 0, 0, sy, -o.x * sx, -o.y * sy]))); for (const k of b.entities || []) ent(k, M, c, depth + 1); }
            if (ox !== null) SN(m, e.insertionPoint.x, e.insertionPoint.y, 0); }
          for (const a of e.attribs || []) ent(a, ez < -.5 ? mul(m, [-1, 0, 0, 1, 0, 0]) : m, c, depth + 1); break; }
        case 'DIMENSION': { const b = byName.get((e.name || '').toUpperCase()); if (top) E.dim = e.measurement || Math.hypot((e.subDefinitionPoint2?.x || 0) - (e.subDefinitionPoint1?.x || 0), (e.subDefinitionPoint2?.y || 0) - (e.subDefinitionPoint1?.y || 0)); if (b) for (const k of b.entities || []) ent(k, m, c, depth + 1); else if (e.subDefinitionPoint1) line(m, c, [e.subDefinitionPoint1, e.subDefinitionPoint2]); break; }
        case 'ACAD_TABLE': { const b = byHandle.get(String(e.blockRecordHandle || '').toUpperCase()) || byName.get((e.name || '').toUpperCase()), d = e.directionVector || { x: 1, y: 0 }; if (b) { const r = Math.atan2(d.y, d.x), M = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), e.startPoint.x, e.startPoint.y]); for (const k of b.entities || []) ent(k, M, c, depth + 1); } else miss['Bảng'] = (miss['Bảng'] || 0) + 1; break; }
        case 'LEADER': if (e.vertices?.length) { line(m, c, e.vertices); const [a, b] = e.vertices; if (e.isArrowheadEnabled && b) { const L = Math.hypot(b.x - a.x, b.y - a.y), z = Math.min(L / 3, (H.DIMASZ || 2.5) * (H.DIMSCALE || 1)), u = (b.x - a.x) / L * z, v = (b.y - a.y) / L * z; face(m, c, [a, { x: a.x + u - v / 6, y: a.y + v + u / 6 }, { x: a.x + u + v / 6, y: a.y + v - u / 6 }], true); } } break;
        case 'MULTILEADER': {
          for (const S of e.leaderSections || []) for (const q of S.leaderLines || []) { const v = [...(q.vertices || [])]; if (S.lastLeaderLinePoint) v.push(S.lastLeaderLinePoint); if (v.length > 1) line(m, c, v); }
          if (e.textContent && e.textAnchor) { const y = 0, h = e.textHeight || 2.5; text(m, c, e.textAnchor.x, e.textAnchor.y, e.textRotation || 0, h, 1, { s: e.textContent, m: 1, y, ha: 0, va: 3, w: 0, ls: 1 }); if (top) E.txt = s.txt.length - 1; } break; }
        case 'MLINE': { const v = e.vertices || [], n = v[0]?.numberOfLines || 0; for (let i = 0; i < n; i++) { const q = v.map(p => { const k = p.lines?.[i]?.segmentParams?.[0] || 0; return { x: p.vertex.x + p.miterDirection.x * k, y: p.vertex.y + p.miterDirection.y * k }; }); if (e.flags & 2 && q.length) q.push(q[0]); line(m, c, q); } break; }
        case 'RAY': case 'XLINE': { const p = e.firstPoint, d = e.unitDirection; begin(5, c); P(m, p.x, p.y); s.pts.push(m[0]*d.x+m[2]*d.y); s.pts.push(m[1]*d.x+m[3]*d.y); s.aux.a[s.aux.n - 1] = e.type === 'RAY' ? 1 : 0; end(); break; }
        case 'HATCH': case 'MPOLYGON': {
          let ix = -1; if (!e.solidFill && e.definitionLines?.length) { const k = m; ix = s.pat.push(e.definitionLines.slice(0, 40).map(d => { const u = [Math.cos(d.angle), Math.sin(d.angle)]; return [k[0]*d.base.x+k[2]*d.base.y+k[4]-(ox||0), k[1]*d.base.x+k[3]*d.base.y+k[5]-(oy||0), k[0]*u[0]+k[2]*u[1], k[1]*u[0]+k[3]*u[1], k[0]*d.offset.x+k[2]*d.offset.y, k[1]*d.offset.x+k[3]*d.offset.y, ...(d.dashLengths || [])]; })) - 1; }
          const o0 = ox; begin(e.solidFill || ix < 0 ? 1 : 4, c, 0, ix); let first = true;
          for (const b of e.boundaryPaths || []) {
            if (!first) gap(); first = false;
            if (b.vertices) { const v = b.vertices; v.forEach((p, i) => { if (!i) P(m, p.x, p.y); const q = v[(i + 1) % v.length]; if (Math.abs(p.bulge || 0) > 1e-7 && (p.x !== q.x || p.y !== q.y)) { const A = bul(p, q, p.bulge); arc(m, A.cx, A.cy, A.r, A.a, A.sw, true); } else P(m, q.x, q.y); }); }
            else for (const g of b.edges || []) {
              if (g.type === 1) { P(m, g.start.x, g.start.y); P(m, g.end.x, g.end.y); }
              else if (g.type === 2 || g.type === 3) { let a = g.startAngle, z = g.endAngle; const ccw = g.isCCW !== false && g.isCCW !== 0; let sw = z - a; while (sw <= 1e-9) sw += TAU; if (!ccw) { a = -a; sw = -sw; } g.type === 2 ? arc(m, g.center.x, g.center.y, g.radius, a, sw) : ell(m, g.center, g.end, g.lengthOfMinorAxis, a, sw); }
              else if (g.type === 4) spl(m, g);
            }
          }
          if (o0 === null && ix >= 0 && ox !== null) s.pat[ix].forEach(d => { d[0] -= ox; d[1] -= oy; });
          end(); if (top) E.pat = e.patternName; break; }
        case 'VIEWPORT': if (top && !paperView(e) && !(e.statusBitFlags & 131072) && e.width > 0 && e.viewHeight > 0) s.vps.push({ x: e.viewportCenter.x, y: e.viewportCenter.y, w: e.width, h: e.height, k: e.height / e.viewHeight, dx: e.displayCenter.x, dy: e.displayCenter.y, tx: e.targetPoint?.x || 0, ty: e.targetPoint?.y || 0, r: e.viewTwistAngle || 0, fz: (e.frozenLayerIds || []).map(h => layers.findIndex(l => l.h === String(h).toUpperCase())).filter(i => i >= 0), cb: String(e.clippingBoundaryId || '').toUpperCase() }); break;
        case 'WIPEOUT': case 'IMAGE': { const n = e.imageSize || { x: 1, y: 1 }, p = e.position, u = e.uPixel, v = e.vPixel; if (e.type === 'IMAGE') { face(m, c, [p, { x: p.x + u.x * n.x, y: p.y + u.y * n.x }, { x: p.x + u.x * n.x + v.x * n.y, y: p.y + u.y * n.x + v.y * n.y }, { x: p.x + v.x * n.y, y: p.y + v.y * n.y }]); miss['Ảnh chèn (chỉ vẽ khung)'] = (miss['Ảnh chèn (chỉ vẽ khung)'] || 0) + 1; } break; }
        case 'ACAD_PROXY_ENTITY': { // Đối tượng riêng (ADS Civil...): vẽ theo hình đại diện nếu tệp có lưu
          let g = e.graphicsBytes; if (!g && e.graphicsData) { const x = e.graphicsData; g = new Uint8Array(x.length >> 1); for (let i = 0; i < g.length; i++) g[i] = parseInt(x.substr(i * 2, 2), 16); }
          const nm = 'Đối tượng riêng ' + (e.originalDxfName || 'không rõ tên'), q = g && depth < 24 ? decodeProxy(g, layers.map(l => l.name), pfont) : [];
          if (top) E.b = e.originalDxfName;
          if (!q.length) { miss[nm] = (miss[nm] || 0) + 1; break; }
          prox++; for (const k of q) ent(k, k.m ? mul(m, k.m) : m, c, depth + 1); break; }
        default: { const VN = { ACAD_PROXY_ENTITY: 'Đối tượng riêng của phần mềm khác', '3DSOLID': 'Khối 3D', REGION: 'Region', OLE2FRAME: 'Đối tượng OLE', TOLERANCE: 'Dung sai' }; const k = VN[e.type] || e.type; miss[k] = (miss[k] || 0) + 1; }
      }
    }
    for (const e of rec.entities || []) { try { ent(e, I, null, 0); } catch (x) { while (s.bb.n < s.kind.n * 4) s.bb.push(NaN); miss['Đối tượng lỗi'] = (miss['Đối tượng lỗi'] || 0) + 1; } }
    s.st.push(s.pts.n);
    for (const k in s) if (s[k] instanceof Buf) s[k] = s[k].done();
    s.ox = ox || 0; s.oy = oy;
    for (const v of s.vps) { // Đưa về gốc nội bộ; khung nhìn cắt theo đường bao bất kỳ thì lấy hình của đường bao đó
      v.x -= s.ox; v.y -= s.oy; const k = v.cb && v.cb !== '0' ? s.ents.findIndex(e => String(e.h).toUpperCase() === v.cb) : -1, i = k < 0 ? -1 : s.ent.indexOf(k); if (i >= 0 && s.kind[i] === 0) v.clip = s.pts.slice(s.st[i], s.st[i + 1]);
    }
    return s;
  }

  const spaces = [], used = new Set();
  const model = byName.get('*MODEL_SPACE') || recs[0]; if (!model) throw Error('Bản vẽ không có Model space.');
  spaces.push(flat(model, 'Model')); used.add(model.handle);
  for (const l of [...(db.objects.LAYOUT || [])].sort((a, b) => a.tabOrder - b.tabOrder)) { const r = byHandle.get(String(l.paperSpaceTableId).toUpperCase()); if (r && !used.has(r.handle) && r.entities?.length) { used.add(r.handle); const s = flat(r, l.layoutName); if (s.kind.length || s.vps.length) spaces.push(s); } }
  return { prox, spaces, layers, styles, lts, miss, xrefs, ver, cut: total > MAXP };
}
