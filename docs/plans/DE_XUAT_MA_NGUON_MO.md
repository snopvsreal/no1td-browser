# Đề xuất: no1td là phần mềm mã nguồn mở, miễn phí (không bán)

Trạng thái: **ĐÃ DUYỆT 20/11/2026** — hướng mã nguồn mở, miễn phí; giấy phép tạm **Apache-2.0** (chốt sau P1); công khai **sau M2** bằng kho
mới. Câu 4 (M11) và 5 (kinh phí, trực vá) chưa quyết. Kho hiện vẫn riêng tư, **chưa công khai gì**.
Nguồn yêu cầu: chủ dự án (20/11/2026): "no1td là sản phẩm mã nguồn mở, free chứ không phải để bán".

## 1. Thay đổi so với kế hoạch tổng thể

| Phần kế hoạch | Hiện tại | Khi mã nguồn mở, miễn phí |
|---|---|---|
| Định vị (Phần 2) | Bán gói tháng/trọn đời, cạnh tranh giá | Miễn phí; cạnh tranh bằng **không rò rỉ đo được, minh bạch, ổn định, tiếng Việt** |
| Bản quyền B01–B04, mốc M9, cổng P3 | Tài khoản, thanh toán VND, gói miễn phí 5 hồ sơ, ngoại tuyến 7 ngày | **Bỏ hết**. Không máy chủ bản quyền, không thanh toán, không giới hạn số hồ sơ |
| Đe dọa T13 (bẻ khóa bản quyền) | Có | Bỏ |
| D4 (mô hình bán), D5 (bán kèm proxy) | Cả hai / chưa | Bỏ |
| P2 dữ liệu cá nhân | Tài khoản, IP, thanh toán, báo lỗi | **Vẫn cần.** Bớt tài khoản/thanh toán, nhưng còn: dữ liệu hồ sơ cục bộ, nhật ký, báo lỗi tự nguyện, issue/đóng góp trên GitHub, tải bản cập nhật (máy chủ thấy IP), proxy, máy chủ nhóm tự đặt. P2 phải có **bản đồ dữ liệu sau thay đổi** (dữ liệu nào, ai nhận, vai trò) và ý kiến chuyên môn; không kết luận nghĩa vụ chỉ từ việc miễn phí |
| Làm việc nhóm M11 (G01–G04) | Máy chủ đồng bộ của no1td | Người dùng **tự đặt máy chủ** (như ShardBrowser) hoặc chia sẻ bằng tệp mã hóa; no1td không vận hành máy chủ |
| P1 (giấy phép nhân) | Trước M3 | **Vẫn cần** và thêm: **danh mục giấy phép** của mã dự án, bản vá, Electron, Chromium (nhiều thành phần bên thứ ba, mỗi cái có nghĩa vụ thông báo riêng) và mọi phụ thuộc; quyền của người đóng góp; thông báo và mã nguồn phải kèm khi phân phối; tên/nhãn hiệu; codec (tắt H.264/AAC giảm rủi ro nhưng không tự làm bản phân phối "sạch" — cần ý kiến chuyên môn, và công bố trang/media không chạy) |
| Ký mã (Phần 16) | Apple ~99 USD/năm, chứng thư Windows | Vẫn nên có (Windows SmartScreen, macOS Gatekeeper chặn bản không ký). Có chương trình ký mã miễn phí cho dự án mã nguồn mở (VD SignPath Foundation) — phải nộp đơn, kiểm ở P1 |
| Danh sách "Không làm" (4.3) | Có | **Giữ nguyên**; ghi trong README và điều khoản |

Thứ tự còn lại (cổng M2 chỉ qua sau khi đo đủ trên nhân được đề xuất — xem `DE_XUAT_VAN_TAY_SAU_SOM.md` mục 2): `M2 (gồm M2-N nếu duyệt, B8 đo đủ, P1) → cổng M2 → M3 → M4 → M5 → (M5b) → P2 → Nội bộ → M6 → M7 → M8 → ★ Beta → ★ Phát hành mở`
(bỏ M9, P3). **Beta vẫn bắt buộc** (5–20 người, khoảng 4 tuần, điều kiện dừng khi rò IP hoặc mất dữ liệu như kế hoạch gốc); tiêu chí về
bản quyền thay bằng tiêu chí phù hợp; không có báo lỗi tự động nên cần kênh báo lỗi tự nguyện đủ để đếm sự cố. Bỏ M9/P3 bớt việc,
nhưng thêm việc mới (rà công khai, danh mục giấy phép, quản lý đóng góp, bảo trì) — **chưa ước lượng được mức ngắn đi**; ước lượng lại khi
cập nhật kế hoạch tổng thể.

## 2. Giấy phép mã nguồn — cần chủ dự án chọn

| Giấy phép | Ý nghĩa | Ghi chú |
|---|---|---|
| **Apache-2.0** (đề xuất sơ bộ) | Ai cũng được dùng, sửa, phân phối, bán lại, kể cả trong sản phẩm đóng mã; phải giữ thông báo; có điều khoản cấp quyền bằng sáng chế | Phổ biến; tương thích với các thành phần cụ thể phải kiểm ở P1 (không kết luận trước) |
| MIT | Như trên, ngắn hơn, không có điều khoản bằng sáng chế | ShardBrowser dùng MIT |
| GPL-3.0 | Được dùng, sửa, bán; **khi phân phối** bản sửa đổi (hoặc sản phẩm gộp thuộc phạm vi) cho ai thì phải cung cấp mã nguồn tương ứng **cho người nhận** theo cùng giấy phép. Sửa để dùng riêng, không phân phối, thì không bắt buộc công khai | Giữ các bản phái sinh được phân phối ở dạng mở; một số thư viện có thể không tương thích — kiểm ở P1 |

Không giấy phép nào ngăn được người khác dùng sai mục đích hay tạo bản biến thể bỏ giới hạn; danh sách "Không làm" chỉ ràng buộc chính dự
án no1td. Giấy phép chọn **sau** khi rà P1 sơ bộ.

## 3. Việc BẮT BUỘC trước khi công khai kho mã (kho hiện ở chế độ riêng tư)

1. **Rà toàn bộ lịch sử git** tìm bí mật và thông tin cá nhân: mật khẩu, token, cookie, địa chỉ IP thật, đường dẫn máy, tên/email.
   Lịch sử commit hiện ghi **email cá nhân** của chủ dự án. Tài liệu và kiểm thử có địa chỉ mạng nội bộ 192.168.1.x (riêng tư, rủi ro
   thấp nhưng nên thay bằng địa chỉ mẫu).
2. Đề xuất: **tạo kho công khai MỚI** từ trạng thái mã đã rà (không mang lịch sử cũ), đặt email commit ẩn của GitHub
   (`…@users.noreply.github.com`). Kho cũ giữ riêng tư làm lưu trữ.
3. Thêm: `LICENSE`, `README` (mục đích, giới hạn, "Không làm", không hứa "không thể phát hiện"), `SECURITY.md` (cách báo lỗ hổng),
   chính sách đóng góp.
4. **Cổng công khai** (Codex kiểm độc lập): lập **danh sách chính xác tệp sẽ công khai**; rà nội dung VÀ metadata (ảnh, log, fixture,
   tài liệu, cấu hình) bằng công cụ quét bí mật + người xem; kiểm cả tệp bị .gitignore nhưng bị chép nhầm, artifact CI, bản phát hành;
   bí mật nào lộ thì thay/thu hồi trước; kiểm quyền dùng nội dung của bên thứ ba. Thư mục `.spike-data`, `.spike-secrets`, `.no1td-data`,
   `.manual-data` không bao giờ lên git, nhưng vẫn kiểm lại rằng không có gì từ đó lọt vào danh sách công khai.
5. **Công khai là việc không đảo ngược được** (mã đã công khai có thể bị sao chép ngay): Claude chỉ chuẩn bị; **chủ dự án tự bấm công
   khai** sau khi xem lại.

## 4. Ai chịu chi phí khi miễn phí

- Máy build Chromium đám mây (nếu duyệt nhân tự vá — xem `DE_XUAT_VAN_TAY_SAU_SOM.md`), ký mã macOS (~99 USD/năm), tên miền/trang web
  (tùy chọn): **chủ dự án tự chi** hoặc nhận tài trợ (GitHub Sponsors, Open Collective — tùy chọn, quyết sau).
- Công cập nhật Chromium mỗi ~4 tuần và bản vá bảo mật vẫn là chi phí lớn nhất; mã nguồn mở có thể có người đóng góp nhưng **không nên
  tính vào kế hoạch**.

## 5. Rủi ro riêng của mã nguồn mở

| Rủi ro | Mức | Giảm |
|---|---|---|
| Lộ bí mật/thông tin cá nhân trong lịch sử | Cao | Mục 3: kho mới, rà trước, chủ dự án xem lại |
| Người dùng sai mục đích (nuôi tài khoản, lừa đảo) | Trung bình | Không làm tính năng trong 4.3; README nêu rõ; không hỗ trợ trường hợp vi phạm |
| Bản giả mạo chứa mã độc mang tên no1td | Trung bình | Bản phát hành chính thức ký mã + manifest ký (N01, T9); trang tải duy nhất ghi trong README |
| Đối thủ chép mã | Thấp | Chấp nhận (đó là bản chất mã nguồn mở) |
| Báo cáo lỗ hổng công khai trước khi vá | Trung bình | `SECURITY.md` hướng dẫn báo riêng |

## 6. Không làm trong đề xuất này

- Không công khai kho, không đổi chế độ kho, không xóa lịch sử, không tạo kho mới — chỉ khi chủ dự án duyệt và tự bấm công khai.
- Không đổi phần đo B4e đang làm; không viết mã cho phần này trước khi duyệt.

## 7. Cần chủ dự án quyết

1. Duyệt chuyển sang **mã nguồn mở, miễn phí**, bỏ M9 / P3 / B01–B04 / T13 / D4 / D5?
2. Chọn giấy phép: **Apache-2.0** (đề xuất), MIT hay GPL-3.0?
3. Đồng ý cách công khai: kho **mới** không mang lịch sử cũ, email commit ẩn; công khai **sau** khi M2 xong (đề xuất) hay ngay?
4. Làm việc nhóm (M11), chọn một: (a) người dùng **tự đặt máy chủ** đồng bộ (như ShardBrowser); (b) chia sẻ bằng **tệp mã hóa** gửi tay,
   không máy chủ; (c) bỏ hẳn. Mỗi cách có mô hình khóa, thu hồi, xung đột khác nhau; cách nào cũng giữ cổng thiết kế khóa và kiểm thử T14.
5. Ai chịu kinh phí (máy build, ký mã), ai trực vá lỗi, điều kiện ngừng hỗ trợ — xem `DE_XUAT_VAN_TAY_SAU_SOM.md` mục 11.

Model: Opus (kế hoạch, rà bí mật, pháp lý sơ bộ). Codex CLI kiểm độc lập đề xuất này và kết quả rà bí mật trước khi công khai.
