# Linh_Tc

Ứng dụng web xem và đo bản vẽ DWG, DXF trên điện thoại. Bản vẽ được xử lý ngay trên máy, không gửi đi đâu.

Phát hành theo giấy phép GPL-3.0, vì dùng thư viện đọc DWG [libredwg-web 0.9.11](https://github.com/mlightcad/libredwg-web) (GPL-3.0). `libredwg-wasm.js` là tệp wasm gốc của thư viện, nén gzip và mã hóa base64.

`libredwg.js` có hai sửa đổi so với bản gốc (27/12/2026): đọc góc xoay khung nhìn từ trường `VIEWTWIST`, và trả về hình đại diện của đối tượng riêng. `libredwg-glue.js` bỏ phần `export` để chạy trong worker.

## Linh_KMZ (thư mục `kmz`)

Ứng dụng web mở tệp KMZ, KML trên bản đồ: https://lovemoon1288-svg.github.io/xem-cad/kmz/

- Hiện điểm, đường, vùng, ảnh phủ (kể cả ảnh chia ô nhiều mức), biểu tượng và ảnh kèm trong KMZ. Bật tắt theo thư mục, tìm theo tên, đo dài, diện tích, tọa độ, định vị.
- Chỉ đường từ vị trí hiện tại tới một điểm bằng ô tô, xe máy hoặc đi bộ, có tuyến thay thế, danh sách chỗ rẽ, dẫn đường theo GPS có giọng đọc tiếng Việt (giọng có sẵn trong máy) và tự tìm lại khi đi chệch. Dùng máy chủ [Valhalla của FOSSGIS](https://valhalla.openstreetmap.de), dữ liệu OpenStreetMap; chỉ gửi vị trí hiện tại và điểm đến khi người dùng yêu cầu.
- So ảnh nét với ảnh mới: ở nền Sentinel-2, kéo thanh Nét – Mới để chuyển dần giữa ảnh Esri (0,3–0,5 m) và ảnh mới nhất (10 m) tại cùng một chỗ, có ghi ngày chụp của cả hai. Ô ảnh giữ trong máy quá 14 ngày được tải lại ngầm khi xem, để nhận ảnh mới nơi cung cấp đã thay.
- Ảnh vệ tinh: hiện ngày chụp của ảnh Esri tại giữa màn hình; nền Sentinel-2 (10 m mỗi điểm ảnh) tự chọn ngày mới nhất ít mây trong khu vực đang xem, cho chọn ngày khác để so sánh. Đọc thẳng từ kho mở [Sentinel-2 COGs trên AWS](https://registry.opendata.aws/sentinel-2-l2a-cogs/), mã ở `kmz/s2.js`. Không gắn ảnh Google vì điều khoản Google Maps Platform liệt kê Việt Nam trong các vùng không được phân phối ứng dụng.
- Tên và địa giới 129 xã, phường của tỉnh Ninh Bình (32 phường, 97 xã, từ 1/7/2025, Nghị quyết 1674/NQ-UBTVQH15), dữ liệu ở `kmz/nb.js`: xem trên bản đồ, tìm theo tên mới hoặc tên cũ, tra xã tại chỗ đang xem. Địa giới trích từ OpenStreetMap qua [Overture Maps](https://overturemaps.org) 2026-12-16, giấy phép [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); bảng đơn vị cũ và mới từ gói npm `vietnam-address` (MIT). Địa giới chỉ để tham khảo.
- Tọa độ VN-2000 tính theo 7 tham số của Quyết định 05/2007/QĐ-BTNMT (EPSG:6960), kinh tuyến trục do người dùng chọn. Phép tính đã đối chiếu với thư viện PROJ.
- Tệp KMZ được đọc ngay trên máy, không gửi đi đâu. Ảnh nền tải từ Esri, AWS (Sentinel-2), OpenStreetMap, OpenTopoMap theo khu vực đang xem; biểu tượng và ảnh mà tệp dẫn từ mạng cũng được tải khi cần.
- Chưa hiển thị: mô hình 3D, ảnh gắn cố định trên màn hình, liên kết mạng. Ứng dụng liệt kê các mục này trong bảng Thông tin.
- Linh_Tc tự chuyển tệp KMZ, KML sang Linh_KMZ, nên phím tắt Linh_Tc-3 dùng được cho cả hai loại tệp.

Khi sửa tệp trong `kmz`, tăng số phiên bản `VER` trong `kmz/sw.js`; máy đang mở ứng dụng sẽ hiện thông báo có bản mới, chạm vào là dùng ngay. Thư viện kèm theo: [Leaflet 1.9.4](https://leafletjs.com) (BSD-2-Clause).
