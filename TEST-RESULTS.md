# Kết quả kiểm tra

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
