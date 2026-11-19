# Kết quả kiểm tra

## Lượt 5 — 19/11/2026 (M2 bước B0 trên Windows: Codex kiểm bù M0–M1, sửa lỗi)

Windows 10 IoT Enterprise LTSC 21H2 (10.0.19044, x64) · Dell G5 5590, i5-8300H, 7,8 GB RAM · Node.js 24.22.1 ·
Electron 45.3.3 (Node nhúng 24.22.3, SQLite 3.54.1) · nhánh `m2-thu-nghiem`. **Lần đầu chạy trên Windows.**

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | **Đạt 39/39** (thêm: tạo sẵn A/B hỏng giữa chừng được làm lại; process-probe Windows: biến môi trường sai nội dung, `electron.exe` không đọc được đường dẫn, và **một ca chạy script PowerShell thật** với thư mục tên tiếng Việt và thư mục cùng tiền tố `dist-old`) |
| `npm run test:electron -- --require-process-check` | **Đạt 66/66, 0 SKIP** — quan sát tiến trình bằng PowerShell trên Windows |
| `npm run test:manager` | **Đạt 36/36** (thêm 7: chuyển hướng thật không bị chặn nhầm; chính sách scheme; **iframe thật trong Chromium**: chuyển hướng máy chủ và `src` trực tiếp sang giao thức lạ đều phát sự kiện khung con và bị app chặn, `defaultPrevented = true`, iframe hợp lệ vẫn tải) |
| `npm run check:electron-sqlite` | **Đạt** |
| Thủ công | Cổng 47321 bị chiếm + `--start-url` ngoài: app vẫn mở cửa sổ quản lý; log chỉ ghi `https://example.com/` (đã bỏ `?token=…`). process-probe chạy thật từ `node.exe` trong thư mục tên tiếng Việt: nhận đúng |
| Codex (B0) | Lần 1 không đọc được tệp (sandbox Windows chặn mọi lệnh; cần `-c 'windows.sandbox="unelevated"'`) — **không tính**. Lần 2: 5 phát hiện (4 Quan trọng, 1 Nhỏ), cả 5 có thật, đã sửa (bảng dưới) |

| # | Phát hiện Codex | Đánh giá | Cách sửa |
|---|---|---|---|
| 1 | Quan trọng: app chết sau migration mà trước khi tạo A/B thì lần sau không tạo nữa | Có thật | CSDL mới: mọi migration + tạo A/B trong **một** transaction (`openProfileStore(file, { seedOnCreate })`) |
| 2 | Quan trọng: `--start-url` và lỗi `loadURL` ghi nguyên URL (có thể chứa token) | Có thật | Log chỉ ghi `scheme://host/…` (bỏ đường dẫn, query, fragment, đăng nhập); URL không phải http(s) chỉ ghi scheme; lỗi `loadURL` chỉ ghi mã lỗi |
| 3 | Quan trọng: chưa lọc `will-redirect` và điều hướng iframe | Có thật | Thêm `will-redirect`, `will-frame-navigate`; khung chính chỉ http(s); iframe thêm `about:blank`, `about:srcdoc`, `data:`, `blob:` có nguồn http(s) |
| 4 | Quan trọng: process-probe Windows có thể báo `clear` giả với đường dẫn tiếng Việt | Có thật | So khớp ngay trong PowerShell: thư mục truyền qua biến môi trường, xác nhận từng ký tự; khớp đúng ranh giới thư mục; `electron.exe` không đọc được đường dẫn => `unobservable` |

Codex kiểm lại sau khi sửa: **lần 1** nêu #2 còn lộ đường dẫn, #3 kiểm thử dùng sự kiện giả và chính sách `about:`/`blob:` quá rộng,
#4 còn đường `clear` giả — cả ba có thật, đã sửa như bảng trên. **Lần 2** (lần đầu lỗi do nháy kép trong lệnh PowerShell, không tính):
xác nhận #2 đã xử lý và kiểm thử iframe thật có giá trị; nêu #4 còn hai điểm (đường dẫn rỗng, khớp nhầm tiền tố) — có thật, đã sửa.
**Lần 3** (chỉ process-probe): **không có phát hiện Nghiêm trọng**; xác nhận 4 điểm trước đã sửa đúng. Nêu: đường dẫn tương đương
(8.3, junction, `\\?\`) — đã sửa bằng giải đường dẫn thật (`realpathSync.native`), có ca thật qua junction; dọn dẹp kiểm thử thật
chưa chắc — đã sửa (chờ tiến trình thoát thật, đăng ký dọn trước, đối chứng `dist-old` còn sống). Không chạy Codex lần 4 vì lần 3 không còn lỗi nghiêm trọng.
Giới hạn còn lại: tiến trình bị ẩn hoàn toàn khỏi danh sách (người dùng khác/quyền hạn chế) không phát hiện được; Electron trong
kiểm thử do chính bộ kiểm thử chạy cùng người dùng nên rủi ro thấp, và kiểm thử còn kiểm mã thoát + khóa thư mục dữ liệu.

Giới hạn đã chấp nhận: (a) CSDL **đã** bị tạo dở bởi mã cũ (thiếu A/B nhưng schema > 0) không tự sửa — không phân biệt được với việc
người dùng chủ ý xóa A/B (Codex đồng ý); máy Windows này bắt đầu với CSDL mới nên không bị. (b) Iframe cho phép `data:` và `blob:`
nguồn web là lựa chọn chức năng, không phải kiểm tra nguồn gốc. (c) Log vẫn ghi tên máy chủ của start URL.
| 5 | Nhỏ: luôn mở cổng fixture, cổng bận thì thoát kể cả khi có `--start-url` | Có thật | Chỉ mở fixture khi kiểm thử hoặc không có `--start-url`; báo lỗi rõ khi cổng bận |

Chưa kiểm tra / còn tồn tại: luồng thoát Electron (`before-quit`, `will-prevent-unload`) vẫn chưa có kiểm thử tự động.
Ca Chromium thật mới phủ iframe sang giao thức lạ; các scheme khác (`file:`, `chrome:`…) và chuyển hướng khung chính sang
scheme nguy hiểm chỉ được thử bằng sự kiện phát tới listener thật. Cổng fixture bận + `--start-url` chỉ kiểm thủ công.

## Lượt 4 — 18/11/2026 (sửa lỗi M1 theo Codex, kế hoạch tổng thể v1.4)

macOS 27.2 (arm64) · Node.js 26.13.0 · Electron 45.3.3

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | **Đạt 33/33** (thêm: xóa đồng thời, xóa lỗi giữa chừng, app thoát giữa lúc xóa, xóa song song với vòng tự xóa, `shutdown()`, schema v3). |
| `npm run test:electron` | **Đạt 66/66, 0 SKIP**. |
| `npm run test:manager` | **Đạt 29/29**. |
| Lỗi M1 do Codex phát hiện | Đã sửa: mở/sửa khi đang xóa; xóa dở (schema v3 `deleting_at`, tự xóa tiếp khi khởi động); dọn hai lần; thoát app chạy đua với xóa; trang web hủy thoát bằng `beforeunload`. |
| Chưa kiểm tra | Luồng thoát Electron (`before-quit`, `will-prevent-unload`) chưa có kiểm thử tự động, chỉ kiểm bằng đọc mã. Chưa chạy trên Windows. |

## Lượt 3 — 17/11/2026 (Claude Code: nghiệm thu đợt 0, làm đợt 1)

macOS 27.2 (arm64) · Node.js 26.13.0 · Electron 45.3.3 · chạy từ terminal thường (không sandbox Codex)

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | **Đạt 27/27** (thêm 8 test `profile-service`). |
| `npm run check:electron-sqlite` | **Đạt**: Electron 45.3.3 / Node 24.22.3 / SQLite 3.54.1. |
| `npm run test:electron` (đợt 0, 3 lần khởi động) | **Đạt 66/66, 0 SKIP**. `ps` quan sát được; không còn tiến trình Electron/helper sau mỗi lần. Lỗi SIGABRT ở lượt trước là do môi trường sandbox của Codex, không phải do mã. |
| `npm run test:manager` (đợt 1, 2 lần khởi động) | **Đạt 29/29**. |
| Giao diện cửa sổ quản lý | Đã chụp ảnh với dữ liệu giả (giao diện sáng). Chưa bấm thử bằng tay. |
| Đăng nhập thủ công Facebook/TikTok | Chưa thử. |

## Xác minh từ Codex · 17/11/2026

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | 19/19 đạt, gồm CRUD, lưu qua lần mở lại, nâng cấp schema và rollback migration. |
| `npm run check:electron-sqlite` | Đạt với Electron 45.3.3, Node nhúng 24.22.3 và SQLite 3.54.1. |
| `npm run test:electron` | 9 lỗi, 3 bỏ qua. Cả ba tiến trình Electron thoát với SIGABRT trước khi ghi kết quả. Nhật ký macOS cho thấy tiến trình dừng tại bước đăng ký ứng dụng GUI. Phép kiểm tra tiến trình con bị bỏ qua vì `ps` trả về EPERM. |

Báo cáo Electron: `.test-data/run-2026-11-17T11-24-21-453Z/report.json`.
Để nghiệm thu tách phiên, chạy `npm run test:electron -- --require-process-check` trong Terminal macOS.

## Lượt 2 — 17/11/2026 (sửa harness đợt 0, nền metadata hồ sơ đợt 1)

macOS 27.2 (arm64) · Node.js 26.13.0 · Electron 45.3.3 (đã cài, chưa chạy được trong lượt này)

| Hạng mục | Kết quả |
|---|---|
| `node --test test/fixture-server.test.js test/process-probe.test.js test/profile-store.test.js` (nội dung của `npm run test:node`) | **Đạt 19/19** trên Node 26.13.0: fixture server 1, quan sát tiến trình 10, kho metadata hồ sơ 8. |
| Quan sát tiến trình khi `ps` bị `EPERM` | Đã sửa: trả về `unobservable`, harness ghi SKIP kèm lý do, không còn bị báo nhầm là "đang có tiến trình". Chỉ kiểm bằng test có `ps` giả; **chưa** chạy `ps` thật trong lượt này (lệnh cần phê duyệt, không được cấp). |
| `npm run test:electron` (3 lần khởi động) | **Chưa chạy** trong lượt này. |
| `npm run check:electron-sqlite` | **Chưa chạy** (lệnh cần phê duyệt, không được cấp). Chỉ biết tệp `Electron Framework` có chứa chuỗi `node:sqlite` và `DatabaseSync`; chưa xác nhận chạy được. |
| Gọi chạy qua `npm run …` | Chưa chạy; đã chạy trực tiếp lệnh `node --test` tương ứng như trên. |

Cần chạy tiếp (Codex hoặc Terminal macOS):

```bash
npm run test:node
npm run check:electron-sqlite
npm run test:electron                              # trong môi trường không cho xem tiến trình: kỳ vọng SKIP, không FAIL
npm run test:electron -- --require-process-check   # nghiệm thu từ Terminal macOS
```

## Lượt 1 — 17/11/2026 (đợt 0)

macOS 27.2 (arm64) · Node.js 26.13.0 · Electron 45.3.3

| Hạng mục | Kết quả |
|---|---|
| Cài Electron | Đã cài package, ghim phiên bản trong lockfile và xác minh SHA-256 của bộ chạy macOS arm64. |
| Cú pháp JavaScript | Đạt với toàn bộ tệp JavaScript trong `src`, `fixtures` và `test`. |
| Máy chủ fixture | `npm run test:fixture` đạt 1/1. |
| Tách dữ liệu A/B qua lần khởi động lại | Chưa xác minh. `npm test` qua phần fixture, rồi bị chặn ở bước kiểm tra tiến trình do `ps` trả về `EPERM` trong môi trường lệnh Codex (harness cũ coi lỗi này là "đang có tiến trình"; đã sửa ở lượt 2). Lệnh kiểm tra phiên bản Electron độc lập cũng kết thúc với `SIGABRT`. |
| Đăng nhập thủ công Facebook/TikTok | Chưa thử trên macOS hoặc Windows. |

Xem `docs/manual-testing.md` để kiểm tra đăng nhập thực tế.
