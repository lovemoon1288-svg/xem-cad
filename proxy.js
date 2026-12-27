// Giải mã "hình đại diện" (proxy graphics) mà AutoCAD lưu kèm đối tượng riêng của phần mềm khác,
// đổi thành các đối tượng CAD thường để vẽ. Định dạng theo tài liệu Open Design Alliance, đối chiếu với ezdxf.
self.decodeProxy = function (u8, layers, fonts) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
  let layer = null, col = null, rgb = null, lts = 1, fill = false, mats = [], o = 0;
  const L = () => { const v = dv.getUint32(o, true); o += 4; return v; }, D = () => { const v = dv.getFloat64(o, true); o += 8; return v; }, V = () => ({ x: D(), y: D(), z: D() });
  const str = () => { let s = ''; while (o < u8.length && u8[o]) s += String.fromCharCode(u8[o++]); o++; while (o & 3) o++; return s; };
  const ustr = () => { let s = '', c; while (o + 1 < u8.length && (c = dv.getUint16(o, true))) { s += String.fromCharCode(c); o += 2; } o += 2; while (o & 3) o++; return s; };
  const add = e => { e.m = mats.length ? mats[mats.length - 1] : null; if (layer !== null) e.layer = layer; if (rgb !== null) { e.color = rgb; e.colorIndex = 256; } else e.colorIndex = col ?? (layer !== null ? 256 : 0); e.lineTypeScale = lts; out.push(e); fill = false; };
  const pl = (v, closed) => v.length === 1 ? add({ type: 'POINT', position: v[0] }) : v.length && add({ type: 'LWPOLYLINE', flag: closed ? 512 : 0, vertices: v.map(p => ({ x: p.x, y: p.y, bulge: p.b || 0, startWidth: p.w0, endWidth: p.w1 })), elevation: v[0].z || 0 });
  const tri = (a, b, c) => { const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-12) return null; const A = a.x * a.x + a.y * a.y, B = b.x * b.x + b.y * b.y, C = c.x * c.x + c.y * c.y, x = (A * (b.y - c.y) + B * (c.y - a.y) + C * (a.y - b.y)) / d, y = (A * (c.x - b.x) + B * (a.x - c.x) + C * (b.x - a.x)) / d; return { x, y, z: 0, r: Math.hypot(a.x - x, a.y - y) }; };
  const text = (p, n, d, s, h, w, ob, font, back, up) => add({ type: 'TEXT', text: s, startPoint: p, endPoint: p, textHeight: h, xScale: w || 1, obliqueAngle: ob, rotation: Math.atan2(d.y, d.x), halign: 0, valign: 0, generationFlag: (back ? 2 : 0) + (up ? 4 : 0), styleName: font ? fonts(font) : 'STANDARD' });
  let i = 8;
  while (i + 8 <= u8.length) {
    const size = dv.getUint32(i, true), t = dv.getUint32(i + 4, true), end = i + size; if (size < 8 || end > u8.length) break; o = i + 8;
    // Căn 4 byte tính từ đầu khối dữ liệu; mọi khối đều bắt đầu ở vị trí chia hết cho 4
    try {
      if (t === 2) { const c = V(), r = D(); add({ type: 'CIRCLE', center: c, radius: r }); }
      else if (t === 3) { const q = tri(V(), V(), V()); if (q) add({ type: 'CIRCLE', center: q, radius: q.r }); }
      else if (t === 4) { const c = V(), r = D(), n = V(), s = V(), sw = D(), a = Math.atan2(s.y, s.x); add({ type: 'ARC', center: c, radius: r, startAngle: n.z < 0 ? a - sw : a, endAngle: n.z < 0 ? a : a + sw }); }
      else if (t === 5) { const a = V(), b = V(), c = V(), q = tri(a, b, c); if (q) { const g = p => Math.atan2(p.y - q.y, p.x - q.x), ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0; add({ type: 'ARC', center: q, radius: q.r, startAngle: g(ccw ? a : c), endAngle: g(ccw ? c : a) }); } }
      else if (t === 6 || t === 7 || t === 32) { const n = L(), v = []; for (let k = 0; k < n; k++) v.push(V()); if (t === 7 && fill) add({ type: 'HATCH', solidFill: 1, boundaryPaths: [{ vertices: v }] }); else pl(v, t === 7); }
      else if (t === 8) { const r = L(), c = L(), v = []; for (let k = 0; k < r * c; k++) v.push(V()); for (let a = 0; a < r; a++) pl(v.slice(a * c, a * c + c)); for (let b = 0; b < c; b++) pl(v.filter((_, k) => k % c === b)); }
      else if (t === 9) { const n = L(), v = []; for (let k = 0; k < n; k++) v.push(V()); const m = L(); let k = 0; while (k < m) { const q = Math.abs(L() | 0), f = []; k += 1 + q; for (let z = 0; z < q; z++) f.push(v[L()]); if (f.every(Boolean)) pl(f, true); } }
      else if (t === 10 || t === 36) { const p = V(), n = V(), d = V(), h = D(), w = D(), ob = D(); text(p, n, d, t === 10 ? str() : ustr(), h, w, ob); }
      else if (t === 11 || t === 38) { const p = V(), n = V(), d = V(), s = t === 11 ? str() : ustr(); L(); L(); const h = D(), w = D(), ob = D(); D(); const back = L(), up = L(); L(); L(); L(); let f; if (t === 38) { L(); L(); L(); L(); f = ustr(); const g = ustr(); f = g || f; } else f = str(); text(p, n, d, s, h, w, ob, f, back, up); }
      else if (t === 12 || t === 13) { const a = V(), b = V(), l = Math.hypot(b.x - a.x, b.y - a.y) || 1; add({ type: t === 12 ? 'XLINE' : 'RAY', firstPoint: a, unitDirection: { x: (b.x - a.x) / l, y: (b.y - a.y) / l } }); }
      else if (t === 14) { const c = L(); rgb = null; col = c > 256 ? 256 : c; }
      else if (t === 16) { const k = L(); layer = layers[k] ?? null; }
      else if (t === 20) fill = !!L();
      else if (t === 22) { const c = L(), k = c >>> 24; rgb = null; col = null; if (k === 0xc2) rgb = c & 0xffffff; else if (k === 0xc3) col = c & 0xff; else col = k === 0xc1 ? 0 : 256; }
      else if (t === 24) lts = D() || 1;
      else if (t === 29 || t === 30) { const m = []; for (let k = 0; k < 16; k++) m.push(D()); mats.push([m[0], m[4], m[1], m[5], m[3], m[7]]); }
      else if (t === 31) mats.pop();
      else if (t === 33) lw(o, end);
      else if (t === 44) { const c = V(), n = V(), a = D(), b = D(), s = D(), e = D(), g = D(); add({ type: 'ELLIPSE', center: c, majorAxisEndPoint: { x: a * Math.cos(g) * (n.z < 0 ? -1 : 1), y: a * Math.sin(g), z: 0 }, axisRatio: b / a, startAngle: s, endAngle: e, extrusionDirection: n }); }
    } catch (_) {}
    i = end;
  }
  function lw(st) { // LWPOLYLINE nén theo bit
    let p = st * 8; const bits = n => { let v = 0; while (n--) { v = v * 2 + (u8[p >> 3] >> (7 - (p & 7)) & 1); p++; } return v; }, tmp = new DataView(new ArrayBuffer(8)), by = () => bits(8);
    const rd = () => { for (let k = 0; k < 8; k++) tmp.setUint8(k, by()); return tmp.getFloat64(0, true); }, bd = () => { const b = bits(2); return b === 0 ? rd() : b === 1 ? 1 : 0; };
    const bs = () => { const b = bits(2); return b === 0 ? by() | by() << 8 : b === 1 ? by() : b === 2 ? 0 : 256; }, bl = () => { const b = bits(2); return b === 0 ? by() | by() << 8 | by() << 16 | by() << 24 : b === 1 ? by() : 0; };
    const dd = q => { const b = bits(2); if (b === 0) return q; if (b === 3) return rd(); tmp.setFloat64(0, q, true); for (const k of b === 1 ? [0, 1, 2, 3] : [4, 5, 0, 1, 2, 3]) tmp.setUint8(k, by()); return tmp.getFloat64(0, true); };
    bits(32); const f = bs(); let cw = 0, el = 0; if (f & 4) cw = bd(); if (f & 8) el = bd(); if (f & 2) bd(); let nz = 1; if (f & 1) { bd(); bd(); nz = bd(); } const n = bl(); if (n <= 0 || n > 1e6) return; const nb = f & 16 ? bl() : 0, ni = f & 1024 ? bl() : 0, nw = f & 32 ? bl() : 0;
    const v = [{ x: rd(), y: rd(), z: el }]; for (let k = 1; k < n; k++) v.push({ x: dd(v[k - 1].x), y: dd(v[k - 1].y), z: el }); for (let k = 0; k < nb; k++) { const b = bd(); if (v[k]) v[k].b = b; } for (let k = 0; k < ni; k++) bl(); for (let k = 0; k < nw; k++) { const a = bd(), b = bd(); if (v[k]) { v[k].w0 = a; v[k].w1 = b; } }
    pl(v, !!(f & 512)); const e = out[out.length - 1]; e.constantWidth = cw; if (nz < 0) e.extrusionDirection = { x: 0, y: 0, z: -1 };
  }
  return out;
};
