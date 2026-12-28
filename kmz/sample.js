// Dữ liệu mẫu tự sinh để xem thử, không phải công trình thật
self.SAMPLE_KML = () => {
  const la0 = 20.52, lo0 = 106.36, ky = 1 / 110740, kx = 1 / (111320 * Math.cos(la0 * Math.PI / 180)), P = [], C = [], c = (x, y) => `${(lo0 + x * kx).toFixed(7)},${(la0 + y * ky).toFixed(7)},0`;
  const f = x => [x, 320 * Math.sin(x / 520) + 90 * Math.sin(x / 190)]; let s = 0, next = 0, p = f(0); P.push(p);
  for (let x = 0; x <= 2600; x += 5) { const q = f(x), d = Math.hypot(q[0] - p[0], q[1] - p[1]); s += d; if (x) P.push(q); if (s >= next) { C.push([`Km${Math.floor(next / 1000)}+${String(next % 1000).padStart(3, '0')}`, q, next]); next += 100; } p = q; }
  const pt = (n, q, st, d) => `<Placemark><name>${n}</name>${d ? `<description><![CDATA[${d}]]></description>` : ''}<styleUrl>#${st}</styleUrl><Point><coordinates>${c(...q)}</coordinates></Point></Placemark>`;
  const poly = (n, st, x, y, w, h, d) => `<Placemark><name>${n}</name><description>${d}</description><styleUrl>#${st}</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${[[x, y], [x + w, y + h * .15], [x + w * .9, y + h], [x + w * .1, y + h * .85], [x, y]].map(q => c(...q)).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Dữ liệu mẫu</name>
<Style id="tim"><LineStyle><color>ff2a23d8</color><width>4</width></LineStyle></Style><Style id="gpmb"><LineStyle><color>ff00d4ff</color><width>1.5</width></LineStyle></Style>
<Style id="km"><IconStyle><color>ff2a23d8</color></IconStyle></Style><Style id="coc"><IconStyle><scale>0.4</scale><Icon><href></href></Icon></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle></Style><Style id="cau"><IconStyle><color>ff9e5000</color></IconStyle></Style>
<Style id="mo"><LineStyle><color>ff009933</color><width>2</width></LineStyle><PolyStyle><color>6633cc33</color></PolyStyle></Style><Style id="thai"><LineStyle><color>ff0066ff</color><width>2</width></LineStyle><PolyStyle><color>66338cff</color></PolyStyle></Style>
<Folder><name>Tuyến đường</name><Placemark><name>Tim tuyến</name><description>Tuyến mẫu tự sinh để xem thử, không phải công trình thật.</description><styleUrl>#tim</styleUrl><LineString><coordinates>${P.map(q => c(...q)).join(' ')}</coordinates></LineString></Placemark>
${[-1, 1].map(k => `<Placemark><name>Ranh giải phóng mặt bằng ${k < 0 ? 'phải' : 'trái'}</name><styleUrl>#gpmb</styleUrl><LineString><coordinates>${P.map((q, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return c(q[0] - k * 20 * (b[1] - a[1]) / l, q[1] + k * 20 * (b[0] - a[0]) / l); }).join(' ')}</coordinates></LineString></Placemark>`).join('')}</Folder>
<Folder><name>Cọc</name>${C.map(([n, q, m]) => pt(n, q, m % 1000 ? 'coc' : 'km')).join('')}</Folder>
<Folder><name>Công trình trên tuyến</name>${pt('Cầu mẫu', f(1180), 'cau', '<table><tr><td>Lý trình</td><td>Km1+500</td></tr><tr><td>Sơ đồ nhịp</td><td>3 × 24 m</td></tr></table>')}${pt('Cống hộp mẫu', f(420), 'cau', 'Khẩu độ 2 × 2 m')}</Folder>
<Folder><name>Bãi vật liệu, bãi thải</name>${poly('Bãi vật liệu mẫu', 'mo', 500, -420, 380, 260, 'Vị trí tập kết vật liệu giả định')}${poly('Bãi thải mẫu', 'thai', 1700, 480, 300, 220, 'Vị trí đổ thải giả định')}</Folder></Document></kml>`;
};
