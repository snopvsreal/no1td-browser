# Đề xuất: đưa vân tay sâu (nhân tự vá) lên sớm — trước Beta

Trạng thái: **M2-N ĐÃ DUYỆT 20/11/2026** (chỉ bước thăm dò): làm SAU khi xong đo B4e; **thử máy Oracle Cloud Free Tier của chủ dự án
trước**; dừng Oracle nếu không vừa ổ đĩa, build hỏng hoặc một lần build quá 48 giờ ⇒ chuyển máy trả phí, **trần 150 USD** (báo giá thật
trước khi chạy). Các cổng sau (D8, M5b, phát hành nhân tự build) **chưa duyệt**. Chưa viết mã.

Ghi chú Oracle (20/11/2026, cần kiểm trên tài khoản): Always Free là máy ARM (Ampere A1) — tài liệu cũ 4 nhân / 24 GB RAM, một số nguồn
7/2026 nói đã giảm còn 2 nhân / 12 GB; ổ tổng 200 GB. Build Windows từ Linux ARM qua cross-compile (docs/win_cross.md) cần gói Windows
SDK đóng từ máy Windows; chưa chắc được hỗ trợ trên máy chủ ARM.
Nguồn yêu cầu: chủ dự án muốn sản phẩm "giống ShardBrowser", ưu tiên **vân tay sâu sớm hơn** (20/11/2026).

## 1. Hiện trạng trong kế hoạch tổng thể

- Vân tay sâu (V06: Canvas, WebGL, Audio, phông chữ, phần cứng) và nhân tự vá (N04) nằm ở **M13, sau khi phát hành**, có cổng chi phí ◆
  riêng (Phần 6, 11, 15; D3 "Có, sau Beta").
- Trước M13, các thông số này là **của máy thật**, giao diện ghi rõ (Phần 9.6). Nguyên tắc 9.4: **không chèn JavaScript vào trang**;
  vân tay chỉ qua cờ, CDP, chính sách và **mã nhân**.
- Nguồn nhân phát hành (D8) **chưa chốt**; quyết ở cổng M2 theo ADR 0001. Phương án (a) "tự build Chromium" là nền bắt buộc cho
  nhân tự vá.

Đối thủ đã xem (Phụ lục B, ShardBrowser) đều có vân tay sâu ngay ở bản đầu bằng nhân tự sửa. Phát hành mà Canvas/WebGL là "của máy thật"
thì mọi hồ sơ trên một máy có cùng vân tay Canvas/WebGL — điểm yếu lớn khi cạnh tranh.

## 2. Đề xuất

Coi **tự build Chromium (D8 phương án a) là ứng viên ưu tiên để thử** — **chưa chốt D8** — và chỉ đưa phần cốt lõi của V06 vào bản đầu
(trước Beta) **nếu** thử nghiệm M2-N cho số đo chấp nhận được. Đây là quyết định tốn nhất của dự án và máy hiện tại không build được,
nên mỗi bước có cổng riêng do chủ dự án quyết.

### Lộ trình mới (đề xuất)
```
M2 (đang đo B4e) → M2-N thăm dò nhân tự build ◆(chi phí) → B8 đo ĐỦ NT1–NT9 trên nhân được đề xuất → quyết D8 → P1 xong
  → cổng M2 ◆ (được phép M3) → M3 (N01–N05 trên nhân đã chọn) → M4 → M5 (V01–V05) → M5b (V06 cốt lõi, N04) ◆ → P2 → ◆ Nội bộ → … → ★ Beta
```

### M2-N — Thăm dò nhân tự build (làm SAU khi xong đo B4e, khoảng 2–3 tuần)
Mục tiêu: có **số đo thật** về chi phí và khả thi trước khi cam kết. M2-N là bước **thăm dò**, KHÔNG thay cổng M2: nếu tự build được
đề xuất cho D8, bước B8 của kế hoạch M2 vẫn phải đo **đủ NT1–NT9 trên Windows bằng chính bản tự build** (NT7 đủ mọi ô), NT10–NT12 và
P1 vẫn phải đạt trước khi được làm M3 — kể cả khi bản vá Canvas thành công. Thiếu bằng chứng ⇒ cổng M2 đóng.
1. Thuê máy build trên đám mây (Windows, ~32 nhân, ≥ 64 GB RAM, ≥ 300 GB SSD). Lấy mã Chromium **bản Stable đang dùng**, build bản
   Windows x64 không có codec độc quyền (H.264/AAC — vướng bản quyền sáng chế, xét riêng ở P1).
2. Chạy lại trên bản tự build: các kiểm thử M2 đã có (vòng đời, CDP qua pipe, ranh giới mạng B4e rút gọn) — chỉ để biết
   các trường hợp ĐÃ KIỂM có chạy như trên Chrome for Testing không; kết luận đầy đủ thuộc B8.
3. **Một bản vá mẫu: Canvas 2D** (nhiễu ổn định theo hạt giống của hồ sơ, đặt trong mã nhân, không JavaScript). Đo: cùng hồ sơ ⇒ cùng
   kết quả qua các lần mở; khác hồ sơ ⇒ khác; giống nhau ở trang, iframe, worker; trang không hỏng hiển thị.
4. Đo chi phí: thời gian lấy mã + build lần đầu, build lại sau khi sửa, **công đưa bản vá lên bản Chromium kế tiếp** (thử với 1 bản
   Stable mới ra trong thời gian thử), tiền máy. **Diễn tập vá khẩn cấp:** giả định có bản vá bảo mật mới — đo thời gian từ lúc
   Chromium phát hành tới khi có bản tự build đã kiểm thử.
5. Báo cáo + ADR 0003 (cách vá, cách cập nhật, quy trình build, ai giữ khóa ký).

**Cổng ◆ chi phí M2-N:** chủ dự án quyết dựa trên số đo: (i) đề xuất tự build cho D8 và đi tiếp (B8 đo đủ, rồi M5b trước Beta);
(ii) đề xuất tự build cho D8 nhưng vân tay sâu vẫn ở M13; (iii) dừng tự build — Claude trình lại so sánh phương án D8 còn lại, đo lại đủ
NT1–NT9 trên phương án mới và làm lại đánh giá P1; trường hợp này D8
chọn phương án khác.

### M5b — Vân tay sâu cốt lõi (sau M5, ước lượng 5–8 tuần)
Phạm vi đề xuất cho bản đầu (V06 cốt lõi), mọi giá trị lấy từ **mẫu thiết bị có thật** (9.1) và **hạt giống cố định theo hồ sơ** (9.2):
- **Canvas 2D:** nhiễu nhỏ, ổn định theo hồ sơ (toDataURL, getImageData, toBlob).
- **WebGL / WebGL2:** tên nhà sản xuất và tên GPU theo mẫu; thông số giới hạn theo mẫu; nhiễu đọc điểm ảnh ổn định.
- **Âm thanh (AudioContext / OfflineAudioContext):** nhiễu nhỏ ổn định.
- **Phông chữ:** chỉ lộ danh sách phông của mẫu (ẩn phông máy thật không có trong mẫu).
- **Phần cứng:** `hardwareConcurrency`, `deviceMemory` theo mẫu.
- Ô nào chưa làm được ⇒ giao diện ghi "dùng giá trị máy thật" (giữ nguyên 9.5). **WebGPU tắt** ở bản đầu (khó giả nhất quán).

Không đổi: **không chèn JavaScript**, không thu thập vân tay người dùng, không hứa "không thể phát hiện" (4.3).

## 3. Chủ dự án sẽ thấy gì, tự kiểm ra sao

- Sau M2-N: báo cáo chi phí bằng số (giờ máy, USD, ngày công mỗi lần cập nhật Chromium) và một bản trình duyệt tự build chạy được hồ
  sơ thử. Tự kiểm: mở 2 hồ sơ thử, vào trang tự kiểm cục bộ, thấy **mã Canvas khác nhau giữa 2 hồ sơ, giống nhau khi mở lại cùng hồ sơ**.
- Sau M5b: trang tự kiểm hiển thị bảng Canvas / WebGL / Audio / phông / phần cứng cho từng hồ sơ, đánh dấu ô "đã giả theo mẫu" hay "máy
  thật". Có thể đối chiếu thêm bằng các trang kiểm vân tay công khai (thao tác tay, không gửi dữ liệu hồ sơ thật).

## 4. Tiêu chí nghiệm thu

M2-N:
- Bản tự build chạy được trên Windows; các kiểm thử vòng đời/CDP/ranh giới mạng đã chọn **đạt như trên Chrome for Testing**.
- Bản vá Canvas: ổn định 10/10 lần mở cùng hồ sơ; 20 hồ sơ cho 20 giá trị khác nhau; giống nhau ở trang/iframe/worker/OffscreenCanvas;
  không có JavaScript do sản phẩm chèn vào trang: rà thiết kế + mã (bản vá chỉ ở C++ của nhân) + kiểm mọi lệnh CDP sản phẩm gửi
  (không có lệnh chèn/chạy script vào trang người dùng). Trang tự kiểm cục bộ có JavaScript của CHÍNH nó — đó là trang thử, không phải mã
  chèn vào trang người dùng.
- Có số đo chi phí cho cả 4 mục ở bước 4, và thử đưa bản vá lên một bản Chromium mới hơn.

M5b (chi tiết ở kế hoạch M5b riêng, **duyệt trước khi làm**): kế hoạch M5b phải có **ma trận API × ngữ cảnh có áp dụng** (trang, iframe
cùng/khác nguồn, popup, worker, service worker, OffscreenCanvas) **× phiên bản nhân**, giá trị kỳ vọng từng ô, cách sinh mẫu thiết bị,
số lần chạy, sai số và môi trường đo. Tiêu chí: 0 lệch trên các ô đã cam kết; ổn định qua lần mở, cập nhật nhân, khởi động lại máy; khớp
mẫu (kiểm chéo, VD tên GPU WebGL khớp giới hạn WebGL của mẫu); không làm hỏng hiển thị trên bộ trang đại diện; thời gian mở hồ sơ p95
tăng ≤ 10% (máy, số lần đo ghi trong kế hoạch); bộ kiểm thử ranh giới mạng và M5 vẫn đạt. Khác giá trị giữa hồ sơ chưa đủ: kế hoạch
M5b phải nêu cách kiểm phân bố và khả năng liên kết hồ sơ.

## 5. Đe dọa liên quan (Phần 10) và kiểm thử

| Đe dọa | Vì sao tăng khi tự build | Biện pháp / kiểm thử |
|---|---|---|
| Nhân cũ có lỗ hổng (T9) | Tự build ⇒ tự chịu trách nhiệm cập nhật bản vá bảo mật | Hạn mục tiêu (đề xuất ≤ 7 ngày sau Chrome Stable cho lỗi nghiêm trọng; lỗi đang bị khai thác: nhanh hơn) **chỉ được cam kết khi đã có**: người trực + người thay thế, ngân sách duy trì, quy trình cảnh báo/thu hồi, **chặn hồ sơ chạy nhân quá hạn** (N05), điều kiện tạm dừng phát hành hoặc ngừng hỗ trợ. M2-N đo diễn tập vá khẩn cấp |
| Nhân bị tráo (T9), chuỗi build bị chiếm | Chuỗi build mới: máy đám mây, kho mã, phụ thuộc, tài khoản CI, khóa ký | ADR 0003 trước khi phát hành bản tự build đầu tiên: mã và phụ thuộc lấy từ nguồn chính thức, ghim, kiểm chứng; máy build quyền tối thiểu, dùng xong hủy; bảo vệ nhánh; khóa ký giữ tách khỏi máy build; danh mục thành phần + bằng chứng bản dựng; kiểm gói trước khi ký; diễn tập thu hồi/đổi khóa và phục hồi. Ký chỉ xác nhận nguồn, không chứng minh mã an toàn |
| Lộ vân tay do không nhất quán | Giả sai một API mà API khác lộ giá trị thật | Ma trận thông số × ngữ cảnh (9.5) mở rộng cho V06; bộ kiểm chéo (VD WebGL renderer khớp mẫu GPU) |
| Ranh giới mạng (T1–T4, T15) | Đổi nhân ⇒ hành vi mạng có thể khác | Chạy lại B4e (rút gọn ở M2-N, đủ ở M4) trên nhân tự build |
| Pháp lý (P1) | Phân phối nhân tự build: giấy phép Chromium, codec | Build không codec độc quyền; P1 xét trước khi phát hành |

## 6. Chi phí và việc chủ dự án cần chuẩn bị (ước lượng, sẽ đo thật ở M2-N)

- **Máy build đám mây (giả thuyết, phải báo giá thật trước M2-N):** khoảng 1–3 USD/giờ khi chạy (32 nhân, 128 GB RAM), tắt khi không
  dùng; ổ lưu mã ~300 GB khoảng 20–40 USD/tháng; cộng truyền dữ liệu, thuế. Đặt cảnh báo chi tiêu và **dừng trước khi vượt trần**.
  Build lần đầu vài giờ; build lại sau mỗi sửa nhỏ nhanh hơn nhiều. Máy Windows hiện có (8 GB RAM, 4 nhân) **không build được**.
- **Tài khoản đám mây** (Azure, AWS hoặc Google Cloud) do **chủ dự án tự tạo và tự nhập thẻ thanh toán**; Claude không tạo tài khoản,
  không nhập thông tin thanh toán. Đặt giới hạn chi tiêu trên tài khoản.
- **Chi phí định kỳ sau khi phát hành** (nếu duyệt `DE_XUAT_MA_NGUON_MO.md`: chủ dự án tự chi, không có doanh thu bù): Chromium ra bản Stable khoảng 4 tuần một lần, bản vá bảo mật thường xuyên hơn. Mỗi lần: đưa bản vá
  lên, build, chạy toàn bộ kiểm thử — ước lượng 2–5 ngày công + tiền máy. Đây là **chi phí lâu dài lớn nhất**.
- **macOS:** build riêng trên máy Mac (Apple Silicon, nên ≥ 32 GB RAM) hoặc Mac đám mây; theo quy tắc M2-0, chỉ làm khi tới bản macOS.

## 7. Ảnh hưởng tới lộ trình

- M2: thêm M2-N (2–3 tuần) sau phần đo B4e còn lại; cổng M2 cần số đo trên nhân tự build (đúng quy tắc NT10 hiện có).
- Trước Beta: thêm M5b (5–8 tuần). Ước lượng "Tới bản nội bộ" từ 11–15 tuần thành khoảng **18–26 tuần**; cộng dự phòng 30% khoảng
  **23–34 tuần** — vẫn **chưa gồm** chờ pháp lý, chờ ký mã, kiểm thử hai hệ điều hành và việc M2-N/M5b có thể kéo dài mốc khác. Đây là
  phép tính tham khảo, ước lượng lại sau M2-N.
- M13 còn lại: phần vân tay sâu mở rộng (Client Rects, WebGPU, giọng đọc, thiết bị media…).
- Sửa kế hoạch tổng thể khi duyệt: Phần 4.2, 6 (N04, V06 → MVP cốt lõi), 8.2 (D8), 9.6, 11 (M2-N, M5b, ước lượng), 15, 16, 17 (D3, D8).

## 8. Không làm

- Không lấy mã hay bộ vân tay của ShardBrowser hoặc nhân chống phát hiện khác (nguồn gốc bộ vân tay chưa rõ; chuỗi cung ứng). Chỉ tham
  khảo cách làm công khai.
- Không chèn JavaScript vào trang; không thu thập vân tay người dùng; không hứa "không thể phát hiện".
- Không làm "đồng bộ thao tác nhiều cửa sổ" trong đề xuất này.
- Không tự tạo tài khoản đám mây, không nhập thông tin thanh toán.
- Không đổi phần đo B4e đang làm.

## 9. Rủi ro

| Rủi ro | Mức | Giảm |
|---|---|---|
| Chi phí cập nhật Chromium vượt sức một người | Cao | Đo ở M2-N bước 4 trước khi cam kết; giữ bản vá nhỏ, tách riêng, có kiểm thử |
| Chậm bản vá bảo mật | Cao | Hạn cam kết; chặn hồ sơ chạy nhân quá hạn (N05) |
| Vân tay giả bị phát hiện vì bất thường | Trung bình | Dùng mẫu thiết bị có thật, nhiễu nhỏ ổn định; kiểm chéo nhất quán |
| Lùi thời điểm Beta 2–3 tháng | Trung bình | Chủ dự án quyết ở cổng M2-N |
| Pháp lý phân phối nhân, codec | Cao | P1 trước M3; build không codec độc quyền |

## 10. Model dự định

Opus: kế hoạch, ADR 0003, bản vá nhân, phân tích chi phí. Sonnet: kịch bản build, kiểm thử thường ngày. Codex CLI: kiểm độc lập kế
hoạch này, ADR 0003 và từng bản vá.

## 11. Cần chủ dự án quyết (lần lượt, mỗi lần một cổng)

1. **Bây giờ:** cho phép làm **M2-N thăm dò** sau khi xong đo B4e, với trần chi (đề xuất 100–150 USD, sẽ báo giá thật trước khi chạy) và
   quy tắc dừng khi chạm trần? Chủ dự án tự tạo tài khoản đám mây và đặt giới hạn chi tiêu.
2. **Sau M2-N (theo số đo):** chọn (i), (ii) hoặc (iii) ở cổng chi phí; mức chi duy trì chấp nhận được mỗi tháng.
3. **Trước M5b:** duyệt phạm vi V06, thời gian, giới hạn tương thích (VD WebGPU tắt) và việc Beta lùi.
4. **Trước phát hành bản tự build đầu tiên:** ai trực vá, người thay thế, ngân sách, điều kiện ngừng hỗ trợ.
