// Tính toán tọa độ: WGS-84 sang VN-2000, chiều dài, diện tích trên elipxoit. Kinh độ, vĩ độ tính bằng độ.
const Geo = {};
{
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), R = Math.PI / 180, SEC = R / 3600; // VN-2000 dùng chung elipxoit WGS-84
// 7 tham số VN-2000 sang WGS-84 theo QĐ 05/2007/QĐ-BTNMT, trùng với EPSG:6960 (quy ước coordinate frame)
const DX = -191.90441429, DY = -39.30318279, DZ = -111.45032835, WX = -0.00928836 * SEC, WY = 0.01975479 * SEC, WZ = -0.00427372 * SEC, S = 1 + 0.252906278e-6;

// Trắc địa WGS-84 sang trắc địa VN-2000, lấy độ cao trắc địa bằng 0
Geo.datum = (lon, lat) => {
  const p = lat * R, l = lon * R, N = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const x = (N * Math.cos(p) * Math.cos(l) - DX) / S, y = (N * Math.cos(p) * Math.sin(l) - DY) / S, z = (N * (1 - E2) * Math.sin(p) - DZ) / S;
  // Nghịch đảo của ma trận xoay [1 wz -wy; -wz 1 wx; wy -wx 1] với góc rất nhỏ là ma trận chuyển vị
  const X = x - WZ * y + WY * z, Y = WZ * x + y - WX * z, Z = -WY * x + WX * y + z;
  const q = Math.hypot(X, Y); let f = Math.atan2(Z, q * (1 - E2));
  for (let i = 0; i < 6; i++) { const n = A / Math.sqrt(1 - E2 * Math.sin(f) ** 2); f = Math.atan2(Z + E2 * n * Math.sin(f), q); }
  return [Math.atan2(Y, X) / R, f / R];
};

// Lưới chiếu UTM, chuỗi Krüger bậc 4. Trả về [N, E] tính bằng mét
const n1 = F / (2 - F), RA = A / (1 + n1) * (1 + n1 ** 2 / 4 + n1 ** 4 / 64);
const AL = [n1 / 2 - 2 / 3 * n1 ** 2 + 5 / 16 * n1 ** 3 + 41 / 180 * n1 ** 4, 13 / 48 * n1 ** 2 - 3 / 5 * n1 ** 3 + 557 / 1440 * n1 ** 4, 61 / 240 * n1 ** 3 - 103 / 140 * n1 ** 4, 49561 / 161280 * n1 ** 4];
Geo.tm = (lon, lat, lon0, k0) => {
  const p = lat * R, d = (lon - lon0) * R, e = Math.sqrt(E2), t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p)));
  const x = Math.atan2(t, Math.cos(d)), h = Math.asinh(Math.sin(d) / Math.hypot(t, Math.cos(d)));
  let N = x, E = h; AL.forEach((a, i) => { const j = 2 * (i + 1); N += a * Math.sin(j * x) * Math.cosh(j * h); E += a * Math.cos(j * x) * Math.sinh(j * h); });
  return [k0 * RA * N, 500000 + k0 * RA * E];
};
Geo.vn2000 = (lon, lat, lon0, k0) => { const [l, p] = Geo.datum(lon, lat); return Geo.tm(l, p, lon0, k0); };

// Khoảng cách ngắn nhất trên elipxoit WGS-84 (Vincenty)
Geo.dist = (a, b, c, d) => {
  if (a === c && b === d) return 0;
  const L = (c - a) * R, U1 = Math.atan((1 - F) * Math.tan(b * R)), U2 = Math.atan((1 - F) * Math.tan(d * R)), s1 = Math.sin(U1), c1 = Math.cos(U1), s2 = Math.sin(U2), c2 = Math.cos(U2);
  let l = L, i = 0, ss, cs, sg, sa, ca, cm, p;
  do {
    const sl = Math.sin(l), cl = Math.cos(l); ss = Math.hypot(c2 * sl, c1 * s2 - s1 * c2 * cl); if (!ss) return 0;
    cs = s1 * s2 + c1 * c2 * cl; sg = Math.atan2(ss, cs); sa = c1 * c2 * sl / ss; ca = 1 - sa * sa; cm = ca ? cs - 2 * s1 * s2 / ca : 0;
    const C = F / 16 * ca * (4 + F * (4 - 3 * ca)); p = l; l = L + (1 - C) * F * sa * (sg + C * ss * (cm + C * cs * (2 * cm * cm - 1)));
  } while (Math.abs(l - p) > 1e-13 && ++i < 100);
  const u = ca * E2 / (1 - E2), a1 = 1 + u / 16384 * (4096 + u * (u * (320 - 175 * u) - 768)), b1 = u / 1024 * (256 + u * (u * (74 - 47 * u) - 128));
  return A * (1 - F) * a1 * (sg - b1 * ss * (cm + b1 / 4 * (cs * (2 * cm * cm - 1) - b1 / 6 * cm * (4 * ss * ss - 3) * (4 * cm * cm - 3))));
};
Geo.len = (ll, closed) => { let s = 0; const n = ll.length; for (let i = 2; i < n; i += 2) s += Geo.dist(ll[i - 2], ll[i - 1], ll[i], ll[i + 1]); return closed && n > 4 ? s + Geo.dist(ll[n - 2], ll[n - 1], ll[0], ll[1]) : s; };
// Diện tích: chiếu lên múi riêng có kinh tuyến trục đi qua giữa hình, hệ số 1
Geo.area = ll => {
  const n = ll.length / 2; if (n < 3) return 0; let a = Infinity, b = -Infinity; for (let i = 0; i < n; i++) { a = Math.min(a, ll[2 * i]); b = Math.max(b, ll[2 * i]); }
  const q = []; for (let i = 0; i < n; i++) q.push(Geo.tm(ll[2 * i], ll[2 * i + 1], (a + b) / 2, 1)); let s = 0;
  for (let i = 0; i < n; i++) { const [y, x] = q[i], [v, u] = q[(i + 1) % n]; s += (x - q[0][1]) * (v - q[0][0]) - (u - q[0][1]) * (y - q[0][0]); } return Math.abs(s) / 2;
};
// Mercator chuẩn hóa về khoảng 0 đến 1, gốc ở góc trên bên trái, dùng để vẽ
Geo.mx = lon => lon / 360 + .5;
Geo.my = lat => { const s = Math.sin(Math.max(-85.0511287798, Math.min(85.0511287798, lat)) * R); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
Geo.lon = x => (x - .5) * 360;
Geo.lat = y => Math.atan(Math.sinh((.5 - y) * 2 * Math.PI)) / R;
}
