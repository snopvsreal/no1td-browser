# no1tdBrowser

Trình duyệt antidetect miễn phí, chạy trên máy: mỗi hồ sơ là 1 trình duyệt riêng với dấu vân tay, proxy, cookie riêng.
2 nhân: **no1tdChromium** (Chromium 159, qua ShardX SDK) và **no1tdFox** (Camoucat 159).

## Cài trên Windows

1. Tải `no1tdBrowser-Setup-<bản>.exe` ở trang Releases rồi chạy. Không cần quyền quản trị; Windows có thể báo "không rõ nhà phát hành" vì file chưa có chữ ký số.
2. Mở app, vào Cài đặt › Trình duyệt, tải nhân. Nhân không nằm trong bộ cài.
3. Có bản mới thì Cài đặt › Thông tin hiện nút Cập nhật: app tự tải (khớp SHA256), đóng, cài đè, mở lại; lỗi thì trả về bản cũ. Bản 0.1.1 trở về trước phải tải bộ cài và cài đè 1 lần.

App cài ở `C:\no1tdBrowser`, dữ liệu ở `C:\no1tdBrowser\data`. Gỡ cài giữ lại `data`. Chuyển hồ sơ từ máy khác: Sao lưu rồi Khôi phục.
Bản cài và bản chạy từ mã nguồn dùng chung cổng 51325, không mở cùng lúc.

## Làm bộ cài

Cần Inno Setup, uv, Pillow và một bản Python 3.12 rời (python-build-standalone). Đặt `N1B_PYTHON` = thư mục Python đó, `UV_EXE`, `ISCC` nếu không ở chỗ mặc định.

```powershell
python installer/build.py    # ra installer/out/no1tdBrowser-Setup-<bản>.exe
```

## Chạy (từ mã nguồn)

```powershell
uv sync
.venv\Scripts\python.exe -m n1b.cli            # app desktop
.venv\Scripts\python.exe -m n1b.cli serve      # chỉ máy chủ: http://127.0.0.1:51325
.venv\Scripts\python.exe -m n1b.cli --an        # chạy ngầm, bấm biểu tượng app là hiện cửa sổ (bản cài: no1tdBrowser.exe --an)
.venv\Scripts\python.exe -m n1b.cli open <mã>  # mở 1 hồ sơ (shortcut ngoài Desktop dùng lệnh này)
```

Nhân tải ở Cài đặt › Trình duyệt (no1tdChromium ~210 MB, no1tdFox ~1,8 GB + GeoIP 120 MB). Mọi dữ liệu ở `data\`
(không đưa lên git): hồ sơ, cookie, proxy, CSDL `app.db`.

App mẫu để xem / sửa giao diện (dữ liệu giả, cổng 51400, không mở trình duyệt): `.venv\Scripts\python.exe scripts\demo.py`

## Tính năng

| Mục | Có gì |
|---|---|
| Hồ sơ | Bảng lọc theo nhóm / thẻ / nhân / tìm, sắp xếp, yêu thích, tab Tất cả · Đang chạy · Yêu thích; chọn nhiều (Shift) → mở / đóng, gán proxy 1-1, thẻ, nhóm, ghi chú, đổi tên hàng loạt, WebRTC, dấu vân tay mới, tiện ích, nhân bản, shortcut Desktop, xoá cache / cookie, xuất .xlsx, sao chép ID. Bảng / lưới ảnh cửa sổ thật; khung chi tiết bên phải (ảnh, tab đang mở, sửa tại chỗ); bộ lọc lưu lại được; ẩn / hiện cột; menu chuột phải; xoá có Hoàn tác |
| Tạo / sửa hồ sơ | 6 tab Chung · Proxy · Dấu vân tay · Quyền trang web · Nâng cao · Cookie + cột Tổng quan đổi theo khi sửa; tạo hàng loạt (tên đánh số, proxy lần lượt, thiếu proxy thì phải tự bật Dùng chung cho đủ). Múi giờ / vị trí / ngôn ngữ theo IP proxy hoặc tuỳ chỉnh; WebRTC tắt / thay IP proxy / thật; màn hình, CPU, RAM, WebGPU; nhiễu Canvas, WebGL, Audio, ClientRects, Font, Cảm biến (Firefox: Canvas); DNT, hình ảnh, âm thanh, QUIC, Kyber, tham số khởi động |
| Cài đặt vân tay | Độ phân giải, tỉ lệ hiển thị, cảm ứng, phiên bản hệ điều hành, card đồ hoạ (lấy nguyên khối WebGL + WebGPU của mẫu máy có card đó), CPU, RAM, micro / loa / camera, tần số âm thanh, Windows Hello, phông, pin, tốc độ mạng, nhiễu + Đổi nhiễu; quyền từng loại; nhiều trang khởi động; Mẫu cài đặt lưu / áp lại; cột Tổng quan cảnh báo chỗ mâu thuẫn; Tạo mới vân tay hoàn tác được. Chỉ có mục đã đo là trang web thấy thật; nhân nào không hỗ trợ thì ẩn mục đó |
| Nhóm · Proxy | Proxy dán nhiều dòng (http/https/socks4/socks5, `host:port:user:pass`, `[link đổi IP] {ghi chú}`), kiểm tra song song (IP, quốc gia, độ trễ), proxy xoay (API Proxy.vn / TMProxy / KiotProxy / link đổi IP), Đổi IP |
| Dấu vân tay | Thư viện mẫu máy thật của nhân Chromium (Windows / macOS / Linux / Android) → tạo hồ sơ từ mẫu |
| Tiện ích | Thư viện chung: Chrome Web Store, .zip / .crx / .xpi, thư mục; bật / tắt; mỗi hồ sơ chọn riêng |
| Đồng bộ thao tác | Sắp xếp cửa sổ (lưới / xếp tầng / chồng, chọn màn hình); chuột / phím / cuộn ở cửa sổ chính phát lại sang cửa sổ theo (hook Windows + CDP, không chèn script vào trang); gõ văn bản hàng loạt (giống nhau / mỗi cửa sổ 1 dòng / ngẫu nhiên, gõ như người); tab hàng loạt. Chỉ nhân Chromium |
| Quy trình · Nhiệm vụ | Sơ đồ khối nối dây kiểu n8n (`n1b/flow/`, `static/flow.js`): 44 loại khối — trình duyệt, thao tác, chờ, lấy dữ liệu, rẽ nhánh / lặp / lỗi, Excel / CSV / API; biểu thức `{{ $json.gia | number }}` (không dùng eval); chạy thử, chạy tới khối / chạy riêng khối, ghim kết quả, chọn phần tử ngay trên trang, xem lại từng lần chạy, bản cũ; chạy song song nhiều hồ sơ, xuất / nhập .json, `POST /api/v1/flows/{id}/run`. Kết quả ghi ở `data\files`; nhiệm vụ 1 lần / hằng ngày / mỗi N phút |
| API · MCP | REST `http://127.0.0.1:51325/api/v1` (tài liệu ở `/api/docs`), API key tuỳ chọn; MCP ở `/mcp` cho Claude / Cursor. App khác **mượn hồ sơ** (`/profiles/{id}/acquire`, `/leases/{id}/renew`, `/release`; `n1b/leases.py`): đang mượn thì không ai đóng, xoá, đổi được. `/show` đưa hồ sơ lên màn hình, `/notice` hiện dải thông báo có nút trên đầu tab |
| Ảnh, màu hồ sơ | Ô nhận diện ở danh sách, thanh địa chỉ, bảng hồ sơ: số (mặc định), biểu tượng, 1–2 chữ / emoji hoặc ảnh, kèm 10 màu. Chuột phải vào hồ sơ ở cột trái, hoặc bấm ô đó ở trang thông tin; đặt màu hàng loạt, lọc theo màu. `look.py` (vẽ 1 chỗ: `look.html`), `look_icons.py` (Simple Icons, CC0), ảnh thu 96px trên giao diện, lưu bảng `avatars` nên đi theo sao lưu |
| Khác | Ctrl K tìm hồ sơ / trang / lệnh, phím tắt (Cài đặt › Phím tắt), mật độ bảng, thùng rác 30 ngày, nhật ký tìm được, sáng / tối / theo Windows, xuất / nhập .xlsx / .csv |

## Kho nhân

Cả 2 nhân tải từ [no1tdBrowser-engine](https://github.com/snopvsreal/no1tdBrowser-engine) (`n1b/engines/store.py`), chọn theo tag:
`no1tdchromium-…` (nhận cả `no1tdbrowser-…`, `shardx-…` cũ) và `no1tdfox-…`. no1tdFox nằm ở `data/firefox/no1tdFox`.

## Giấy phép thành phần

- ShardX SDK (MIT). Nhân Chromium của ShardX là phần mềm đóng: **kho nhân chỉ đăng bản nguyên gốc**, không
  phát hành bản nhân đã sửa khi chưa có văn bản cho phép của ShardX (Terms §4.2 / 4.3).
- Camoucat (MPL-2.0) + camoucore (MIT). Không dùng thương hiệu Firefox cho tên sản phẩm.
- Be Vietnam Pro (OFL), htmx (BSD).

## Kho tài khoản, ghi thao tác, sao lưu

- **Tài khoản** (`n1b/accounts.py`, `secretbox.py`): mật khẩu và khoá 2FA khoá bằng DPAPI, không ra REST / MCP, không gửi xuống trang. Trong quy trình:
  `{{ $account.username }}`, `{{ $account.password }}`, `{{ $account.code }}`, `{{ $accounts["facebook.com"].password }}`. Mật khẩu và mã chỉ dùng được
  trong khối Gõ chữ, khi trang đang mở đúng là trang của tài khoản.
- **Ghi thao tác** (`n1b/flow/recorder.py`): nút Ghi thao tác trong màn soạn. Chỉ nhân Chromium và Chrome gốc. Không ghi giá trị ô mật khẩu, mã, thẻ.
- **Sao lưu** (`n1b/backup.py`, `sealed.py`): file `.n1b` = zip mã hoá AES-256-GCM, khoá scrypt. Khoá cookie được bọc lại theo máy mới lúc khôi phục.
  Hồ sơ đang mở chỉ lưu được cài đặt và cookie. Hồ sơ bị thay được cất 30 ngày ở `data/truoc-khoi-phuc/`.

## Trình duyệt trong app

- `n1b/appview.py` (mỗi tab 1 WebSocket), `native_pane.py` (ghim cửa sổ thật vào khung bên phải), `native_ui.py` (hộp xin quyền, hộp nhắc), `page_find.py`,
  `page_menu.py`, `web/static/appview.js|css`. Lõi lấy từ dytool. Không chèn gì vào trang web, trừ lúc người dùng mở tìm trong trang (thế giới riêng của CDP).
- Tên nhân: **no1tdChromium** (ShardX) và **no1tdFox** (Camoucat); no1tdBrowser là tên app. Tên + trang chủ của Chromium ghi vào nhân đã cài bằng `engines/brand.py` (1 lần, luôn thay file mới); Firefox mở `home/home.html`. Sửa trang chủ: `scripts/make_home.py`, rồi tăng số `MARK_TEXT`.
- Lúc Firefox khởi động, `fox_guard.py` (tiến trình riêng) giấu cửa sổ từ lúc vừa tạo để không nháy màn hình / thanh tác vụ; `browser.startup.blankWindow` phải tắt, không thì cửa sổ hiện trước khi kịp giấu.
- no1tdChromium và no1tdFox mở trong app. Chrome gốc (cố ý không mở cổng điều khiển) luôn mở cửa sổ riêng.
- Firefox (`fox_view.py`): cũng là cửa sổ thật ghim vào khung, 2 thanh của Firefox nằm ngoài vùng hiện (`BAR`), app điều khiển qua Playwright ở luồng của phiên (`engines/firefox.py`: `call`, `subs`). Vài giây đầu Firefox tự kéo cửa sổ về cỡ trong dấu vân tay nên khung chờ nó đứng yên rồi mới hiện. Tab mới phải mở bằng `window.open` của một trang đang có: `new_page` mở hẳn cửa sổ khác.
- Nút ba chấm (`dots` trong `appview.js`): tab, thu phóng, tìm, in, lưu trang, trang cài đặt / lịch sử / tiện ích của nhân, quyền và xoá dữ liệu của trang. Chuột phải vào tab: tải lại, nhân đôi, đóng các tab khác.
- Đồng bộ thao tác, sắp xếp cửa sổ tự gọi `appview.detach()`. Quy trình đang chạy mà đóng tab cuối thì trình duyệt ra cửa sổ riêng, không tắt.
- App tắt ngang: cửa sổ trình duyệt sống tiếp nhưng mất viền, lần mở sau `appview.recover()` nhận lại vào khung.
- `winarrange.py` dùng `ctypes.WinDLL("user32")` riêng: `ctypes.windll` dùng chung kiểu tham số với `winchrome.py` làm Sắp xếp cửa sổ lỗi trong app desktop.
- Tab và thanh địa chỉ thuộc về từng hồ sơ. Mở thêm hồ sơ nào thì tự chia thêm ô, tối đa 6 (`cells()` trong `appview.js`, `want = 0`); nút chia ô chọn cố định 1 / 2 / 4 / 6.
  Mỗi ô rộng ít nhất 503px vì Chromium không thu trang hẹp hơn 500px (hẹp hơn thì mép phải bị cắt).
- Cột trái dùng chung mọi trang: Tạo hồ sơ, Tìm nhanh, danh sách hồ sơ (`#plist`, vẽ ở `listDraw`; Yêu thích trên cùng (cột `pinned`), rồi từng nhóm, chưa chia nhóm ở cuối; bật / tắt hồ sơ không đổi chỗ, đang chạy = đèn xanh; bấm tên nhóm để thu gọn, nhóm gập vẫn chừa hồ sơ đang chạy, nhớ ở `pl-shut`), rồi 6 chức năng (Hồ sơ, Proxy, Tài khoản, Tiện ích, Tự động, Cài đặt; trang con xổ ra dưới mục đang mở, khai báo ở `_ctx`). Bấm tên hồ sơ chưa mở = trang thông tin, sửa ngay; ▶ = mở; bấm hồ sơ đang mở = về trình duyệt. Mục Quy trình trong thông tin hồ sơ (`_pflow.html`, `/profiles/<id>/flows`): chạy ngay hoặc đặt lịch cho riêng hồ sơ đó. ⓘ ở thanh địa chỉ = bảng thông tin bên phải (`#bv-info`, `_pinfo.html`), không đủ chỗ thì đè lên. App mở vào `/browser`; trong app không có thanh dưới. Cột thu nhỏ còn icon, rê chuột hiện tên (`#side-tip`); kéo vạch giữa các ô để đổi cỡ (`grid` / `resize`, nhớ ở `bv-fr`, thứ tự ô ở `bv-g`): mỗi hàng chia rộng riêng, hoặc mỗi cột chia cao riêng, nhấp đúp vạch = chia đều; xem riêng 1 hồ sơ = ⤢ ở ô hoặc F11, bấm lại để về nhiều ô; nút Hồ sơ mở danh sách (`/appview/list`); sang trang khác thì khung tự ẩn.
- Kéo thả bằng pointer + giữ chuột, không dùng kéo thả HTML5: con trỏ đi ngang cửa sổ trình duyệt thật. Ô đang nhắm tới được ẩn trang thật để hiện chỗ thả.
- `find_moved()` bỏ qua cửa sổ cao dưới 100px: dòng địa chỉ ở góc dưới trang là 1 cửa sổ riêng, dời theo cửa sổ chính.
- `_last_gone()` chỉ đóng đúng phiên lúc tab cuối đóng: đóng rồi mở lại ngay thì không đóng nhầm lần mở mới.

## Lưu, mở, proxy (các quyết định đã chốt)

- Lưu xong **không nạp lại cả app**: máy chủ trả `go(đường_dẫn)` (HX-Trigger `n1b-go`; chuỗi rỗng = vẽ lại trang đang đứng). Đừng dùng HX-Redirect / HX-Refresh:
  nạp lại là khung trình duyệt gắn lại từ đầu. Khung `#bv` nằm ngoài `<body>`; đang ở trang khác thì gắn ngầm (`bv-hide`), không đè lên trang.
- Cửa sổ đi thẳng tới địa chỉ lỗi: vẽ `error.html` (còn cột trái và nút đóng cửa sổ), không trả chữ trần. Liên kết tải file có `data-dl`: hỏi máy chủ trước (`X-Check`).
- Đang sửa dở thì nút Mở thành **Lưu và mở** (`data-save-open`). Nút này là `type=button`, không phải nút submit thứ hai: nút submit đứng trước trong trang sẽ thành
  nút mặc định của phím Enter. Bấm ▶ ở cột trái của chính hồ sơ đang sửa dở thì hỏi.
- **Gán proxy** (`web/px_routes.py`): xem trước từng cặp; sai hoặc trùng 1 dòng thì không gán gì; thiếu proxy thì hồ sơ sau giữ như cũ; dùng chung phải tự bật. Dán proxy đã
  có trong kho thì dùng lại bản đó (`proxies.keep`).
- **Đèn ở cột trái**: xanh = trình duyệt chạy thật, vòng quay = đang mở, đỏ = không mở được. Nhãn cạnh tên hồ sơ: mã nước, `IP máy` (không proxy), `Lỗi proxy`. Nhãn tính theo proxy trình duyệt
  **đang dùng** (`profiles.used`), không theo proxy vừa gán lại. `watch_proxies` nối thử cổng proxy của hồ sơ đang chạy 30 giây một lần, hụt 2 lần mới báo.
- Ô không mở được vì proxy: Đổi proxy (hộp nằm trong ô, không dùng `<dialog>` vì hộp thoại làm ẩn mọi trình duyệt), Mở lại, Kiểm tra proxy. Proxy mới nối thử được mới đổi.
- Tự sao lưu lưu ngay từng thay đổi; mật khẩu đặt trong hộp riêng. Mẫu cài đặt áp ngay trên form (`data-preset`), không đụng tên, số lượng, proxy, ghi chú đang gõ.
- Tìm kiếm bỏ dấu bằng hàm SQL `fold` (`db.like`). Số dưới 4 chữ số không khớp IP / cổng.
- WebRTC: `NO_WEBRTC` trong `fp.py` ghi kiểu nhân không làm được. no1tdChromium không có "Thực", no1tdFox không có "Chỉ TCP".
