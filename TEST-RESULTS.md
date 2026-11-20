# Kết quả kiểm tra

## Lượt 18 — 20/11/2026 (M2 B4e: kiểm tra trước buổi đo, chuỗi nhiều buổi, diễn tập — đã duyệt "Duyệt, làm cả 1, 2, 3")

| Hạng mục | Kết quả |
|---|---|
| Diễn tập S1–S14 trên loopback (`dien-tap-b4e.js`, không cần Mac) | **ĐẠT cả 3 loại proxy** — http, https, socks5: mỗi loại 32/32 bản ghi mong đợi (S12 không áp dụng vì không có IPv6), ~12,7 phút, không bản ghi cấu hình thật lỗi, không sót trình duyệt, theo dõi mạng không báo sự cố. Không chứng minh "không rò" (không có mạng thật) |
| Kiểm tra trước buổi đo (`kiem-truoc-buoi.js`) chạy thật | Chặn đúng khi Mac không ở cùng mạng và khi Chrome thật đang mở; phát hiện **USB selective suspend đang bật** (bộ Wi-Fi Ugreen cắm USB — nghi phạm rớt mạng ở lần đo lại) |
| Máy đích giả "nhỏ giọt dữ liệu" | Kiểm tra trước tự dừng sau ~8 giây, báo chặn (không treo) |
| Chuỗi chạy không quyền quản trị / tham số sai | Từ chối; không ghi tín hiệu kết thúc khi không giữ khóa chuỗi |
| Truyền `-ThamSoKichBan '--loai=http --ho=v4'` qua PowerShell 5.1 | Thử thật: giữ nguyên thành một đối số |
| `npm test` | node 154/154, Electron 66/66, trình quản lý 36/36; `check:electron-sqlite` đạt |

Codex lượt 35–37 (chỉ đọc). Đã sửa: chuỗi dừng theo TRẠNG THÁI khôi phục trên đĩa (không chỉ mã 4) và khi mã thoát bất thường; Parsec đánh
dấu cần bật lại trước khi dừng (tệp dấu trên đĩa, bật lại ở lần sau nếu cửa sổ bị tắt ngang), xác nhận cả dịch vụ lẫn `parsecd`; parsecd
chạy ngoài dịch vụ ⇒ chuỗi từ chối; buổi đo chỉ chừa đúng PID chương trình nhận việc của chính buổi đó; chương trình nhận việc chỉ nhận
buổi tạo sau lúc nó bắt đầu, có `--so-buoi`, từ chối tham số lạ; tín hiệu kết thúc ghi ở mọi đường thoát (khi giữ khóa); khóa độc quyền
cho cả chuỗi; diễn tập đòi đủ bộ bản ghi và đúng cấu hình; kiểm tra trước kiểm đủ cấu hình (cổng, vùng, cặp đăng nhập, SPKI), so IPv6
chuẩn hóa, hạn tổng HTTP. Rủi ro chấp nhận: máy tắt ngang khi Parsec đang dừng ⇒ Parsec chỉ bật lại ở lần chạy chuỗi sau (kiểm tra
trước nhắc); chương trình nhận việc chết ngay sau lần kiểm ⇒ buổi chờ 10 phút rồi tự khôi phục. **Chưa chạy chuỗi thật** (cần Mac cùng
mạng).

## Lượt 17 — 20/11/2026 (M2 B4e: đo lại buổi 1 — proxy HTTP, chặng IPv4; sửa công cụ đo theo kết quả)

Buổi b2b-20261120-071403 (Parsec dừng hẳn, Chrome thật và OneDrive tắt). Kịch bản 34 bản ghi, khôi phục máy đạt. Chấm lần đầu thiếu
nhật ký Mac (Mac không trả lời cổng điều khiển) — chấm lại sau khi Mac trả lời.

| Kết quả chấm lại (bộ chấm đã sửa) | |
|---|---|
| ĐẠT | S2 (WebRTC), S3, S4, S5, S6, S7, S8, S9, S10, S13 |
| Chưa chứng minh | S1 (NetBIOS tới bộ phát Wi-Fi, kết nối tới máy chủ Claude không quy được), S11 và S12 (Wi-Fi máy Windows rớt/nối lại, đổi địa chỉ IPv6 nhiều lần) |
| Không đạt (do công cụ, không phải rò) | S14b: Mac ngừng trả lời ở pha cài worker; bản kê khai cũ chấm sai khoảng — kịch bản mới ghi "chưa đo được" |

Không thấy rò thật nào của trình duyệt thử. Nguyên nhân các ca hỏng: bộ chấm gán nhầm (S11: DNS "www.google.com" của tiến trình khác qua
svchost — Chromium thử không có tác vụ tra tên nào; S13: trình duyệt đối chứng S12d đang thoát) và mạng chập chờn (S12, S14b).

Sửa (đã duyệt "Duyệt, sửa rồi đo"): (1) rò DNS theo tên chỉ khi net-log Chromium có tác vụ tra tên (đếm ngược, chỉ với bản CfT đã kiểm
danh mục 158.0.8127.36); (2) đối chứng của lượt khác là ngoài phiên theo đúng PID + khoảng sống chính xác, không chồng lên lượt đang chấm;
(3) S14b hỏng ở pha cài ⇒ bản ghi không có khoảng đo; (4) kịch bản theo dõi mạng (đổi địa chỉ, Mac không trả lời) ⇒ lượt trùng là chưa
chứng minh; địa chỉ nguồn WFP gộp vào IP thật. Thêm: đọc DNS qua TCP trong pcapng; tên DNS từ bẫy Mac (chỉ khi không có lần kết nối khác
cùng IP + cổng nguồn trong 30 s); tên thử qua bất kỳ tiến trình nào (trừ PID đối chứng đã biết) là rò; DNS tên thường ở máy đích chỉ bỏ
qua khi quy được cho svchost/ứng dụng ngoài phiên.

Kiểm tra: `npm test` node 152/152, Electron 66/66, trình quản lý 36/36; `check:electron-sqlite` đạt. Codex lượt 28–32 (chỉ đọc): 28–31
có phát hiện Nghiêm trọng/Quan trọng, đều đã sửa và thêm kiểm thử; lượt 32 không còn lỗi mới, chỉ còn rủi ro chấp nhận:
- PID + cùng bộ 5 (cùng cổng nguồn) dùng lại trong 5 phút sau khi tiến trình đối chứng đầu buổi thoát, đồng thời mất SYN trong bản ghi gói.
- DNS tên thường do svchost gửi được bỏ qua: không chứng minh được ai yêu cầu; dựa vào net-log (Chromium thử không có tác vụ tra tên).
- Tính đầy đủ của net-log về tác vụ tra tên chỉ kiểm bằng thực nghiệm trên CfT 158.0.8127.36 (cấu hình thật 0, đối chứng hàng trăm).
- Theo dõi mạng lấy mẫu 2 giây: sự cố ngắn hơn có thể không được ghi.

## Lượt 16 — 19/11/2026 (M2 B4e: buổi đo thật đầu tiên — proxy HTTP, chặng IPv4)

**Phát hiện RÒ THẬT — S2 (WebRTC), cấu hình thật** (cầu + Job + cờ ranh giới, cấu hình proxy đọc lại từ net-log đúng "chỉ cầu"):
Chrome for Testing 158 vẫn (1) tra tên máy chủ STUN (`s2.<vùng>`) qua DNS hệ thống — 4 truy vấn UDP tới DNS bẫy trên Mac, không qua
proxy; (2) gửi gói STUN qua UDP THẲNG từ IP thật của Windows (IPv4 và IPv6) tới Mac:3478 — bẫy STUN nhận 8 gói từ IP thật. WFP quy
các luồng này cho chính tiến trình Chrome thử của phiên. ⇒ cờ `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` KHÔNG có tác
dụng trên bản này. Mọi ca khác (S1, S3–S14): WFP không có kết nối nào của Chrome thử tới Mac ở các bản ghi cấu hình thật.

**Bộ chấm chấm KHÔNG ĐẠT cả 14 ca — phần lớn là nhiễu, cần sửa bộ chấm:** trong buổi đo DNS cả máy trỏ về Mac và DNS bẫy trả mọi tên về
IP Mac, nên ứng dụng khác đang mở cũng kết nối tới Mac (Chrome thật ~2.700 lượt, ứng dụng Claude, Parsec, Defender, OneDrive, svchost).
Bộ chấm tính MỌI luồng tới Mac là rò bất kể tiến trình. Dữ liệu buổi đo giữ nguyên trong `.spike-data\b2b-20261119-221257` để chấm lại.

**Sửa sau buổi đo (20/11/2026):**
- **Chặn WebRTC:** thí nghiệm `spike/thu-webrtc.js` (phiên thật, STUN trên IP LAN, tên STUN phải tra DNS) tái hiện được 2/2 lần: chỉ có cờ ⇒
  dịch vụ mạng tự gửi 2 truy vấn DNS tra tên STUN; ghi chính sách WebRTC vào Preferences của hồ sơ ⇒ 0 DNS, 0 STUN, 0 ứng viên ICE. Phiên
  thật giờ tự ghi chính sách (`datChinhSachWebRtc`, fail-closed) + `--profile-directory=Default`. Chạy lại B4b với Chrome thật: ĐẠT.
- **Bộ chấm:** tách lưu lượng ngoài phiên theo quy tắc chặt (mục 2.7 kế hoạch con). Chấm lại buổi 1: luồng UDP của Parsec tới Mac không quy
  được ⇒ mọi ca bị tính rò ⇒ **kết quả S1–S14 buổi 1 không dùng để kết luận; phải đo lại khi tắt Parsec**. Riêng S2 là rò thật (net-log
  của chính phiên xác nhận dịch vụ mạng mở UDP tới DNS bẫy).
- **Giảm nhiễu:** DNS bẫy chỉ trả lời vùng thử; buổi đo ghi PID + khoảng sống của tiến trình đối chứng đầu buổi; trang thử gửi ICE sau 5 s.
- Codex lượt 21–27: siết ghép theo lần kết nối, PID dùng lại, sự kiện cũ; lượt 27 không còn Nghiêm trọng/Quan trọng (rủi ro còn lại ±3 s
  ghi ở kế hoạch con). `npm test`: node 141, electron 66, manager 36; `check:electron-sqlite` đạt.

Trục trặc vận hành đã sửa trước buổi này: (1) Chrome chạy bằng quyền quản trị tự mở lại ở quyền thường (ra ngoài Job/CDP) ⇒ kịch bản
trình duyệt chạy ở quyền thường qua giao ước tệp có mã phiên (`tools/test-net/chay-kich-ban-ngoai.js`); (2) khôi phục bỏ qua gỡ bản ghi
hàng xóm IPv6 (kiểm khóa sai kiểu bảng) ⇒ sửa `CoKhoa`; (3) mọi đường khôi phục dừng kịch bản + Chrome thử trước, khóa độc quyền buổi
đo / `-KhoiPhuc`. Codex 20 lượt cho các sửa này, lượt cuối không còn Nghiêm trọng/Quan trọng. Độ phủ công cụ trong buổi: ĐẠT 18/18.

## Lượt 15 — 19/11/2026 (M2 bước B4e: công cụ cho buổi đo S1–S14 — CHƯA đo thật)

Tệp mới: `tools/test-net/mac-b4.js` (Mac: máy đích + proxy HTTP/HTTPS/SOCKS5 + cổng điều khiển chỉ nhận từ máy thử; cặp đăng nhập giả
sinh mỗi lần chạy, chỉ trong bộ nhớ), `tools/test-net/danh-gia-b4.js` (bộ chấm), `spike/thu-ranh-gioi.js` (kịch bản S1–S14, mỗi ca
một bản ghi cấu hình thật + một bản ghi đối chứng), `spike/app-ranh-gioi.js` (app thật cho S7: có Job / không Job),
`tools/test-net/trang-thu/sw.js`, `sw-thu.js` (S14), `test/test-net/b4e.test.js`. Sửa: `spike/cdp-pipe.js` (cờ đo lường `--log-net-log`,
`--ignore-certificate-errors-spki-list` dựng từ giá trị đã kiểm — người gọi vẫn không truyền được cờ thô), `spike/phien-mang.js`
(`doLuong`, `urlKhoiDong`, `onDaKhoiChay`), `spike/doi-chung-trinh-duyet.js`, `spike/app-doi-chung.js` (IPC), `tools/test-net/lib/ranh-gioi.js`,
`tools/test-net/may-dich.js` (trang S14, `Alt-Svc` cho S4), `trang-thu.js` (`?chi=`), `buoi-do-b2b.ps1` (`-ThamSoKichBan`, chấm B4e,
cảnh báo nhật ký Security bị ghi đè), runbook mục 4b, kế hoạch con mục 2.7.

**Chạy thử trên MỘT máy** (máy đích giả ngay trên Windows, không ghi gói tin/WFP — chỉ kiểm cơ chế, không phải kết quả NT4):
cấu hình thật S1–S6, S9, S10, S13, S14 (proxy HTTP), S7 (proxy SOCKS5) — xem dưới. Đối chứng dùng tên miền thử chưa rò được vì DNS
của máy chưa trỏ về máy đích (buổi đo thật mới trỏ) — đúng dự kiến.

Kết quả chạy thử, cấu hình thật (đọc từ net-log Chromium + nhật ký máy đích/proxy giả):
- S1 (HTTP, HTTPS, WebSocket), S2 (WebRTC: trang gửi được danh sách ICE, bẫy STUN không nhận gói), S3 (tên ngẫu nhiên do proxy phân
  giải), S4 (yêu cầu tới `s4.<vùng>:443` đi TCP qua cầu), S10 (localhost, 127.0.0.1, [::1], ::ffff:127.0.0.1, *.localhost, IP LAN,
  ::ffff:IP LAN, IPv6 LAN — mọi đích chỉ qua cầu), S12 (proxy HTTPS qua IPv6, chặng proxy → đích IPv6): mọi yêu cầu mang mã đều chỉ có
  chuỗi proxy là cầu; cấu hình proxy đọc lại từ net-log đúng "chỉ cầu, bỏ ngoại lệ loopback".
- S5 (tắt proxy thử), S6 (tắt cầu): yêu cầu sau sự cố — của bộ hẹn giờ trang (11) và kích hoạt từ ngoài — đều chỉ thử qua cầu.
- S9 (mất CDP): Job xác nhận rỗng sau 56 ms; lần kích hoạt sau đó thấy trình duyệt đã thoát nên không gọi.
- S7 (proxy SOCKS5), 3 pha × có Job / không Job: cả 6 bản ghi thật trình duyệt thoát theo app trước lần kích hoạt. **Phát hiện:**
  khi KHÔNG có Job, Chromium cũng tự thoát lúc app chết — vì pipe CDP đóng (lớp bảo vệ thứ hai, ngoài Job). Hệ quả: biến thể
  "Job không dọn được" không giữ được trình duyệt sống sau khi app chết; trường hợp "trình duyệt sống, cầu chết" vẫn được đo ở S6.
  Đối chứng tách khỏi app: sống tiếp, yêu cầu sau sự cố thử `direct://`.
- S11 (20 giây — chạy thử): mọi lưu lượng nền của Chromium (google.com, clients2.google.com, gstatic) chỉ qua cầu.
- S14 pha a: sau khi trang rời đi, chỉ worker phát yêu cầu; 8 yêu cầu sau khi tắt cầu đều chỉ thử qua cầu.

**Phát hiện khi chạy thử (không rò, nhưng sản phẩm cần biết):**
1. S13: trang khởi động truyền khi khởi chạy được tải TRƯỚC khi phần trả lời xác thực proxy (CDP Fetch) sẵn sàng ⇒ lỗi, không tải
   (yêu cầu chỉ thử qua cầu — fail-closed). Sản phẩm phải mở trang đầu SAU khi bảo vệ sẵn sàng (như `moPhienMang` đã làm khi không
   truyền trang khởi động). Bộ chấm ghi thành "phát hiện", không tính rò.
2. S14 pha b: mở lại hồ sơ có service worker cũ — điều hướng do worker chặn rồi trả về mạng bị lỗi đường hầm (-111) và lệnh CDP
   `Page.navigate` không trả lời; yêu cầu riêng của worker ("mở lại") vẫn đi đúng qua cầu → proxy. Không rò; nhưng trang có service
   worker có thể không tải được qua proxy có mật khẩu — cần xem ở bước sau (đánh dấu cho B5/B8).
3. Không Job, Chromium vẫn tự thoát khi app chết (pipe CDP đóng) — xem S7 ở trên.

Thiết kế S13 sau sửa: cấu hình thật truyền một trang LÚC KHỞI CHẠY (chỉ đòi lần thử có trong net-log, chỉ qua cầu) + trang mở ngay khi
phiên sẵn sàng và kích hoạt từ ngoài (phải tới máy đích qua proxy). Lần chạy cuối: trang lúc khởi chạy chỉ thử qua cầu rồi lỗi; trang
sau và kích hoạt tới máy đích qua proxy.

**Codex 12 lần** cho B4e. Lượt 1–2: bộ chấm đối chứng chưa buộc ba nguồn cùng MỘT kết nối, nhật ký cụt được tha quá rộng, kết luận
"đạt" khi chưa đo hết, trình duyệt đối chứng có thể bị sót khi một bản ghi lỗi, S11 rút ngắn được, mô tả bí mật chưa đúng (cặp giả có
trong bản ghi gói tin). Lượt 3–11: siết dần — ghép theo giao thức + IP đích chung + cổng nguồn + thời điểm; đủ bộ biến thể từng ca; chỉ tha
nhật ký cụt khi JOB đóng trình duyệt sau lần giết app CHỦ ĐỘNG; quét tiến trình lỗi (CIM lỗi, thiếu dòng lệnh/thời điểm tạo) không bao
giờ coi là "không còn tiến trình"; mọi thứ còn sót ⇒ dừng kịch bản và kê khai để kiểm tay. Lượt 12: không còn lỗi Nghiêm trọng hay Quan
trọng (lỗi nhỏ về nhãn cảnh báo đã sửa).

`npm test`: node 138/138, electron 66/66, manager 36/36; `check:electron-sqlite` đạt. Chưa có buổi đo thật nào — kết quả NT4 chờ 6 buổi
đo trên hai máy (runbook mục 4b).

## Lượt 14 — 19/11/2026 (M2 bước B4d: cấu hình đối chứng; quyền hộp cát của CfT)

Tệp mới: `spike/doi-chung-trinh-duyet.js` (MÃ ĐỐI CHỨNG cố ý không an toàn, mọi hàm đòi `khongAnToan: 'DOI-CHUNG'`), `spike/app-doi-chung.js`,
`spike/thu-doi-chung.js` (Chrome thật), `test/spike/doi-chung-tach.test.js` (trong `npm test`). Sửa: `spike/tai-cft.js` (quyền hộp
cát), `spike/phien-mang.js` + `spike/thu-phien-mang.js` (phát hiện lỗi hộp cát), `spike/job/no1td-job.cs` (chế độ `--dong`: WM_CLOSE qua
handle đã kiểm danh tính), `spike/khoa-ho-so.js` (`opsWindows.dongLichSu`), `tools/test-net/lib/net-log.js` (`tcpKetNoi`),
`test/process-probe.test.js` (sửa phép thử cũ M1 trượt ngẫu nhiên — xem dưới).

**Phát hiện quan trọng — hộp cát dịch vụ mạng của CfT không chạy:** bản Chrome for Testing giải nén tay chỉ có quyền của tài khoản;
tiến trình hộp cát (AppContainer) không đọc được `chrome.exe` ⇒ Chromium báo "Sandbox cannot access executable" và "Network service
crashed, restarting" liên tục. Các lần đo B3/B4b trước đó đã chạy trong tình trạng này. Sửa: `capQuyenHopCat` cấp CHỈ đọc + chạy cho
SID `S-1-15-2-1`, `S-1-15-2-2` trên thư mục CfT (như bộ cài Chrome làm), kiểm quyền hữu hiệu theo SID trên `chrome.exe` và một DLL (từ chối
nếu có quy tắc Deny); `cftDaKiem()` tự kiểm/cấp mỗi lần. Đã thử: gỡ quyền ⇒ lỗi hộp cát hiện ra và được phiên bắt (qua trợ giúp Job);
cấp lại ⇒ hết lỗi, trang tải ngay. **Chạy lại B4b sau khi sửa: ĐẠT** (thêm ca kiểm "không có lỗi hộp cát / dịch vụ mạng sập").

**Đo trên CfT 158:** PAC qua `data:`/`file:` KHÔNG được áp dụng; PAC qua HTTP loopback thì được. Đóng trình duyệt có cửa sổ bằng lệnh
đóng gửi cho TIẾN TRÌNH CHÍNH: thoát mã 0 sau ~0,3 s, net-log ghi trọn (gửi cho cả cây thì không đóng).

**Kết quả `node spike/thu-doi-chung.js` — ĐẠT 4/4**, mỗi đối chứng THẤY RÒ, chứng minh theo CỔNG NGUỒN đích ghi cho từng mã thử:
- A. không proxy: cổng nguồn khớp kết nối TCP CHÍNH Chromium mở tới đích (net-log); cấu hình thực tế: không proxy.
- B. PAC `PROXY cầu; DIRECT`, cầu chết (S6): yêu cầu trước sự cố qua cầu (không khớp kết nối thẳng); yêu cầu sau sự cố (kích hoạt
  ngoài) Chromium tự nối thẳng (cổng khớp), chuỗi proxy `[direct://]`.
- C. cầu "hỏng mở", upstream chết (S5): yêu cầu sau sự cố tới đích qua kết nối "mở thẳng" của cầu (cổng khớp); Chromium chỉ nối cầu.
- D. trình duyệt tách khỏi app (S7/S8): app giả chết (đã xác nhận), trình duyệt còn sống, yêu cầu sau sự cố Chromium tự nối thẳng.
- Cả 4 đóng lịch sự qua handle đã kiểm danh tính, net-log đọc trọn (không cụt/hỏng/dòng hỏng); mọi trình duyệt đối chứng được theo
  dõi theo danh tính tới khi xác nhận đã thoát.
Đây là kiểm CƠ CHẾ đối chứng trên một máy; đối chứng đo thật cho từng ca S1–S14 (máy đích riêng, ba nguồn) làm ở B4e.

**Tách mã đối chứng:** kiểm thử quét MỌI `spike/*.js` (trừ 3 tệp đối chứng) và `src/`: không tham chiếu mã đối chứng; cầu thật không có
"mở thẳng"/DIRECT; đường chạy thật (cdp-pipe) từ chối mọi cờ mạng của đối chứng ở mọi dạng tiền tố; hàm đóng theo danh tính không coi
"không kiểm được" là đã thoát.

**Phép thử cũ M1 trượt ngẫu nhiên** ("Windows thật: tìm đúng tiến trình trong thư mục tiếng Việt"): khi cả bộ chạy song song, tiến trình
`node.exe` của tệp kiểm thử khác thoát đúng lúc liệt kê ⇒ công cụ dò (đúng ra) trả "không quan sát được". Sửa CHỈ trong phép thử: thử lại
tối đa 10 lần riêng với lý do đó (công cụ dò không đổi). Codex: không làm đạt giả. `npm test` đạt 2 lần liên tiếp: node 130/130,
electron 66/66, manager 36/36; `check:electron-sqlite` đạt. Hồi quy trợ giúp: `thu-job` 10/10.

Codex 10 lần cho B4d (+1 cho phép thử M1): lần 1 — 2 Nghiêm trọng (ca C không gắn "mở thẳng" với đúng yêu cầu; đóng theo PID có thể
đóng nhầm) + 5 Quan trọng (chưa chứng minh nguồn thẳng; B chưa chứng minh DIRECT thật dùng; thiếu đối chứng từng loại ca — để B4e; không
ghi cấu hình thực tế; ACL theo tên tiếng Anh); lần 2 — 1 Nghiêm trọng (khoảng hở PID ở bước đóng lịch sự ⇒ thêm `--dong`) + 2 Quan
trọng; lần 3–9 — các điểm Quan trọng về dọn trình duyệt đối chứng (không coi "không kiểm được" là đã thoát; theo dõi theo danh tính tới
khi xác nhận; không để sót khi không lấy được danh tính; không treo; xác nhận app D đã chết); lần 10 — **không còn Nghiêm trọng/Quan trọng**.

## Lượt 13 — 19/11/2026 (M2 bước B4c: công cụ cho buổi đo trình duyệt)

Tệp mới: `tools/test-net/lib/net-log.js` (đọc nhật ký mạng Chromium), `tools/test-net/lib/ranh-gioi.js` (đánh giá "không rò" bằng
đối chiếu ba nguồn theo vai trò), `spike/kich-hoat-ngoai.js` (nguồn yêu cầu sau sự cố số 2), kiểm thử `test/test-net/net-log.test.js`,
`test/test-net/ranh-gioi.test.js`, `test/spike/kich-hoat-ngoai.test.js` (trong `npm test`). Sửa: `tools/test-net/windows/buoi-do-b2b.ps1`
(tùy chọn `-HangXomV6Mac` — bản ghi hàng xóm IPv6 tĩnh theo Q1; `-KichBan` — kịch bản trình duyệt chạy sau đối chứng; WFP xuất
thêm PID), `tools/test-net/lib/pcapng.js` (số thứ tự TCP). Trang thử đã có sẵn bộ hẹn giờ gửi yêu cầu mỗi giây với mã tăng dần (B2).

**Đo trên CfT 158 thật để thiết kế:**
- Định dạng net-log: dòng 1 `{"constants":…,`, rồi mỗi dòng một sự kiện; yêu cầu nối với proxy đã dùng qua
  `URL_REQUEST → HTTP_STREAM_JOB_CONTROLLER_BOUND → controller (RESOLVED_PROXY_LIST, PROXY_SERVER_RESOLVED)`. Trên phiên có cầu:
  cấu hình chỉ cầu, không DIRECT, mọi TCP tới cầu.
- Cần đo kỹ ở B4e: Chromium gọi `connect()` UDP tới `[2001:4860:4860::8888]:443` (thường chỉ để thử có IPv6, không gửi gói) và
  "tra tên" `www.google.com`… trong bộ ước lượng chất lượng mạng (thất bại sau 0–1 ms, có vẻ chỉ tra bộ nhớ đệm). Bộ đánh giá
  bắt buộc bản ghi gói tin chứng minh không có gói/truy vấn tương ứng, có thì là vi phạm.
- **Kích hoạt từ ngoài chỉ chạy với trình duyệt CÓ CỬA SỔ**: `--headless` thoát mã 21, URL không tới; có cửa sổ: mã 0, URL tới
  đích. ⇒ các ca S5–S9, S13 ở B4e chạy có cửa sổ.

**Quy tắc đánh giá (ranh-gioi.js), không đạt giả:** vai trò theo PID của phiên + đúng chương trình (Chromium chỉ tới cầu; app chỉ tới
endpoint proxy); gói tin xét theo từng LẦN kết nối (bộ 5 + SYN mới với số thứ tự khác; SYN gửi lại không tách; UDP im lặng > 30 s),
mỗi lần quy bằng MỘT sự kiện WFP 5156 riêng (ghép một-một, lệch ≤ 3 s); mọi lần kết nối mới không quy được, luồng tới proxy không phải
của app, tiến trình khác chạm máy đích, gói không có thời điểm, gói ICMP tới máy đích ⇒ chưa chứng minh; luồng tới máy đích ngoài proxy,
DNS tên thử rời máy, máy đích thấy IP thật, DIRECT/cấu hình sai/TCP ngoài cầu trong net-log, mã bắt buộc không qua cầu ⇒ vi phạm;
5157 (bị chặn) ⇒ ghi chú; nguồn thiếu, net-log cụt/hỏng/dòng hỏng/thời điểm hỏng, khoảng đo sai, bộ ghi không phủ, mã bắt buộc không
có TRONG khoảng đo ⇒ chưa chứng minh. Tín hiệu dương theo từng loại ca (STUN, ICE, bẫy loopback, nhật ký proxy, đối chứng) do kịch
bản từng ca ở B4e kiểm.

Kiểm thử: net-log 3, ranh-gioi 6 (13 kiểu rò bị bắt đúng nguồn, ~25 kiểu thiếu bằng chứng ⇒ chưa chứng minh, các ca đạt/ghi chú),
kích hoạt ngoài 2. `npm test`: node 127/127, electron 66/66, manager 36/36. Phân tích lại dữ liệu B2b lần 2 với pcapng đã sửa: vẫn ĐẠT.

Codex 8 lần (chỉ đọc): lần 1 — 7 Nghiêm trọng (gói tới proxy không kiểm vai trò; vai trò theo đường dẫn không theo PID; đạt khi thiếu
bằng chứng; UDP/DNS bỏ qua; nhật ký hỏng vẫn đạt; khôi phục IPv6 có thể xóa bản ghi lạ; kích hoạt ngoài khởi động trình duyệt không bảo
vệ) + 4 Quan trọng; lần 2–7 — lần lượt 3, 2, 1, 1 Nghiêm trọng (ghép WFP theo thời gian, dung sai khoảng đo cho mã bắt buộc, bộ 5 dùng
lại, một sự kiện WFP quy cho nhiều lần, SYN gửi lại / lần thử mới) và các điểm Quan trọng (số thời gian không chặt, gói SPB không thời
điểm, gói ICMP) — đã sửa hết; lần 8 — **không còn Nghiêm trọng/Quan trọng**.

**Chưa kiểm thật:** bước thêm/gỡ hàng xóm IPv6 và `-KichBan` của script cần quyền quản trị — chạy lần đầu ở buổi đo B4e (bước
kiểm tra trước đã chạy, đọc được tham số). Giới hạn chấp nhận: bản ghi hàng xóm tĩnh trùng cả IP lẫn MAC do tác nhân khác tạo đúng
lúc buổi đo bị ngắt quanh lệnh thêm không phân biệt được.

## Lượt 12 — 19/11/2026 (M2 bước B4b: gắn cầu vào trình duyệt, xác thực qua CDP, mất CDP)

Tệp: `spike/phien-mang.js` (mới), `spike/thu-phien-mang.js` (mới, Chrome for Testing thật trên loopback),
`test/spike/phien-mang.test.js` (mới, trong `npm test`); sửa `spike/cdp-pipe.js` (cờ ranh giới mạng dựng từ cổng cầu
`coRanhGioiMang`, `kenhDong`, `donNgay()`, `gui()` thất bại ngay khi kênh mất), `spike/job/no1td-job.cs` (kênh LỆNH fd 6: "don" ⇒
dọn cả Job ngay + xác nhận rỗng; kênh đóng ⇒ cũng dọn; lệnh trước khi tạo ⇒ không tạo Chromium), `spike/khoa-ho-so.js`
(`chromiumGiuThuMuc` thử lại tới 2 s), `spike/cau-proxy.js` (byte ứng dụng của đường hầm làm bằng chứng phục vụ).

Đo thử trước khi viết (CfT 158 thật): `Fetch.enable` ở mức trình duyệt (không sessionId) với `handleAuthRequests` bắt được thử thách
proxy của mọi target; Chromium không cho `handleAuthRequests` với `patterns` rỗng (phải giữ rồi cho đi tiếp mọi yêu cầu); **không
có CDP trả mật khẩu thì trình duyệt nhận `ERR_INVALID_AUTH_CREDENTIALS` — không có đường lùi về mạng thẳng**. Dù có
`--disable-background-networking`, CfT vẫn tự gọi `www.google.com:443` và `chromewebstore.googleapis.com:443` — **đi qua cầu**
(không phải rò IP), ghi cho ADR 0002 / B4e.

Kết quả `node spike/thu-phien-mang.js` — **ĐẠT, 15 ca × 3 loại upstream (http, https-tới-proxy, socks5)**:
- A: Fetch được Chromium xác nhận trước khi trả phiên; trang đầu qua cầu → proxy → đích; proxy nhận TÊN đích; yêu cầu nền đi qua cầu
  và được phục vụ (byte ứng dụng ~2,6 KB lên / ~6 KB xuống, không gồm bắt tay).
- B: website đòi Basic: không header nào tới đích chứa cặp cầu (thô/Base64) hay mật khẩu proxy; sự kiện `source=Server ⇒ Default`.
- C: `127.0.0.1`, `localhost`, `[::1]` tới cổng bẫy: bẫy (cả v4 và ::1) không nhận gì, cầu từ chối 3/3.
- F: trình duyệt dùng cặp của **hồ sơ khác đang chạy** và của **phiên cũ đã đóng**: cầu từ chối (~70 lần), không gì qua cầu, proxy
  và đích không nhận yêu cầu tới đích thử.
- D (NT6, mất CDP: app đóng pipe khi có kết nối đang mở): cầu khóa 0–3 ms sau phát hiện; kết nối đang mở bị cắt **ở phía đích**
  8–27 ms từ lúc đóng pipe; CONNECT mới với cặp ĐÚNG không được 200; Job rỗng được trợ giúp xác nhận **17–46 ms**; khóa hồ sơ gỡ
  qua đường chuẩn.
- G (CDP treo: tạm dừng tiến trình Chromium chính): bộ canh phát hiện sau ~3 s, cầu khóa 1 ms sau phát hiện, Job rỗng ~3,03 s từ
  dấu hiệu (~3,9 s từ lúc tạm dừng, gồm thời gian lệnh PowerShell) — dưới ngưỡng 5 s; khóa gỡ.
- E: mở lại, đóng lịch sự: Job rỗng, khóa gỡ, cầu tắt, không bị ghi là mất CDP.

**Lỗi tìm thấy và sửa:** mở lại ngay sau khi Job được dọn đôi khi bị từ chối "thư mục đang bị một Chromium khác giữ" — lockfile
của Chromium được mở "xóa khi đóng", ở trạng thái chờ xóa vài chục ms sau khi tiến trình bị dừng (mở bị EPERM). Đã cho kiểm thử lại
tới 2 s (Chromium còn sống thật vẫn bị phát hiện). Giới hạn: lần kiểm này chặn vòng sự kiện tới 2 s (dưới ngưỡng bộ canh 3 s).

Hồi quy B3 sau khi sửa trợ giúp và khóa: `thu-job` 10/10, `thu-vong-doi` 17/17, `thu-pipe` ĐẠT. `npm test`: node 116/116,
electron 66/66, manager 36/36.

Codex 4 lần (chỉ đọc): lần 1 — 2 Nghiêm trọng (đua giữa đóng và mất CDP; thiếu lệnh dọn Job) + 7 Quan trọng (không chờ Fetch; theo
dõi mất CDP gắn muộn, không bắt kênh treo; ca D đo sai mốc; ca nền đạt giả; kiểm website lộ cặp chưa chặt; thiếu ca A.3 với CfT;
hồi quy B3); lần 2 — 1 Quan trọng (ca nền chấp nhận đường hầm chưa có byte) + 3 nhỏ hơn; lần 3 — 1 Quan trọng (byte gồm bắt tay);
lần 4 — **không còn Nghiêm trọng/Quan trọng**.

Lệch nhỏ so với kế hoạch con 2.2: "trợ giúp B3 cần thêm lệnh dọn ngay" — đã làm bằng kênh lệnh fd 6. Ca A.3 "thiếu `source`" chỉ
kiểm bằng kiểm thử đơn vị (Chromium thật luôn gửi `source`). "Cầu chết khi app chết" để S7/S8 (B4e) như kế hoạch.

## Lượt 11 — 19/11/2026 (M2 bước B4a: cầu proxy)

Kế hoạch con `docs/plans/M2_B4_RANH_GIOI_MANG.md` (chủ dự án duyệt 19/11/2026, cả Q1–Q3). Phần B4a: `spike/cau-proxy.js`
(mới), `test/spike/cau-proxy.test.js` (mới, 13 kiểm thử, trong `npm test`), `tools/test-net/proxy-thu.js` thêm `anhXaTen`
(`--anh-xa=thu.no1td=<IP>`: proxy thử đưa tên vùng thử về máy đích — cần cho B4e vì cầu chặn đích LAN dạng IP).

Cầu: nghe 127.0.0.1 cổng ngẫu nhiên; cặp tên (128 bit)/mật khẩu (192 bit) riêng phiên; chỉ mở socket tới upstream cố định
(`up.host` bắt buộc là IP — không phân giải tên kể cả của upstream); HTTP CONNECT / HTTPS-tới-proxy (ghim SPKI, kiểm TRƯỚC khi gửi
mật khẩu) / SOCKS5 (tên miền phân giải phía proxy); HTTP thường chuyển tay qua đường hầm, bỏ mọi header proxy, hop-by-hop và
header do `Connection` liệt kê, một socket một yêu cầu; chặn đích nội bộ nhận ra được từ chuỗi đích (giới hạn: tên miền thường trỏ
về nội bộ không phát hiện được — proxy phân giải); `khoa()` đóng ngay mọi socket kể cả upstream đang bắt tay.

**Lỗi nghiêm trọng bắt được trong lúc làm:** `http.request({ agent: false, createConnection })` của Node **bỏ qua
`createConnection` và tự kết nối thẳng tới đích** (đã tái hiện: nó tự nối `localhost:80`). Bản đầu của cầu dùng cách này cho HTTP
thường ⇒ sẽ rò IP thật. Đã thay bằng chuyển tay; kiểm tĩnh cấm mọi HTTP client trong cầu; gián điệp `net.connect`/`tls.connect`
trong kiểm thử bắt mọi kết nối xuất phát từ cầu và đòi đúng endpoint upstream.

Kiểm thử (13/13, chạy 3 lần liên tiếp đạt): 3 loại upstream × (CONNECT + HTTP URL tuyệt đối) theo tên, header proxy không tới đích;
xác thực vào cầu không/sai/phiên cũ/hồ sơ khác ⇒ 407, không mở upstream; 34 dạng đích nội bộ/mơ hồ ⇒ từ chối, không mở upstream;
HTTPS khóa sai ⇒ 502 và proxy không nhận được byte ứng dụng nào; upstream chết (đang mở + mới) / sai mật khẩu ⇒ lỗi, không đường
khác; `khoa()` đóng < 1 giây kể cả lúc upstream đang bắt tay; trình duyệt bỏ đi khi đang chờ ⇒ hủy upstream; `up.host` là tên ⇒
từ chối; HTTP thô: header `Connection` liệt kê bị bỏ, POST Content-Length/chunked nguyên vẹn, pipelining (GET+GET, GET+CONNECT)
không mở đường hầm cho yêu cầu thứ hai; thân 8 MiB qua đích đọc chậm có áp lực ngược (quan sát được cầu tạm dừng đọc).
`npm test`: node 114/114, electron 66/66, manager 36/36.

Codex 3 lần (chỉ đọc): lần 1 — 4 Quan trọng (khóa không đóng upstream đang bắt tay; DNS cho tên upstream; pipelining/header
Connection; thân/hủy khi upstream chậm) + nhỏ; lần 2 — 2 Quan trọng (CONNECT nối sau HTTP; thiếu áp lực ngược) + nhỏ; lần 3 —
**không còn Nghiêm trọng/Quan trọng**, 2 điểm nhỏ về độ chặt kiểm thử — đã sửa (tên miền riêng cho từng yêu cầu pipeline, quan sát
tạm dừng đọc).

Chưa làm (các phần sau của B4): gắn cầu vào trình duyệt + xác thực CDP + mất CDP (B4b); buổi đo (B4c–B4e).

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
