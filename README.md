# no1tdBrowser

Trình duyệt antidetect miễn phí, chạy trên máy: mỗi hồ sơ là 1 trình duyệt riêng với dấu vân tay, proxy, cookie riêng.
2 nhân: **no1tdBrowser** (Chromium 159, qua ShardX SDK) và **Firefox** (Camoucat 159).

## Chạy (từ mã nguồn)

```powershell
$env:UV_PYTHON_INSTALL_DIR="D:\dytool\.python"; $env:UV_CACHE_DIR="D:\dytool\.cache\uv"
D:\dytool\tools\uv\uv.exe sync
.venv\Scripts\python.exe -m n1b.cli            # app desktop
.venv\Scripts\python.exe -m n1b.cli serve      # chỉ máy chủ: http://127.0.0.1:51325
.venv\Scripts\python.exe -m n1b.cli open <mã>  # mở 1 hồ sơ (shortcut ngoài Desktop dùng lệnh này)
```

Nhân tải ở Cài đặt › Trình duyệt (no1tdBrowser ~440 MB, Firefox ~2,5 GB + GeoIP 120 MB). Mọi dữ liệu ở `data\`
(không đưa lên git): hồ sơ, cookie, proxy, CSDL `app.db`.

App mẫu để xem / sửa giao diện (dữ liệu giả, cổng 51400, không mở trình duyệt): `.venv\Scripts\python.exe scripts\demo.py`

## Tính năng

| Mục | Có gì |
|---|---|
| Hồ sơ | Bảng lọc theo nhóm / thẻ / nhân / tìm, sắp xếp, ghim, tab Tất cả · Đang chạy · Đã ghim; chọn nhiều (Shift) → mở / đóng, gán proxy 1-1, thẻ, nhóm, ghi chú, đổi tên hàng loạt, WebRTC, dấu vân tay mới, tiện ích, nhân bản, shortcut Desktop, xoá cache / cookie, xuất .xlsx, sao chép ID. Bảng / lưới ảnh cửa sổ thật; khung chi tiết bên phải (ảnh, tab đang mở, sửa tại chỗ); bộ lọc lưu lại được; ẩn / hiện cột; menu chuột phải; xoá có Hoàn tác |
| Tạo / sửa hồ sơ | 5 tab Chung · Proxy · Dấu vân tay · Nâng cao · Cookie + cột Tổng quan đổi theo khi sửa; tạo hàng loạt (tên đánh số, proxy lần lượt). Múi giờ / vị trí / ngôn ngữ theo IP proxy hoặc tuỳ chỉnh; WebRTC tắt / thay IP proxy / thật; màn hình, CPU, RAM, WebGPU; nhiễu Canvas, WebGL, Audio, ClientRects, Font, Cảm biến (Firefox: Canvas); DNT, hình ảnh, âm thanh, QUIC, Kyber, tham số khởi động |
| Nhóm · Proxy | Proxy dán nhiều dòng (http/https/socks4/socks5, `host:port:user:pass`, `[link đổi IP] {ghi chú}`), kiểm tra song song (IP, quốc gia, độ trễ), proxy xoay (API Proxy.vn / TMProxy / KiotProxy / link đổi IP), Đổi IP |
| Dấu vân tay | Thư viện mẫu máy thật của nhân Chromium (Windows / macOS / Linux / Android) → tạo hồ sơ từ mẫu |
| Tiện ích | Thư viện chung: Chrome Web Store, .zip / .crx / .xpi, thư mục; bật / tắt; mỗi hồ sơ chọn riêng |
| Đồng bộ thao tác | Sắp xếp cửa sổ (lưới / xếp tầng / chồng, chọn màn hình); chuột / phím / cuộn ở cửa sổ chính phát lại sang cửa sổ theo (hook Windows + CDP, không chèn script vào trang); gõ văn bản hàng loạt (giống nhau / mỗi cửa sổ 1 dòng / ngẫu nhiên, gõ như người); tab hàng loạt. Chỉ nhân Chromium |
| Quy trình · Nhiệm vụ | RPA kéo thả 16 loại bước (mở trang, bấm, gõ, chờ, cuộn, chụp, JS, điều kiện, lặp…), chạy song song nhiều hồ sơ, xuất / nhập .json; nhiệm vụ 1 lần / hằng ngày / mỗi N phút |
| API · MCP | REST `http://127.0.0.1:51325/api/v1` (tài liệu ở `/api/docs`), API key tuỳ chọn; MCP ở `/mcp` cho Claude / Cursor |
| Khác | Ctrl K tìm hồ sơ / trang / lệnh, phím tắt (Cài đặt › Phím tắt), thanh dưới = hồ sơ đang chạy, mật độ bảng, thùng rác 30 ngày, nhật ký tìm được, sáng / tối / theo Windows, xuất / nhập .xlsx / .csv |

## Giấy phép thành phần

- ShardX SDK (MIT). Nhân Chromium của ShardX là phần mềm đóng: **bản phát hành công khai tải nhân gốc qua SDK**, không
  đóng gói bản nhân đã sửa khi chưa có văn bản cho phép của ShardX (Terms §4.2 / 4.3).
- Camoucat (MPL-2.0) + camoucore (MIT). Không dùng thương hiệu Firefox cho tên sản phẩm.
- Be Vietnam Pro (OFL), htmx (BSD).
