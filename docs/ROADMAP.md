# Kế hoạch phát triển no1td Browser

Cập nhật: 18/11/2026. Trạng thái hiện tại: **đợt 0 và đợt 1 xong** (hồ sơ tách biệt, bền vững;
cửa sổ quản lý hồ sơ trên SQLite; 122 test tự động đạt).

## Mục tiêu sản phẩm

Trình duyệt nhiều hồ sơ cho agency/đội marketing/thương mại điện tử Việt Nam: mỗi hồ sơ có dữ liệu,
proxy và vân tay riêng, nhất quán; quản lý hàng trăm hồ sơ; tự động hóa qua API; làm việc nhóm.

Định vị so với đối thủ (xem phân tích đối thủ 11/2026):
- Giá thị trường: 50 profile ≈ 10–29 USD/tháng; GPMLogin bán trọn đời ≈ 125 USD.
- Không cạnh tranh bằng giá thấp nhất. Cạnh tranh bằng: tiếng Việt, ổn định, vân tay **nhất quán**
  (ít lỗi lệch thông số), API/MCP tốt, giá VND linh hoạt (tháng hoặc trọn đời).

## Quyết định kiến trúc quan trọng (chốt ở đợt 2)

**Hiện tại:** hồ sơ chạy trong `BrowserWindow` của Electron. Giới hạn:
- UA chứa `Electron/…`; Electron đi sau Chrome vài phiên bản → lệch với UA khai báo.
- Không sửa được vân tay ở tầng C++ (Canvas, WebGL, Audio, fonts…); giả bằng JavaScript thì dễ bị lộ.
- Không có extension store đầy đủ, không có giao diện tab/thanh địa chỉ như Chrome.

**Đề xuất:** đổi sang mô hình mà đối thủ đều dùng:

```
Electron (app quản lý: UI, SQLite, proxy, API cục bộ)
   └── spawn mỗi hồ sơ = 1 tiến trình Chromium riêng
          --user-data-dir=<dữ liệu>/profiles/<id>
          --proxy-server=… , --lang=… , cờ vân tay
          --remote-debugging-pipe  (điều khiển qua CDP)
```

- Giai đoạn đầu dùng **Chromium/Chrome for Testing bản gốc** (đúng phiên bản Chrome thật, có tab,
  thanh địa chỉ, extension). Đã khắc phục được: UA Electron, lệch phiên bản, mỗi hồ sơ một thư mục dữ liệu.
- Giai đoạn sau thay bằng **nhân Chromium tự vá** (đọc cấu hình vân tay từ tệp/cờ) mà không đổi app quản lý.
- Dữ liệu hồ sơ cũ (Electron partition) cần công cụ chuyển: xuất cookie qua `session.cookies` →
  nhập vào hồ sơ Chromium qua CDP `Storage.setCookies`. localStorage/IndexedDB không chuyển được → thông báo.

Phương án thay thế (giữ Electron làm trình duyệt): nhanh hơn ngắn hạn nhưng trần chất lượng vân tay thấp.
**Chỉ chọn nếu mục tiêu là quản lý tài khoản đơn giản, không cần vân tay.**

## Lộ trình

Kích cỡ: S ≈ 1 tuần, M ≈ 2–3 tuần, L ≈ 1–2 tháng (1 lập trình viên).

### Đợt 2 — Nhân trình duyệt tách tiến trình (M) — *làm tiếp theo*
1. Spike 3 ngày: tải Chrome for Testing (macOS arm64/x64, Windows x64), xác minh chữ ký/SHA-256,
   spawn với `--user-data-dir`, đo thời gian mở, RAM với 10 hồ sơ.
2. `src/kernel/`: quản lý binary (tải, phiên bản, cập nhật), `launchProfile(profile)` → tiến trình + kết nối CDP.
3. Theo dõi trạng thái: đang mở/đã đóng/crash; một hồ sơ chỉ một tiến trình (lock thư mục).
4. Migration schema v3: `kernel` (`electron` | `chromium`), `kernel_version`, `data_dir`.
5. Công cụ chuyển hồ sơ đợt 0/1 (cookie) sang dạng mới.
6. Test: viết lại `persistence.test.js` cho tiến trình Chromium (ghi → thoát → mở lại → đọc qua CDP).

Nghiệm thu: mở/đóng 20 hồ sơ liên tục không rò tiến trình; dữ liệu còn sau khởi động lại; UA là Chrome thật.

### Đợt 3 — Proxy theo hồ sơ (M)
1. Schema: bảng `proxies` (loại HTTP/HTTPS/SOCKS5, host, port, user, mật khẩu **mã hóa bằng
   `safeStorage`**), hồ sơ tham chiếu proxy.
2. Truyền proxy vào kernel; xác thực proxy qua CDP `Fetch.authRequired` (Chromium không nhận user:pass qua cờ).
3. Nút **Kiểm tra proxy**: IP ra, quốc gia, độ trễ (gọi dịch vụ tra IP do người dùng chọn).
4. Tự đặt timezone, ngôn ngữ, geolocation theo vị trí IP (người dùng ghi đè được).
5. Chặn rò WebRTC: `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`.
6. Nhập hàng loạt proxy (dán danh sách `host:port:user:pass`).
7. Hồ sơ có proxy mà proxy chết → không mở, báo lỗi (không bao giờ rơi về kết nối trực tiếp).

Nghiệm thu: trang kiểm tra IP/WebRTC/DNS hiển thị IP proxy, không lộ IP thật; timezone khớp IP.

### Đợt 4 — Cấu hình vân tay nhất quán (L)
1. Mô hình `fingerprint` theo hồ sơ: hệ điều hành, phiên bản Chrome, UA + Client Hints, màn hình,
   số nhân CPU, RAM, ngôn ngữ, timezone, WebGL vendor/renderer, fonts, noise Canvas/Audio (seed).
2. Bộ sinh cấu hình từ **thống kê thiết bị thật** (không ngẫu nhiên tự do): các thông số phải khớp nhau
   (VD: macOS không đi với GPU chỉ có trên Windows).
3. Giai đoạn A (Chromium gốc): chỉ những gì CDP làm được an toàn — `Emulation.setUserAgentOverride`
   (kèm `userAgentMetadata`), locale, timezone, device metrics.
4. Giai đoạn B (nhân tự vá): vá Chromium đọc cấu hình cho Canvas/WebGL/Audio/fonts/navigator.
   Đây là phần tốn nhất; cần build infra (máy build mạnh, CI, mỗi bản Chrome mới phải rebase bản vá trong ~2 tuần).
5. Trang tự kiểm tra cục bộ: so sánh các giá trị JS đọc được với cấu hình, báo lệch.
6. Kiểm tra định kỳ trên các trang kiểm tra vân tay công khai; ghi kết quả vào TEST-RESULTS.

Nghiệm thu: 0 lệch giữa cấu hình và giá trị đọc trong trang; hai hồ sơ cùng máy cho hash Canvas/WebGL khác nhau, ổn định qua các lần mở.

### Đợt 5 — Quản lý hàng loạt (M)
- Nhóm/thẻ, tìm kiếm, lọc, sắp xếp; tạo hàng loạt từ mẫu; nhân bản hồ sơ.
- Nhập/xuất cookie (JSON/Netscape), xuất/nhập hồ sơ (tệp mã hóa).
- Thùng rác (xóa mềm 30 ngày) thay cho xóa ngay.
- Giao diện quản lý chuyển sang framework (React/Vue) khi danh sách > vài trăm hồ sơ (virtual list).

### Đợt 6 — Tự động hóa (M)
- **Local API** trên `127.0.0.1` với token: danh sách/tạo/mở/đóng hồ sơ; mở trả về endpoint CDP để
  dùng Puppeteer/Playwright/Selenium.
- **MCP server** để trợ lý AI điều khiển hồ sơ (đối thủ VN đã có).
- Tài liệu + ví dụ code. (RPA kéo thả để sau, chỉ làm nếu khách hàng yêu cầu.)

### Đợt 7 — Đóng gói và phát hành (M)
- electron-builder: `.dmg` (ký + notarize Apple), `.exe` (ký code Windows); tự cập nhật.
- Hỗ trợ Windows đầy đủ (đa số khách VN dùng Windows) — nên chạy CI Windows từ đợt 2.
- Báo lỗi/crash (có đồng ý của người dùng), log cục bộ.

### Đợt 8 — Tài khoản, bản quyền, thanh toán (M)
- Server bản quyền: gói theo số hồ sơ; tháng/năm/trọn đời; thanh toán VND (VietQR/chuyển khoản) và quốc tế.
- Gói miễn phí 5 hồ sơ để người dùng thử.

### Đợt 9 — Làm việc nhóm và đồng bộ đám mây (L)
- Backend: tài khoản, workspace, phân quyền (chủ/quản trị/thành viên/chỉ xem).
- Đồng bộ hồ sơ: metadata + cookie/storage, **mã hóa đầu-cuối**; khóa để hai người không mở cùng lúc.
- Nhật ký hoạt động; chia sẻ hồ sơ giữa thành viên.

## Việc xuyên suốt
- **Bảo mật:** mật khẩu proxy, token API, dữ liệu xuất ra đều mã hóa; API chỉ nghe localhost.
- **Kiểm thử:** mỗi đợt có test tự động như đợt 0/1; CI macOS + Windows.
- **Pháp lý:** điều khoản sử dụng cấm lừa đảo, spam, chiếm đoạt tài khoản; định vị là công cụ quản lý
  nhiều tài khoản cho doanh nghiệp. Không làm tính năng vượt captcha hay tự đăng ký tài khoản hàng loạt.
  Nhiều nền tảng (Facebook, TikTok…) cấm nhiều tài khoản/né phát hiện — người dùng tự chịu trách nhiệm,
  nhưng sản phẩm không quảng cáo theo hướng đó.

## Thứ tự và mốc
| Mốc | Gồm | Ước lượng |
|---|---|---|
| Bản dùng nội bộ | đợt 2, 3 | ~1,5 tháng |
| Bản beta đóng | + đợt 4A, 5, 7 | +2 tháng |
| Bản bán | + đợt 6, 8 | +1,5 tháng |
| Bản cạnh tranh | + đợt 4B (nhân tự vá), 9 | +3–4 tháng |

## Cần chốt trước khi làm đợt 2
1. Đổi sang kiến trúc spawn Chromium (đề xuất) hay giữ Electron làm trình duyệt?
2. Ưu tiên nền tảng: Windows hay macOS trước?
3. Có định làm nhân Chromium tự vá (đợt 4B) không — quyết định này quyết định chi phí lớn nhất.

## Bối cảnh để tiếp tục (dành cho người hoặc AI làm tiếp)

- Đợt 0 (Codex/ChatGPT viết, Claude Code nghiệm thu 17/11/2026): 2 hồ sơ A/B tách biệt, dữ liệu bền vững.
  Lỗi SIGABRT ghi trong TEST-RESULTS lượt 1–2 là do sandbox của Codex; chạy từ terminal thường thì đạt.
- Đợt 1 (Claude Code, 17/11/2026): cửa sổ Quản lý hồ sơ (`src/manager/`), `src/profile-service.js`,
  nối `src/profile-store.js` vào `src/main.js`. Hồ sơ A/B được tạo sẵn trỏ vào partition cũ.
- Phân tích đối thủ (18/11/2026) — tóm tắt:
  - Quốc tế: Multilogin (11 USD/10 profile … 40 USD/100, free 5 cloud), GoLogin (9 USD, free 3),
    AdsPower, Dolphin{anty} (free ~10), Octo (29 €/10), Kameleo, MoreLogin, Incogniton.
  - Việt Nam: BitBrowser (~10 USD/50, free 10, RPA, MCP), GPMLogin (~125 USD trọn đời), GenLogin (~20 USD/50),
    Hidemium (~15 USD/30), Hidemyacc (~10 USD/5), OmniLogin (~9,9 USD/10).
  - Xu hướng: giá thấp, cạnh tranh bằng nhân tự vá, API/RPA/AI (MCP), team, proxy đi kèm.
  - Giá lấy từ trang chính thức (Multilogin, GoLogin) và bài review/affiliate (còn lại) — kiểm lại trước khi dùng.
- Việc đầu tiên khi quay lại: chốt 3 câu hỏi ở mục "Cần chốt trước khi làm đợt 2", rồi làm spike đợt 2.
