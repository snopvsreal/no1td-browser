# no1td Browser — Kế hoạch tổng thể

| | |
|---|---|
| **Trạng thái** | ĐỀ NGHỊ — CHỜ DUYỆT. M0, M1 đã có mã và kiểm thử trên macOS (Phần 11). Từ M2 trở đi chưa có code. |
| **Phiên bản** | v1.4 — 18/11/2026. Codex CLI kiểm tra 4 lần (v1.0 → v1.3); lần 4 không còn vấn đề nghiêm trọng. Mọi phát hiện đã xử lý trong tài liệu hoặc mã — xem Phụ lục A. |
| **Cách duyệt** | Đọc Phần 1, 4, 6, 11, 15, 17. Trả lời các câu hỏi ở Phần 17. Phần 8–10 là chi tiết kỹ thuật, không cần đọc. |
| **Đổi hướng 20/11/2026** | **Đã duyệt: mã nguồn mở, miễn phí** (giấy phép tạm Apache-2.0, chốt sau P1; công khai kho sau M2) — chi tiết và phần kế hoạch bị thay ở `docs/plans/DE_XUAT_MA_NGUON_MO.md`. Các mục về bán (Phần 2 giá, B01–B04, M9, P3, T13, D4, D5) **hết hiệu lực**; phần còn lại sẽ được viết lại theo đề xuất đó. Vân tay sâu sớm hơn: `docs/plans/DE_XUAT_VAN_TAY_SAU_SOM.md` (chờ quyết bước M2-N). |
| **Nguồn sự thật** | Tài liệu này. Kế hoạch từng mốc ở `docs/plans/`, quyết định kỹ thuật ở `docs/adr/`. Khi mâu thuẫn: dừng và hỏi. |

---

## 1. Tóm tắt

no1td Browser là **trình duyệt nhiều hồ sơ** chạy trên máy tính (Windows, macOS). Mỗi hồ sơ là một
**phiên trình duyệt có tiến trình và thư mục dữ liệu riêng** (không phải máy ảo: vẫn chung hệ điều hành,
phần cứng và tài khoản máy): dữ liệu đăng nhập riêng, đường mạng (proxy) riêng và thông số trình duyệt
(vân tay) riêng, **nhất quán với nhau**. Người dùng quản lý hàng trăm hồ sơ trong một cửa sổ,
điều khiển tự động qua API, và (về sau) làm việc theo nhóm.

```
                ┌──────────────── App quản lý no1td (Electron) ────────────────┐
 Người dùng ──▶ │ Danh sách hồ sơ · Proxy · Vân tay · API cục bộ · Bản quyền   │
                └───────┬───────────────────────┬──────────────────────────────┘
                        │ khởi chạy + điều khiển │ (kênh pipe nội bộ, không mở cổng mạng)
                ┌───────▼───────┐       ┌───────▼───────┐
                │ Hồ sơ 1        │  ...  │ Hồ sơ N        │   mỗi hồ sơ = một cây tiến trình
                │ Chromium       │       │ Chromium       │   trình duyệt + một thư mục
                │ dữ liệu riêng  │       │ dữ liệu riêng  │   dữ liệu riêng
                └───────┬───────┘       └───────┬───────┘
                        │ cầu proxy cục bộ       │ cầu proxy cục bộ (fail-closed)
                        ▼                        ▼
                     Proxy 1                  Proxy N  ──▶ Internet
```

Bốn kết luận định hình cả kế hoạch:

1. **Nhất quán quan trọng hơn ngẫu nhiên.** Hệ thống phát hiện so các thông số với nhau (hệ điều hành
   ↔ phông chữ ↔ card đồ họa ↔ múi giờ ↔ IP). Mọi thông số sinh từ **mẫu thiết bị thật**, không ngẫu nhiên tự do.
2. **Không rò rỉ là điều kiện tối thiểu, không phải tính năng.** Hồ sơ có proxy mà để lộ IP thật là lỗi
   nghiêm trọng nhất. Quy tắc: **thà không mở còn hơn mở mà lộ** (fail-closed), và phải **chứng minh
   bằng quan sát gói tin** trên cả Windows và macOS, không chỉ bằng trang thử.
3. **Kiến trúc ứng viên: Electron chỉ làm app quản lý, mỗi hồ sơ là một Chromium riêng.** Đây là đề xuất,
   **chưa chốt**. M2 là đợt thử nghiệm có quyền dừng; kiến trúc chỉ chốt khi số đo đạt ngưỡng đã duyệt trước.
4. **Làm theo lát cắt hoàn chỉnh.** Mỗi mốc ra một bản chạy được, có kiểm thử, có Codex kiểm tra.
   Mục V1/V2 không nằm trên đường tới Beta trừ khi chủ dự án quyết đưa vào MVP.

### Điều đã chốt và tác động

| Đã chốt | Tác động |
|---|---|
| Chủ dự án **không đọc code**, duyệt tính năng, chi phí và kết quả đo | Kế hoạch viết bằng lời thường; kiểm thử tự động + Codex là lớp kiểm soát chính; người triển khai chịu trách nhiệm khuyến nghị kỹ thuật |
| Mỗi phần làm xong phải được **Codex CLI kiểm tra độc lập** | Quy trình bắt buộc ở Phần 12, skill `no1td-codex-verify` |
| Kế hoạch **không được đi sai hướng, không để lỗ hổng** | Có cổng (◆) trước việc tốn kém; mô hình đe dọa (Phần 10) và danh sách "Không làm" (4.3) là ràng buộc cứng |
| Mã nguồn ở GitHub private `snopvsreal/no1td-browser` | Không đưa bí mật, dữ liệu hồ sơ, cookie, mật khẩu proxy lên git |
| **D1 (18/11/2026):** duyệt M2 là đợt thử nghiệm có quyền dừng | Được viết và gửi duyệt kế hoạch M2; code M2 chỉ bắt đầu khi kế hoạch M2 được duyệt |
| **D2 (18/11/2026):** ưu tiên Windows | Số đo và nghiệm thu chính trên Windows x64 (máy Windows phụ của chủ dự án); macOS vẫn phải đạt trước khi phát hành trên macOS; CI chạy Windows trước |

---

## 2. Định vị và đối thủ

Chi tiết ở Phụ lục B (giá thay đổi thường xuyên, phải kiểm lại theo ngày).

- **Giá thị trường thấp:** gói vào khoảng 9–30 USD/tháng, số hồ sơ mỗi gói rất khác nhau (5–50);
  nhiều hãng có gói miễn phí 2–10 hồ sơ; GPMLogin (Việt Nam) bán trọn đời ≈ 125 USD.
- **Các đối thủ đã xem cạnh tranh bằng:** nhân trình duyệt tự sửa, tự động hóa (API, RPA, AI/MCP),
  làm việc nhóm, proxy bán kèm.
- **no1td cạnh tranh bằng:**
  1. **Không rò rỉ và nhất quán, đo được**, có bộ tự kiểm tích hợp và công bố giới hạn.
  2. **Ổn định:** không mất hồ sơ, không hỏng dữ liệu, khôi phục được.
  3. **Tiếng Việt, hỗ trợ Việt Nam, thanh toán VND**, có gói tháng và trọn đời.
  4. **API rõ ràng, an toàn**, tài liệu tốt.
- **Khách hàng mục tiêu:** agency quảng cáo, đội thương mại điện tử, đội mạng xã hội doanh nghiệp quản lý
  tài khoản **của chính họ hoặc của khách hàng đã ủy quyền**; người kiểm thử web, nghiên cứu quyền riêng tư.

---

## 3. Căn cứ pháp lý và điều khoản

- Trình duyệt nhiều hồ sơ là loại sản phẩm phổ biến. Nhưng **nhiều nền tảng cấm hoặc hạn chế một người
  dùng nhiều tài khoản, tự động hóa, và né hệ thống phát hiện**. Vi phạm có thể khiến tài khoản bị khóa.
- **Agency quản lý tài khoản khách hàng:** cần ủy quyền của khách; điều khoản no1td yêu cầu người dùng
  có quyền với tài khoản mình quản lý.
- **Dữ liệu cá nhân:** Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP có hiệu lực
  từ 01/01/2026. Tài khoản no1td, IP, báo lỗi, thanh toán, kiểm tra IP, đồng bộ đều có thể phát sinh nghĩa vụ
  (mục đích, đồng ý, lưu trữ, thời hạn xóa, quyền chủ thể, ứng phó sự cố, đánh giá tác động, chuyển ra nước ngoài).
- **Giấy phép và quyền phân phối:** bản nhân trình duyệt phát hành (Chromium và thành phần đi kèm như
  codec), thư viện bên thứ ba, nguồn mẫu thiết bị — phải có quyền phân phối trước khi chọn.
- **Ba cổng pháp lý** (Phần 11): **P1** trước M3 (quyền phân phối nhân), **P2** trước bản dùng nội bộ có
  người ngoài / Beta (dữ liệu cá nhân, điều khoản, chính sách quyền riêng tư), **P3** trước khi bán (kinh doanh,
  hóa đơn, thuế, cổng thanh toán — một số cổng từ chối ngành này).
- **Cần người có chuyên môn pháp lý.** Hiện chưa có người — rủi ro ở Phần 15.

---

## 4. Làm được và không làm được

### 4.1. Đã có / làm được, tự tin
- Tách biệt dữ liệu hai hồ sơ qua khởi động lại: **đã chứng minh trên macOS arm64** với cookie, localStorage,
  IndexedDB (M0). Chưa chạy trên Windows, chưa thử đăng nhập thật.
- Proxy riêng cho từng hồ sơ, fail-closed, chặn rò IP — làm được nếu M2 chứng minh được ranh giới mạng.
- Múi giờ, ngôn ngữ khớp IP proxy; User-Agent và Client Hints đúng phiên bản nhân.
- Quản lý hàng loạt, nhập/xuất cookie, API cục bộ có xác thực.

### 4.2. Làm được nhưng có giới hạn
- **Vân tay sâu** (Canvas, WebGL, Audio, phông chữ, phần cứng): chỉ làm tốt khi có nhân tự vá (M13).
  Trước đó chỉ làm phần CDP cho phép và **ghi rõ giới hạn trong giao diện**. Không chèn JavaScript vào trang.
- **Hồ sơ khai báo hệ điều hành khác máy thật:** luôn có rủi ro lộ. Mặc định cùng họ hệ điều hành với máy chạy;
  khác họ thì cảnh báo.
- **Vị trí theo IP chỉ là ước lượng**; quốc gia có nhiều múi giờ/ngôn ngữ thì người dùng phải chọn.
- **Chuyển hồ sơ cũ, xuất/nhập cookie:** không bảo đảm còn đăng nhập (phiên có thể gắn localStorage,
  IndexedDB, thiết bị). Có báo cáo mục không chuyển được và luồng đăng nhập lại.
- **Mã hóa bí mật trên máy:** bảo vệ khi đĩa/tệp bị chép đi; **không** bảo vệ trước phần mềm độc hại chạy
  cùng tài khoản hệ điều hành (ngoài phạm vi, ghi rõ trong tài liệu người dùng).
- **Không có hệ thống nào "không thể bị phát hiện".** Sản phẩm không hứa điều đó.

### 4.3. Không làm (ràng buộc cứng)
- Vượt captcha, giải captcha tự động, tích hợp dịch vụ giải captcha.
- Tự động đăng ký tài khoản hàng loạt; mua bán tài khoản; công cụ "nuôi" tài khoản giả.
- Nhập "cookie bị đánh cắp" theo định dạng công cụ đánh cắp dữ liệu; kho cookie mua sẵn.
- Tính năng được quảng cáo để né khóa sau khi bị cấm.
- Thu thập dữ liệu duyệt web của người dùng gửi về máy chủ no1td.
- Hứa "không thể phát hiện" trong quảng cáo.

---

## 5. Cách hoạt động (cho người không đọc code)

### 5.1. Một hồ sơ gồm những gì
| Phần | Ý nghĩa | Lưu ở đâu |
|---|---|---|
| Thông tin | Tên, ghi chú, nhóm, thẻ | CSDL SQLite của app |
| Dữ liệu duyệt web | Cookie, đăng nhập, lịch sử, localStorage, IndexedDB, tiện ích | Thư mục riêng của hồ sơ |
| Proxy | Loại, địa chỉ, tài khoản proxy | CSDL; mật khẩu mã hóa bằng khóa của hệ điều hành |
| Vân tay | Hệ điều hành khai báo, màn hình, ngôn ngữ, múi giờ… | CSDL, cấu hình có phiên bản |
| Nhân | Phiên bản trình duyệt dùng để mở hồ sơ | CSDL; nhân lưu ở thư mục chung, chỉ đọc |

### 5.2. Khi bấm "Mở"
1. Khóa thao tác trên hồ sơ (không cho xóa/sửa/mở lần hai trong lúc mở).
2. Kiểm nhân: có trên máy, nguyên vẹn (mã băm), **không thuộc danh sách thu hồi, không dưới phiên bản an toàn tối thiểu**.
3. Nếu có proxy: bật cầu proxy cục bộ, **kiểm proxy qua cầu** (kết nối, IP ra, quốc gia). Lỗi → không mở.
4. **Chốt cấu hình cho lần mở này** (sau khi kiểm proxy, trước khi trang đầu chạy): tính thông số tự động theo IP
   (múi giờ, ngôn ngữ) nếu để "tự động"; nếu khác lần mở trước (đổi IP, cập nhật nhân) thì hiện thay đổi để
   người dùng xác nhận; kiểm nhất quán. Lệch → không mở, chỉ rõ lệch gì. Cấu hình không đổi khi hồ sơ đang chạy.
5. Khởi chạy Chromium: thư mục dữ liệu, proxy trỏ vào cầu (kể cả loopback), cờ, chính sách quyền; không tự
   khôi phục tab cũ trước khi cấu hình được áp.
6. Gắn điều khiển qua pipe; áp cấu hình CDP **trước khi** trang đầu tiên và mọi worker chạy.
7. Ghi thời điểm mở; cửa sổ có nhãn tên hồ sơ.

### 5.3. Khi đóng hoặc sự cố
- Đóng: chờ cả cây tiến trình thoát, đóng cầu proxy, mở khóa, ghi thời điểm.
- Trình duyệt crash: ghi nhận, chỉ mở khóa khi chắc chắn mọi tiến trình con đã chết.
- **App quản lý chết khi hồ sơ đang mở:** hồ sơ mất cầu proxy nên không ra mạng được (fail-closed; phải chứng
  minh ở M2). Khi app mở lại (MVP): nhận diện cây tiến trình cũ (khóa thư mục + nhận diện tiến trình, không chỉ
  PID), **đóng hết**, xác nhận thư mục đã được giải phóng, rồi mới cho mở lại với pipe và cầu mới. Không có
  "gắn lại" vào tiến trình cũ.
- **Không xác minh được** (mất thông tin nhận diện, thiếu quyền đóng tiến trình, PID có thể đã bị tái sử dụng,
  khóa thư mục vẫn bị giữ): **giữ khóa hồ sơ, không mở**, hiện hướng dẫn phục hồi (đóng trình duyệt thủ công,
  khởi động lại máy). Không bao giờ đoán và mở khi chưa chắc thư mục đã được giải phóng.

---

## 6. Danh mục tính năng

Mã: **H** hồ sơ · **N** nhân · **P** proxy · **V** vân tay · **Đ** dữ liệu · **T** tự động hóa ·
**G** nhóm · **B** bản quyền · **HT** hệ thống. Cột "Đợt": ✅ đã có, MVP (bản bán đầu tiên), V1, V2.
Mục V1/V2 làm **sau Beta** (M10 trở đi), trừ khi chủ dự án đưa vào MVP.

### 6.1. Hồ sơ (H)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| H01 | Tạo, sửa tên/ghi chú, xóa hồ sơ (có xác nhận) | ✅ (Electron) | M1 |
| H02 | Mở/chuyển tới hồ sơ; một hồ sơ chỉ mở một nơi; khóa thao tác theo hồ sơ | ✅ Electron → MVP Chromium | M1, M3 |
| H03 | Nhóm, thẻ, tìm kiếm, lọc, sắp xếp | MVP | M6 |
| H04 | Tạo hàng loạt từ mẫu | MVP | M6 |
| H05 | Nhân bản hồ sơ: chép thông số, **không** chép dữ liệu duyệt web | MVP | M6 |
| H06 | Thùng rác: xóa mềm 30 ngày, khôi phục, xóa hẳn (M1 hiện xóa cứng) | MVP | M6 |
| H08 | Danh sách mượt với 5.000 hồ sơ | MVP | M6 |
| H10 | Trang khởi động riêng cho từng hồ sơ | MVP | M3 |
| H11 | Chính sách quyền mặc định: từ chối camera/mic/vị trí/thông báo/USB…; hỏi khi tải xuống; chặn giao thức ngoài | MVP | M3 |
| H07 | Mở/đóng hàng loạt, sắp xếp cửa sổ | V1 | M10 |
| H09 | Tiện ích (extension) theo hồ sơ | V1 | M10 |

### 6.2. Nhân trình duyệt (N)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| N01 | Tải nhân theo manifest đã ký; xác minh trước khi cài; cài nguyên tử | MVP | M3 |
| N02 | Nhiều phiên bản song song; hồ sơ gắn phiên bản | MVP | M3 |
| N05 | Phiên bản an toàn tối thiểu, danh sách thu hồi, chặn hạ cấp | MVP | M3 |
| N03 | Cập nhật nhân; bản vá bảo mật bắt buộc trong thời hạn | MVP | M7 |
| N04 | Nhân tự vá (vân tay sâu) | V1 | M13 |

### 6.3. Proxy (P)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| P01 | Proxy loại HTTP (CONNECT), HTTPS (TLS tới proxy, kiểm chứng thư), SOCKS5; có/không mật khẩu | MVP | M4 |
| P02 | Kho proxy dùng chung; gán cho nhiều hồ sơ | MVP | M4 |
| P03 | Nhập hàng loạt (`host:port:user:pass`, `user:pass@host:port`, URL) | MVP | M4 |
| P04 | Kiểm tra proxy: IP ra, quốc gia, độ trễ | MVP | M4 |
| P05 | Fail-closed: proxy lỗi không mở; mất proxy giữa chừng không rơi về mạng thẳng | MVP | M4 |
| P06 | Ranh giới mạng: chặn rò WebRTC, DNS/DoH, QUIC/UDP, LAN/loopback, dịch vụ nền | MVP | M4 |
| P07 | Proxy xoay (URL đổi IP) | V1 | M10 |
| P08 | SSH tunnel | V2 | chưa xếp |

### 6.4. Vân tay (V)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| V01 | User-Agent + Client Hints (cả header máy chủ nhận) khớp phiên bản nhân | MVP | M5 |
| V02 | Múi giờ, ngôn ngữ, Accept-Language theo IP (tự động hoặc tay; tay luôn thắng) | MVP | M5 |
| V03 | Kích thước màn hình, tỉ lệ điểm ảnh — trong phạm vi CDP cho phép | MVP | M5 |
| V04 | Bộ sinh cấu hình từ mẫu thiết bị, kiểm tra nhất quán | MVP | M5 |
| V05 | Trang tự kiểm tích hợp: so giá trị đọc ở trang/iframe/worker và header với cấu hình | MVP | M5 |
| V07 | Cấu hình có phiên bản; mọi thay đổi (người dùng, cập nhật nhân, đổi IP) ghi lịch sử; chốt ở bước mở (5.2 bước 4), không đổi khi đang chạy | MVP | M5 |
| V08 | Vị trí địa lý: mặc định từ chối quyền; nếu bật, lấy theo IP với độ chính xác cấp thành phố | V1 | M10 |
| V06 | Canvas, WebGL, Audio, phông chữ, phần cứng | V1 | M13 |

### 6.5. Dữ liệu (Đ)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| Đ03 | Chuyển hồ sơ Electron cũ (M0–M1) sang Chromium: cookie; giữ nguồn tới khi đối chiếu xong; chạy lại an toàn; báo mục không chuyển được | MVP | M3 |
| Đ04 | Sao lưu CSDL nhất quán (snapshot) tự động + trước mỗi migration; khôi phục có diễn tập | MVP | M3 (trước migration), M7 (tự động) |
| Đ01 | Nhập/xuất cookie dạng JSON đầy đủ thuộc tính (Netscape chỉ nhập, cảnh báo mất thuộc tính); tệp xuất là dữ liệu nhạy cảm, xác nhận trước khi xuất | MVP | M6 |
| Đ02 | Xuất/nhập hồ sơ đầy đủ thành tệp mã hóa bằng mật khẩu | V1 | M10 |

### 6.6. Tự động hóa (T)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| T01 | API cục bộ: liệt kê, tạo, sửa, mở, đóng hồ sơ | MVP | M8 |
| T02 | Cổng điều khiển có xác thực theo hồ sơ + phiên cho Puppeteer/Playwright (chỉ cam kết thư viện đã kiểm) | MVP | M8 |
| T03 | Tài liệu API + ví dụ Node/Python | MVP | M8 |
| T04 | MCP server cho trợ lý AI (quyền đọc/thao tác tách riêng) | V1 | M12 |
| T05 | RPA kéo thả | V2 | chưa xếp (chỉ khi khách yêu cầu) |

### 6.7. Bản quyền (B), Nhóm (G), Hệ thống (HT)
| Mã | Tính năng | Đợt | Mốc |
|---|---|---|---|
| B01 | Tài khoản no1td, gói theo số hồ sơ; tháng/năm/trọn đời | MVP | M9 |
| B02 | Thanh toán VND (VietQR/chuyển khoản) có đối soát | MVP | M9 |
| B03 | Gói miễn phí 5 hồ sơ | MVP | M9 |
| B04 | Dùng ngoại tuyến tối đa 7 ngày; giới hạn số máy | MVP | M9 |
| HT01 | Bộ cài + cập nhật có chữ ký (Windows, macOS) | MVP | lát cắt ở M3, đầy đủ ở M7 |
| HT02 | Bản phát hành không chứa fixture server, chế độ kiểm thử, đọc biến `NO1TD_TEST_*`, khả năng ghi tệp kết quả kiểm thử; Fuses bật | MVP | M3 |
| HT03 | Báo lỗi/crash, **chỉ khi người dùng đồng ý**, không chứa bí mật | MVP | M7 |
| HT04 | Giao diện tiếng Việt; tiếng Anh | MVP / V1 | M6 / M10 |
| G01 | Workspace nhóm, vai trò (chủ, quản trị, thành viên, chỉ xem) | V1 | M11 |
| G02 | Chia sẻ hồ sơ; khóa để hai người không mở cùng lúc | V1 | M11 |
| G03 | Đồng bộ hồ sơ mã hóa đầu-cuối | V1 | M11 |
| G04 | Nhật ký hoạt động | V1 | M11 |

---

## 7. Gợi ý thêm (chưa xếp mốc, cần chủ dự án quyết)
- Mẫu hồ sơ theo mục đích (quảng cáo, thương mại điện tử).
- Ghi chú/nhắc việc theo hồ sơ.
- Bán proxy kèm (thêm doanh thu, tăng trách nhiệm pháp lý và hỗ trợ).

---

## 8. Kiến trúc kỹ thuật (ứng viên, chốt ở M2)

### 8.1. Thành phần
| Thành phần | Vai trò | Công nghệ |
|---|---|---|
| App quản lý | Giao diện, CSDL, điều phối | Electron |
| CSDL | Hồ sơ, proxy, vân tay, cài đặt | SQLite (`node:sqlite`), tệp `no1td-profiles.sqlite` (giữ tên hiện tại), migration có phiên bản |
| Quản lý nhân | Manifest, tải, xác minh, cài, thu hồi | Mô-đun tiến trình chính |
| Bộ khởi chạy | Chạy Chromium, gắn CDP qua pipe, theo dõi cây tiến trình | `child_process` + CDP |
| Cầu proxy cục bộ | Xác thực lên proxy thật; thực thi fail-closed | Máy chủ proxy nhỏ, chỉ nghe 127.0.0.1 |
| Kho bí mật | Mật khẩu proxy, token | `safeStorage` (Keychain / DPAPI) |
| Cổng điều khiển | Cho công cụ tự động hóa, có xác thực | WebSocket trong app, chuyển tiếp vào pipe |
| API cục bộ | Quản lý hồ sơ từ bên ngoài | HTTP 127.0.0.1, token |
| Máy chủ no1td (từ M9) | Tài khoản, bản quyền, (M11) đồng bộ | Chọn bằng ADR ở M9 |

### 8.2. Nguồn nhân trình duyệt (quyết định D8, chốt ở M2)
- **Chrome for Testing chỉ dùng để thử nghiệm M2 với trang thử cục bộ.** Google định nghĩa nó cho kiểm thử,
  không tự cập nhật, không dùng làm nhân phát hành.
- Phương án cho bản phát hành (ADR 0001 so sánh: quyền phân phối, sandbox, tốc độ có bản vá bảo mật,
  chi phí, người chịu trách nhiệm):
  - **(a) Tự build Chromium từ mã nguồn** từ M3: chủ động, là nền cho nhân tự vá (M13), nhưng cần hạ tầng build sớm.
  - **(b) Dùng Google Chrome người dùng đã cài** (chạy với thư mục dữ liệu riêng): không phân phối lại,
    Google lo bản vá; nhưng phiên bản không kiểm soát được và một số cờ/chính sách có thể khác.
  - **(c) Một bản Chromium phân phối sẵn của bên thứ ba:** chỉ khi giấy phép và nguồn đáng tin.
- ADR 0001 phải có bảng **khả năng bắt buộc × phương án**: cưỡng chế mạng (8.3), cờ/chính sách quyền,
  CDP qua pipe, ghim phiên bản, chống hạ cấp (8.7), cập nhật bản vá. Phương án thiếu khả năng bắt buộc bị loại
  hoặc phải sửa phạm vi tính năng tương ứng (VD chọn (b) thì N01/N02/N05 đổi thành "kiểm phiên bản Chrome đã cài").
- **Kết quả M2 trên Chrome for Testing chưa đủ.** Mỗi mốc chạy bộ kiểm thử **của phần đã có** trên **đúng nhân,
  phiên bản và cách đóng gói dự kiến phát hành**, cả hai OS: M3 — vòng đời tiến trình, chính sách quyền, cờ mạng
  cơ bản (không proxy: WebRTC/QUIC/DoH/dịch vụ nền tắt), CDP qua pipe; M4 — toàn bộ ranh giới mạng; M5 — ma trận
  vân tay; M8 — cổng điều khiển. Mỗi lần đổi phiên bản nhân chạy lại tất cả.
- **Nhân ứng viên thiếu ô vân tay tối thiểu (9.5) hoặc khả năng bắt buộc:** ghi trong ADR 0001; chủ dự án quyết
  ở cổng M2: loại phương án, hoặc bỏ tính năng tương ứng khỏi MVP (không phát hành tính năng thiếu ô). Quyết định
  này ghi lại **danh sách tính năng V trong MVP**; nghiệm thu M5 dùng đúng danh sách đó.

### 8.3. Ranh giới mạng và proxy
- Chromium không nhận mật khẩu proxy qua dòng lệnh và không hỗ trợ SOCKS5 có mật khẩu → hồ sơ trỏ vào
  **cầu proxy cục bộ**, cầu xác thực lên proxy thật.
- **Ma trận giao thức từng chặng** (chốt ở M2): trình duyệt→cầu, cầu→proxy (HTTP CONNECT / TLS tới proxy
  có kiểm chứng thư / SOCKS5 với phân giải tên ở phía proxy), cách phân giải tên của chính proxy.
- **Cầu:** chỉ nghe 127.0.0.1; mỗi lần mở hồ sơ một cổng và một thông tin xác thực ngẫu nhiên; cố định
  proxy đích trong phiên; không bao giờ kết nối thẳng; đóng khi hồ sơ đóng hoặc app chết.
  Cách trình duyệt chứng minh với cầu (VD xác thực proxy HTTP do app trả lời) phải chứng minh hoạt động
  **cả với yêu cầu nền, lúc khởi động và khi kênh CDP mất** — nếu không chứng minh được thì dùng cách khác,
  ghi ở ADR M2.
- **Ranh giới mạng** của cả cây tiến trình hồ sơ: chặn WebRTC không qua proxy, tắt QUIC, tắt DoH riêng của
  trình duyệt, **đưa cả loopback/LAN/link-local qua proxy** (bỏ quy tắc bỏ-qua-proxy ngầm của Chromium) để cầu
  từ chối, tắt hoặc chuyển qua proxy các dịch vụ nền (cập nhật thành phần, Safe Browsing, gợi ý…).
- **Lớp cưỡng chế phải đứng vững khi cầu hoặc app chết:** vì trình duyệt chỉ biết cầu, cầu chết thì mọi kết nối
  thất bại. M2 phải chứng minh điều này bằng quan sát gói tin. Nếu M2 thấy còn đường ra ngoài mà cấu hình
  Chromium không chặn được, **bắt buộc thêm tường lửa theo tiến trình ở mức hệ điều hành** (Windows Filtering
  Platform, macOS Network Extension). Quyết định này và **bản thử của cấu hình cưỡng chế cuối cùng phải đạt trên
  Windows ngay trong M2**, trước khi qua cổng M2 cho Windows; nếu không làm được trong M2 thì M2 chưa đạt.
  macOS phải đạt cùng tiêu chí trước khi làm hay phát hành bản macOS (M2-0, duyệt 19/11/2026).
- **Ai thấy gì (công bố cho người dùng):** website và dịch vụ trên web chỉ thấy IP proxy; **nhà cung cấp proxy
  thấy IP thật** (bên kết nối tới họ) và mọi đích không mã hóa; nhà mạng thấy máy kết nối tới proxy và truy vấn
  DNS tên miền của proxy (app phân giải tên proxy bằng DNS của máy). Với SOCKS5 phân giải phía proxy, máy không
  biết IP đích thật — kiểm đích nội bộ ở cầu chỉ áp cho địa chỉ IP/tên cục bộ do trình duyệt gửi. **Cam kết của
  no1td giới hạn ở phần no1td kiểm soát** (máy người dùng → cầu → proxy); phía sau proxy do nhà cung cấp proxy
  chịu trách nhiệm.
- Kiểm proxy (P04) và URL xoay IP (P07): đi qua chính cầu; **chỉ gọi tới danh sách endpoint đã duyệt**
  (dịch vụ tra IP, URL xoay IP do người dùng nhập phải là HTTPS công khai); chặn đích nội bộ và chuyển hướng.
- **Danh sách kết nối được phép** của app quản lý (tải nhân, cập nhật, bản quyền, báo lỗi khi đồng ý) tách
  khỏi hồ sơ và ghi trong tài liệu.

### 8.4. Điều khiển trình duyệt (CDP)
- App luôn dùng `--remote-debugging-pipe`; **không bao giờ mở cổng `--remote-debugging-port` thô**.
- Tự động hóa bên ngoài (M8) đi qua **cổng điều khiển** của app: token riêng theo hồ sơ và theo phiên,
  hết hạn, thu hồi khi đóng hồ sơ; kiểm cả HTTP lẫn WebSocket; token hồ sơ A không dùng được cho B.
  Cổng điều khiển cho **toàn quyền với phiên đăng nhập của hồ sơ** — giao diện cảnh báo khi bật.
- **Token đúng chưa đủ: cổng điều khiển lọc lệnh CDP theo danh sách cho phép.** Bất biến giữ nguyên khi tự động
  hóa bật: không tạo ngữ cảnh có proxy riêng (`Target.createBrowserContext` với `proxyServer`, kể cả `direct://`)
  — bị từ chối; không đổi chính sách quyền ngoài H11; tải xuống chỉ vào thư mục của hồ sơ; không tắt các cờ mạng.
  Đường mạng được cưỡng chế ở cầu/cờ/(nếu cần) tường lửa, **không phụ thuộc lớp CDP**. Danh sách cho phép
  chốt ở M2, nghiệm thu ở M8 bằng kiểm thử dùng token hợp lệ cố vượt từng bất biến.
- Cấu hình CDP áp cho trang, iframe, popup, worker, service worker qua auto-attach có chờ; **ma trận
  thông số × loại ngữ cảnh × phiên bản nhân** lập ở M2; chỉ cam kết ô đã chứng minh.
- Mất kênh CDP khi hồ sơ đang chạy: coi là sự cố, đóng hồ sơ (tránh chạy tiếp mà cấu hình không còn áp).

### 8.5. Lưu trữ
```
<thư mục dữ liệu app>/
├─ no1td-profiles.sqlite      CSDL (WAL, synchronous=FULL)
├─ backups/                   snapshot nhất quán (SQLite backup API / VACUUM INTO), xoay vòng, mã hóa nếu chứa bí mật
├─ kernels/<phiên bản>/       nhân, chỉ đọc sau khi xác minh
├─ profiles/<id hồ sơ>/       thư mục dữ liệu Chromium từng hồ sơ
├─ Partitions/…               dữ liệu Electron cũ (M0–M1), giữ tới khi chuyển xong và người dùng xác nhận
└─ logs/                      không ghi cookie, mật khẩu, token, URL có tham số, nội dung trang
```
- Chromium mã hóa cookie bằng khóa gắn với tài khoản hệ điều hành/ứng dụng. **Không chép thô thư mục hồ sơ**
  để xuất/đồng bộ; xuất qua CDP và mã hóa bằng khóa của no1td.
- Khôi phục từ sao lưu: CSDL có thể trỏ tới thư mục hồ sơ đã mất hoặc bí mật không giải mã được (máy mới)
  → hồ sơ đánh dấu "cần sửa", không mở, hướng dẫn nhập lại mật khẩu proxy.
- **Khôi phục không làm sống lại hồ sơ đã xóa:** danh sách id đã xóa (tombstone) và mốc chống phát lại thông tin
  thu hồi (8.7) lưu ở tệp riêng `no1td-state.json`, **không nằm trong snapshot**, ghi bền (ghi tệp tạm + fsync +
  đổi tên). Thứ tự xóa: đánh dấu "đang xóa" trong CSDL → **ghi tombstone bền** → dọn dữ liệu → xóa metadata, nên
  app chết ở bất kỳ bước nào cũng không có hồ sơ đã dọn mà thiếu tombstone. Khôi phục snapshot thì đối chiếu: hồ sơ
  có trong tombstone hoặc đang "đang xóa" bị loại hoặc xóa tiếp; mốc chống phát lại không bao giờ giảm. Snapshot
  giữ tối đa 30 ngày. Kiểm thử ở M3: khôi phục snapshot chụp trước khi xóa một hồ sơ → không quay lại; kill app
  sau từng bước xóa rồi khôi phục snapshot → không quay lại.
- Mục tiêu khôi phục (chốt ở M7) **chỉ áp cho danh sách và cấu hình hồ sơ**: mất tối đa thay đổi trong 24 giờ,
  khôi phục trong 5 phút. **MVP không cam kết khôi phục dữ liệu duyệt web** (cookie, đăng nhập) khi thư mục hồ sơ
  mất; muốn giữ thì dùng xuất hồ sơ mã hóa (Đ02, V1). Diễn tập ba trường hợp riêng: mất CSDL, mất thư mục hồ sơ,
  khôi phục sang máy không có khóa cũ.

### 8.6. Thực thể dữ liệu
| Bảng | Nội dung chính |
|---|---|
| `profiles` | id, tên, ghi chú, nhóm, kernel_version, proxy_id, fingerprint_id, deleting_at (✅ schema v3), trạng thái cần sửa, deleted_at (từ M6) |
| `profile_tags`, `groups` | phân loại |
| `proxies` | loại, host, port, user, mật khẩu đã mã hóa, kết quả kiểm tra gần nhất |
| `fingerprints`, `fingerprint_revisions` | cấu hình JSON có `schema_version`, mẫu gốc, seed, lịch sử thay đổi và lý do |
| `kernels` | phiên bản, kênh, đường dẫn, mã băm, trạng thái (đã xác minh/thu hồi) |
| `settings` | cài đặt app |
| `audit_log` | sự kiện quan trọng cục bộ, không ghi bí mật |

Quy tắc bất biến:
1. Thay đổi schema qua migration có phiên bản, trong transaction, **có snapshot trước migration** (từ M3).
2. Không lưu mật khẩu proxy, token dạng chữ thường ở bất kỳ đâu (CSDL, WAL, sao lưu, log, báo lỗi).
3. Thao tác trên một hồ sơ được tuần tự hóa (khóa theo hồ sơ). Trạng thái "đang xóa" **ghi xuống CSDL trước khi
   dọn dữ liệu** (✅ đã có): chặn mở/sửa; dọn lỗi hoặc app thoát giữa chừng thì hồ sơ vẫn "đang xóa", tự làm tiếp
   khi khởi động (đọc lại từng hồ sơ ngay trước khi dọn), người dùng xóa lại được; khi thoát app, một luồng thoát
   duy nhất từ chối thao tác mới và chờ lượt xóa đang chạy; trong lúc thoát, trang web không hủy được việc thoát
   (bỏ qua `beforeunload`). **Chưa chứng minh:** dọn dữ liệu đúng trên thư mục thật
   khi tiến trình bị kill — kiểm ở M3 với kiến trúc Chromium (xóa thư mục hồ sơ), vì partition Electron sẽ được thay.
4. Từ M6: xóa là xóa mềm; xóa hẳn mới dọn thư mục dữ liệu. (M1 hiện xóa cứng sau khi dọn dữ liệu phiên.)

### 8.7. Chuỗi tin cậy phát hành
- **Manifest nhân và manifest cập nhật app** ký bằng khóa riêng của no1td (lưu ngoài máy dev, ví dụ khóa
  phần cứng); app chỉ chứa khóa công khai. Manifest ràng buộc kênh, hệ điều hành, kiến trúc, phiên bản,
  mã băm từng tệp, ngày hết hạn.
- **Chống hạ cấp:** không cài phiên bản thấp hơn bản đã cài trên cùng kênh; có **phiên bản an toàn tối thiểu**
  và **danh sách thu hồi**: nhân dưới ngưỡng hoặc bị thu hồi thì không mở hồ sơ, hướng dẫn cập nhật.
- **Thông tin thu hồi có hạn:** danh sách thu hồi + phiên bản tối thiểu ký kèm **số thứ tự tăng dần** và **hạn
  dùng (14 ngày)**. App lưu số thứ tự cao nhất đã nhận, từ chối bản có số thấp hơn (chống phát lại). Quá hạn mà
  không lấy được bản mới → **không mở hồ sơ**, báo rõ lý do (an toàn hơn chạy nhân có thể đã có lỗ hổng). Phát
  hiện đồng hồ máy bị lùi (so với thời điểm đã thấy lớn nhất) → coi như quá hạn. **Hạn an toàn tách khỏi hạn bản
  quyền** (B04): đủ bản quyền ngoại tuyến không thay được hạn an toàn.
  Hết hạn khi hồ sơ **đang mở**: không đóng đột ngột (tránh mất dữ liệu), hiện cảnh báo trên cửa sổ hồ sơ, chặn mở
  hồ sơ mới; app thử làm mới mỗi giờ. Mốc chống phát lại lưu ngoài snapshot (8.5), khôi phục không hạ được.
- **Cài nguyên tử:** tải vào thư mục tạm, xác minh toàn bộ, rồi đổi tên; kiểm mã băm trước mỗi lần khởi chạy.
- **Ngoại lệ quy tắc "phát hành ít nhất 2 tuần":** bản vá bảo mật của Chromium/Electron được áp ngay, ghi lý do.
- App: ký mã Windows (Authenticode) và macOS (Developer ID + notarize), Electron Fuses (tắt RunAsNode,
  NODE_OPTIONS, inspect; bật kiểm toàn vẹn ASAR + chỉ nạp app từ ASAR), ký **sau** khi đặt fuses.
- Bản phát hành loại bỏ fixture server, chế độ kiểm thử (`NO1TD_TEST_*`), ghi tệp kết quả kiểm thử.

### 8.8. Cấu trúc thư mục mã nguồn dự kiến
```
src/
├─ main/         tiến trình chính: app, ipc, menu
├─ store/        SQLite, migration, sao lưu
├─ kernel/       manifest, tải, xác minh, khởi chạy, theo dõi cây tiến trình
├─ proxy/        cầu proxy cục bộ, kiểm tra proxy
├─ fingerprint/  mẫu thiết bị, bộ sinh, kiểm nhất quán, áp qua CDP
├─ api/          API cục bộ, cổng điều khiển
├─ ui/           giao diện quản lý
└─ shared/       kiểu dữ liệu, kiểm tra đầu vào
test/            đơn vị, tích hợp, rò rỉ, nhất quán, bền vững, bảo mật API
tools/test-net/  máy chủ thử HTTP/STUN/DNS ghi nhận kết nối (chỉ dùng kiểm thử)
```

---

## 9. Vân tay: nguyên tắc thiết kế

1. **Nguồn mẫu:** bộ "mẫu thiết bị" tự xây từ tài liệu công khai và máy thật của dự án; mỗi mẫu là tổ hợp có thật.
   **Không** thu thập vân tay của người dùng no1td hay khách truy cập web. Nguồn, ngày lấy, quyền sử dụng
   ghi trong `docs/research/`.
2. **Ổn định:** một hồ sơ giữ nguyên vân tay qua các lần mở (seed cố định).
3. **Thay đổi có kiểm soát (V07):** thứ tự ưu tiên *cài tay > tự động theo IP > mặc định của mẫu*. Cập nhật
   nhân đổi phiên bản UA theo; đổi IP đổi múi giờ tự động. Mọi thay đổi ghi lịch sử, có hiệu lực ở lần mở sau,
   giao diện báo trước khi mở.
4. **Không chèn JavaScript vào trang.** Chỉ cờ dòng lệnh, CDP, chính sách, và (M13) mã nhân.
5. **Đo được, đúng phạm vi:** ma trận *thông số × ngữ cảnh (trang, iframe, popup, worker, service worker,
   header máy chủ nhận) × phiên bản nhân*. Tiêu chí "0 lệch" chỉ áp cho ô đã cam kết; ô chưa làm được hiển thị
   trong giao diện là "dùng giá trị máy thật". Chạy lại mỗi lần đổi nhân.
   **Ô tối thiểu để nghiệm thu MVP** (thiếu một ô → tính năng không phát hành):
   - V01: chuỗi UA và `userAgentData` ở trang, iframe, worker, service worker; header `User-Agent`, `Sec-CH-UA*`.
   - V02: múi giờ (`Intl`, `Date`) ở trang, iframe, worker; `navigator.language(s)` ở trang, worker; header `Accept-Language`.
   - V03: `screen.*`, `devicePixelRatio`, kích thước cửa sổ ở trang, iframe.
   - Mỗi ô thử cả khi mở mới, khi trang tự tải lại, khi khôi phục tab, khi popup mở.
6. **Giới hạn trước M13:** Canvas/WebGL/Audio/phông chữ là của máy thật; giao diện ghi rõ.

---

## 10. Mô hình đe dọa và bảo mật

### 10.1. Tài sản cần bảo vệ
Cookie/phiên đăng nhập · mật khẩu proxy · IP thật của người dùng · token API/cổng điều khiển · khóa ký
phát hành · khóa bản quyền · tính toàn vẹn của nhân và bản cập nhật.

### 10.2. Ngoài phạm vi (ghi rõ cho người dùng)
Phần mềm độc hại đã chạy cùng tài khoản hệ điều hành; người có quyền quản trị máy; nền tảng web phát hiện
bằng hành vi người dùng.

### 10.3. Đe dọa và biện pháp
| # | Đe dọa | Biện pháp | Kiểm thử |
|---|---|---|---|
| T1 | Lộ IP qua WebRTC | Chính sách WebRTC chỉ qua proxy | Máy chủ STUN thử: không nhận ứng viên chứa IP máy |
| T2 | Lộ qua DNS/DoH | Phân giải phía proxy; tắt DoH riêng | Máy chủ DNS thử + quan sát gói tin |
| T3 | Proxy/cầu chết → rơi về mạng thẳng | Không có đường "direct"; cầu fail-closed | Ngắt proxy, ngắt cầu, kill app: 0 kết nối ra ngoài |
| T4 | QUIC/UDP vòng proxy | Tắt QUIC; chặn UDP không qua proxy | Quan sát gói tin |
| T15 | Kết nối ngoài cầu: LAN, link-local, loopback, dịch vụ nền của trình duyệt | Ranh giới mạng (8.3); danh sách cho phép | **Quan sát gói tin IPv4/IPv6 trên Windows và macOS, từ lúc mở tới sau khi ngắt: 0 kết nối ngoài danh sách** |
| T5 | Hồ sơ đọc dữ liệu hồ sơ khác | Thư mục, cây tiến trình riêng | M0 chứng minh tách cookie (JS + HttpOnly), localStorage, IndexedDB giữa partition Electron; ở kiến trúc mới phải kiểm lại các loại này + cache, Service Worker, tiện ích, quyền đã cấp |
| T6 | Trang web chiếm app quản lý | Hồ sơ không có IPC tới app; app quản lý CSP chặt | Như M1 |
| T7 | Tiến trình khác gọi API cục bộ | Token; kiểm Host/Origin (chống DNS rebinding); chỉ 127.0.0.1 | Thiếu token, sai Host/Origin bị từ chối |
| T16 | Tiến trình khác điều khiển hồ sơ qua CDP | Không mở cổng debug thô; cổng điều khiển có token theo hồ sơ + phiên, thu hồi | HTTP + WebSocket thiếu/sai token, token chéo hồ sơ, sau khi đóng, sau khi app chết |
| T17 | Lạm dụng cầu proxy (tiến trình khác dùng ké, SSRF tới mạng nội bộ qua kiểm proxy/URL xoay IP) | Xác thực ngẫu nhiên mỗi phiên; đích cố định; chặn đích nội bộ | Kết nối không xác thực bị từ chối; đích nội bộ bị chặn |
| T8 | Lộ bí mật trên đĩa/log/báo lỗi | `safeStorage`; lọc log; báo lỗi không kèm dữ liệu | Bí mật giả: quét CSDL, WAL, sao lưu, log, crash dump, báo lỗi, URL |
| T18 | Thao tác đồng thời trên một hồ sơ (mở khi đang xóa, mở hai lần) | Khóa theo hồ sơ, trạng thái "đang xóa" | Kiểm thử đồng thời (đã có cho M1) |
| T9 | Nhân bị tráo, hạ cấp, nhân cũ có lỗ hổng | Manifest ký, chống hạ cấp, phiên bản tối thiểu, thu hồi, cài nguyên tử | Sai chữ ký, sai kênh, bản thu hồi, tải gián đoạn, tệp bị đổi sau cài |
| T10 | Bản cập nhật app bị tráo | Ký mã, kiểm chữ ký khi cập nhật | Bản không ký/sai ký bị từ chối |
| T11 | Tệp xuất bị đọc trộm | Mã hóa bằng mật khẩu (KDF mạnh + AEAD); xuất cookie thuần có cảnh báo | Sai mật khẩu, sửa 1 byte bị phát hiện |
| T12 | Electron bị lạm dụng | Fuses, ký sau fuses | Đọc cấu hình Fuses từ gói cuối, so với danh sách cam kết (8.7); ASAR bị sửa bị từ chối; không chạy như Node, không nhận NODE_OPTIONS/--inspect; không còn đường vào chế độ kiểm thử |
| T19 | Trình duyệt mở ứng dụng ngoài / giao thức lạ, tải xuống tự động | Chính sách quyền H11 | Thử từng giao thức và tải xuống |
| T13 | Bẻ khóa bản quyền | Chấp nhận không chặn hoàn toàn; khóa ký ở máy chủ | — |
| T14 | Máy chủ đồng bộ bị xâm nhập, thay khóa, phát lại dữ liệu cũ (M11) | Mã hóa đầu-cuối, xác minh khóa thành viên, chống phát lại | Thiết kế khóa qua Codex trước M11 |
| T20 | Nội dung web điều khiển trợ lý AI qua MCP (M12) | Quyền đọc/thao tác tách; xác nhận thao tác nhạy cảm | Trang độc không tự cấp được quyền |

### 10.4. Quy tắc chung
- Mọi dữ liệu từ giao diện, API, tệp nhập là không tin cậy, kiểm tra ở tiến trình chính.
- Không chạy lệnh shell ghép chuỗi từ dữ liệu người dùng.
- Phụ thuộc: ghim phiên bản, phát hành ≥ 2 tuần (trừ bản vá bảo mật, 8.7), có lockfile, hạn chế tối đa.
- **Đường dữ liệu ra ngoài.** Mỗi đường được chủ dự án duyệt **riêng, trước lần bật đầu tiên** (kể cả trong giai
  đoạn phát triển, trước P2); P2 rà lại toàn bộ bảng. Cột "IP bên nhận thấy" ghi rõ bên nhận thấy IP thật của
  người dùng hay IP proxy.

  | Đường | Mốc bật | Bên nhận | IP bên nhận thấy | Dữ liệu gửi | Lưu |
  |---|---|---|---|---|---|
  | Kiểm tra IP | M4 | Dịch vụ tra IP đã duyệt (qua proxy hồ sơ) | IP proxy | Không có dữ liệu người dùng | Theo bên nhận |
  | Kết nối tới proxy | M4 | Nhà cung cấp proxy | **IP thật** | Mọi lưu lượng của hồ sơ (phần không mã hóa đọc được) | Theo bên nhận |
  | Tải nhân, cập nhật app, thông tin thu hồi | M3, M7 | Máy chủ phát hành no1td | IP thật | Phiên bản, OS, kiến trúc | Nhật ký truy cập ≤ 30 ngày |
  | Báo lỗi (khi đồng ý) | M7 | Dịch vụ báo lỗi chọn ở M7 | IP thật | Dấu vết lỗi đã lọc bí mật | Chốt ở M7 |
  | URL xoay IP | M10 | Nhà cung cấp proxy do người dùng nhập | IP thật hoặc IP proxy (chốt ở M10) | Yêu cầu đổi IP | Theo bên nhận |
  | Tài khoản, bản quyền | M9 | Máy chủ no1td | IP thật | Email, mã máy băm, gói | Chốt ở P2 |
  | Thanh toán | M9 | Cổng thanh toán | IP thật | Theo cổng | Theo luật kế toán |
  | Đồng bộ nhóm | M11 | Máy chủ no1td | IP thật | Bản mã (không đọc được) | Chốt ở M11 |
  | Dịch vụ nền của trình duyệt | — | Mặc định **tắt**; bật cái nào phải vào bảng này | — | — | — |

---

## 11. Lộ trình theo mốc

Ước lượng cho 1 người làm toàn thời gian với trợ lý AI, **chưa gồm** thời gian chờ ký mã, chờ pháp lý,
kiểm thử trên hai hệ điều hành và dự phòng (+30%). Mỗi mốc có kế hoạch riêng trong `docs/plans/`, qua Codex
và được duyệt trước khi làm.

```
M0 ✅ → M1 ✅ → M2 ◆ → P1 → M3 → M4 → M5 → P2 → ◆ Nội bộ → M6 → M7 → M8 → P3 → M9 → ★ Beta → ★ Bán
                                                                                     → M10 → M11 ◆ → M12 → M13 ◆
```

### Bảng mốc
| Mốc | Phụ thuộc | Tính năng | Tiêu chí nghiệm thu (đo được) | Bằng chứng |
|---|---|---|---|---|
| M0 ✅ | — | tách biệt A/B | 66/66 kiểm thử | TEST-RESULTS (macOS arm64) |
| M1 ✅ | M0 | H01, H02 (Electron) | 33 Node + 29 Electron; khóa xóa/mở đồng thời; xóa dở được làm tiếp; luồng thoát | TEST-RESULTS lượt 4 (macOS arm64); Windows chưa chạy; luồng thoát Electron chưa có kiểm thử tự động |
| M2 ◆ | M1 | thử nghiệm | Ngưỡng D-M2 (dưới) đạt trên Windows (mở M3 cho Windows); macOS đạt cùng ngưỡng trước khi làm/phát hành bản macOS (M2-0, 19/11/2026); ranh giới mạng 0 kết nối ngoài danh sách; ADR 0001, 0002 | Báo cáo số đo, bản ghi gói tin |
| P1 | M2 | — | Quyền phân phối nhân đã chọn được xác nhận | Ý kiến chuyên môn |
| M3 | P1 | N01, N02, N05, H02, H10, H11, Đ03, Đ04 (snapshot), HT01 (lát cắt), HT02 | 20 hồ sơ × 100 lần mở/đóng: 0 tiến trình sót, 0 hỏng dữ liệu; kill app lúc khởi chạy/đang duyệt/đang đóng: đóng hết, mở lại đúng; bản đóng gói đã ký chạy trên máy sạch; T9 (gồm thông tin thu hồi cũ, phát lại, mất mạng, đồng hồ lùi), T12 đạt; bản phát hành không có fixture/chế độ kiểm thử; **kiểm thử mạng/CDP/quyền chạy lại trên nhân phát hành** | CI 2 OS, nhật ký kiểm thử |
| M4 | M3 | P01–P06 | T1–T4, T15, T17 đạt trên 2 OS **với nhân phát hành**; bí mật giả không xuất hiện ở bất kỳ nơi lưu nào | Bản ghi gói tin, quét |
| M5 | M4 | V01–V05, V07 (trừ mục bị bỏ ở cổng M2) | 0 lệch trên **toàn bộ ô tối thiểu ở 9.5 của các tính năng V còn trong MVP** sau cổng M2, và các ô cam kết thêm; 2 lần mở cho cùng kết quả | Báo cáo trang tự kiểm |
| P2 | M5 | — | Điều khoản, chính sách quyền riêng tư, danh mục dữ liệu (10.4) được duyệt | Văn bản |
| ◆ Nội bộ | P2 | — | **Chỉ chủ dự án** dùng thật 2 tuần, 2 OS, tài khoản thử; 0 lỗi nghiêm trọng mở; ít nhất 1 lần diễn tập đưa bản vá tới bản đã cài trước khi có người ngoài dùng | Nhật ký lỗi |
| M6 | ◆ | H03–H06, H08, Đ01, HT04 (vi) | 5.000 hồ sơ: lọc/tìm < 200 ms; thùng rác khôi phục đúng; nhập/xuất cookie đúng thuộc tính | Kiểm thử hiệu năng |
| M7 | M6 | HT01 đầy đủ, HT03, N03, Đ04 tự động | Cập nhật app và nhân từ bản cũ trên 2 OS giữ dữ liệu và quyền Keychain; khôi phục danh sách/cấu hình < 5 phút (3 trường hợp ở 8.5); T9, T10 đạt | Diễn tập cập nhật/khôi phục |
| M8 | M7 | T01–T03 | T7, T16 đạt; token hợp lệ cũng không vượt được bất biến ở 8.4; Puppeteer và Playwright điều khiển được qua cổng (chỉ các thao tác đã kiểm) | Kiểm thử bảo mật API |
| P3 | M8 | — | Hình thức kinh doanh, hóa đơn, cổng thanh toán xác nhận | Văn bản |
| M9 | P3 | B01–B04 | **Bảng kết quả mong đợi được duyệt trước khi làm** cho: thanh toán lặp (không cộng hai lần), hoàn tiền (thu hồi gói), hết hạn (giữ dữ liệu, khóa mở quá số hồ sơ gói miễn phí), đổi máy, ngoại tuyến 7 ngày, vượt số máy; kiểm thử khớp bảng 100% | Kiểm thử kịch bản |
| ★ Beta | M9 | — | 5–20 người, 4 tuần, ≥ 200 phiên mỗi OS (**phiên** = một lần mở hồ sơ, tính từ lúc mở, **kể cả phiên kết thúc do crash**); phiên không crash ≥ 99% (**crash** = app hoặc cây tiến trình hồ sơ kết thúc bất thường, tự ghi nhận khi người dùng đồng ý báo lỗi, hoặc người dùng báo); **dừng Beta ngay** khi có rò IP, mất dữ liệu, hoặc cấp sai quyền sử dụng đã xác nhận; **chạy lại** sau khi sửa + Codex kiểm + 1 tuần không tái diễn | Báo cáo Beta |
| ★ Bán | Beta, P3 | — | 0 lỗi nghiêm trọng mở (đặc biệt rò IP, mất dữ liệu, sai bản quyền); P2 cập nhật cho mọi đường dữ liệu đang bật | Báo cáo + Codex kiểm nghiệm thu |
| M10 | Beta | H07, H09, Đ02, P07, V08, HT04 (en) | Theo kế hoạch M10 | — |
| M11 ◆ | M10 | G01–G04 | Cổng thiết kế khóa (thiết bị mới, rời nhóm, mất máy, thu hồi, xung đột, phân vùng mạng) qua Codex trước khi code; thành viên bị thu hồi không giải mã được dữ liệu mới; máy chủ thay khóa/phát lại bản cũ bị máy khách phát hiện; T14 đạt | Thiết kế + kiểm thử |
| M12 | M11 | T04 | Công cụ thao tác cần xác nhận của người dùng; nội dung trang (kể cả lời nhắn giả mạo) không kích hoạt được thao tác; T20 đạt | Kiểm thử |
| M13 ◆ | Beta | V06, N04 | Cổng chi phí trước khi làm; theo kế hoạch M13 | — |

### Ước lượng tổng (chưa gồm chờ bên ngoài)
| Chặng | Mốc | Ước lượng | Có dự phòng 30% |
|---|---|---|---|
| Tới bản nội bộ | M2–M5 | 11–15 tuần | 14–20 tuần |
| Tới Beta | M6–M9 | 10 tuần | 13 tuần |
| Beta → bán | Beta | 4 tuần | 4–6 tuần |
| Sau bán | M10–M13 | 6–9 tháng | — |

Thời gian chờ bên ngoài (pháp lý P1–P3, cấp chứng thư ký mã, duyệt notarize) cộng thêm, ước lượng khi bắt đầu từng cổng.

### M2 — Thử nghiệm kiến trúc ◆ (3–4 tuần; +1–2 tuần nếu cần tường lửa OS) — kế hoạch chi tiết: `docs/plans/M2_THU_NGHIEM_KIEN_TRUC.md`
Trước khi làm, kế hoạch M2 phải ghi **máy thử** (cấu hình macOS và Windows) và **ngưỡng D-M2 đề xuất** để duyệt:
- p95 thời gian mở hồ sơ (không proxy) ≤ 3 giây; RAM tăng thêm mỗi hồ sơ ở trang trắng ≤ 250 MB;
  30 hồ sơ mở đồng thời không crash; 100 lần mở/đóng không sót tiến trình.
- Ranh giới mạng: 0 kết nối ngoài danh sách cho phép (quan sát gói tin) trong mọi kịch bản T1–T4, T15.

Nội dung:
1. Kiểm bù M0–M1 bằng Codex (mã) và chạy M0–M1 trên Windows.
2. Chromium (Chrome for Testing, chỉ với trang thử cục bộ) khởi chạy từ app, điều khiển qua pipe; đo.
3. Cầu proxy tối thiểu với SOCKS5 và HTTP có mật khẩu; ma trận giao thức; chứng minh xác thực trình duyệt→cầu
   hoạt động với yêu cầu nền, lúc khởi động, khi mất CDP.
4. Ranh giới mạng: bộ máy chủ thử + quan sát gói tin trên 2 OS.
5. Ma trận CDP thông số × ngữ cảnh cho UA, Client Hints, múi giờ, ngôn ngữ, kích thước màn hình.
6. Cổng điều khiển có xác thực tối thiểu (chứng minh Puppeteer kết nối được mà không mở cổng thô) và danh sách
   lệnh CDP cho phép/cấm (8.4).
7. Kiểm thử kill app/cầu ở lúc khởi chạy, đang duyệt, đang đóng: 0 kết nối ra ngoài. Kiểm T17 cho phần cầu đã làm.
   Thử các tình huống không xác minh được tiến trình cũ (5.3): phải giữ khóa, không mở.
   Ghi danh sách thao tác Puppeteer/Playwright bắt buộc (mở trang, click, gõ, chụp màn hình, đọc cookie của chính
   hồ sơ, chặn/sửa request) để M8 kiểm cả khả năng dùng lẫn bất biến.
8. ADR 0001 (kiến trúc + nguồn nhân D8, bảng khả năng bắt buộc), ADR 0002 (proxy, ranh giới mạng, có cần tường lửa OS không).

**Cổng ◆:** chủ dự án duyệt dựa trên mục tiêu, chi phí và kết quả đo. Không đạt ngưỡng → dừng, trình phương án
khác (VD giữ Electron cho mục đích chỉ quản lý tài khoản, không cam kết chống rò rỉ), không làm M3.

---

## 12. Quy trình bắt buộc cho mọi công việc

```
1. KẾ HOẠCH   Mục tiêu, tệp ảnh hưởng, rủi ro, đe dọa liên quan, cách kiểm thử, phần không làm
2. CODEX      Codex kiểm kế hoạch mốc (chỉ đọc)
3. DUYỆT      Chủ dự án duyệt rõ ràng. Chưa duyệt = không code
4. THỰC HIỆN  Nhánh riêng, thay đổi nhỏ, đúng phạm vi đã duyệt
5. TỰ KIỂM    npm test + kiểm thử của mốc, chạy thử thật trên 2 OS khi mốc yêu cầu
6. CODEX      Codex kiểm mã (chỉ đọc) sau MỖI phần làm xong
7. XỬ LÝ      Đánh giá từng phát hiện, sửa lỗi có thật, kiểm tra lại
8. BÁO CÁO    Việc đã làm, kết quả kiểm thử, phát hiện của Codex, phần chưa xong
9. NGHIỆM THU Chủ dự án xác nhận; Codex kiểm nghiệm thu nếu mốc có cổng ◆; hợp nhất, đẩy GitHub
```

- Phát sinh tính năng mới hoặc thay đổi lớn giữa chừng → dừng, cập nhật kế hoạch, xin duyệt lại.
- **Định nghĩa hoàn thành (dùng chung với hai skill):** đạt tiêu chí nghiệm thu; có kiểm thử cho logic
  quan trọng; không còn lỗi nghiêm trọng từ Codex; tài liệu cập nhật; chủ dự án xác nhận.
- **Mức kiểm thử:** rất kỹ với ranh giới mạng, tách biệt hồ sơ, bí mật, cổng điều khiển/API, migration,
  cập nhật, thao tác đồng thời; luồng chính với giao diện.

### Cách chạy Codex
```bash
codex exec --skip-git-repo-check --sandbox read-only -C <thư mục dự án> -o <tệp kết quả ngoài kho mã> "<yêu cầu>" < /dev/null
```
Ba loại kiểm tra: **kế hoạch** (trước duyệt), **mã** (sau mỗi phần), **nghiệm thu** (mốc có cổng ◆).
Codex nhận yêu cầu gốc, phạm vi, tệp thay đổi, tiêu chí; **không nhận nhận định của Claude**. Không gửi cookie,
mật khẩu proxy, token, dữ liệu hồ sơ thật. Bất đồng về tính năng: trình cả hai cho chủ dự án. Bất đồng về
**bảo mật, rò rỉ, dữ liệu**: chọn phương án an toàn hơn. Mỗi lượt ghi vào Phụ lục A (kế hoạch) hoặc
`TEST-RESULTS.md` (mã): ngày, phiên bản kiểm, số phát hiện, xử lý, điểm còn mở.

---

## 13. Chọn model
| Loại việc | Model |
|---|---|
| Cơ học (tìm tệp, sửa chữ, tổng hợp log) | Haiku 5.5 |
| Lập trình thường ngày (giao diện, kiểm thử theo mẫu, tài liệu) | Sonnet 5.5 |
| Kiến trúc, proxy, mạng, vân tay, mã hóa, API, cập nhật, gỡ lỗi khó, kế hoạch | Opus 5.5 |
| Kiểm tra độc lập | Codex CLI |

---

## 14. Chiến lược kiểm thử
| Lớp | Nội dung | Công cụ |
|---|---|---|
| Đơn vị | CSDL, kiểm tra đầu vào, bộ sinh vân tay, phân tích danh sách proxy, khóa đồng thời | `node --test` |
| Tích hợp | Chromium thật, CDP, cầu proxy với proxy thử cục bộ | Node + Chromium |
| Ranh giới mạng | Máy chủ HTTP/STUN/DNS thử + quan sát gói tin IPv4/IPv6, có đối chứng | `tools/test-net/` + công cụ bắt gói của OS |
| Nhất quán vân tay | Ma trận thông số × ngữ cảnh × nhân | Trang thử + kiểm thử header |
| Bền vững | Ghi → thoát → mở lại → đọc; kill app/helper; crash; cập nhật dở | Mở rộng từ M0 |
| Bảo mật | API, cổng điều khiển, cầu proxy, quét bí mật, manifest | Theo T7–T20 |
| Đóng gói | Bản đã ký trên máy sạch; cập nhật từ bản cũ | M3, M7 |
| Thủ công | Trang kiểm tra công khai, đăng nhập thật bằng tài khoản thử | Ghi `TEST-RESULTS.md` |
| CI | macOS + Windows mỗi lần đẩy (từ M3) | GitHub Actions |

---

## 15. Rủi ro chính
| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Không chứng minh được ranh giới mạng trên một OS | Cao | M2 có quyền dừng; không bán cam kết chống rò rỉ khi chưa chứng minh |
| Nền tảng phát hiện, khóa tài khoản người dùng | Cao | Không hứa "không thể phát hiện"; ưu tiên nhất quán; trang tự kiểm |
| Pháp lý: dữ liệu cá nhân, giấy phép nhân, cổng thanh toán | Cao | Cổng P1–P3; cần người chuyên môn |
| Nguồn nhân phát hành (D8) tốn kém hoặc chậm vá lỗi | Cao | So sánh ở ADR 0001; chống hạ cấp + phiên bản tối thiểu |
| Chi phí duy trì nhân tự vá (M13) | Cao | Cổng ◆ riêng; trước M13 vẫn dùng được ở mức CDP |
| Mất dữ liệu hồ sơ khi cập nhật/crash/thao tác đồng thời | Cao | Snapshot trước migration, khóa theo hồ sơ, diễn tập khôi phục |
| Windows khác macOS | Trung bình | Thử cả hai từ M2, CI từ M3 |
| Một người làm, không ai đọc code | Cao | Kiểm thử tự động + Codex mỗi phần; phạm vi nhỏ |
| Ước lượng thiếu (chờ ký mã, pháp lý, hai OS) | Trung bình | +30% dự phòng; ước lượng lại ở đầu mỗi mốc |
| Cạnh tranh giá rất thấp | Trung bình | Định vị theo chất lượng và hỗ trợ Việt Nam |

---

## 16. Chi phí và chuẩn bị từ phía chủ dự án
| Cần gì | Khi nào |
|---|---|
| Máy Windows để thử (thật hoặc ảo, x64) | **M2** |
| 1–2 proxy thử có mật khẩu (HTTP và SOCKS5) | **M2** |
| Apple Developer Program (~99 USD/năm), chứng thư ký mã Windows (vài trăm USD/năm) | **M3** (lát cắt đóng gói) |
| Khóa phần cứng để giữ khóa ký manifest | M3 |
| Tư vấn pháp lý | P1 (trước M3), P2, P3 |
| Máy chủ bản quyền (M9), đồng bộ (M11) | Ước lượng ở kế hoạch từng mốc |
| Hạ tầng build Chromium (nhiều nhân, ≥ 64 GB RAM, ≥ 200 GB SSD) | M3 nếu chọn D8 = (a); nếu không thì M13 |

---

## 17. Quyết định cần chủ dự án trả lời
| # | Câu hỏi | Đề xuất |
|---|---|---|
| D1 | Duyệt làm M2 như đợt thử nghiệm có quyền dừng, với ngưỡng ở Phần 11? | ✅ **Đã duyệt 18/11/2026** |
| D2 | Ưu tiên Windows hay macOS? | ✅ **Windows (18/11/2026)** |
| D3 | Có định làm nhân tự vá (M13) không? | Có, sau Beta, qua cổng ◆ |
| D4 | Mô hình bán: tháng/năm, trọn đời, hay cả hai? | ~~Cả hai~~ — hết hiệu lực (D10) |
| D5 | Có bán kèm proxy không? | ~~Chưa; xét sau Beta~~ — hết hiệu lực (D10) |
| D6 | Ngôn ngữ giao diện ban đầu? | Tiếng Việt, tiếng Anh ở M10 |
| D7 | Đồng ý danh sách "Không làm" (4.3)? | Đồng ý |
| D8 | Nguồn nhân phát hành (8.2) | Quyết ở cổng M2 theo ADR 0001 |
| D9 | Tìm người tư vấn pháp lý trước M3? | Cần |
| D10 | Mã nguồn mở, miễn phí? | ✅ **Duyệt 20/11/2026** — Apache-2.0 tạm (chốt sau P1); công khai kho sau M2, kho mới không mang lịch sử cũ |

---

## 18. Bước tiếp theo sau khi duyệt
1. Viết `docs/plans/M2_THU_NGHIEM_KIEN_TRUC.md` (máy thử, ngưỡng, kịch bản ranh giới mạng), qua Codex, gửi duyệt.
2. Sau khi duyệt: làm M2 trên nhánh riêng, bắt đầu bằng kiểm bù M0–M1.

---

## Phụ lục A — Kết quả kiểm tra độc lập bằng Codex CLI

### Lần 1 — 18/11/2026, kiểm kế hoạch v1.0 (Codex CLI 0.166.0, chỉ đọc)
Codex nhận yêu cầu gốc, kế hoạch v1.0, CLAUDE.md, skill, mã M0–M1. Trả về 18 phát hiện: 4 nghiêm trọng,
12 quan trọng, 2 nhỏ. Claude đánh giá **cả 18 đều có cơ sở**.

| # | Mức | Phát hiện | Xử lý ở v1.1 |
|---|---|---|---|
| 1 | Nghiêm trọng | Cầu proxy chỉ chặn lưu lượng đi vào cầu; còn LAN/loopback, dịch vụ nền, DNS ngoài luồng | Ranh giới mạng (8.3), T15, nghiệm thu bằng quan sát gói tin ở M2/M4 |
| 2 | Nghiêm trọng | Token API không bảo vệ cổng CDP thô | Không mở cổng thô; cổng điều khiển có xác thực (8.4), T16 |
| 3 | Nghiêm trọng | Thiếu chống hạ cấp, thu hồi, phiên bản tối thiểu; quy tắc 2 tuần cản bản vá | Chuỗi tin cậy phát hành (8.7), N05, T9, ngoại lệ bản vá |
| 4 | Nghiêm trọng | **Lỗi mã M1:** mở hồ sơ được trong lúc đang xóa | **Đã sửa mã** (`src/profile-service.js`, trạng thái "đang xóa"), thêm 2 kiểm thử; T18 |
| 5 | Quan trọng | Chrome for Testing không phải nhân phát hành; kiến trúc vừa "chốt" vừa "chờ M2" | 8.2, D8; kiến trúc ghi là ứng viên |
| 6 | Quan trọng | Cầu proxy: xác thực trình duyệt→cầu chưa chứng minh; SSRF qua kiểm proxy | Ma trận giao thức, T17, chặn đích nội bộ |
| 7 | Quan trọng | Ma trận CDP và "0 lệch" rộng hơn khả năng | Ma trận thông số × ngữ cảnh × nhân; "0 lệch" chỉ trên ô cam kết (9); thứ tự ưu tiên V07 |
| 8 | Quan trọng | Cookie ≠ phiên ≠ hồ sơ; Netscape mất thuộc tính | Đ01, Đ03 viết lại; "còn đăng nhập" thành có điều kiện (4.2) |
| 9 | Quan trọng | Giới hạn `safeStorage`; quét bí mật thiếu WAL, sao lưu, crash dump | 4.2, 10.2 ngoài phạm vi, T8 mở rộng |
| 10 | Quan trọng | Ký mã, Fuses, đóng gói quá muộn; mã thường vẫn bật fixture | Lát cắt đóng gói ở M3, HT02, 8.7 |
| 11 | Quan trọng | Thiếu chính sách quyền Chromium và vòng đời cây tiến trình | H11, T19, 5.3, nghiệm thu M3 |
| 12 | Quan trọng | Tên CSDL lệch với mã; sao lưu WAL không nhất quán | Giữ `no1td-profiles.sqlite`; snapshot nhất quán, trước migration (8.5) |
| 13 | Quan trọng | Tài liệu nói rộng hơn bằng chứng M0–M1; xóa mềm vs xóa cứng | 4.1, bảng mốc ghi nền tảng đã thử; 8.6 quy tắc 4 |
| 14 | Quan trọng | Mốc thiếu ngưỡng đo được; V1 nằm trên đường Beta; ước lượng thiếu | Bảng mốc; V1 chuyển sau Beta; ngưỡng D-M2; +30% dự phòng |
| 15 | Quan trọng | Bản quyền, đồng bộ, MCP thiếu tình huống hỏng/lạm quyền | Tiêu chí M9; cổng thiết kế khóa M11; T14, T20 |
| 16 | Quan trọng | Pháp lý đến muộn; thiếu Luật BVDLCN 91/2025 | Phần 3 viết lại; cổng P1–P3; 10.4 đầy đủ đường dữ liệu |
| 17 | Nhỏ | Đầu tài liệu ghi đã qua Codex khi chưa có | Sửa đầu tài liệu; Phụ lục A |
| 18 | Nhỏ | "Mọi đối thủ đều dùng" vượt dữ liệu; mã Q trùng | Sửa câu; đổi mã thành HT và D |

### Lần 2 — 18/11/2026, kiểm v1.1 và bản sửa mã #4
Đối chiếu 18 phát hiện cũ: 9 đã xử lý (#2, 4, 5, 8, 9, 12, 13, 17, 18), 9 xử lý một phần (#1, 3, 6, 7, 10, 11,
14, 15, 16). Bản sửa #4 đúng; Codex nêu thêm **lỗi mã**: dọn dữ liệu lỗi giữa chừng hoặc app thoát thì hồ sơ
quay lại dùng được với dữ liệu đã mất một phần. Thêm 11 phát hiện mới (4 nghiêm trọng, 6 quan trọng, 1 nhỏ).
Claude đánh giá **tất cả đều có cơ sở**.

| # | Mức | Phát hiện | Xử lý ở v1.2 |
|---|---|---|---|
| Mã | Quan trọng | Xóa dở trả hồ sơ về trạng thái dùng được; khóa chỉ trong RAM | **Đã sửa mã:** schema v3 `deleting_at`, chặn mở/sửa, tự xóa tiếp khi khởi động, chờ khi thoát, giao diện "xóa chưa xong"; 4 kiểm thử mới |
| N1 | Nghiêm trọng | Chưa rõ ai thấy IP thật; loopback "nếu được"; DNS tên proxy; kiểm đích khi proxy phân giải | 8.3: đưa loopback/LAN qua cầu, lớp cưỡng chế khi cầu/app chết, tường lửa OS nếu cần, công bố "ai thấy gì", endpoint đã duyệt (xử lý #1, #6) |
| N2 | Nghiêm trọng | Kết quả M2 trên Chrome for Testing không chứng minh cho nhân phát hành | 8.2: bảng khả năng bắt buộc; chạy lại kiểm thử trên nhân phát hành trước nghiệm thu M3 |
| N3 | Nghiêm trọng | Chưa xử lý thông tin thu hồi cũ/phát lại; quan hệ với ngoại tuyến 7 ngày | 8.7: số thứ tự, hạn 14 ngày, đồng hồ lùi, tách hạn an toàn khỏi bản quyền; tiêu chí M3 (xử lý #3) |
| N4 | Nghiêm trọng | Token đúng vẫn dùng CDP vượt chính sách (ngữ cảnh proxy riêng, quyền, tải xuống) | 8.4: danh sách lệnh CDP cho phép, bất biến, kiểm thử bằng token hợp lệ ở M8 |
| N5 | Quan trọng | "Gắn lại" sau khi app chết mâu thuẫn với "đóng khi mất CDP" | 5.3: MVP đóng hết rồi mở lại; tiêu chí M3 (xử lý #11) |
| N6 | Quan trọng | Thời điểm đổi cấu hình theo IP mâu thuẫn; "0 lệch" có thể đạt khi bỏ ngữ cảnh khó | 5.2 bước 4, V07; ô tối thiểu ở 9.5 (xử lý #7) |
| N7 | Quan trọng | Khôi phục 5 phút dễ hiểu nhầm là khôi phục cả đăng nhập | 8.5: chỉ áp cho danh sách/cấu hình; 3 trường hợp diễn tập |
| N8 | Quan trọng | Fuses, T12 sau bản nội bộ; HT02 mơ hồ | Chuyển vào nghiệm thu M3; HT02 viết lại; diễn tập bản vá trước người ngoài (xử lý #10) |
| N9 | Quan trọng | Danh mục đường dữ liệu thiếu; P2 không cập nhật khi bật đường mới | Bảng 10.4 theo mốc bật; cập nhật P2 trước khi bật (xử lý #16) |
| N10 | Quan trọng | Beta/M9 thiếu ngưỡng và điều kiện dừng; thiếu cổng bán | Bảng kết quả mong đợi M9; ngưỡng Beta; ★ Bán (xử lý #14, #15) |
| N11 | Nhỏ | "Máy tính ảo" gây hiểu nhầm; T5 chưa nói phạm vi đã chứng minh | Phần 1, T5 viết lại |

Ngoài ra: ước lượng tổng (Phần 11), tiêu chí quan sát được cho M11/M12 (xử lý #14, #15).
### Lần 3 — 18/11/2026, kiểm v1.2 và bản sửa "xóa dở"
Codex đánh giá: có thể bắt đầu viết kế hoạch M2; còn 1 nghiêm trọng mới, vài điểm "một phần", 3 lỗi ghép nối mã.
Claude kiểm chứng: **đều có cơ sở** (đã tái hiện lỗi dọn hai lần bằng kiểm thử).

| Phát hiện | Mức | Xử lý ở v1.3 |
|---|---|---|
| Mã: thoát app chạy đua với vòng tự xóa | Quan trọng | **Đã sửa:** `shutdown()` từ chối thao tác mới, chờ vòng tự xóa và lượt đang chạy; một luồng thoát duy nhất trong `main.js`; kiểm thử |
| Mã: vòng tự xóa dùng danh sách cũ → dọn một hồ sơ hai lần | Quan trọng | **Đã sửa:** đọc lại từng hồ sơ, `markDeleting` phải thành công; kiểm thử xen kẽ A/B |
| Mã: chưa chứng minh dọn dữ liệu thật khi bị kill | Quan trọng | Ghi là chưa chứng minh (8.6), kiểm ở M3 với thư mục Chromium |
| Mã: giao diện không làm mới khi xóa lỗi | Nhỏ | **Đã sửa** (`manager.js`) |
| Không xác minh được tiến trình cũ | Nghiêm trọng | 5.3: giữ khóa, không mở, hướng dẫn phục hồi; thử ở M2 |
| Phạm vi kiểm thử M3 vượt phần đã có | Quan trọng | 8.2: bộ kiểm thử theo từng mốc trên nhân phát hành |
| Khôi phục snapshot làm sống lại hồ sơ đã xóa | Quan trọng | 8.5: tombstone + mốc chống phát lại ngoài snapshot |
| N1: cưỡng chế OS có thể để tới sau M2 | (một phần) | 8.3: phải đạt trên 2 OS trong M2 |
| N3: làm mới khi hồ sơ đang mở; mốc chống phát lại qua khôi phục | (một phần) | 8.7 |
| N6: hàng M5 chưa dẫn ô tối thiểu; nhân thiếu ô | (một phần) | Hàng M5, 8.2 |
| N8: T12 chưa kiểm hết Fuses | (một phần) | T12 |
| N9: P2 đứng sau khi đã bật đường dữ liệu; IP nguồn | (một phần) | 10.4: duyệt từng đường trước lần bật đầu |
| N10: định nghĩa phiên/crash, chạy lại Beta | (một phần) | Hàng Beta |
| #6: cam kết khi proxy phân giải từ xa | (một phần) | 8.3: giới hạn cam kết; T17 trong M2 |

### Lần 4 — 18/11/2026, kiểm v1.3
Codex: **không còn vấn đề nghiêm trọng; kế hoạch đủ vững để duyệt hướng tổng thể và bắt đầu viết kế hoạch M2.**
Các mục lần 3 đã xử lý hoặc xử lý ở mức kế hoạch. Thêm 5 quan trọng, 1 nhỏ; Claude đánh giá **đều có cơ sở**.

| Phát hiện | Mức | Xử lý ở v1.4 |
|---|---|---|
| Trang web dùng `beforeunload` hủy thoát → app kẹt, từ chối mọi thao tác | Quan trọng | **Đã sửa mã:** khi đang thoát bỏ qua `beforeunload` (`will-prevent-unload`). Chưa có kiểm thử Electron tự động |
| Tombstone chưa ghi bền trước khi dọn | Quan trọng | 8.5: thứ tự xóa, ghi bền, kiểm thử kill sau từng bước |
| Cổng M5 mâu thuẫn với việc bỏ tính năng ở cổng M2 | Quan trọng | 8.2, hàng M5 |
| Bảng dữ liệu sai/thiếu IP bên nhận thấy | Quan trọng | 10.4: cột riêng, thêm hàng "kết nối tới proxy" |
| Mẫu số Beta có thể bỏ phiên crash | Quan trọng | Hàng Beta |
| Số kiểm thử lệch | Nhỏ | Hàng M1, `TEST-RESULTS.md` lượt 4 |

v1.4 chưa được Codex kiểm tra lại (thay đổi nhỏ, không có mục nghiêm trọng).

Ghi chú: Codex chạy trong sandbox chỉ đọc nên chỉ chạy được 20/32 kiểm thử Node (sandbox chặn thư mục tạm và
cổng loopback). Claude chạy đủ ngoài sandbox: xem `TEST-RESULTS.md`.
Nguồn Codex dẫn: [Chromium proxy](https://chromium.googlesource.com/chromium/src/+/main/net/docs/proxy.md) ·
[Chrome for Testing](https://developer.chrome.com/docs/automation-and-testing/chrome-for-testing) ·
[Remote debugging port](https://developer.chrome.com/blog/remote-debugging-port) ·
[Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) ·
[Electron Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses) ·
[CDP Fetch](https://chromedevtools.github.io/devtools-protocol/tot/Fetch/) ·
[CDP Emulation](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/) ·
[Luật 91/2025/QH15](https://vanban.chinhphu.vn/?docid=214590&pageid=27160) ·
[Nghị định 356/2025/NĐ-CP](https://vanban.chinhphu.vn/?docid=216387&pageid=27160)

---

## Phụ lục B — Phân tích đối thủ (18/11/2026)

Giá Multilogin, GoLogin lấy từ trang chính thức ngày 18/11/2026; còn lại từ bài review/affiliate và một bài so sánh
do BitBrowser viết (có lợi ích thương mại). Gói khác nhau về số hồ sơ, kỳ thanh toán, quyền lợi — **không so trực tiếp;
phải kiểm lại trước khi định giá.**

| Hãng | Giá vào (kỳ tháng trừ khi ghi) | Hồ sơ ở gói vào | Miễn phí | Điểm mạnh |
|---|---|---|---|---|
| Multilogin | 11 USD (7,08 nếu trả năm) | 10 | 5 hồ sơ cloud | Proxy và phút mobile kèm gói, API, tới 10.000 hồ sơ |
| GoLogin | 9 USD (4,5 nếu trả năm) | 10–100 tùy chọn | 3 hồ sơ | Cloud browser, app Android, REST API |
| AdsPower | Báo giá theo nhu cầu | — | Có | RPA, phổ biến với thương mại điện tử |
| Dolphin{anty} | — | — | ~10 hồ sơ | Phổ biến với quảng cáo |
| Octo Browser | 29 € | 10 | Không | Chất lượng vân tay |
| Kameleo | ~29–59 € (nguồn mâu thuẫn) | — | — | Giả lập mobile |
| MoreLogin | ~9 USD | — | 2 hồ sơ | Rẻ, thu phí thành viên |
| Incogniton | ~30 USD | — | 10 hồ sơ | Gói miễn phí rộng |
| BitBrowser | ~10 USD | 50 (2 thành viên) | 10 hồ sơ | Chromium + Firefox, RPA, MCP, phân quyền |
| GPMLogin | ~125 USD trọn đời | không giới hạn | Thử 7 ngày | Server riêng, >2.000 app tự động |
| GenLogin | ~20 USD | 50 | 5 hồ sơ | Hai nhân, chợ mini-app |
| Hidemium | ~15 USD | 30 | 5 hồ sơ | AI Agent trong tự động hóa |
| Hidemyacc | ~10 USD | 5 | Thử 7 ngày | Kho proxy miễn phí |
| OmniLogin | ~9,9 USD | 10 | 2 hồ sơ | AI viết code, hoàn tiền 14 ngày |

Nguồn: [Multilogin](https://multilogin.com/pricing/) · [GoLogin](https://gologin.com/pricing/) ·
[BitBrowser — so sánh 6 trình duyệt VN](https://www.bitbrowser.net/vi/blog/6-antidetect-browser-comparison-vietnam) ·
[browserdigest](https://browserdigest.pages.dev/blog/best-antidetect-browsers-2026) ·
[Oxylabs](https://oxylabs.io/blog/adspower-vs-octobrowser) ·
[affninja — Kameleo](https://affninja.com/kameleo-pricing/) ·
[pixelscan](https://pixelscan.net/blog/best-free-antidetect-browsers/)
