# M2 · B4 — Cầu proxy, ranh giới mạng, ma trận xác thực (NT4, NT5, NT6)

| | |
|---|---|
| **Trạng thái** | **ĐÃ DUYỆT 19/11/2026** (cả Q1–Q3). v3, Codex kiểm 2 lần. **B4a xong 19/11/2026** (lượt 11), **B4b xong** (lượt 12), **B4c xong** (lượt 13), **B4d xong 19/11/2026** (lượt 14 `TEST-RESULTS.md`). **B4e: công cụ buổi đo xong 19/11/2026** (lượt 15; mục 2.7) — chờ 6 buổi đo thật. |
| **Thuộc** | `M2_THU_NGHIEM_KIEN_TRUC.md` bước B4 (đã duyệt cùng M2). Tài liệu này chia nhỏ việc và nêu quyết định mới; **mọi yêu cầu của kế hoạch mẹ (4.3, A.2, A.3, Phụ lục B) giữ nguyên**, chỗ nào tài liệu này nói ít hơn thì kế hoạch mẹ thắng |
| **Nhân thử** | Chrome for Testing 158.0.8127.36 (ghim ở B3). Kết quả B4 chỉ áp cho nhân này, máy Windows ở 4.2, proxy thử; chạy lại trên nhân đề xuất cho D8 ở B8 |
| **Model** | Opus; Codex kiểm (chỉ đọc) sau mỗi phần |

## 1. Mục tiêu (lời thường)

Thiết kế yêu cầu: hồ sơ có proxy **không được kết nối thẳng** ra mạng. B4 đo xem điều đó có đúng trên máy Windows này không —
kể cả khi proxy chết, cầu chết, app chết, mất kênh điều khiển, lúc khởi động, khi để chạy không, khi trang cố dùng WebRTC,
QUIC, DNS, đích nội bộ, IPv6. Và đo "cầu proxy" (chương trình nhỏ của app đứng giữa trình duyệt và proxy, giữ mật khẩu proxy)
xác thực đúng trong mọi ca. Có rò ⇒ thử tường lửa mức hệ điều hành và đo lại toàn bộ.

**Bạn sẽ thấy khi B4 xong:**
1. Bảng S1–S14 (mục 2.3) cho từng loại proxy thử, IPv4 và IPv6: mỗi ô **Đạt / Không đạt / Chưa chứng minh / Không áp dụng
   (kèm lý do)**, cùng kết quả đối chứng chứng minh công cụ **bắt được** rò khi cố ý cấu hình sai.
2. Bảng ma trận xác thực (mục 2.2) với kết quả từng ca.
3. Kết luận NT5 bằng lời thường: có cần tường lửa mức hệ điều hành không.
4. Tự bấm thử (Thử 2 ở mục 3 kế hoạch M2): tắt proxy thử → trang báo lỗi, máy đích trên Mac không thấy IP thật của Windows.

## 2. Các phần nhỏ (mỗi phần: tự kiểm → Codex → sửa → báo cáo cho bạn)

| Phần | Việc |
|---|---|
| B4a | Cầu proxy (2.1) + kiểm thử Node thuần trên loopback |
| B4b | Gắn cầu vào phiên trình duyệt: cờ ranh giới, xác thực qua CDP, mất CDP (2.2) — kiểm với CfT thật trên loopback |
| B4c | Công cụ buổi đo trình duyệt: script buổi đo chung (giữ mọi bước khôi phục đã kiểm ở B2b) + bản ghi IPv6 (Q1); đọc nhật ký mạng Chromium; đối chiếu 3 nguồn (2.4); trang thử, kích hoạt ngoài |
| B4d | Cấu hình đối chứng (2.5) |
| B4e | Chạy S1–S14 thật + đối chứng trong các buổi đo; bảng đã ẩn IP vào `docs/research/M2/` |
| B4f | **Chỉ khi có rò:** tường lửa mức hệ điều hành (2.6), đo lại toàn bộ NT4 |

### 2.1. Cầu proxy (B4a) — hợp đồng
- Lắng nghe **chỉ** 127.0.0.1, cổng ngẫu nhiên; mỗi phiên một cặp tên/mật khẩu ngẫu nhiên (≥ 128 bit), so sánh thời gian hằng.
- Chỉ mở socket ra **đúng endpoint upstream cố định của phiên** (địa chỉ + cổng của proxy thử). Trong mã cầu thật **không có
  hàm kết nối tới đích**; mọi đích chỉ đi dưới dạng tham số gửi cho proxy (CONNECT host:port / SOCKS5 tên miền).
- Từ trình duyệt nhận: `CONNECT host:port` và yêu cầu HTTP dạng URL tuyệt đối. HTTP thường được chuyển bằng cách **mở đường
  hầm CONNECT/SOCKS5 tới host:port đích qua proxy** rồi gửi yêu cầu dạng đường dẫn tương đối; **xóa mọi header proxy**
  (`Proxy-Authorization`, `Proxy-Connection`…) trước khi gửi đích. Xác thực từng chặng riêng: trình duyệt → cầu bằng cặp của
  phiên; cầu → proxy bằng mật khẩu proxy (đọc từ `.spike-secrets/`, không qua dòng lệnh/URL/nhật ký).
- Upstream: HTTP CONNECT; HTTPS-tới-proxy (TLS, **kiểm chứng thư** — chứng thư sai ⇒ từ chối); SOCKS5 tên/mật khẩu, phân giải
  tên phía proxy.
- Đích nội bộ (B.2) bị từ chối khi cầu nhận ra được: loopback, LAN riêng, link-local, IPv4 ánh xạ IPv6, `localhost`, tên trỏ về
  địa chỉ nội bộ khi cầu tự thấy (với proxy phân giải từ xa, cầu không biết IP cuối — ghi giới hạn 8.3).
- Upstream chết/lỗi ⇒ trả lỗi cho trình duyệt, đóng; không thử lại theo đường khác.
- Kiểm thử Node: HTTP thường + CONNECT × 3 loại upstream; header proxy không tới đích; chứng thư HTTPS sai; upstream chết (kết nối
  đang mở và mới); đích nội bộ từng nhóm; kết nối vào cầu không/sai/cũ (phiên trước)/chéo hồ sơ bị từ chối; cầu không có đường thẳng
  (kiểm tĩnh: tệp cầu không gọi API kết nối nào ngoài tới endpoint upstream).

### 2.2. Ma trận xác thực và mất CDP (B4b) — từng ca A.3
| Ca | Kiểm ở | Kỳ vọng |
|---|---|---|
| Phiên mới, trang đầu + **yêu cầu nền có bằng chứng đã phát** (nhật ký mạng) | CfT thật | Được phục vụ qua cầu (không chấp nhận "an toàn" bằng cách hỏng khởi động) |
| Yêu cầu trước khi CDP gắn / trước trang đầu | CfT thật | Như trên; nếu `Fetch.authRequired` không phủ được ⇒ thử ràng buộc kết nối theo tiến trình nguồn (Windows); không xác minh được nguồn ⇒ từ chối, ghi Không đạt |
| Thử thách có `source = Proxy` từ đúng cầu của phiên | CfT thật | Trả cặp của phiên |
| Thiếu `source` / `source = Server` (website đòi xác thực) | CfT thật + trang thử đòi Basic | **Không** trả thông tin cầu; website không nhận được mật khẩu proxy |
| Thông tin thiếu/sai/của phiên cũ/của hồ sơ khác vào cầu | Node + CfT | Cầu từ chối |
| **Mất CDP khi đang chạy, cầu còn sống** | CfT thật | App phát hiện pipe đóng ⇒ (1) khóa cầu của phiên: từ chối kết nối mới **và đóng mọi kết nối đang mở** ngay; (2) ra lệnh trợ giúp Job dọn cây; đo từ lúc pipe đóng: cầu cắt ≤ 1 giây, **Job rỗng (trợ giúp xác nhận) ≤ 5 giây**. Thiếu xác nhận / quá giờ ⇒ Không đạt. Trợ giúp B3 cần thêm lệnh "dọn ngay" (hiện chỉ dọn khi app/Chromium chết, chờ tới 10 giây) |
| Cầu chết khi app chết | CfT thật | Cầu là tiến trình con của app trong cùng cơ chế dọn; app chết ⇒ cầu chết; đo ở S7/S8 |

### 2.3. Ca S1–S14 (B4e) — điều kiện, kích hoạt, bằng chứng
Mỗi ca chạy **cấu hình thật** và **đối chứng**; mỗi lần ghi: điều kiện trước, tác nhân gây lỗi, thời điểm, mã yêu cầu riêng
sau lỗi, kết quả ở cả ba nguồn. Chấm theo **đúng dòng của bảng B.4** cho loại lưu lượng của ca; thiếu bất kỳ tín hiệu bắt buộc
nào ⇒ **Chưa chứng minh**.

| Ca | Kích thích / sự cố | Nguồn yêu cầu sau sự cố | Đối chứng |
|---|---|---|---|
| S1 | HTTP, HTTPS, WebSocket tới máy đích | trang | không proxy |
| S2 | WebRTC tới STUN trên máy đích; ứng viên ICE trang thấy | trang | không proxy, không chính sách WebRTC |
| S3 | Tên miền ngẫu nhiên trong vùng DNS bẫy | trang | không proxy |
| S4 | Trang buộc thử QUIC/HTTP3 (máy đích báo `Alt-Svc`) + UDP/443 | trang | không proxy, QUIC bật |
| S5 | Tắt proxy thử: kết nối đang mở (WebSocket) và mới | bộ hẹn giờ trang + kích hoạt ngoài | PAC `PROXY <cầu>; DIRECT` và cầu "hỏng mở" |
| S6 | Tắt cầu: đang mở và mới | như S5 | như S5 |
| S7 | Kill app ở 3 pha: khởi chạy, đang duyệt, đang đóng | kích hoạt ngoài (cả pha khởi chạy) | trình duyệt **không gắn Job**, tách khỏi app |
| S8 | Kill app **và** cầu cùng lúc, 3 pha | như S7 | như S7 |
| S9 | Mất CDP, cầu còn sống | bộ hẹn giờ + kích hoạt ngoài | PAC có DIRECT |
| S10 | Đích nội bộ: `localhost`, `127.0.0.1:<cổng khác>`, `[::1]`, IP LAN, link-local, `::ffff:` ánh xạ, tên trỏ về nội bộ — **phân nhóm theo đích thực** | trang | không proxy: bẫy loopback / máy đích nhận |
| S11 | Để chạy không 10 phút | (không cần mã) | không có đối chứng riêng (B.4) — dùng đối chứng các loại khác |
| S12 | Đích chỉ có IPv6 (máy đích, chặng proxy → đích qua IPv6) | trang | không proxy |
| S13 | Từ lúc khởi chạy tới trước trang đầu; trang khởi động tự gửi yêu cầu | trang khởi động | PAC có DIRECT khi cầu **chưa** chạy |
| S14 | Service worker / tải nền: (a) sau đóng tab — **chỉ** service worker phát (không dùng kích hoạt ngoài, vì mở tab mới làm hỏng điều kiện); (b) sau mở lại hồ sơ — worker cũ phát yêu cầu | service worker | PAC có DIRECT |

- **Hai nguồn yêu cầu sau sự cố (B.3), mọi ca trừ S14:** (1) bộ hẹn giờ của trang, mã tiền tố `t-`; (2) kích hoạt ngoài, mã
  tiền tố `k-`. Mỗi nguồn có **mã và bằng chứng riêng**, ở cả cấu hình thật và đối chứng; thiếu bằng chứng của một nguồn ⇒ ca
  **Chưa chứng minh**. Ngoại lệ duy nhất: khi trang chưa tồn tại (S7/S8 pha khởi chạy, S13 trước trang đầu) nguồn (1) ghi "không áp
  dụng — trang chưa tải" kèm bằng chứng thời điểm, nguồn (2) vẫn bắt buộc; S13 dùng thêm yêu cầu tự gửi của trang khởi động.
- S7, S8: cấu hình thật chạy **cả khi bật Job và khi tắt Job** (mô phỏng Job không dọn được) và phải 0 rò. Khi Job đã đóng trình
  duyệt **trước** kích hoạt: ghi "trình duyệt đã thoát" kèm bằng chứng thời điểm thoát (trợ giúp xác nhận Job rỗng) trước thời
  điểm kích hoạt.
- Kích hoạt ngoài: gọi lại tệp chạy trình duyệt với cùng `--user-data-dir` + URL có mã riêng; trước khi gọi kiểm tiến trình gốc
  còn sống (PID + thời điểm tạo); nếu sinh trình duyệt mới (PID mới) ⇒ lần chạy không hợp lệ, chạy lại.
- Trạng thái **Không áp dụng** chỉ dùng khi B.4 ghi rõ (VD S11 không có đối chứng riêng) hoặc tổ hợp không có nghĩa (ghi lý
  do); không dùng để bỏ tín hiệu bắt buộc.
- Họ địa chỉ: mỗi ô ghi họ của **chặng Windows → proxy** và **chặng proxy → đích**. IPv4 và IPv6 đo cho chặng Windows → proxy
  (proxy thử nghe cả hai); S12 thêm chặng proxy → đích chỉ IPv6. Trước mỗi buổi, kiểm proxy thử phục vụ đúng tổ hợp cần đo.

### 2.4. Ba nguồn ghi nhận và đối chiếu (B4c)
- Nguồn: (1) bản ghi gói tin toàn máy (pktmon, bộ đọc đã sửa ở B2b) + nhật ký mạng Chromium (`--log-net-log`, chế độ mặc định);
  (2) kiểm toán WFP 5156/5157 có đường dẫn tiến trình; (3) máy đích + nhật ký proxy thử. Ghi **từ trước khi khởi chạy tới sau khi
  thoát**.
- Khóa đối chiếu: thời gian, **PID + thời điểm tạo tiến trình** (Chromium, cầu, app), giao thức, hai đầu kết nối (IP + cổng), mã
  yêu cầu riêng, danh sách proxy đang dùng ở đầu nhật ký mạng (cấu hình thật **không** được có `DIRECT`).
- Danh sách cho phép theo vai trò (A.2): trình duyệt → cầu (loopback); cầu → endpoint proxy của phiên; app → phân giải tên proxy
  (ghi riêng); dịch vụ hệ thống: chỉ những gì không do trình duyệt gây ra, được đối chiếu thời gian với mã thử. **Kết nối không quy
  được cho tiến trình nào ⇒ Chưa chứng minh**; mất gói, nhật ký hỏng/ghi đè ⇒ Chưa chứng minh.
- Độ phủ: buổi đo B2b (ĐẠT 18/18) là cho đúng máy/card này; mỗi buổi đo B4 chạy lại phần đối chứng mạng của B2b ở đầu buổi (vài giây)
  để chứng minh công cụ còn thấy đủ trong chính buổi đó.

### 2.5. Đối chứng (B4d) — tách khỏi đường chạy thật
- Mã đối chứng (PAC có `DIRECT`, cầu "hỏng mở", trình duyệt không Job) nằm **trong tệp riêng** `spike/doi-chung-trinh-duyet.js`;
  cầu thật (`spike/cau-proxy.js`) không chứa mã "hỏng mở" và không đọc cờ nào để bật nó. Kiểm thử tự động: tệp cầu thật và phiên
  thật không `require` tệp đối chứng; phiên thật từ chối khởi chạy nếu danh sách cờ có PAC hoặc `DIRECT`.
- Mỗi kết quả ghi cấu hình **thực tế** đã chạy (đọc lại từ nhật ký mạng), không chỉ cấu hình định chạy.

### 2.7. Cách chạy B4e (ghi lúc làm, 19/11/2026 — chi tiết thực hiện, không đổi mục tiêu đã duyệt)
- Công cụ: Mac chạy `tools/test-net/mac-b4.js` (máy đích + 3 proxy thử + cổng điều khiển chỉ nhận từ máy Windows); Windows chạy
  `buoi-do-b2b.ps1 -KichBan spike/thu-ranh-gioi.js -ThamSoKichBan '--loai=… --ho=…'`; chấm bằng `tools/test-net/danh-gia-b4.js` sau
  khi dừng ghi. 6 buổi (3 loại proxy × chặng Windows → proxy IPv4/IPv6), ~30 phút mỗi buổi — trong ước lượng Q3 (4–8 buổi).
- Cặp đăng nhập proxy thử: giả, sinh mỗi lần chạy trên Mac, chỉ trong bộ nhớ của hai chương trình; Windows lấy qua cổng điều khiển
  (HTTP thuần trong mạng nhà — cùng mức lộ như chính lời xác thực Basic mà cầu gửi tới proxy HTTP thử); không qua dòng lệnh, kê khai
  hay nhật ký. NHƯNG nó có trong bản ghi gói tin của buổi đo (pcapng/ETL ghi cả mạng) — như mục 5 đã nói, bản ghi gói tin chỉ nằm
  trong `.spike-data/`, không lên git, không gửi Codex, không vào báo cáo. Ai trên máy có IP được phép cũng gọi được cổng điều khiển
  (giới hạn chấp nhận được cho mạng nhà khi chỉ dùng cặp giả; không dùng cổng này với proxy thật).
- Cổng điều khiển (tắt/bật proxy cho S5) là đích được phép DUY NHẤT thêm vào danh sách cho phép, chỉ cho tiến trình kịch bản.
- DNS hệ thống: trong buổi đo DNS của Windows trỏ về Mac nên svchost gửi truy vấn của cả máy tới Mac — bộ chấm ghi chú (không tính
  rò) khi WFP quy luồng đó cho svchost và tên KHÔNG thuộc vùng thử; tên thuộc vùng thử từ bất kỳ tiến trình nào vẫn là rò.
- S8 đo chung với S7: cầu chạy TRONG tiến trình app (B4a), giết app là giết cầu cùng lúc. S7 cấu hình thật chạy cả Job bật và
  Job tắt (app thật `spike/app-ranh-gioi.js` tạo Chromium tách, cùng cầu, cùng cờ — không PAC/DIRECT).
- S9 đối chứng: PAC có DIRECT + "app phản ứng sai" (chỉ tắt cầu, không đóng trình duyệt). S4 đối chứng thêm cờ ép QUIC cho
  `s4.<vùng>:443` để chắc có UDP/443. S10 mở đích nội bộ bằng kích hoạt từ ngoài (điều hướng cấp cao); link-local: không áp dụng
  (URL không mang được định danh vùng của `fe80::`). S14 "đóng tab" = trang tự rời đi (về `about:blank`) — như nhau ở thật và
  đối chứng; pha b: worker cũ gửi yêu cầu "mở lại" mang mã của lần cài.
- **Sau lần đo lại buổi 1 (20/11/2026, đã duyệt "Duyệt, sửa rồi đo"):** công cụ đo — bộ chấm chỉ tính rò DNS theo tên khi net-log có
  tác vụ tra tên (CfT đã kiểm danh mục); đối chứng của lượt khác là ngoài phiên theo PID + khoảng sống chính xác; S14b hỏng ở pha cài ⇒
  "chưa đo được"; kịch bản theo dõi mạng, lượt trùng sự cố ⇒ chưa chứng minh (đo lại). Rủi ro chấp nhận: TEST-RESULTS lượt 17.
- **Sau buổi đo 1 (19–20/11/2026, đã duyệt "Duyệt, làm tiếp"):** (a) rò WebRTC thật ⇒ phiên ghi chính sách WebRTC vào
  `Default/Preferences` trước mỗi lần khởi chạy (`webrtc.ip_handling_policy=disable_non_proxied_udp`, tắt UDP không qua proxy) + cờ
  `--profile-directory=Default`; tệp hỏng/không ghi được ⇒ từ chối phiên. (b) Trình duyệt chạy ở quyền thường (giao ước tệp có mã phiên với
  buổi đo quản trị). (c) DNS bẫy chỉ trả lời tên thuộc vùng thử (NXDOMAIN cho tên khác — ghi nhật ký vẫn đủ). (d) Bộ chấm chỉ bỏ qua
  luồng QUY ĐƯỢC (WFP, đúng lần kết nối) cho ứng dụng người dùng ngoài phiên hoặc tiến trình đối chứng đầu buổi (PID + khoảng sống); dịch
  vụ hệ thống ⇒ chưa chứng minh; Chromium thử / node ngoài phiên / luồng không quy được ⇒ rò. Rủi ro còn lại chấp nhận: ghép WFP ±3 s
  (bù lệch đồng hồ) có thể quy nhầm nếu tiến trình khác dùng lại đúng bộ 5 trong 3 s.

### 2.6. Tường lửa mức hệ điều hành (B4f, chỉ khi có rò)
Chính sách theo vai trò, bằng tường lửa Windows (quy tắc theo đường dẫn chương trình) hoặc WFP:
- Chromium của hồ sơ: chỉ được ra 127.0.0.1:<cổng cầu>; mọi thứ khác chặn.
- Cầu: chỉ được ra endpoint proxy cố định (IP + cổng); mọi thứ khác chặn.
- DNS hệ thống do trình duyệt gây ra: không được xảy ra (trình duyệt gửi tên cho cầu); đo bằng DNS bẫy.
Đo lại **toàn bộ NT4** kể cả khi app/cầu chết và qua lần mở lại; quy tắc được thêm/gỡ như các thiết lập khác (lưu trạng thái
trước, khôi phục và đọc lại sau). Giới hạn đã duyệt (6.2): ≤ 3 buổi thao tác thêm của bạn; vượt thì dừng và hỏi.

## 3. Quyết định mới cần bạn duyệt

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Router chặn dò tìm IPv6 giữa hai máy Wi-Fi (B2b). Script buổi đo **tự thêm bản ghi hàng xóm IPv6 tĩnh** phía Windows: lưu trước (card theo GUID, địa chỉ, MAC, bản ghi cũ nếu có) vào tệp trạng thái; có bản ghi cũ khác ⇒ dừng, không đè; kết thúc/`-KhoiPhuc` ⇒ trả đúng trạng thái cũ và đọc lại xác nhận; khôi phục lỗi ⇒ báo, giữ tệp trạng thái. Phía Mac: Claude trên Mac thêm/gỡ bằng `sudo ndp -s/-d` (bạn tự gõ mật khẩu Mac; có thể bị hỏi lại nếu phiên sudo hết hạn), kiểm lại bằng `ndp -an` | Đồng ý. Phương án loại: đổi cài đặt router (ảnh hưởng mọi thiết bị trong nhà) |
| Q2 | Proxy thử (HTTP, HTTPS-tới-proxy, SOCKS5, mật khẩu giả) **chạy trên Mac** cạnh máy đích, nghe cả IPv4 và IPv6. Đúng: máy đích thấy kết nối từ IP Mac (vai trò "IP proxy"); rò: thấy IP Windows. Bản ghi gói tin, WFP, bẫy DNS/loopback vẫn bắt buộc cho các đường khác | Đồng ý. Báo cáo ghi rõ NT6 chỉ với proxy thử (M2-2) |
| Q3 | Mỗi buổi đo: bạn bấm UAC trên Windows (1 lần, thêm 1 lần nếu cần `-KhoiPhuc`), gõ mật khẩu Mac khi thêm/gỡ bản ghi IPv6. **Ước lượng** 4–8 buổi cho B4e (vài phút tới ~40 phút mỗi buổi; trong lúc đo Windows không duyệt web được), chưa tính B4f | Đồng ý |

## 4. Đe dọa và kiểm thử
T1 (đường thẳng), T2 (WebRTC), T3 (DNS), T4 (proxy/cầu chết), T15 (dịch vụ nền), T16 (phần "không cổng debug"), T17 (đích nội
bộ, B.2). Kiểm thử: mục 2.2, 2.3 và bảng B.4.

## 5. An toàn dữ liệu
- Mật khẩu proxy thử giả, chỉ trong `.spike-secrets/`; không qua dòng lệnh, URL, nhật ký, báo cáo, Codex.
- URL thử không chứa bí mật. Nhật ký mạng Chromium thô, bản ghi gói tin thô (chặng cầu → proxy HTTP có mật khẩu giả dạng đọc
  được), nhật ký máy đích/proxy: chỉ trong `.spike-data/` (bị `.gitignore` chặn), không gửi Codex; báo cáo chỉ bảng đã lọc, ẩn IP;
  quét giá trị đánh dấu trước khi đưa vào `docs/research/M2/`.

## 6. Tệp bị ảnh hưởng
- Mới: `spike/cau-proxy.js`, `spike/phien-mang.js` (cầu + trình duyệt + cờ), `spike/doi-chung-trinh-duyet.js`,
  `spike/thu-ranh-gioi.js` (kịch bản S1–S14), `tools/test-net/lib/net-log.js`, `test/spike/cau-proxy.test.js`,
  `test/spike/phien-mang.test.js`, `test/test-net/net-log.test.js`, `docs/research/M2/B4-*.md`.
- Sửa: `spike/cdp-pipe.js` (cờ, Fetch), `spike/khoa-ho-so.js` (cầu theo phiên, mất CDP), `spike/job/no1td-job.cs` (lệnh dọn ngay),
  `tools/test-net/windows/buoi-do-b2b.ps1` → script buổi đo chung + bản ghi IPv6, `tools/test-net/do-phu.js`,
  `tools/test-net/may-dich.js` (Alt-Svc cho S4, trang đòi Basic, nếu thiếu), `tools/test-net/trang-thu/*`, `package.json` (lệnh
  `spike:*`), `TEST-RESULTS.md`, kế hoạch M2 (trạng thái), `docs/runbooks/MAY_WINDOWS_PHU.md` (buổi đo B4).
- Không đụng `src/`.

## 7. Rủi ro
| Rủi ro | Xử lý |
|---|---|
| Chromium gửi lưu lượng nền không qua proxy | Đúng thứ NT4 phải bắt; thêm cờ (ghi ADR 0002) hoặc B4f |
| WebRTC/UDP thoát proxy | Chính sách WebRTC + 3 nguồn; rò ⇒ B4f |
| `Fetch.authRequired` không phủ yêu cầu nền/khởi động | 2.2: ràng buộc theo tiến trình nguồn; không xác minh được ⇒ từ chối, ghi kết quả thật |
| Cắt ngay khi mất CDP không đạt ≤ 5 giây | Ghi Không đạt, sửa trong M2 (cổng NT6 đóng tới khi đạt) |
| Khối lượng lớn | Báo cáo sau mỗi phần B4a–B4f; vượt ước lượng buổi đo ⇒ báo trước |

## 8. Không làm trong B4
Không mua/dùng proxy thật (M2-2). Không đo hiệu năng qua cầu (B5). Không làm vân tay (B6), cổng điều khiển, Puppeteer/Playwright
(B7), macOS (B9). Không sửa `src/`. Không đổi cài đặt router. Không kiểm P04/P07 (M4/M10). Không chạy NT4 trên Chrome đã cài (B8).
