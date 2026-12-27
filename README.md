# Linh_Tc

Ứng dụng web xem và đo bản vẽ DWG, DXF trên điện thoại. Bản vẽ được xử lý ngay trên máy, không gửi đi đâu.

Phát hành theo giấy phép GPL-3.0, vì dùng thư viện đọc DWG [libredwg-web 0.9.11](https://github.com/mlightcad/libredwg-web) (GPL-3.0). `libredwg-wasm.js` là tệp wasm gốc của thư viện, nén gzip và mã hóa base64.

`libredwg.js` có hai sửa đổi so với bản gốc (27/12/2026): đọc góc xoay khung nhìn từ trường `VIEWTWIST`, và trả về hình đại diện của đối tượng riêng. `libredwg-glue.js` bỏ phần `export` để chạy trong worker.
