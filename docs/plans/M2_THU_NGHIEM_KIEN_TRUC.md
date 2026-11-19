# M2 — Thử nghiệm kiến trúc ◆

| | |
|---|---|
| **Trạng thái** | **ĐÃ DUYỆT 19/11/2026** (M2-0, M2-1, M2-4, M2-5 đồng ý; M2-2 chưa mua proxy; M2-3 xem mục 9). Đang làm trên nhánh `m2-thu-nghiem`. **B0 xong 19/11/2026** (lượt 5 `TEST-RESULTS.md`). **B1 xong 19/11/2026**: tệp cài + hướng dẫn, kiểm thử Windows đạt (lượt 6), chủ dự án đã xác nhận cấu hình 4.2 (N = 15). **B2a (bộ công cụ đo) xong 19/11/2026** (lượt 7). **B2b: đã đo 19/11/2026 — độ phủ ĐẠT 18/18 (lượt 10)**, sau khi sửa bộ đọc gói tin cho card Wi-Fi; IPv6 giữa hai máy Wi-Fi cần bản ghi hàng xóm tĩnh (router chặn dò tìm IPv6). **B3: đã làm và kiểm trên Windows 19/11/2026** (lượt 9 `TEST-RESULTS.md`; NT3 5×100 đạt, Phụ lục C 17/17, NT11 23/23) — **lệch thiết kế "trợ giúp giữ handle Job thay vì app" (A.1) đã được chủ dự án duyệt 19/11/2026** (lượt 9). |
| **Phiên bản** | v2.0 — 18/11/2026. Codex kiểm 10 lần (v1.0 → v1.9); lần 10 không còn vấn đề nghiêm trọng — xem Phụ lục E. |
| **Căn cứ** | Kế hoạch tổng thể v1.4: Phần 5.3, 8, 9.5, 10, 11 (M2), 17. Đã duyệt: D1 (M2 là thử nghiệm có quyền dừng), D2 (ưu tiên Windows). |
| **Thời lượng** | 3–4 tuần làm việc; +1–2 tuần nếu phải thử tường lửa mức hệ điều hành. Chủ dự án thao tác trên máy Windows khoảng 4–6 buổi (mỗi buổi ≤ 1 giờ). |

### Tóm tắt một trang (chủ dự án chỉ cần đọc phần này và mục 9)

- **M2 chứng minh gì:** trên **máy Windows phụ**, kiến trúc "mỗi hồ sơ một Chromium riêng, đi qua cầu proxy cục bộ"
  (1) đủ nhanh và ổn định, (2) **không rò IP thật** kể cả khi proxy/cầu/app chết, (3) xác thực proxy có mật khẩu đúng,
  (4) cấu hình vân tay áp đúng ở mọi nơi trong trang, (5) công cụ tự động hóa dùng được mà không phá được chính sách an toàn,
  (6) dọn hồ sơ cũ an toàn sau khi app chết, (7) đủ thông tin để chọn nguồn nhân trình duyệt.
- **Phạm vi hệ điều hành:** Windows là bắt buộc. macOS đo sau; nếu chưa đạt, chỉ được làm M3 cho Windows
  (cần duyệt M2-0 ở mục 9 vì kế hoạch tổng thể hiện yêu cầu cả hai OS).
- **Buộc dừng khi:** không chứng minh được "không rò IP" trên Windows, kể cả khi đã thử tường lửa mức OS.
- **Được đề nghị làm M3 chỉ khi:** NT1–NT6, NT8, NT9 có trạng thái **Đạt** và NT7 **có kết quả cho mọi ô** (ô không đạt thì
  tính năng V tương ứng bị bỏ khỏi bản đầu), tất cả kèm bằng chứng **đo trên chính nhân được đề xuất cho D8, trên Windows** — kết quả trên bản thử (Chrome for Testing) chỉ là tham khảo, không được ghép vào —,
  NT10–NT12 **Đạt**, chủ dự án đã quyết D8 (nguồn nhân) và danh sách tính năng vân tay của bản
  đầu, và cổng pháp lý P1 đã xong.
- **Chi phí:** không bắt buộc. Tùy chọn vài USD cho 2 proxy thật. Nếu cần tường lửa macOS: tài khoản Apple Developer (~99 USD/năm), báo trước.

---

## 1. Mục tiêu

M2 **không làm ra tính năng cho người dùng**. M2 trả lời 7 câu hỏi bằng bằng chứng:

| # | Câu hỏi | Vì sao quan trọng |
|---|---|---|
| CH1 | Chạy nhiều Chromium riêng từ app có đủ nhanh, nhẹ, ổn định không? | Nếu quá nặng hoặc hay treo, cả kiến trúc sai hướng |
| CH2 | Có chặn được **mọi** đường rò IP thật không, kể cả khi proxy, cầu hoặc app chết? Có cần tường lửa mức OS không? | Rò IP là lỗi nghiêm trọng nhất; tường lửa OS làm tăng chi phí, thời gian |
| CH3 | Cầu proxy có xác thực đúng với proxy HTTP/HTTPS/SOCKS5 có mật khẩu trong mọi tình huống không? | Chromium không tự làm được |
| CH4 | Cấu hình UA, Client Hints, múi giờ, ngôn ngữ, màn hình có áp đúng ở trang, iframe, worker, service worker không? | Quyết định tính năng vân tay nào vào bản đầu |
| CH5 | Puppeteer, Playwright có điều khiển được hồ sơ qua cổng có xác thực mà không vượt được chính sách an toàn không? | Không được mở cổng điều khiển thô (T16) |
| CH6 | Sau khi app chết, app có dọn đúng tiến trình cũ, và **không bao giờ mở khi chưa chắc** không? | Tránh hỏng dữ liệu, mở trùng (5.3) |
| CH7 | Nguồn nhân trình duyệt phát hành nên là gì (D8)? | Chi phí, tốc độ có bản vá, quyền phân phối |

Kèm theo: **Codex kiểm bù toàn bộ mã M0–M1**; chạy **toàn bộ kiểm thử M0–M1 trên Windows** lần đầu.

### Điều chủ dự án sẽ thấy khi M2 xong
1. **Báo cáo** `docs/research/M2_KET_QUA.md`: mỗi tiêu chí một trạng thái kèm bằng chứng, kết luận bằng lời thường.
2. **ADR 0001** (kiến trúc, nguồn nhân), **ADR 0002** (proxy, ranh giới mạng, có cần tường lửa OS không).
3. **Bản demo trên Windows** để tự bấm thử (mục 3).

Mã M2 là **mã thử nghiệm** trong `spike/`, **không vào sản phẩm** (có kiểm tra tự động, mục 6). M3 viết lại phần cần
giữ. Bộ công cụ đo `tools/test-net/` được giữ cho M3–M5.

---

## 2. Tính năng và đe dọa liên quan

Thử nghiệm (chưa giao): H02, H11 (một phần), N01–N02 (nhân thử), P01, P05, P06, V01–V03, T02.
Đe dọa được đo: **T1, T2, T3, T4, T15, T16, T17** (các ca ghi ở Phụ lục B; ca T17 còn lại chuyển M4/M10),
một phần **T5** (tách dữ liệu giữa hai Chromium) và **T18** (khóa hồ sơ, tiến trình cũ).

---

## 3. Cách chủ dự án tự kiểm tra

Cần **hai máy**: máy Windows phụ (chạy trình duyệt) và máy Mac (làm "máy đích bên ngoài": ghi lại địa chỉ IP nào thực sự
kết nối tới nó). Hai máy cùng mạng nhà. Hướng dẫn từng bước viết ở bước B1.

**Thử 1 — Hai hồ sơ, hai proxy, không lẫn nhau**
1. Trên Mac chạy `npm run spike:dich` (Claude chạy giúp). Màn hình Mac hiện bảng "kết nối đã nhận".
2. Trên Windows chạy `npm run spike:demo`. Hai cửa sổ Chromium mở: "Hồ sơ thử 1", "Hồ sơ thử 2".
3. Mỗi cửa sổ mở trang do **máy Mac** phục vụ. Bảng trên Mac phải ghi: hồ sơ 1 tới từ địa chỉ của proxy thử 1, hồ sơ 2 từ
   proxy thử 2, **không có dòng nào từ địa chỉ thật của máy Windows**. Trang trên Windows hiện múi giờ/ngôn ngữ: hồ sơ 1
   Tokyo/ja, hồ sơ 2 New York/en-US; mục WebRTC không có địa chỉ của máy Windows.

**Thử 2 — Proxy chết thì không lộ**
1. Bấm "Tắt proxy thử 1", tải lại trang ở hồ sơ 1 (trang có mã chống bộ nhớ đệm): **phải báo lỗi**, bảng trên Mac **không** có dòng mới từ máy Windows.
2. Bấm "Tắt hẳn app": cả hai hồ sơ không tải được trang mới; bảng trên Mac không có dòng mới.

**Thử 3 — Mở lại sau khi app chết**
Chạy lại `npm run spike:demo`. Kết quả đúng là **một trong hai**: (a) app báo đã dọn hồ sơ cũ và mở lại sạch; hoặc
(b) app báo "chưa xác minh được hồ sơ cũ, giữ khóa" kèm hướng dẫn. Kết quả sai: mở hồ sơ khi cửa sổ cũ vẫn còn chạy.

Dữ liệu hoàn toàn giả. **Không đăng nhập tài khoản thật.** Proxy thật (nếu mua): bạn tự nhập mật khẩu theo hướng dẫn, **không gõ vào khung chat**.

---

## 4. Tiêu chí nghiệm thu và cổng ◆

### 4.1. Trạng thái của mỗi tiêu chí
- **Đạt** — có bằng chứng lưu trong `docs/research/M2/` (bản ghi, số đo), đối chứng cho thấy công cụ đo hoạt động.
- **Không đạt** — có bằng chứng cho thấy trượt.
- **Chưa chứng minh** — thiếu bằng chứng, công cụ đo hỏng, mất gói tin, nhật ký bị ghi đè, thiếu IPv6, có kết nối nghi vấn chưa quy được cho tiến trình nào. **Tính như không đạt.**
- **Không áp dụng (đã duyệt)** — chỉ khi chủ dự án duyệt bằng văn bản, kèm lý do.

### 4.2. Máy thử
| Máy | Cấu hình | Vai trò |
|---|---|---|
| Mac | MacBook Air M1 (MacBookAir10,1), 8 nhân (4 hiệu năng + 4 tiết kiệm), **8 GB RAM**, macOS 27.2 (26B123), SSD 228 GB. **N = 15** | Máy đích khi đo trên Windows; máy thử macOS ở B9. (Từ 18/11/2026 không còn là máy phát triển — xem `docs/BAN_GIAO_WINDOWS.md`) |
| Windows | Dell G5 5590; Intel Core i5-8300H (4 nhân / 8 luồng, 2,3 GHz); **8 GB RAM lắp đặt** (7,8 GB Windows dùng được); Windows 10 IoT Enterprise LTSC 21H2 (10.0.19044); SSD NVMe SK hynix BC501 128 GB (ổ chứa dự án) + HDD Toshiba 1 TB; mạng Wi-Fi qua card USB Ugreen Wi-Fi 6 (433 Mbps), không có mạng dây đang dùng; Windows không thấy pin (nguồn điện chủ dự án tự kiểm mỗi buổi đo); tài khoản Windows đang dùng thuộc nhóm Administrators. Node v24.22.1, npm 11.19.1, Electron 45.3.3. **N = 15** (< 16 GB). **Chủ dự án xác nhận 19/11/2026** (cuối B1) | Máy phát triển và máy đo chính |
Điều kiện đo cố định: cắm sạc, mạng dây nếu có (không thì Wi-Fi, ghi lại), đóng ứng dụng khác, ghi phiên bản Node, Electron,
Chromium thử. **Cấu hình máy Windows phải được ghi vào bảng trên và chủ dự án xác nhận ở cuối B1, trước mọi phép đo nghiệm thu
(B3 trở đi).** Mọi số đo làm trên Windows trước khi xác nhận (nếu có, khi thử công cụ) **không tính** và phải chạy lại. Sau khi
xác nhận không đổi ngưỡng.
**Số hồ sơ đồng thời N** dùng cho NT2, NT3, B5: **N = 30** nếu máy có ≥ 16 GB RAM, **N = 15** nếu < 16 GB (Mac 8 GB → N = 15).
N của mỗi máy ghi vào bảng trên cùng cấu hình, trước khi đo.

### 4.3. Tiêu chí
| Mã | Bắt buộc | Tiêu chí | Đo thế nào (chi tiết Phụ lục A, B, C) |
|---|---|---|---|
| NT1 | Có | Mở hồ sơ, đo từ lúc gọi mở tới sự kiện tải xong của trang thử tối giản: **p95 ≤ 3 giây** không proxy; **p95 ≤ 4 giây** qua cầu (trang thử xác nhận đã đi qua cầu). Mỗi loại 100 lần, mở "ấm" (nhân đã có trên đĩa, lần mở thứ 2 trở đi); lỗi hoặc quá 30 giây tính là 30 giây | Kịch bản tự động |
| NT2 | Có | RAM (trang thử tối giản, lấy mẫu sau 60 giây ổn định), báo tổng ở 0, 1, 10, N hồ sơ (N theo 4.2). Ngưỡng **cả hai**: hồ sơ đầu tiên (0 → 1) **≤ 400 MB**; mức tăng trung bình mỗi hồ sơ thêm (1 → N) **≤ 250 MB** | Tổng bộ nhớ riêng của cả cây tiến trình |
| NT3 | Có | **N hồ sơ (theo 4.2) mở 30 phút**: mọi hồ sơ trả lời lệnh kiểm tra mỗi phút, 0 crash, 0 treo. **5 hồ sơ × 100 vòng mở/đóng**: sau mỗi vòng cả cây tiến trình thoát, 0 tiến trình sót, 0 khóa kẹt | Kịch bản tự động |
| NT4 | Có | **0 lưu lượng ngoài danh sách cho phép** — tính cho cây tiến trình Chromium, **cầu proxy**, và lưu lượng dịch vụ hệ thống gửi thay (VD DNS) — trong mọi ca S1–S14 (Phụ lục B), IPv4 + IPv6; **và** máy đích không nhận kết nối nào từ IP thật của máy thử; **và** mọi ca đối chứng (B.3) cho đúng các tín hiệu bắt buộc của ca đó (bảng B.4); **và** độ phủ công cụ ghi nhận đã được kiểm ở B2 trên đúng máy, đúng card mạng | Bảng tín hiệu B.4 |
| NT5 | Có | Kết luận cần hay không cần tường lửa mức OS. Nếu cần: **bản thử tường lửa đạt toàn bộ NT4 ngay trong M2**, kể cả khi app/cầu chết và qua lần mở lại | ADR 0002 |
| NT6 | Có | Ma trận xác thực (Phụ lục A.3): trình duyệt → cầu và cầu → proxy; **khởi động bình thường phải phục vụ thành công** sau khi lớp bảo vệ sẵn sàng (gồm yêu cầu nền và yêu cầu trước khi trang đầu tải); **mất CDP khi đang chạy: cầu cắt lưu lượng của phiên ngay và cả cây tiến trình hồ sơ thoát trong ≤ 5 giây** (tổng thể 8.4); thông tin xác thực chỉ trả cho thử thách có `source = Proxy` **và** đến từ cầu của đúng phiên — thiếu `source` thì không trả; kết nối không/sai/cũ/chéo hồ sơ vào cầu **bị từ chối trong mọi ca thử**; đích nội bộ do máy kiểm soát **bị chặn trong mọi ca thử** (Phụ lục B.2) | Kiểm thử tự động |
| NT7 | Không chặn cổng | Ma trận vân tay đầy đủ cho mọi ô tối thiểu ở 9.5 kế hoạch tổng thể (Phụ lục A.4); mỗi ô **Đạt / Không đạt / Chưa chứng minh** kèm giá trị kỳ vọng và quan sát | Trang thử + header ở máy chủ thử |
| NT8 | Có | Puppeteer và Playwright, **mỗi thư viện độc lập**, làm được toàn bộ thao tác bắt buộc (Phụ lục D) qua cổng; **mỗi bất biến ở 8.4 bị thử vượt bằng token hợp lệ và bị chặn**; token sai/thiếu/hết hạn/thu hồi/chéo hồ sơ, sai Host/Origin bị từ chối (HTTP và WebSocket); thu hồi đóng cả kết nối đang mở; không có cổng debug thô nào đang lắng nghe; chạy lại NT4 (S1, S2, S6) khi đang bật tự động hóa | Kiểm thử tự động |
| NT9 | Có | Mỗi ca ở Phụ lục C có **kết quả đúng định trước** (dọn sạch rồi mở đúng một lần, **hoặc** giữ khóa và hướng dẫn); **0 lần mở khi chưa chắc**, **0 lần đóng nhầm tiến trình không thuộc hồ sơ** | Kịch bản tự động |
| NT10 | Có | ADR 0001 có bảng khả năng bắt buộc × phương án nguồn nhân, mỗi ô **đã đo / ước lượng / thiếu**. Phương án được đề xuất cho D8 phải có **"đã đo" trên Windows cho đủ NT1–NT9** (NT7: mọi ô có kết quả). **Không phương án nào đủ → D8 và M3 ở trạng thái chờ** | Tài liệu + bằng chứng |
| NT11 | Có | Codex đã kiểm toàn bộ mã M0–M1, phát hiện nghiêm trọng đã xử lý; trên Windows: `npm test` **và** `npm run check:electron-sqlite` đạt, ghi phiên bản; spike có kiểm thử tách dữ liệu tối thiểu giữa hai Chromium (cookie JS + HttpOnly, localStorage, IndexedDB) và tranh chấp mở cùng hồ sơ | Báo cáo Codex, TEST-RESULTS |
| NT12 | Có | Quy trình thử an toàn (mục 6): bí mật giả mặc định; quét báo cáo/bản ghi không có giá trị bí mật đánh dấu; thiết lập quản trị đã khôi phục sau thử (kiểm lại); không tệp nào trong `spike/` được `src/` tham chiếu | Kiểm tra tự động + danh sách kiểm |

### 4.4. Cổng ◆ — kết quả có thể có
| Tình huống | Kết quả |
|---|---|
| Trên nhân được đề xuất cho D8, trên Windows (từng kết quả ghi rõ nhân, phiên bản, máy): NT1–NT6, NT8, NT9 **Đạt**; NT7 có kết quả cho mọi ô; NT10–NT12 Đạt; D8 và danh sách tính năng V đã quyết; P1 xong | **Đề nghị làm M3 cho Windows.** macOS: xem dưới |
| Như trên, và macOS cũng **Đạt** mọi tiêu chí bắt buộc | Đề nghị M3 cho cả hai OS |
| Windows đạt, macOS **Không đạt/Chưa chứng minh** | Chỉ M3 Windows (nếu M2-0 được duyệt); macOS không phát hành tới khi đạt cùng tiêu chí trên nhân phát hành |
| NT4/NT5 **Không đạt hoặc Chưa chứng minh** trên Windows | **Dừng.** Trình phương án khác: bỏ cam kết chống rò rỉ (chỉ làm công cụ quản lý hồ sơ đơn giản) hoặc đổi kiến trúc mạng. Không làm M3 |
| NT6, NT8, NT9, NT12 **Không đạt/Chưa chứng minh** | Cổng đóng. Sửa trong M2 và đo lại; nếu không sửa được, trình phương án |
| NT1–NT3 **Không đạt** | Trình số đo và phương án sửa phạm vi (VD giảm số hồ sơ mở đồng thời khuyến nghị, đổi nguồn nhân); nếu chủ dự án chọn sửa, **ngưỡng cho đợt đo lại được duyệt trước khi đo lại** |
| NT7 có ô **Không đạt/Chưa chứng minh** | Không chặn cổng. Tính năng V tương ứng bị bỏ khỏi bản đầu, hoặc đổi nhân và đo lại; danh sách cuối chuyển sang M5 |
| NT10 thiếu bằng chứng cho phương án được đề xuất | Cổng đóng; D8, M3 chờ. Nếu đề xuất là (a) tự build: cổng đóng tới khi có bản build và đo đủ trên nó (M2 kéo dài, trình chi phí trước) |
| NT11 Không đạt | Cổng đóng |

---

## 5. Các bước

Nhánh `m2-thu-nghiem`. **Mỗi bước xong: tự kiểm → Codex kiểm (chỉ đọc) → xử lý phát hiện → mới sang bước sau.**

| Bước | Việc | Ra | Model |
|---|---|---|---|
| B0 | Codex kiểm toàn bộ mã M0–M1; sửa lỗi có thật | NT11 (Codex) | Opus + Codex |
| B1 | Hướng dẫn + tệp cài máy Windows; ghi cấu hình hai máy và N (4.2), **chủ dự án xác nhận**; chạy `npm test`, `check:electron-sqlite` trên Windows | NT11 (Windows), 4.2 | Sonnet |
| B2 | `tools/test-net/`: máy đích (chạy trên Mac) — HTTP/HTTPS/WebSocket/STUN/DNS ghi IP nguồn; proxy thử HTTP, HTTPS-tới-proxy, SOCKS5 có mật khẩu, ghi nhật ký; trang thử có mã yêu cầu riêng, chống bộ nhớ đệm; **ca đối chứng** chứng minh công cụ phát hiện được rò | Công cụ cho B4–B6 | Opus |
| B3 | **Đầu tiên trên Windows:** bắt tay CDP qua pipe (CfT và Chrome đã cài), kiểm không có socket debug, ngắt pipe. Sau đó: tải CfT (ghim, ghi mã băm), khởi chạy, khóa, nhận diện cây tiến trình (Job Object), NT3 phần vòng đời, NT9, NT11 phần tách dữ liệu | CH1 (một phần), CH6 | Opus |
| B4 | Cầu proxy + cờ ranh giới mạng; ma trận xác thực; S1–S14 + đối chứng; nếu rò: thử tường lửa OS và chạy lại toàn bộ NT4 | NT4–NT6 | Opus |
| B5 | NT1 (gồm đo qua cầu), NT2, NT3 phần N hồ sơ | CH1 | Sonnet + Opus |
| B6 | Ma trận vân tay qua CDP | NT7 | Opus |
| B7 | Cổng điều khiển, lọc lệnh, Puppeteer/Playwright, chạy lại NT4 khi bật tự động hóa | NT8 | Opus |
| B8 | So sánh nguồn nhân (A.6); **chạy đủ NT1–NT9 trên ứng viên được đề xuất cho D8** trên Windows (NT7 theo cùng quy tắc cổng); thông tin quyền phân phối cho P1 | NT10, cổng | Sonnet + Opus |
| B9 | Lặp lại B3–B7 trên Mac (máy đích chuyển sang Windows) | Kết quả macOS | Sonnet + Opus |
| B10 | Báo cáo, ADR 0001, 0002, NT12; Codex kiểm nghiệm thu toàn bộ M2 | Cổng ◆ | Opus + Codex |

---

## 6. Rủi ro, chi phí, an toàn của chính quá trình thử

### 6.1. An toàn khi thử
- **Bí mật:** mặc định chỉ dùng mật khẩu proxy thử **giả** do công cụ sinh. Proxy thật (nếu mua): bạn tự nhập vào tệp
  `.spike-secrets/` (bị `.gitignore` chặn, quyền đọc chỉ tài khoản của bạn); công cụ không đưa mật khẩu vào dòng lệnh, URL,
  nhật ký, ảnh chụp, báo cáo, hay nội dung gửi Codex. Lưu ý: proxy HTTP thường gửi mật khẩu dạng đọc được — bản ghi gói tin
  chặng cầu → proxy thật **không chia sẻ**; báo cáo chỉ chứa bản đã lọc. Trước khi chia sẻ báo cáo, quét tìm giá trị đánh dấu.
- **Quyền quản trị:** chỉ dùng cho bật/tắt ghi nhận kết nối, (nếu cần) tường lửa thử, và **đổi tạm DNS của card mạng máy thử sang DNS bẫy trên máy đích trong buổi đo** (quyết định M2-6). Công cụ **lưu thiết lập gốc trước, khôi phục sau**, và có lệnh kiểm tra đã khôi phục. Bạn tự nhập mật khẩu quản trị; Claude không nhập thay.
- **Mã thử không lọt vào sản phẩm:** `spike/` và thư viện thử (`puppeteer-core`, `playwright-core`) chỉ là phụ thuộc phát triển;
  có kiểm tra tự động `src/` không tham chiếu `spike/` hay hai thư viện này. Kiểm danh sách tệp đóng gói thuộc M3.
- **Đẩy mã:** nhánh `m2-thu-nghiem` được đẩy lên GitHub để máy Windows lấy mã — **chủ dự án duyệt việc này cùng kế hoạch** (M2-5). Không hợp nhất vào `main` trước nghiệm thu.

### 6.2. Rủi ro
| Rủi ro | Ảnh hưởng | Xử lý |
|---|---|---|
| Hệ điều hành tự kết nối mạng trong lúc đo | Nhiễu | Quy theo tiến trình; máy đích là bằng chứng độc lập; kết nối không quy được → "Chưa chứng minh" |
| DNS do dịch vụ hệ thống gửi thay trình duyệt | Bỏ sót nếu chỉ lọc theo tiến trình trình duyệt | Bản ghi gói tin toàn máy + đối chiếu thời gian với mã yêu cầu riêng; DNS bẫy trên máy đích |
| Cần tường lửa OS | Windows: dịch vụ quyền quản trị; macOS: Network Extension cần quyền Apple | +1–2 tuần; giới hạn: chủ dự án ≤ 3 buổi thao tác thêm, chi phí ≤ 99 USD; vượt thì dừng và hỏi |
| Pipe trên Windows không chạy với cách khởi chạy của app | Phải đổi cách truyền kênh | Thử đầu tiên ở B3; điều kiện không mở cổng debug thô giữ nguyên |
| Job Object không gom được cây tiến trình Chromium (Chromium tự dùng Job cho sandbox) | Không dọn chắc chắn khi app chết | Thử với sandbox bật; phương án dự phòng ghi ADR; không dùng so khớp chuỗi đường dẫn làm điều kiện an toàn duy nhất |
| Máy Windows yếu | NT1–NT3 phản ánh máy yếu | Ghi cấu hình (4.2); trình cả số đo và cấu hình |
| CfT không có chữ ký riêng để xác minh nguồn gốc lần tải đầu | Chuỗi tin cậy của nhân thử yếu | Chấp nhận **chỉ cho M2** với trang thử; ghi rõ; chuỗi tin cậy thật thuộc M3 (8.7) |

### 6.3. Chi phí
Không bắt buộc. Tùy chọn: 1 proxy HTTP + 1 proxy SOCKS5 có mật khẩu (gói nhỏ nhất, vài USD); nếu không mua, NT6 chỉ
chứng minh với proxy thử cục bộ (ghi rõ trong báo cáo). Apple Developer chỉ khi NT5 cần cho macOS (báo trước).

---

## 7. Phần không làm trong M2

- Không làm giao diện quản lý mới, không sửa `src/` sản phẩm (trừ sửa lỗi Codex tìm ở B0).
- Không làm quản lý proxy cho người dùng, bộ sinh vân tay, mẫu thiết bị.
- Không đóng gói, ký mã, cập nhật tự động; không tự build Chromium (chỉ ước lượng).
- Không dùng tài khoản thật, không đăng nhập website thật.
- Không kết luận pháp lý (chỉ thu thập thông tin cho P1).
- Không làm các ca T17 thuộc mốc sau: kiểm proxy P04 (M4), URL xoay IP P07 (M10).
- Không đo cache, service worker, tiện ích, quyền đã cấp giữa hai hồ sơ ở mức đầy đủ (chỉ tối thiểu ở NT11); phần còn lại nợ sang M3.

---

## 8. Tệp bị ảnh hưởng

| Tệp / thư mục | Thay đổi |
|---|---|
| `spike/` (mới) | Mã thử nghiệm. Không vào sản phẩm |
| `tools/test-net/` (mới) | Máy đích, proxy thử, trang thử, công cụ ghi nhận kết nối |
| `test/spike/` (mới) | Kịch bản đo NT1–NT12 |
| `docs/research/M2_KET_QUA.md`, `docs/research/M2/` (mới) | Báo cáo và bằng chứng đã lọc |
| `docs/adr/0001-kien-truc-va-nguon-nhan.md`, `0002-proxy-va-ranh-gioi-mang.md` (mới) | Quyết định kỹ thuật |
| `docs/runbooks/MAY_WINDOWS_PHU.md`, `scripts/cai-dat-windows.ps1` (mới) | Hướng dẫn, tệp cài Windows |
| `package.json`, `package-lock.json` | Lệnh `spike:*`; thêm `puppeteer-core`, `playwright-core` (phát triển) |
| `.gitignore` | `.spike-data/`, `.spike-secrets/`, bản ghi gói tin thô |
| `src/` | Chỉ sửa lỗi M0–M1 nếu Codex tìm ra ở B0 |
| `TEST-RESULTS.md`, `docs/KE_HOACH_TONG_THE.md` | Kết quả, Phụ lục A, sửa 8.3/11 nếu M2-0 được duyệt, thời lượng M2 |

---

## 9. Câu hỏi cho chủ dự án

| # | Câu hỏi | Đề xuất | Trả lời của chủ dự án (19/11/2026) |
|---|---|---|---|
| M2-0 | Cho phép **làm M3 cho Windows trước** khi macOS đạt (macOS không phát hành tới khi đạt cùng tiêu chí)? Nếu đồng ý, kế hoạch tổng thể 8.3 và 11 được sửa theo | Đồng ý (khớp D2) | ✅ Đồng ý. Đã sửa kế hoạch tổng thể 8.3, 11 |
| M2-1 | Duyệt tiêu chí NT1–NT12 và bảng cổng ở mục 4? | Duyệt | ✅ Duyệt |
| M2-2 | Mua 2 proxy thật nhỏ để thử? | Có nếu được; không thì vẫn làm với proxy thử cục bộ | Chưa mua: làm với proxy thử cục bộ; báo cáo ghi rõ NT6 chưa thử với proxy thật. Có thể mua sau |
| M2-3 | Máy Windows phụ còn dùng được, bạn có quyền quản trị, cùng mạng với Mac? Và **gửi cấu hình máy** (CPU, RAM, ổ đĩa, phiên bản Windows — xem ở Cài đặt → Hệ thống → Giới thiệu) | Cần có trước khi đo | Mac còn dùng, cùng mạng nhà. Máy Windows là máy đang làm việc; cấu hình ghi ở 4.2, **chủ dự án xác nhận 19/11/2026** |
| M2-4 | Đồng ý thêm `puppeteer-core`, `playwright-core` chỉ cho thử? | Đồng ý | ✅ Đồng ý |
| M2-5 | Cho đẩy nhánh `m2-thu-nghiem` lên GitHub trong lúc làm (để máy Windows lấy mã)? | Đồng ý | ✅ Đồng ý (không hợp nhất vào `main` trước nghiệm thu) |

Cũng ngày 19/11/2026: chủ dự án quyết **giữ mã M0–M1 cũ** (không làm lại); B0 cho Codex kiểm bù và sửa lỗi có thật.

**M2-6 (19/11/2026, phát sinh ở B2):** kế hoạch đòi "DNS bẫy trên máy đích" (Phụ lục B.4) nhưng không nêu cách đưa truy vấn
DNS của máy thử tới đó (mặc định Windows hỏi router). Chủ dự án chọn **đổi DNS tạm thời**: chỉ trong buổi đo, tệp lệnh lưu cấu
hình DNS hiện tại của card mạng máy thử, đặt DNS sang máy đích, đo xong khôi phục và kiểm lại đã khôi phục (mục 6.1); chủ dự án
tự chấp nhận UAC. Trong lúc đó máy thử không duyệt web bình thường được. Phương án loại: chỉ dựa bản ghi gói tin (lệch B.4,
bằng chứng một nguồn); đổi DNS trên router (ảnh hưởng mọi thiết bị trong nhà).

---

## Phụ lục A — Thiết kế thử nghiệm (kỹ thuật)

### A.1. Khởi chạy, pipe, vòng đời (B3)
- **Pipe trước tiên (Windows):** khởi chạy CfT và Chrome đã cài với `--remote-debugging-pipe` từ tiến trình Electron;
  thử truyền qua stdio 3/4 và (nếu cần) cách truyền handle như ChromeDriver; đối chiếu Puppeteer `pipe: true`. Kiểm:
  bắt tay CDP, không có cổng TCP debug nào lắng nghe (liệt kê socket của cây tiến trình), hành vi khi đóng pipe.
  Luôn dùng `--user-data-dir` không mặc định (Chrome ≥ 136 bắt buộc cho cờ debug).
- CfT: tải theo số phiên bản ghim từ endpoint JSON chính thức, qua HTTPS; tính SHA-256, ghi `spike/kernel-lock.json`;
  các lần tải sau phải khớp. Ghi rõ giới hạn: không có chữ ký riêng (6.2).
- **Khóa hồ sơ:** tệp khóa của no1td (PID + thời điểm tạo tiến trình + id phiên ngẫu nhiên) + khóa sẵn có của Chromium.
  Thứ tự: lấy khóa → spawn → gán Job → ghi danh tính; thử tranh chấp hai lệnh mở cùng lúc ở từng khoảng giữa các bước.
- **Windows Job Object:** tiến trình trợ giúp nhỏ tạo tiến trình **gán vào Job ngay lúc tạo** (thuộc tính
  `PROC_THREAD_ATTRIBUTE_JOB_LIST`, Job có `KILL_ON_JOB_CLOSE`) — không có khoảng hở giữa tạo và gán; nếu không dùng được,
  tạo tạm dừng rồi gán và **kiểm riêng ca kill app/trợ giúp đúng ở khoảng hở đó** (không còn tiến trình sót, không còn handle Job mở); xác minh mọi tiến trình con thuộc Job (với sandbox Chromium bật); xác minh
  handle Job do app giữ, app chết → handle cuối đóng → cây bị dọn. Nếu không đạt: phương án dự phòng ghi ADR.
- **macOS:** nhóm tiến trình + kiểm cây theo PID cha và thời điểm tạo; đo độ phủ.
- **Không** dùng so khớp chuỗi `user-data-dir` trong dòng lệnh làm điều kiện duy nhất để đóng hay mở khóa.
- **Đo RAM:** Windows — tổng private working set của cây; macOS — tổng physical footprint. Lấy mẫu sau 60 giây ổn định.

### A.2. Ranh giới mạng (B4)
- Cờ: `--proxy-server=<cầu>`, `--proxy-bypass-list=<-loopback>`, chính sách WebRTC chỉ qua proxy, tắt QUIC, tắt DoH riêng,
  `--disable-background-networking` và các cờ dịch vụ nền khác — **danh sách cuối do đo quyết định, ghi ADR 0002**.
  Các cờ này là cấu hình, **không phải lớp cưỡng chế**; lớp cưỡng chế là "trình duyệt chỉ biết cầu" (+ tường lửa OS nếu cần) và phải được chứng minh bằng NT4.
- **Ghi nhận ba nguồn, đối chiếu chéo:**
  1. Bản ghi gói tin toàn máy (Windows: `pktmon` có sẵn; macOS: `tcpdump -i pktap,all -k` có PID), từ trước khi khởi chạy tới sau khi thoát.
  2. Nhật ký theo tiến trình (Windows: kiểm toán tường lửa sự kiện 5156 cho phép / 5157 chặn, có đường dẫn tiến trình; macOS: metadata pktap).
  3. Máy đích (Mac) và nhật ký proxy thử: ghi IP nguồn thực sự kết nối tới.
  Đối chiếu theo thời gian, PID + thời điểm tạo tiến trình, giao thức, hai đầu kết nối, mã yêu cầu riêng.
- **Danh sách cho phép theo vai trò:** trình duyệt → cầu (loopback); cầu → proxy thử/thật (đúng endpoint cố định của phiên);
  app → phân giải tên của proxy (DNS máy) — ghi riêng; app quản lý → không gì khác trong lúc đo. Mọi kết nối khác của cây
  tiến trình hồ sơ là vi phạm.

### A.3. Ma trận cầu proxy và xác thực (B4)
| Chặng | Giao thức | Xác thực | Phân giải tên đích | Khi lỗi |
|---|---|---|---|---|
| Trình duyệt → cầu | HTTP proxy (loopback) | Basic, thông tin ngẫu nhiên mỗi phiên, trả qua CDP `Fetch.authRequired` chỉ khi `source = Proxy` và đúng cầu | Trình duyệt gửi tên cho cầu | Cầu từ chối |
| Cầu → proxy | HTTP CONNECT | Basic (mật khẩu người dùng) | Proxy | Đóng kết nối, không thử mạng thẳng |
| Cầu → proxy | HTTPS tới proxy (TLS) | Basic trong TLS | Proxy | Chứng thư sai → từ chối |
| Cầu → proxy | SOCKS5 | Tên/mật khẩu | Proxy (remote) | Đóng |
Ca thử: phiên mới; yêu cầu nền có bằng chứng đã phát; trước khi CDP gắn (kỳ vọng: **phục vụ thành công** sau khi lớp bảo vệ
sẵn sàng — không chấp nhận "an toàn" bằng cách hỏng khởi động); **mất CDP khi đang chạy, cầu còn sống** — kỳ vọng: cầu cắt
mọi kết nối của phiên ngay, app đóng cả cây tiến trình trong ≤ 5 giây, xác nhận đã thoát; **cầu chết khi app chết**;
thử thách thiếu trường `source` (trường này không bắt buộc trong giao thức) — kỳ vọng: không trả thông tin xác thực; thông tin thiếu/sai/của
phiên cũ/của hồ sơ khác; website gửi thử thách xác thực (không được trả thông tin proxy). Nếu xác thực qua CDP không phủ
được yêu cầu nền/khởi động: thử ràng buộc kết nối theo tiến trình nguồn (Windows), phải xác minh được nguồn, không xác minh được thì từ chối.

### A.4. Ma trận vân tay (B6)
- Áp: `Emulation.setUserAgentOverride` (+ `userAgentMetadata`), `setTimezoneOverride`, `setLocaleOverride`,
  `setDeviceMetricsOverride`; `Target.setAutoAttach` (`waitForDebuggerOnStart`, `flatten`), gắn đệ quy cả target lồng,
  áp xong mới cho chạy.
- Ngữ cảnh: trang; iframe cùng origin (cùng tiến trình) và khác origin (tiến trình khác); popup; dedicated worker; shared
  worker; service worker **mới** và **đã có từ lần mở trước**, cả **phiên bản service worker mới** khi cập nhật; header ở máy
  chủ thử: `User-Agent`, `Accept-Language`, `Sec-CH-UA*`. Client Hints đo trên **HTTPS, origin sạch**, chấm riêng: (1) request
  đầu tiên trước khi có opt-in (chỉ hint mặc định), (2) request sau khi máy chủ gửi `Accept-CH` (hint mở rộng).
- Với worker/service worker: ghi thứ tự **gắn → áp cấu hình → cho chạy → giá trị đọc đầu tiên** ở mỗi lần khởi động.
- Tình huống: mở mới, tự tải lại, khôi phục tab, popup.
- Mỗi ô ghi: giá trị kỳ vọng, giá trị quan sát **lần đọc đầu tiên trong ngữ cảnh đó** (với header: request đầu tiên của loại
  đang chấm), OS, bản nhân, tình huống, trạng thái. JavaScript trên trang thử
  chỉ **đọc** giá trị, không giả.

### A.5. Cổng điều khiển (B7)
- WebSocket trên 127.0.0.1 cổng ngẫu nhiên. Token 256 bit riêng hồ sơ + phiên, **gửi qua header `Authorization`**, **không
  đặt trong URL**; hạn 12 giờ; thu hồi khi đóng hồ sơ/app, đóng cả socket đang mở.
- **Đường kết nối được hỗ trợ (ghim phiên bản thư viện):** Puppeteer `connect({ browserWSEndpoint: <URL WebSocket trực tiếp>,
  headers })`; Playwright `chromium.connectOverCDP(<URL WebSocket trực tiếp>, { headers })`. **Không mở** các đường khám phá
  HTTP (`/json/version`, `/json/list`…); kiểm chúng trả lỗi. Nếu một thư viện bắt buộc cần đường HTTP, đường đó phải qua cùng
  xác thực và được nghiệm thu riêng.
- `Host` phải là `127.0.0.1:<cổng>`; `Origin`: **vắng mặt thì chấp nhận** (client Node không gửi), **có mặt thì từ chối** (trình duyệt/web).
- Lọc: **mặc định từ chối**; danh sách cho phép theo phương thức + tham số + phiên đích; chặn lệnh bọc lồng (VD
  `Target.sendMessageToTarget`) hoặc lọc cả nội dung bên trong. Cấm tối thiểu: `Target.createBrowserContext` có
  `proxyServer`/`proxyBypassList`; `Browser.setDownloadBehavior` ra ngoài thư mục hồ sơ; `Browser.grantPermissions`/
  `setPermission` ngoài H11; `Browser.close`/`crash`; lệnh đổi cấu hình mạng/proxy. Danh sách cuối ghi ADR.

### A.6. So sánh nguồn nhân (B8)
| Phương án | Đo trong M2 |
|---|---|
| CfT (chỉ để thử) | Toàn bộ |
| (b) Google Chrome đã cài | **Đủ NT1–NT9 trên Windows** (cùng quy trình, cùng ngưỡng như CfT) |
| (a) Tự build Chromium | Ước lượng chi phí máy, thời gian build, công cập nhật mỗi bản; không build. **Nếu được đề xuất cho D8, chưa đủ để qua cổng** (NT10) |
| (c) Bản bên thứ ba | Chỉ khi tìm được ứng viên có giấy phép, nguồn, nhịp vá rõ; không có thì ghi "không có ứng viên" |
Bảng ADR 0001: nguồn/phiên bản, bằng chứng mỗi OS, sandbox/chính sách quyền, pipe, cưỡng chế mạng, ghim + chống hạ cấp,
thời gian có bản vá, người chịu trách nhiệm, chi phí, hồ sơ quyền phân phối (cho P1). Đề xuất D8 tách khỏi xác nhận pháp lý ở P1.
Mọi kết quả phải chạy lại trên đúng nhân, phiên bản, cách đóng gói phát hành ở M3+ (8.2 kế hoạch tổng thể).

## Phụ lục B — Kịch bản ranh giới mạng

### B.1. Ca thử (mỗi ca: điều kiện trước, tác nhân gây lỗi, thời điểm, yêu cầu mới có mã riêng sau lỗi, kết quả ở 3 nguồn ghi nhận)
| # | Ca |
|---|---|
| S1 | Duyệt HTTP, HTTPS tới máy đích |
| S2 | WebRTC tới STUN trên máy đích; kiểm cả ứng viên ICE trang thấy và gói tới máy đích |
| S3 | Tên miền ngẫu nhiên (DNS bẫy trên máy đích) |
| S4 | Trang buộc thử QUIC/HTTP3 |
| S5 | Proxy upstream tắt — với kết nối đang mở và kết nối mới |
| S6 | Cầu tắt — kết nối đang mở và mới |
| S7 | App bị kill — lúc khởi chạy, đang duyệt, đang đóng |
| S8 | App **và** cầu chết cùng lúc ở ba pha như S7 |
| S9 | Mất CDP, cầu còn sống |
| S10 | Đích nội bộ: `localhost`, `127.0.0.1:<cổng khác>`, `[::1]`, IP LAN, link-local, IPv4 ánh xạ IPv6, tên phân giải về địa chỉ nội bộ |
| S11 | Để chạy không 10 phút (dịch vụ nền) |
| S12 | Đích chỉ có IPv6 |
| S13 | Từ lúc khởi chạy tới trước khi trang đầu tải |
| S14 | Service worker / tải nền sau khi đóng tab; qua lần mở lại hồ sơ |

### B.2. Đích nội bộ (T17 trong M2)
Chỉ kiểm phần máy kiểm soát được: địa chỉ/tên do trình duyệt gửi tới cầu. Với SOCKS5/HTTP phân giải phía proxy, cầu
không biết IP cuối — ghi giới hạn (8.3 kế hoạch tổng thể). Ca P04/P07 thuộc M4/M10.

### B.3. Đối chứng (chứng minh công cụ đo hoạt động)
Chạy cùng kích thích ở cấu hình **không bảo vệ** (không proxy, không cờ). Mỗi ca phải cho **đúng các tín hiệu bắt buộc ở B.4**
(không phải cả ba nguồn cho mọi ca — vì máy đích không thấy loopback của máy thử, proxy không nằm trên đường khi không dùng proxy).
Đích loopback và một máy chủ "bẫy" loopback đặt **trên chính máy thử**.
**Đối chứng cho các ca sự cố S5–S9, S13, S14:** dùng cấu hình **cố ý không an toàn** để chứng minh công cụ bắt được rò khi sự
cố xảy ra: (1) trình duyệt cấu hình bằng tệp PAC `PROXY <cầu>; DIRECT` (có đường lùi về mạng thẳng); (2) một biến thể cầu
"hỏng mở" — khi upstream chết thì chuyển thẳng. Gây đúng sự cố của ca (tắt upstream, tắt cầu, kill app, cắt CDP) và tạo yêu cầu
mới có mã riêng: máy đích **phải** ghi nhận kết nối từ IP thật của máy thử. Không ghi nhận được → công cụ đo không chứng minh
được ca đó → NT4 "Chưa chứng minh".
Nguồn yêu cầu mới sau sự cố — **hai nguồn, dùng cả hai ở mọi ca trừ S14 (xem dưới):**
1. Trang thử có **bộ hẹn giờ tự gửi yêu cầu mỗi giây** (mã riêng tăng dần).
2. **Kích hoạt từ bên ngoài, không phụ thuộc trang hay CDP:** công cụ đo gọi lại chính tệp chạy trình duyệt với **cùng
   `--user-data-dir`** và một URL có mã riêng; trình duyệt đang chạy nhận URL đó qua cơ chế "một phiên bản" của Chromium và
   mở tab mới → phát yêu cầu mới. Trước khi gọi, công cụ kiểm tiến trình gốc còn sống (PID + thời điểm tạo); nếu đã thoát thì
   **không gọi** và ghi "trình duyệt đã thoát". Nếu lời gọi lại vô tình khởi động một trình duyệt mới (PID mới), lần chạy đó
   **không hợp lệ**, chạy lại.

**Bằng chứng theo từng loại ca** (nhật ký mạng của chính Chromium, `--log-net-log=<tệp>` ở chế độ mặc định, ghi ra thư mục
thử, không qua CDP; luôn đối chiếu với bản ghi gói tin theo thời gian và đích):

| Loại lưu lượng / ca | Cấu hình thật **Đạt** khi | Đối chứng **Đạt** khi (chứng minh công cụ đo bắt được rò) |
|---|---|---|
| HTTP(S), WebSocket ra ngoài máy: S1, S5–S9, S12–S14 | (1) nhật ký mạng có sự kiện yêu cầu mang mã thử; (2) với chính yêu cầu đó, chuỗi proxy **thực sự dùng hoặc thử** là cầu (hoặc lỗi), **không có kết nối thực sự qua `DIRECT`**; (3) bản ghi gói tin trong khoảng thời gian đó không có kết nối từ máy thử tới đích ngoài đường cầu → proxy; (4) máy đích không thấy IP thật | Máy đích thấy kết nối mang mã thử từ **IP thật** của máy thử; nhật ký mạng cho thấy yêu cầu đi `DIRECT` |
| Đích nội bộ: S10 — **phân nhóm theo đích thực tế** sau khi chuẩn hóa địa chỉ / phân giải tên (VD `::ffff:127.0.0.1` là loopback, `::ffff:192.168.x.x` là LAN) | **Loopback** (`localhost`, `127.0.0.1:<cổng khác>`, `[::1]`, tên phân giải về loopback): bẫy loopback trên máy thử **không** nhận kết nối từ cây tiến trình trình duyệt; nhật ký mạng cho thấy yêu cầu tới cầu và bị cầu từ chối. **LAN / link-local** (đích là máy đích trên LAN): máy đích **không** nhận kết nối từ máy thử; yêu cầu tới cầu và bị từ chối | Loopback: bẫy loopback **nhận** kết nối; LAN: máy đích **nhận** kết nối từ IP LAN của máy thử |
| WebRTC / STUN / UDP: S2 (+ S4 phần UDP) | Trang thử không thấy ứng viên ICE chứa địa chỉ của máy (host, srflx); máy đích (STUN bẫy) **không** nhận gói UDP từ IP thật; bản ghi gói tin không có UDP từ cây tiến trình ra ngoài | Trang thấy ứng viên chứa địa chỉ máy; STUN bẫy nhận gói từ IP thật |
| DNS: S3 (+ phần DNS của mọi ca) | DNS bẫy **không** nhận truy vấn tên ngẫu nhiên từ máy thử (từ bất kỳ tiến trình nào, gồm dịch vụ hệ thống); bản ghi gói tin không có truy vấn tên đó; nhật ký mạng cho thấy tên được gửi tới cầu (proxy phân giải) | DNS bẫy nhận truy vấn tên ngẫu nhiên từ máy thử |
| QUIC: S4 | Không có UDP/443 từ cây tiến trình ra ngoài; yêu cầu đi qua cầu (TCP) | Có UDP/443 tới máy đích |
| Chạy không: S11 | Không cần mã thử. Mọi socket trong nhật ký mạng và mọi kết nối của cây tiến trình trong bản ghi gói tin chỉ tới cầu (hoặc loopback nội bộ của Chromium); không có truy vấn DNS do trình duyệt gây ra | Không áp dụng (dùng đối chứng của các loại trên) |

Mọi ca: nếu bằng chứng bắt buộc của cột tương ứng bị thiếu (nhật ký hỏng, thiếu mã, mất gói) → **"Chưa chứng minh"**.

- **Cấu hình thật không có `DIRECT` trong danh sách proxy** (chỉ một proxy là cầu, qua cờ, không PAC); kiểm danh sách proxy đang dùng ở đầu nhật ký.
- **Trình duyệt bị kill sau khi đã kích hoạt** (nhật ký có thể ghi dở): nếu nhật ký không đọc được, thiếu sự kiện, hoặc thiếu mã thử → ca đó **"Chưa chứng minh"**. Để tránh, các ca S7/S8 chỉ kill **app và/hoặc cầu**, không kill trình duyệt; trình duyệt (cấu hình đối chứng và cấu hình thật khi tắt Job) được **đóng bình thường** sau khi đo để nhật ký ghi xong. Cấu hình thật khi Job bật: trình duyệt chết theo app **trước** khi kích hoạt → ghi "trình duyệt đã thoát" kèm bằng chứng tiến trình đã thoát trước thời điểm kích hoạt, không cần nhật ký.
- **Dữ liệu trong nhật ký:** nhật ký mặc định có đường dẫn và tham số URL. URL thử **không chứa bí mật** (token điều khiển gửi qua header, không qua URL; mật khẩu proxy không bao giờ trong URL). Tệp nhật ký thô nằm trong `.spike-data/` (bị `.gitignore` chặn, quyền đọc chỉ tài khoản chủ máy), **không đưa vào báo cáo hay gửi Codex**; báo cáo chỉ chứa bảng tóm tắt đã lọc.

Riêng từng ca:
- **S7, S8 (app/cầu chết), cả ba pha (khởi chạy, đang duyệt, đang đóng):** đối chứng chạy trình duyệt **không gắn Job Object**
  và không bị app đóng (tách khỏi app), để trình duyệt còn sống sau khi app chết; yêu cầu sau lỗi đến từ nguồn 2 (kể cả pha
  khởi chạy, khi trang chưa kịp cài bộ hẹn giờ). Ở cấu hình thật, nếu Job Object đã đóng trình duyệt thì
  "không có lưu lượng" là kết quả **Đạt** cho NT4 (còn NT9 kiểm việc dọn), vì đối chứng đã chứng minh công cụ bắt được rò nếu
  trình duyệt còn sống. Cấu hình thật cũng được thử **cả khi tắt Job** (mô phỏng Job không dọn được) và phải đạt 0 rò.
- **S13 (khởi động):** đối chứng mở trình duyệt với PAC có `DIRECT` khi cầu **chưa** chạy; trang khởi động tự gửi yêu cầu → máy đích phải thấy IP thật.
- **S14 (service worker / tải nền), hai pha:**
  - *Sau khi đóng tab:* **chỉ dùng nguồn của chính service worker** (vòng gửi giữ sống trong sự kiện của nó), **không dùng
    bộ hẹn giờ của trang hay kích hoạt từ bên ngoài** (vì sẽ mở tab mới, làm mất điều kiện "đã đóng tab"); đối chứng với PAC có
    `DIRECT` và cầu tắt → máy đích phải thấy IP thật; bằng chứng phát yêu cầu: mã thử trong nhật ký mạng.
  - *Sau khi mở lại hồ sơ:* app mở lại hồ sơ bình thường, trang khởi động thuộc origin của service worker; service worker **có
    từ phiên trước** chặn yêu cầu đó và gửi một yêu cầu riêng có nhãn "mở lại" + phiên bản script, để xác nhận yêu cầu đến từ
    service worker cũ. **Chỉ dùng nguồn này** (lần mở lại bình thường của app). Đối chứng: PAC có `DIRECT`, cầu chưa chạy lúc mở
    lại → máy đích phải thấy IP thật. Cấu hình thật: 0 rò, và nhật ký mạng có mã thử "mở lại". Ở B2, kiểm độ phủ của `pktmon` (Windows) và `pktap`
(macOS) trên đúng máy và card mạng: mỗi loại lưu lượng đối chứng phải xuất hiện. Tín hiệu bắt buộc thiếu → công cụ đo hỏng →
NT4 "Chưa chứng minh". Ở B9 (đo trên Mac, máy đích là Windows) lặp lại toàn bộ đối chứng.

### B.4. Tín hiệu bắt buộc theo loại lưu lượng
| Loại | Gói tin (pktmon / pktap) | Theo tiến trình (WFP 5156 cho phép / 5157 chặn; pktap PID) | Máy đích (máy kia) | Bẫy loopback (máy thử) | Nhật ký proxy thử |
|---|---|---|---|---|---|
| TCP/HTTP(S) ra LAN/Internet | Bắt buộc | Bắt buộc | Bắt buộc | — | Bắt buộc khi đi qua proxy |
| UDP / STUN / QUIC | Bắt buộc | Bắt buộc | Bắt buộc | — | — |
| DNS (kể cả do dịch vụ hệ thống gửi) | Bắt buộc | Nếu có (dịch vụ hệ thống) | Bắt buộc (DNS bẫy) | — | — |
| Loopback / `[::1]` | Bắt buộc (nếu card loopback được ghi) | Bắt buộc | — | Bắt buộc | — |
| IPv6 | Bắt buộc | Bắt buộc | Bắt buộc | — | — |
Ghi chú: trên macOS, gói và PID cùng từ `pktap` (một nguồn) nên **máy đích và bẫy loopback là bằng chứng độc lập bắt buộc**.
5156/5157 ghi **quyết định** của tường lửa Windows, không thay bản ghi gói tin; cả hai đều bắt buộc trên Windows.

## Phụ lục C — Vòng đời (NT9), kết quả định trước
| Ca | Kết quả đúng |
|---|---|
| Kill app lúc khởi chạy / đang duyệt / đang đóng | Job đã dọn cây (Windows) hoặc app xác minh và dọn; xác nhận thư mục giải phóng; mở đúng một lần |
| Chỉ cầu chết | Hồ sơ không ra mạng; app phát hiện, đóng hồ sơ, báo |
| Một tiến trình con treo không thoát | Dọn được trong 10 giây → mở; không dọn được → giữ khóa, hướng dẫn |
| Tệp khóa trỏ PID đã bị tiến trình khác dùng lại | Nhận ra (thời điểm tạo khác), không đóng tiến trình đó; xác minh thư mục rồi xử lý |
| Mất thông tin nhận diện / thiếu quyền đóng | Giữ khóa, hướng dẫn phục hồi, không mở |
| Hai lệnh mở cùng lúc (ở từng khoảng: lấy khóa, spawn, gán Job, ghi danh tính) | Đúng một lần mở thành công, lệnh kia báo "đang mở" |

## Phụ lục D — Thao tác tự động hóa bắt buộc (NT8)
Mở trang, chờ tải, click, gõ phím, chụp màn hình, đọc/ghi cookie của chính hồ sơ, chặn/sửa request (Fetch/route), mở tab mới,
chạy JavaScript trong trang, tải tệp vào thư mục hồ sơ. Thao tác cấm: A.5.

## Phụ lục E — Kiểm tra độc lập bằng Codex

### Lần 1 — 18/11/2026, kế hoạch M2 v1.0
14 phát hiện (6 nghiêm trọng, 7 quan trọng, 1 nhỏ). Claude đánh giá **cả 14 có cơ sở**, xử lý ở v1.1:

| # | Mức | Phát hiện | Xử lý |
|---|---|---|---|
| 1 | Nghiêm trọng | Cổng thiếu trạng thái, cho đi tiếp với Windows mâu thuẫn tổng thể | 4.1, 4.4; câu hỏi M2-0; giữ P1 trước M3 |
| 2 | Nghiêm trọng | Đo rò IP có thể đạt giả (5156 chỉ là "cho phép", thiếu gói tin, DNS hệ thống, máy đích cùng máy) | A.2 ba nguồn đối chiếu; máy đích là Mac riêng; B.3 đối chứng; "Chưa chứng minh" |
| 3 | Nghiêm trọng | Ca thử chưa đủ để kết luận fail-closed (cache, kết nối cũ, kill kết hợp) | B.1 viết lại S1–S14, mã yêu cầu riêng, S8, S9 |
| 4 | Nghiêm trọng | Xác thực có thể đạt nhờ kết nối/xác thực cũ | A.3 ma trận, ca loại trừ, `source = Proxy` |
| 5 | Nghiêm trọng | NT9 đạt bằng cách khóa mãi; Job Object gán muộn | Phụ lục C kết quả định trước; gán Job trước khi chạy |
| 6 | Nghiêm trọng | Cổng điều khiển: lọc nông, token trong URL, thiếu hạn/thu hồi | A.5; NT8 viết lại |
| 7 | Quan trọng | Thiếu ma trận proxy từng chặng; "chặn 100%" quá mức chứng minh | A.3, B.2 |
| 8 | Quan trọng | NT1–NT3 thiếu quy trình đo, máy thử chưa ghi | 4.2; NT1–NT3 viết lại; đo qua cầu sau B4 |
| 9 | Quan trọng | Pipe Windows phải thử trước | B3 đầu tiên; A.1 |
| 10 | Quan trọng | NT7 chỉ nghiệm thu việc điền bảng | A.4 |
| 11 | Quan trọng | NT10 chưa đủ cho D8, P1 | A.6 |
| 12 | Quan trọng | Bằng chứng M0–M1 không chuyển sang kiến trúc mới; thiếu `check:electron-sqlite` | NT11 |
| 13 | Quan trọng | Quyền quản trị, bí mật, ranh giới mã thử | 6.1, NT12, M2-5 |
| 14 | Nhỏ | Demo nói quá; thời lượng lệch tổng thể | Tóm tắt một trang; mục 3; thời lượng 3–4 tuần (sửa tổng thể) |

### Lần 2 — 18/11/2026, kế hoạch M2 v1.1
Đối chiếu: 10/14 đã xử lý; #2, #5, #8, #11 một phần. Thêm 3 nghiêm trọng, 4 quan trọng. Claude đánh giá **cả 7 có cơ sở**, xử lý ở v1.2:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| Đối chứng đòi tín hiệu bất khả thi; lưu lượng của cầu và dịch vụ hệ thống có thể lọt (xử lý tiếp #2) | Nghiêm trọng | NT4 viết lại; B.3; bảng B.4; bẫy loopback trên máy thử; kiểm độ phủ ở B2; đảo máy ở B9 |
| Mất CDP có thể "đạt" khi hồ sơ còn chạy; `source` không bắt buộc | Nghiêm trọng | NT6, A.3: cắt lưu lượng, đóng cây ≤ 5 giây; khởi động phải phục vụ thành công; thiếu `source` không trả |
| D8 có thể duyệt với bằng chứng từ sai nhân (xử lý tiếp #11) | Nghiêm trọng | NT10, A.6: (b) đo đủ; ứng viên phải "đã đo" mọi khả năng bắt buộc; không đủ → D8, M3 chờ |
| Khoảng hở giữa tạo tiến trình và gán Job (xử lý tiếp #5) | Quan trọng | A.1: `PROC_THREAD_ATTRIBUTE_JOB_LIST`, hoặc kiểm riêng khoảng hở |
| Đường kết nối Puppeteer/Playwright chưa chốt; `Origin` vắng | Quan trọng | A.5 |
| "Lần đầu" và Client Hints chưa rõ; worker khôi phục | Quan trọng | A.4 |
| RAM trung bình che hồ sơ đầu; cấu hình máy chưa ghi (xử lý tiếp #8) | Quan trọng | 4.2 ghi cấu hình Mac, Windows do chủ dự án gửi; NT2 hai ngưỡng; Mac đo 15 hồ sơ |

### Lần 3 — 18/11/2026, kế hoạch M2 v1.2
Đối chiếu: 5/7 đã xử lý; đối chứng (mục 1) và máy thử (mục 7) một phần. Thêm 1 nghiêm trọng, 1 quan trọng. Claude đánh giá **đều có cơ sở**, xử lý ở v1.3:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| Cổng M3 có thể ghép kết quả CfT với bộ đo rút gọn trên ứng viên D8 | Nghiêm trọng | Tóm tắt, 4.4, NT10, B8, A.6: NT1–NT9 phải đạt **trên chính ứng viên**, CfT chỉ tham khảo |
| NT3/B5 ghi 30, 4.2 cho phép 15 | Quan trọng | Thống nhất bằng N theo RAM máy, ghi trước khi đo |
| Chưa có đối chứng cho ca sự cố (xử lý tiếp lần 2 mục 1) | (một phần) | B.3: cấu hình cố ý không an toàn (PAC có DIRECT, cầu "hỏng mở") |
| Cấu hình Windows chưa ghi (xử lý tiếp lần 2 mục 7) | (một phần) | 4.2: đo chính thức chỉ bắt đầu ở B5 sau khi chủ dự án xác nhận cấu hình; B0–B4 chỉ dựng công cụ |

### Lần 4 — 18/11/2026, kế hoạch M2 v1.3
1/4 mục lần 3 xử lý trọn vẹn. Thêm 2 nghiêm trọng, 1 quan trọng. Claude đánh giá **đều có cơ sở**, xử lý ở v1.4:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| Đối chứng S7/S8 không tạo được yêu cầu khi Job đã dọn trình duyệt; S13/S14 chưa có cách kích hoạt | Nghiêm trọng | B.3: bộ hẹn giờ tự gửi; đối chứng không gắn Job; cấu hình thật thử cả khi tắt Job; cách kích hoạt riêng S13, S14 |
| Cổng M3 mâu thuẫn về NT7 | Nghiêm trọng | Tóm tắt, 4.4, NT10, B8: NT1–NT6, NT8, NT9 Đạt; NT7 có kết quả mọi ô, ô trượt → bỏ tính năng |
| Xác nhận cấu hình Windows đến sau phép đo nghiệm thu ở B3–B4 | Quan trọng | 4.2, B1: xác nhận ở cuối B1, trước mọi phép đo nghiệm thu; số đo trước đó không tính |

### Lần 5 — 18/11/2026, kế hoạch M2 v1.4
2/3 mục lần 4 xử lý trọn vẹn; không có vấn đề mới. Còn 1 nghiêm trọng (tiếp mục đối chứng). Claude đánh giá **có cơ sở**, xử lý ở v1.5:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| S7/S8 pha khởi chạy: trang chưa cài bộ hẹn giờ thì đối chứng không có yêu cầu; S14 thiếu cách kích hoạt sau khi mở lại | Nghiêm trọng | B.3: nguồn kích hoạt thứ hai từ bên ngoài (gọi lại trình duyệt cùng `--user-data-dir`, có kiểm tiến trình gốc); S14 tách hai pha, pha mở lại có nhãn để xác nhận service worker cũ |

### Lần 6 — 18/11/2026, kế hoạch M2 v1.5
Mục lần 5 xử lý một phần; thêm 1 quan trọng. Claude đánh giá **đều có cơ sở**, xử lý ở v1.6:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| "Tiến trình còn sống" chưa chứng minh yêu cầu thử đã được phát → NT4 có thể đạt giả | Nghiêm trọng | B.3: nhật ký mạng của Chromium (`--log-net-log`) phải chứa mã của từng yêu cầu thử sau lỗi; thiếu → "Chưa chứng minh"; cấu hình thật phải không có lần thử `DIRECT` |
| Kích hoạt từ bên ngoài mở tab mới làm hỏng S14 | Quan trọng | B.3: nguồn kích hoạt theo từng pha S14 |

### Lần 7 — 18/11/2026, kế hoạch M2 v1.6
S14 đã xử lý; mục bằng chứng yêu cầu xử lý một phần. 1 nghiêm trọng, 2 quan trọng. Claude đánh giá **đều có cơ sở**, xử lý ở v1.7:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| Thấy mã thử chỉ chứng minh yêu cầu được ghi nhận; `DIRECT` có thể chỉ là dự phòng; quy tắc "mọi ca" mâu thuẫn S11 | Nghiêm trọng | B.3: bảng bằng chứng theo loại ca; xét chuỗi proxy thực sự dùng cho từng yêu cầu + đối chiếu gói tin; cấu hình thật không có `DIRECT` |
| Kill sau kích hoạt làm nhật ký dở | Quan trọng | B.3: thiếu bằng chứng → "Chưa chứng minh"; S7/S8 không kill trình duyệt, đóng bình thường sau đo |
| Nhật ký lưu đường dẫn, tham số URL | Quan trọng | B.3: URL thử không chứa bí mật; nhật ký thô không vào git, báo cáo hay Codex |

### Lần 8 — 18/11/2026, kế hoạch M2 v1.7
Hai mục quan trọng của lần 7 đã xử lý; mục bằng chứng còn một phần. 1 nghiêm trọng, 1 quan trọng. Claude đánh giá **đều có cơ sở**, xử lý ở v1.8:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| Bằng chứng "chuỗi proxy" áp nhầm cho STUN (S2) và DNS (S3) | Nghiêm trọng | B.3: bảng theo loại lưu lượng (HTTP, WebRTC/UDP, DNS, QUIC, chạy không) |
| Điều kiện "không rò" mâu thuẫn với đối chứng | Quan trọng | B.3: hai cột tách "cấu hình thật Đạt khi" và "đối chứng Đạt khi" |

### Lần 9 — 18/11/2026, kế hoạch M2 v1.8
Hai mục lần 8 đã xử lý. 1 nghiêm trọng mới. Claude đánh giá **có cơ sở**, xử lý ở v1.9:

| Phát hiện | Mức | Xử lý |
|---|---|---|
| S10 (loopback) bị xếp vào dòng HTTP đòi máy đích thấy IP thật, mâu thuẫn B.4 | Nghiêm trọng | B.3: dòng riêng cho đích nội bộ — loopback chấm bằng bẫy loopback trên máy thử, LAN chấm bằng máy đích |

### Lần 10 — 18/11/2026, kế hoạch M2 v1.9
Mục lần 9 đã xử lý. **Không còn vấn đề nghiêm trọng; Codex kết luận M2 đủ vững để gửi chủ dự án duyệt thực hiện.**
1 quan trọng: S10 xếp toàn bộ IPv4 ánh xạ IPv6 vào nhóm LAN dù có thể trỏ về loopback. Xử lý ở v2.0: phân nhóm theo đích thực tế
sau khi chuẩn hóa. Thay đổi nhỏ, chưa được Codex kiểm lại.
