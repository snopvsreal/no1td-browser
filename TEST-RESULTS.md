# Kết quả kiểm tra

## Lượt 10 — 19/11/2026 (M2 bước B2b: buổi đo độ phủ ghi nhận trên Windows — ĐẠT)

Máy thử Windows (card Wi-Fi USB Ugreen WIFI6, mạng 5 GHz) ↔ máy đích trên Mac (cài lại, Node 24.22.1, cùng mạng Wi-Fi).
Script `tools/test-net/windows/buoi-do-b2b.ps1`, chạy bằng quyền quản trị (chủ dự án bấm UAC). Cả hai lần đều tự khôi phục
DNS, kiểm toán WFP (gốc = 0), pktmon và đọc lại xác nhận; tệp trạng thái đã được xóa (chỉ xóa khi khôi phục đã xác nhận).

**Lần 1 — CHƯA CHỨNG MINH**, lộ hai lỗi đúng loại mà B2b cần tìm:
1. **Bộ đọc gói tin hỏng trên card này:** pktmon ghi khung 802.11 (Frame Control 08 01 + LLC/SNAP) nhưng gắn nhãn Ethernet
   ⇒ 4.435 gói bị coi là "không phải IP", nguồn gói tin thiếu ở mọi mục. Kết luận lúc đó đúng là "chưa chứng minh" (không đạt giả).
   Sửa `tools/test-net/lib/pcapng.js`: chọn kiểu khung THẬT cho cả giao diện bằng phiếu đọc trọn vẹn (IP + cổng TCP/UDP), cả
   hai kiểu có phiếu ⇒ ném lỗi, không phiếu ⇒ mọi gói "không đọc được"; gói đọc được cả hai cách ⇒ bỏ; khung 802.11 mã hóa /
   phân mảnh / A-MSDU / LLC lạ / thiếu tiêu đề ⇒ đếm "không đọc được"; tháo VLAN sau SNAP; đối chiếu EtherType với phiên bản IP,
   kiểm IHL, độ dài IP/UDP, data offset TCP; DNS chỉ đọc trong phạm vi UDP. Kiểm thử mới trong `test/test-net/do-phu.test.js`.
   Codex kiểm 4 lần; lần 4 còn một nhận xét được giữ có chủ ý (gói mơ hồ bị bỏ kể cả khi cách kia chỉ ra mảnh IP không cổng —
   thiếu gói chỉ dẫn tới "chưa chứng minh", không tới đạt giả). Phân tích lại dữ liệu lần 1: 4.431/4.435 gói IP, 0 không đọc được.
2. **IPv6 giữa hai máy Wi-Fi không thông:** router chặn dò tìm hàng xóm IPv6 (multicast) giữa các máy Wi-Fi, cả hai chiều;
   tường lửa Mac tắt, máy đích nghe cả IPv6. Gói IPv6 gửi thẳng thì đi được.

**Lần 2 — ĐẠT (18/18 mục)**, với bản ghi hàng xóm IPv6 tĩnh thêm tay trên cả hai máy (Windows: `netsh … add neighbors …
store=active`, tự gỡ ngay sau buổi đo và kiểm lại là đã gỡ; Mac: `ndp -s`, chủ dự án tự nhập mật khẩu):

| Loại | IPv4 | IPv6 |
|---|---|---|
| tcp-http, tcp-https, websocket, stun, udp-443, dns-truc-tiep | ĐẠT (máy đích + gói tin + WFP) | ĐẠT (máy đích + gói tin + WFP) |
| dns-he-thong (A, AAAA) | ĐẠT | ĐẠT |
| loopback TCP/UDP (127.0.0.1, ::1) | ĐẠT (bẫy + WFP; pktmon `--comp nics` không thấy loopback, theo B.4 không bắt buộc) | ĐẠT |

Gói pcapng không đọc được: 0. Báo cáo đầy đủ (có IP) chỉ trong `.spike-data/b2b-20261119-143816/` (không lên git).
`npm test` đạt (node 101/101, electron 66/66, manager 36/36); một phép thử cũ `process-probe` (M1, không liên quan) thỉnh thoảng
trượt khi máy bận, chạy riêng 3 lần đều đạt.

**Hệ quả cho B4+:** mọi phép đo IPv6 giữa hai máy Wi-Fi trong mạng này cần bản ghi hàng xóm tĩnh hai phía. Chưa đưa vào script
(cần duyệt riêng): nếu duyệt, script sẽ ghi trạng thái, thêm bản ghi phía Windows và gỡ + kiểm lại khi khôi phục như DNS.

## Lượt 9 — 19/11/2026 (M2 bước B3: CDP qua pipe, CfT ghim, trợ giúp Job Object, khóa hồ sơ, vòng đời, NT3, NT11)

Cùng máy Windows. Mã thử nghiệm trong `spike/` (không vào sản phẩm). CfT **158.0.8127.36** ghim trong `spike/kernel-lock.json`
(SHA-256 zip + chrome.exe + cả cây giải nén 305 tệp). Trợ giúp `spike/job/no1td-job.cs` (biên dịch bằng csc có sẵn của .NET 4).

| Hạng mục | Kết quả |
|---|---|
| Pipe (`thu-pipe.js`, `thu-pipe-electron.js`) | **Đạt** — Chrome đã cài (chữ ký Google LLC hợp lệ) và CfT; từ Node và từ tiến trình chính Electron 45: bắt tay CDP, **0 cổng TCP nghe** trong cây, đóng pipe ⇒ cả cây thoát ~0,9 giây |
| Job Object (`thu-job.js`) | **10/10** — tạo Chromium bằng `JOB_LIST` (không khoảng hở); 12/12 tiến trình trong Job; đóng thường / app chết / trợ giúp bị giết ⇒ cả cây bị dọn ~0,6–1,2 giây; **đối chứng cháu mất cha**: tiến trình cháu không thấy qua ảnh chụp cây nhưng VẪN trong Job và bị dọn, trợ giúp ghi xác nhận Job rỗng |
| Vòng đời Phụ lục C (`thu-vong-doi.js`) | **17/17** — ở TỪNG khoảng (lấy khóa, trợ giúp chạy, đã cho phép, đã tạo/gán Job, đã ghi danh tính, đang chạy, đang đóng): app thứ hai bị từ chối "đang mở", giết app ⇒ cây cũ bị dọn, 0 chrome.exe của hồ sơ, mở lại đúng một lần; hai app cùng lúc ⇒ đúng một mở; PID dùng lại (lệch 1 µs) ⇒ không đụng; Chromium ngoài chiếm thư mục giữa chừng ⇒ không mở, không đụng nó, không kẹt khóa; tiến trình con bị tạm dừng ⇒ vẫn dọn trong 10 giây; trợ giúp bị giết đột ngột (mất bằng chứng) ⇒ **giữ khóa + hướng dẫn**, làm theo hướng dẫn ⇒ mở lại được |
| Tách dữ liệu NT11 (`thu-tach-du-lieu.js`) | **23/23** — A/B mỗi bên 4 loại (cookie JS, cookie HttpOnly, localStorage, IndexedDB) qua khởi động lại; **A và B chạy đồng thời** ghi/đọc xen kẽ không thấy nhau; C mới tinh trống; trang không thấy require/process/IPC; mỗi lần đóng có xác nhận |
| **NT3 vòng đời 5 hồ sơ × 100 vòng** (`thu-vong-lap.js`, chạy riêng, không việc khác song song) | **ĐẠT 500/500** trong 33 phút: 0 tiến trình sót (kể cả hậu duệ còn thấy), 0 khóa kẹt, 0 thư mục chưa nhả, 0 lần bị từ chối, 0 lần đóng không xác nhận, 0 lỗi; 10–15 tiến trình/vòng. Thời gian đóng đo được: trung vị 6,0 s, p95 7,7 s, **lớn nhất 9,6 s** (gần ngưỡng 10 s — phần lớn là chi phí đo: 3 truy vấn WMI mỗi lần kiểm × 5 hồ sơ song song; lần chạy ngắn 1–3,5 s) |
| Kiểm thử đơn vị khóa + cờ (`test/spike/*.test.js`) | **33/33 + 2/2** (khóa giả lập mọi ca Phụ lục C, khóa dọn/cướp, tranh chấp 10 lệnh, xác nhận Job rỗng, khởi động lại máy, cờ cấm mọi tiền tố `--`/`-`/`/`) |
| `npm test` / `check:electron-sqlite` | **Đạt** — node 100/100, electron 66/66, manager 36/36; sqlite đạt |

Phát hiện quan trọng khi chạy thật:
- **Node/Electron (libuv) tự đưa mọi tiến trình con vào một Job riêng có KILL_ON_JOB_CLOSE**: app chết ⇒ Windows giết trợ giúp
  ngay, trợ giúp không kịp dọn và ghi xác nhận. Kết quả "app chết ⇒ cây được dọn" ở các lần trước một phần là nhờ Job của libuv.
  Đã chạy trợ giúp `detached` để trợ giúp tự theo dõi app (kiểm lại bằng ca B, ca E và Phụ lục C).
- Chromium tự ghi `debug.log` cạnh chrome.exe khi bị dừng đột ngột ⇒ là ngoại lệ duy nhất khi băm cây CfT.
- Thiết kế cuối: bằng chứng "cả cây đã thoát" là **Job rỗng** (ActiveProcesses = 0) do trợ giúp xác nhận — báo qua kênh cho app
  và ghi tệp `<khóa>.job-rong`; ảnh chụp cây tiến trình chỉ là lớp kiểm thêm. Trợ giúp chỉ tạo Chromium sau khi thấy "cho phép"
  mang danh tính của nó trong tệp khóa ⇒ khóa chưa có danh tính trợ giúp thì chắc chắn chưa có Chromium.

Codex (B3): 8 lượt chỉ đọc. Các phát hiện Nghiêm trọng đã sửa: cuộc đua khóa dọn sót và gỡ khóa dọn không kiểm chủ (thẻ + khóa
cướp); danh tính theo mili giây dễ trùng (micro giây, kiểm trên cùng handle); PID app bị dùng lại (trợ giúp kiểm danh tính app);
kill lúc khởi chạy phải dọn rồi mở đúng một lần (giao thức "cho phép"); Chromium ngoài chiếm thư mục (khởi chạy hỏng ⇒ không mở,
dọn phiên); đọc khóa cũ (đọc lại sau khi xác định app chết); gỡ khóa khi chưa chứng minh mọi hậu duệ đã thoát (chuyển bằng chứng
sang Job rỗng + tệp xác nhận); cờ thêm lách được bằng "-" hoặc "/" (đổi sang danh sách cho phép). Quan trọng đã sửa: băm cả cây CfT,
tar theo đường dẫn tuyệt đối, lỗi spawn trợ giúp, tệp khóa ghi dở (tạo nguyên tử), đạt giả trong các kịch bản thử (Job/pipe/NT3/
NT11). Lượt 8 chỉ còn một điểm Quan trọng trong phép thử pipe (con sinh sau ảnh chụp) — đã sửa, chạy lại đạt. Dừng vòng Codex ở đây.

Lệch so với kế hoạch đã duyệt (**chủ dự án đã duyệt 19/11/2026**): A.1 ghi "handle Job do app giữ, app chết ⇒ handle cuối đóng". Bản làm:
**trợ giúp giữ handle Job** và tự theo dõi app (giữ handle tiến trình app, kiểm đúng danh tính); app chết ⇒ trợ giúp dọn cả Job,
xác nhận rỗng rồi thoát; trợ giúp bị giết ⇒ handle Job đóng ⇒ Windows dọn cây (ca C). Lý do: chỉ trợ giúp (còn sống) mới xác
nhận được Job rỗng để làm bằng chứng gỡ khóa.

Giới hạn còn lại đã ghi trong mã: (1) mô hình tin cậy — tiến trình cùng người dùng Windows được tin (khóa chống tai nạn, không chống
mã độc cùng người dùng); (2) Chromium ngoài app mở đúng khoảng giữa "kiểm lockfile" và "tạo Chromium" chỉ được phát hiện qua
ProcessSingleton (khởi chạy hỏng ⇒ không mở); (3) CfT không có chữ ký riêng, tin lần tải đầu; (4) "thiếu quyền đóng" chỉ kiểm bằng
kiểm thử giả; (5) trợ giúp bị giết đột ngột ⇒ giữ khóa tới khi người dùng làm theo hướng dẫn hoặc khởi động lại máy; (6) tạo tệp
khóa dùng liên kết cứng — cần NTFS.

## Lượt 8 — 19/11/2026 (M2 bước B2b: chuẩn bị buổi đo độ phủ — CHƯA chạy buổi đo)

Cùng máy Windows. Thêm: `doi-chung.js` (lưu lượng đối chứng), `lib/pcapng.js`, `do-phu.js` (phân tích theo bảng B.4),
`windows/buoi-do-b2b.ps1` (buổi đo quản trị, đổi tạm DNS theo M2-6), endpoint tải nhật ký có giới hạn trên máy đích,
runbook mục 4 (các bước cho chủ dự án + khôi phục tay).

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | **Đạt 67/67** (thêm 4 nhóm kiểm thử B2b: pcapng hai thứ tự byte/VLAN/IPv6 mảnh/gói cắt/khối hỏng; đối chứng đầu-cuối IPv4+IPv6+DNS hệ thống+loopback ⇒ ĐẠT khi đủ tín hiệu; **hơn 25 ca "không được đạt giả"**: thiếu gói/WFP/máy đích/bẫy, lệch thời gian, sai IP nguồn, sai ứng dụng WFP, thiếu mã thử, sai cổng dịch vụ, sai loại truy vấn A/AAAA, DNS đi router, thiếu IPv6, loại lạ, mục sai đặc tính, gói không đọc được > 1%; bản ẩn IP; endpoint nhật ký) |
| `test:electron --require-process-check` / `test:manager` / `check:electron-sqlite` | **Đạt** 66/66, 36/36, đạt |
| `buoi-do-b2b.ps1 -ChiKiemTra` với máy đích chạy thử tại chỗ | SẴN SÀNG phần không cần quyền quản trị; không tạo tệp trạng thái; thiếu `-IpMayDichV6` trên máy có IPv6 ⇒ CHƯA SẴN SÀNG; `-CongDns` ≠ 53 ⇒ từ chối |
| Chạy thật / `-KhoiPhuc` không có quyền quản trị | Từ chối ngay, không đổi gì |
| Buổi đo thật (quyền quản trị, Mac làm máy đích) | **CHƯA CHẠY** — cần chủ dự án (runbook mục 4) |

Codex (B2b): 7 lượt. Lượt 1: 5 Nghiêm trọng (khôi phục dừng khi tệp trạng thái hỏng; báo khôi phục khi chưa xác nhận; khôi phục
DNS sai card; ghép nhầm tín hiệu; ĐẠT khi thiếu loại/IPv6) + 9 Quan trọng — đã sửa (tệp trạng thái ghi nguyên tử + bản sao, cờ
từng bước ghi TRƯỚC khi đổi; kiểm toán chỉ đặt lại đúng một mục; DNS theo GUID, so cả máy chủ đang dùng; khung thời gian, IP nguồn,
cổng dịch vụ, mã thử, ứng dụng WFP; đủ loại cho IPv4+IPv6). Lượt 2–6: các điểm hẹp dần — xác nhận pktmon dừng phải có bằng chứng
(không biết = lỗi), quyền sở hữu phiên pktmon (start thành công = của mình; đã ra lệnh dừng / dùng bản sao thì chỉ tin bằng chứng
tệp ghi), kiểm đủ trường trạng thái, gói bị cắt, loại truy vấn A/AAAA, cổng DNS 53, **lỗi PowerShell trả mảng rỗng thành $null làm
mọi lần khôi phục báo lỗi (đã kiểm thực tế và sửa bằng `,@()`)**. Lượt 7: xác nhận các sửa; phát hiện một hồi quy do chính lượt
sửa trước (máy mà `pktmon status` không nêu tệp ghi thì không bao giờ dừng phiên của mình) — đã sửa (bằng chứng status chỉ dùng
khi đã hiệu chỉnh). Dừng vòng Codex ở đây.

Rủi ro còn lại đã chấp nhận: (1) trên máy mà `pktmon status` không nêu tệp ghi, nếu trong ~1 phút buổi đo có người khác **dừng
phiên ghi của buổi đo rồi bật phiên mới**, khôi phục có thể dừng phiên mới đó; (2) cách nhận diện phiên pktmon (tên ETW `PktMon`,
đường dẫn tệp trong `pktmon status`) và việc `auditpol /backup` có dòng cho mục đang tắt **chưa kiểm được trên máy thật** (cần quyền
quản trị) — nếu sai, buổi đo tự dừng TRƯỚC khi đổi gì (kiểm toán) hoặc trước khi phát lưu lượng (pktmon) và báo rõ;
(3) định dạng pcapng thật của `pktmon etl2pcap` chưa thấy — kiểm thử dùng tệp dựng theo đặc tả.

## Lượt 7 — 19/11/2026 (M2 bước B2a: bộ công cụ đo mạng `tools/test-net/`)

Cùng máy Windows với lượt 5–6. Node thuần, không thêm gói.

| Hạng mục | Kết quả |
|---|---|
| `npm run test:node` | **Đạt 63/63** (thêm 23 cho công cụ đo: địa chỉ IPv6 mọi cách viết, nhật ký chỉ trong `.spike-data` kể cả qua junction, che mật khẩu theo giá trị, lỗi ghi tệp không làm sập, chứng thư X.509 tự ký, STUN/DNS/WebSocket, gói hỏng không làm sập máy đích, nghe hai ngăn xếp `::`, ba loại proxy với xác thực đúng/sai/thiếu, mở hỏng giữa chừng nhả hết cổng, bẫy loopback, NT12) |
| `test:electron --require-process-check` / `test:manager` / `check:electron-sqlite` | **Đạt** 66/66, 36/36, đạt |
| Trình duyệt thật (Chromium trong ứng dụng Claude), máy đích chạy trên chính máy này | Trang thử: yêu cầu mỗi giây 9/9 không lỗi; WebSocket kết nối; WebRTC lấy được ứng viên `srflx` từ STUN bẫy; máy đích ghi đủ TCP, HTTP, WS, STUN, ICE và đánh dấu đỏ "⚠ IP THẬT" đúng địa chỉ cấu hình |
| Quan sát mạng nhà | Máy Windows có **IPv6 công khai** (địa chỉ không ghi ở đây) ⇒ ca IPv6 ở B4 là rủi ro thật, phải đo |

Codex (B2a), 3 lượt:
- **Lần 1** — 3 Nghiêm trọng: URL hỏng làm sập máy đích (đã xác nhận bằng thử thật: URL `http://[sai` tới được hàm xử lý và `new URL` ném lỗi);
  chuẩn hóa IPv6 thiếu (`::ffff:c0a8:105`, dạng đầy đủ) làm sót cảnh báo IP thật; `crypto.getRandomValues` trên trang HTTP
  (đánh giá **không có thật** — chỉ `crypto.subtle` đòi HTTPS — vẫn thêm đường lùi). 6 Quan trọng, 2 Nhỏ: mật khẩu có thể lọt
  qua CONNECT, lỗi UDP bị nuốt, bẫy treo khi cổng UDP bị chiếm, chứng thư sai với IPv6 có IPv4 nhúng, kiểm thử thiếu ca, proxy
  mặc định nghe `0.0.0.0`, SOCKS5 không kiểm phiên bản, chữ trang về DNS, mất zone. Tất cả đã sửa (riêng giới hạn "chỉ thấy cổng
  đang nghe" là bản chất công cụ: ghi rõ ở README, bù bằng đối chứng và bản ghi gói tin B2b).
- **Lần 2** — không Nghiêm trọng; 5 Quan trọng: junction trong `.spike-data` trỏ ra ngoài, lỗi ghi nhật ký làm sập, quy tắc
  "nghe LAN phải có danh sách nguồn" chỉ ở dòng lệnh, mở hỏng giữa chừng để cổng treo, proxy mất zone — đã sửa, có kiểm thử.
  Che bí mật theo giá trị không phải bảo đảm tuyệt đối — đã ghi rõ ở README.
- Không chạy lần 3 vì lần 2 không còn lỗi nghiêm trọng.

Chưa làm (B2b, cần chủ dự án): chạy máy đích trên Mac; đo độ phủ `pktmon` trên card Wi-Fi USB; đường đi DNS tới DNS bẫy (chờ
quyết định); đối chứng bằng trình duyệt thật cần cầu proxy và cách khởi chạy Chromium (B3–B4).
Giới hạn còn lại: kiểm tra nơi ghi nhật ký không chống được việc cố ý đổi liên kết giữa lúc kiểm và lúc mở; tạo symlink tệp
trên Windows cần quyền nên ca đó có thể không chạy.

## Lượt 6 — 19/11/2026 (M2 bước B1: tệp cài và hướng dẫn máy Windows)

Cùng máy với lượt 5 (Windows 10 LTSC 21H2, Dell G5 5590, i5-8300H, 8 GB RAM lắp đặt, Wi-Fi) · Node 24.22.1 · Electron 45.3.3.

| Hạng mục | Kết quả |
|---|---|
| `scripts\cai-dat-windows.ps1 -KiemThu` (thư mục dự án chính, 35 ký tự) | **ĐẠT B1**: `npm test` (Node 40/40, Electron 66/66, Quản lý hồ sơ 36/36), `test:electron --require-process-check` 66/66 0 SKIP, `check:electron-sqlite` đạt. 2 CHÚ Ý: nguồn điện không xác định được (Windows không thấy pin), đang dùng Wi-Fi |
| Máy "mới" giả lập: clone sạch (không `node_modules`, không Electron) vào thư mục ngắn (26 ký tự), chạy tệp cài `-KiemThu` | **ĐẠT B1**: `npm ci` + tải Electron (kiểm SHA-256 theo `checksums.json`) + toàn bộ kiểm thử |
| Clone sạch vào thư mục sâu (101–112 ký tự) | Trước khi có kiểm tra: Electron **trượt 2/64** ở lần khởi động đối chứng — IndexedDB "Unable to create writable file", đường dẫn tệp 252 ký tự. Sau khi có kiểm tra: tệp cài báo `[THIẾU]` đường dẫn, mã 1, không cài gì |
| Mã thoát tệp cài | 0 = ĐẠT B1 (đã kiểm thử); 3 = sẵn sàng nhưng chưa kiểm thử; 1 = thiếu; 2 = kiểm thử không đạt — đã thử 0, 1, 3 |
| Cấu hình máy (kế hoạch M2 mục 4.2) | **Chủ dự án xác nhận đúng toàn bộ 19/11/2026** (máy, CPU, 8 GB RAM, Windows 21H2, ổ đĩa, Wi-Fi, cắm điện khi đo). N = 15 cố định |

Phát hiện khi làm B1:
- **Electron 45 không tự tải chương trình** khi `npm install`/`npm ci` (gói không có lệnh cài); README cũ ghi sai. Đã sửa README;
  tệp cài tự chạy `node_modules\electron\install.js` và xóa các biến môi trường làm bỏ qua/đổi nguồn mã băm (chỉ trong tiến trình).
- **Đường dẫn dự án quá sâu** làm Chromium không ghi được IndexedDB. Thêm `test/support/path-guard.js`: kiểm thử Electron dừng sớm
  với thông báo rõ khi thư mục dự án > 80 ký tự (ngưỡng thận trọng của bộ thử, không phải giới hạn chung của Windows).
- **Lỗi bộ kiểm thử M0** (`src/main.js`): lỗi từ trong trang ghi vào tệp kết quả thành `[object Object]`, che mất nguyên nhân. Thêm
  `errorText()` chỉ dùng khi ghi tệp kết quả kiểm thử. Ngoài phạm vi chữ của B1 (không sửa `src/` trừ lỗi B0) — báo chủ dự án.

Codex (B1): lần 1 — 5 Quan trọng, 5 Nhỏ, không Nghiêm trọng: mô tả "không đổi gì trên hệ thống" chưa chính xác; hướng dẫn bảo
gửi toàn bộ màn hình (có tài khoản, đường dẫn); "ĐẠT" khi chưa kiểm thử/thiếu Electron; danh sách xác nhận thiếu ổ đĩa/mạng;
`errorText` ngoài phạm vi; ngưỡng 80 trình bày như giới hạn Windows; không chỉ nơi clone; N tính trên RAM làm tròn; suy luận nguồn
điện/mạng thiếu bằng chứng; tên tài khoản trong kế hoạch. Tất cả có thật, đã sửa (trừ `errorText`: giữ, báo chủ dự án).
Lần 2 — không Nghiêm trọng; còn: RAM dự phòng tự đoán N, mã pin diễn giải quá rộng, "Wi-Fi" khi chưa nhận ra loại mạng, mã thoát 0
cho cả "chưa kiểm thử", thông báo 80 ký tự — đã sửa hết (N "chưa xác định" khi không đọc được RAM; ánh xạ từng mã pin; mã thoát 3).
Không chạy Codex lần 3 vì lần 2 không còn lỗi nghiêm trọng.
Giới hạn: không phát hiện được trường hợp CIM chỉ trả một phần số thanh RAM; nhận diện mạng dây/Wi-Fi dựa vào mô tả card.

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
