# no1td Browser — đợt 1

Trình duyệt Electron nhiều hồ sơ. Khởi động mở cửa sổ **Quản lý hồ sơ**: tạo, sửa tên/ghi chú,
mở, xóa hồ sơ. Mỗi hồ sơ một session `persist:` riêng, mở trong cửa sổ có tiêu đề
`no1td · <tên hồ sơ>` (nhãn hồ sơ luôn đứng đầu tiêu đề, kể cả khi trang đổi `<title>`).
Metadata hồ sơ lưu trong SQLite (`<dữ liệu>/no1td-profiles.sqlite`).

- **Đợt 0** (xong): chứng minh cô lập và bền vững dữ liệu giữa hai hồ sơ A/B.
- **Đợt 1** (xong): quản lý danh sách hồ sơ bằng giao diện, nối `profile-store` vào `main.js`.

Chưa có: thay đổi fingerprint/User-Agent, proxy, tự động đăng nhập.

**Kế hoạch tổng thể: [docs/KE_HOACH_TONG_THE.md](docs/KE_HOACH_TONG_THE.md).** Quy tắc làm việc: [CLAUDE.md](CLAUDE.md).

## Tiếp tục trên máy mới

```bash
git clone https://github.com/snopvsreal/no1td-browser.git
cd no1td-browser
npm ci                             # cài gói đúng phiên bản theo package-lock.json
node node_modules/electron/install.js   # Electron 45 KHÔNG tự tải chương trình khi npm ci/install
npm test               # kỳ vọng: Node 39/39, Electron 66/66, Quản lý hồ sơ 36/36
npm start
```

Trên Windows dùng tệp cài (kiểm tra máy, cài gói, tải Electron, chạy kiểm thử; không đổi gì trên hệ thống):
`powershell -ExecutionPolicy Bypass -File scripts\cai-dat-windows.ps1 -KiemThu` — xem
[docs/runbooks/MAY_WINDOWS_PHU.md](docs/runbooks/MAY_WINDOWS_PHU.md).

Cần Node.js ≥ 22.13. Thư mục `.no1td-data/`, `.test-data/` không nằm trong git (dữ liệu cục bộ, tạo lại khi chạy).

## Cấu trúc

```
src/main.js              tiến trình chính: thư mục dữ liệu, cửa sổ quản lý, cửa sổ hồ sơ, IPC, menu, chế độ kiểm thử
src/profiles.js          hồ sơ A/B cố định, chỉ dùng cho test đợt 0 (persistence.test.js)
src/fixture-server.js    HTTP server cục bộ 127.0.0.1:47321 phục vụ trang fixture
src/profile-store.js     metadata hồ sơ trong SQLite, migration có phiên bản
src/profile-service.js   logic quản lý hồ sơ (kiểm tra dữ liệu từ renderer, tạo sẵn A/B, mở/xóa), không phụ thuộc Electron
src/manager/             cửa sổ Quản lý hồ sơ: index.html, manager.js, manager.css, preload.js (API hẹp window.no1td)
fixtures/index.html      trang fixture (cùng origin cho cả A và B)
fixtures/fixture.js      ghi/đọc cookie JS có hạn, cookie HttpOnly có hạn, localStorage, IndexedDB
test/persistence.test.js kiểm thử Electron: ghi → thoát hẳn → khởi động lại → xác nhận (3 lần chạy)
test/support/process-probe.js quan sát tiến trình Electron/helper: clear | running | unobservable
test/fixture-server.test.js   thuần Node: fixture server
test/process-probe.test.js    thuần Node: phân loại kết quả ps/PowerShell (kể cả EPERM)
test/profile-store.test.js    thuần Node: CRUD, nâng cấp schema, lưu qua lần mở lại
test/profile-service.test.js  thuần Node: tạo sẵn A/B, kiểm tra dữ liệu, mở/đổi tên/xóa với runtime giả
test/manager.test.js          kiểm thử Electron: cửa sổ quản lý qua preload + IPC thật, 2 lần khởi động
scripts/check-electron-sqlite.js kiểm tra profile-store với node:sqlite nhúng trong Electron
docs/manual-testing.md   kiểm thử thủ công Facebook/TikTok trên macOS và Windows
TEST-RESULTS.md          nền tảng và kết quả thực tế đã chạy
```

## Cấu hình bảo mật nội dung web

Mọi cửa sổ hồ sơ (kể cả popup do trang mở) dùng:

| Thiết lập | Giá trị |
|---|---|
| `sandbox` | `true` |
| `contextIsolation` | `true` |
| `nodeIntegration` / `InWorker` / `InSubFrames` | `false` |
| `webviewTag` | `false` |
| preload / IPC bridge | **không có** (không `preload`, không `ipcMain` handler) |

Thêm: chỉ cho điều hướng `http:`/`https:`; popup ở lại cùng hồ sơ; từ chối mọi
quyền trừ `fullscreen` và `clipboard-sanitized-write`; chặn `<webview>`.
Một thư mục dữ liệu chỉ được một tiến trình dùng (single-instance lock).
User-Agent giữ mặc định của Electron (không chỉnh sửa).

### Cửa sổ Quản lý hồ sơ

Là trang cục bộ `src/manager/index.html` (CSP chặt, không tải gì từ mạng), cũng `sandbox` +
`contextIsolation`, session riêng trong bộ nhớ `no1td-manager`. **Chỉ cửa sổ này** có preload,
expose `window.no1td` gồm `list`, `create`, `update`, `open`, `remove`, `onChanged`
(không expose `ipcRenderer`). Tiến trình chính chỉ nhận IPC từ khung chính của cửa sổ quản lý
có URL đúng trang cục bộ; nơi khác nhận `NO1TD_FORBIDDEN`.
Mọi dữ liệu từ renderer bị coi là không tin cậy: chỉ nhận `name`/`notes` dạng chuỗi; partition
và id do ứng dụng sinh. Lỗi nội bộ không lộ chi tiết (chỉ mã `NO1TD_INTERNAL`).

Hành vi:
- Lần đầu tạo CSDL hồ sơ: tạo sẵn `Hồ sơ A`/`Hồ sơ B` trỏ vào `persist:no1td-profile-a`/`-b`,
  nên cookie/đăng nhập từ đợt 0 vẫn còn. Xóa hết hồ sơ sau đó thì không tạo lại.
- **Mở** hồ sơ đang mở thì đưa cửa sổ của nó lên trước, không mở cửa sổ thứ hai.
- **Sửa** tên khi đang mở: tiêu đề mọi cửa sổ của hồ sơ (kể cả popup) đổi theo.
- **Xóa**: chỉ khi hồ sơ không có cửa sổ nào đang mở; hỏi xác nhận, xóa cookie, storage, cache
  của partition rồi xóa metadata. Thư mục `Partitions/<tên>` (đã trống dữ liệu) có thể còn trên đĩa.
- Menu **Hồ sơ → Quản lý hồ sơ** (`Cmd/Ctrl+Shift+M`) mở lại cửa sổ quản lý khi đã đóng.

## Cài đặt

Cần Node.js ≥ 22.13 (có `node:sqlite` không cần cờ; máy phát triển dùng v26.13.0).

```bash
npm install --save-dev electron
```

Muốn giữ cache npm và bản tải Electron trong thư mục dự án (không ghi vào thư mục người dùng):

```bash
# macOS / Linux
electron_config_cache="$PWD/.electron-cache" npm install --save-dev electron --cache "$PWD/.npm-cache"
```
```powershell
# Windows PowerShell
$env:electron_config_cache = "$PWD\.electron-cache"; npm install --save-dev electron --cache "$PWD\.npm-cache"
```

## Chạy

```bash
npm start                                              # mở cửa sổ Quản lý hồ sơ
npm start -- --start-url=https://www.facebook.com      # hồ sơ được mở sẽ tải URL này (mặc định: fixture)
npm start -- --no1td-data-dir=./.manual-data           # chọn thư mục dữ liệu
```

- Thư mục dữ liệu mặc định (khi chạy từ mã nguồn): `./.no1td-data`.
  Dữ liệu của từng hồ sơ nằm ở `<dữ liệu>/Partitions/no1td-profile-a` và `.../no1td-profile-b`.
- Cũng có thể dùng biến môi trường `NO1TD_DATA_DIR`, `NO1TD_START_URL`, `NO1TD_FIXTURE_PORT`.
- Cổng fixture cố định (mặc định 47321) vì origin gồm cả cổng; đổi cổng = đổi origin = dữ liệu cũ không còn thấy. Có `--start-url` thì không mở cổng fixture (cổng bận không làm app thoát).
- Đóng cả hai cửa sổ là thoát hẳn ứng dụng, trên cả macOS (khác thói quen macOS, có chủ đích để dễ kiểm thử).

Trong cửa sổ quản lý, bấm **Mở** ở `Hồ sơ A` và `Hồ sơ B`. Trên trang fixture: nhập một giá trị giả →
**Ghi dữ liệu** → **Đọc lại**. Làm ở A với `A-test`, ở B với `B-test`, thoát, mở lại: mỗi hồ sơ phải hiện
lại đúng giá trị của nó.

## Kiểm thử tự động

```bash
npm run test:node      # thuần Node, không cần Electron hay màn hình: fixture server,
                       # phân loại quan sát tiến trình, kho metadata hồ sơ SQLite, dịch vụ hồ sơ
npm run test:electron  # kiểm thử bền vững A/B qua 3 lần khởi động Electron (= test:persistence)
npm run test:show      # như trên nhưng hiện cửa sổ
npm run test:manager   # cửa sổ Quản lý hồ sơ qua 2 lần khởi động Electron
npm test               # test:node, test:electron rồi test:manager
npm run check:electron-sqlite   # profile-store với node:sqlite nhúng trong Electron (không mở cửa sổ)

# Bắt buộc quan sát được tiến trình (dùng khi nghiệm thu, từ Terminal macOS):
npm run test:electron -- --require-process-check
```

Lệnh con: `npm run test:fixture`, `npm run test:store`, `npm run test:service` chạy riêng từng tệp test Node.

`test/manager.test.js` (`NO1TD_TEST_PHASE=manager`) gọi `window.no1td` từ bên trong trang quản lý,
tức là đi qua preload và IPC thật: CSDL mới có sẵn A/B đúng partition đợt 0; từ chối partition tự chọn,
tên rỗng, sửa partition; tạo + mở hồ sơ C (partition riêng, không preload, trang web không thấy
`window.no1td`); đổi tên làm đổi tiêu đề cửa sổ; không xóa được khi đang mở; đóng rồi xóa (cookie của
partition trống); tạo D. Lần khởi động #2 cùng thư mục: danh sách đúng A, B, D.

`test/persistence.test.js` chạy lặp lại được; mỗi lần dùng thư mục mới
`.test-data/run-<thời gian>/` và một nonce ngẫu nhiên, dữ liệu dạng `A-<nonce>` / `B-<nonce>`.

1. **Lần khởi động #1 (write)**: ghi vào A và B: cookie JS `no1td_js` (Max-Age 30 ngày),
   cookie `no1td_http` HttpOnly do server đặt (Max-Age 30 ngày), localStorage, IndexedDB.
   Electron thoát bằng `app.quit()` sau khi `cookies.flushStore()` + `flushStorageData()`.
   Sau khi thoát, thư mục `Partitions/no1td-profile-a` và `-b` phải có trên đĩa.
2. **Xác nhận thoát hẳn**, sau **mỗi** lần khởi động:
   - tiến trình chính thoát với code 0, không do tín hiệu;
   - tệp kết quả `result-*.json` có trên đĩa, đọc được và báo `ok`;
   - không còn tiến trình nào chạy từ `node_modules/electron/dist` (kể cả helper/GPU/renderer).
   Lần chạy sau còn phải giành được single-instance lock của thư mục dữ liệu.

   Quan sát tiến trình (`ps` trên macOS/Linux, PowerShell trên Windows) có **ba** kết quả:

   | Trạng thái | Nghĩa | Xử lý |
   |---|---|---|
   | `clear` | thấy danh sách tiến trình, không có Electron | PASS |
   | `running` | thấy Electron/helper còn chạy | FAIL (trước khi chạy: dừng với mã 2) |
   | `unobservable` | `ps` lỗi (vd. `EPERM` trong sandbox) hoặc danh sách không chứa chính tiến trình kiểm thử | SKIP kèm lý do; ba lần chạy và kiểm tra mã thoát/dữ liệu trên đĩa vẫn tiếp tục |

   Khi có SKIP, cuối kết quả in dòng `CHÚ Ý … CHƯA xác minh được helper … đã thoát` và
   `report.json` có `processObservation.observable: false`. Mã thoát vẫn 0 nếu không có FAIL;
   thêm `--require-process-check` để biến `unobservable` thành FAIL.
3. **Lần khởi động #2 (read), cùng thư mục**: A đọc đủ 4 giá trị `A-<nonce>`, B đủ 4 giá trị
   `B-<nonce>`; cả 2 cookie vẫn là cookie có hạn (không phải session cookie, còn > 29 ngày);
   cookie HttpOnly không lộ ra `document.cookie`; dữ liệu của hồ sơ này không xuất hiện ở hồ sơ kia;
   session mặc định không có cookie fixture.
4. **Lần khởi động #3 (đối chứng)**, thư mục mới trống: không thấy gì. Bước này chứng minh bước 3 thật sự đọc từ đĩa.

Mỗi lần khởi động cũng kiểm tra: tiêu đề cửa sổ, partition `persist:`, `sandbox`/`contextIsolation`/`nodeIntegration`
thực tế (`getLastWebPreferences()`), trang không thấy `require`/`process`/`module`/`Buffer`/IPC,
A và B cùng origin nhưng khác thư mục storage.

Kết quả in ra console và lưu ở `.test-data/run-*/report.json` (đếm `passed`/`failed`/`skipped`).
Mã thoát 0 = không có FAIL; xem thêm số SKIP.
Dọn các lần chạy cũ: `node test/persistence.test.js --keep-only-last`.

Linux không có màn hình: `xvfb-run -a npm test`.

## Metadata hồ sơ

`src/profile-store.js` lưu metadata hồ sơ trong tệp SQLite cục bộ
(`defaultProfileDbPath(userData)` → `<userData>/no1td-profiles.sqlite`) bằng `node:sqlite`,
không thêm dependency. `src/main.js` mở tệp này khi khởi động (lỗi, vd. schema mới hơn, thì báo và thoát mã 6).

- Bảng `profiles`: `id`, `name` (1–100 ký tự), `partition` (`persist:…`, duy nhất, không đổi được sau khi tạo),
  `notes`, `created_at`, `updated_at`, `last_opened_at`. Partition mặc định `persist:no1td-profile-<id>`;
  có thể truyền `persist:no1td-profile-a`/`-b` để giữ dữ liệu đợt 0.
- API: `openProfileStore(file, { seedOnCreate? })` (CSDL mới: migration + tạo sẵn hồ sơ trong một transaction; xem `seededOnCreate()`) → `listProfiles`, `getProfile`, `getProfileByPartition`, `createProfile`,
  `updateProfile` (`name`, `notes`, `lastOpenedAt`), `deleteProfile` (chỉ xóa metadata, không xóa thư mục partition),
  `markDeleting`, `listDeleting` (trạng thái đang xóa, schema v3), `schemaVersion`, `initialSchemaVersion` (phiên bản lúc mở; 0 = CSDL vừa tạo), `close`.
- Migration: phiên bản lưu ở `PRAGMA user_version`; v1 tạo bảng, v2 thêm `notes`, `last_opened_at`, v3 thêm `deleting_at`.
  Mỗi migration chạy trong một transaction cùng việc tăng version; lỗi thì rollback. Tệp có schema mới hơn
  bản đang chạy bị từ chối mở (`NO1TD_SCHEMA_TOO_NEW`) và không bị sửa.
- Journal WAL, `synchronous = FULL`.

## Kiểm thử thủ công Facebook/TikTok

Xem [docs/manual-testing.md](docs/manual-testing.md).
