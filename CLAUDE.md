# no1td Browser — quy tắc làm việc

Trình duyệt nhiều hồ sơ (Electron quản lý + Chromium riêng cho từng hồ sơ), Windows và macOS.
Chủ dự án **không đọc code**, chỉ duyệt tính năng và kết quả.
Nguồn sự thật: `docs/KE_HOACH_TONG_THE.md` (kế hoạch tổng thể), `docs/plans/` (kế hoạch từng mốc),
`docs/adr/` (quyết định kỹ thuật). Không chép lại ở đây; khi mâu thuẫn, dừng và hỏi.

## Giao tiếp
- Trả lời bằng tiếng Việt có dấu, lời thường. Nói rõ: bạn sẽ thấy gì, cách tự bấm thử, phần chưa làm,
  phần chưa kiểm tra được, lỗi còn tồn tại.
- Không đòi chủ dự án đọc code hay chọn kỹ thuật. Với bảo mật, rò rỉ IP, dữ liệu: chọn phương án an toàn hơn.
- Mật khẩu, token, mật khẩu proxy không bao giờ nhập vào khung chat; chủ dự án tự nhập.

## Quy trình bắt buộc (Phần 12 kế hoạch tổng thể)
1. Lập kế hoạch: mục tiêu, tệp ảnh hưởng, rủi ro, cách kiểm thử, phần không làm.
2. **Chờ chủ dự án duyệt rõ ràng.** Chưa duyệt thì không viết code. Xem skill `no1td-plan-first`.
3. Nhánh riêng, thay đổi nhỏ, **không làm ngoài phạm vi đã duyệt**.
4. Tự kiểm tra (`npm test` + kiểm thử của mốc) rồi **chạy Codex CLI độc lập ở chế độ chỉ đọc**
   (skill `no1td-codex-verify`) sau MỖI phần làm xong, xử lý từng phát hiện, báo cáo.
5. Chỉ commit, đẩy lên GitHub khi chủ dự án yêu cầu hoặc đã nghiệm thu.

## Lệnh kiểm tra (phải đạt hết trước khi báo xong)
`npm test` (gồm `test:node`, `test:electron`, `test:manager`) · `npm run check:electron-sqlite`

## Ràng buộc cứng
- Danh sách "Không làm" ở mục 4.3 kế hoạch tổng thể (captcha, đăng ký tài khoản hàng loạt, cookie đánh cắp…).
- Fail-closed: hồ sơ có proxy không bao giờ được kết nối thẳng.
- Không chèn JavaScript vào trang để giả vân tay.
- Không đưa lên git hoặc gửi cho Codex: cookie, mật khẩu proxy, token, thư mục dữ liệu hồ sơ thật.
- Phụ thuộc: ghim phiên bản chính xác, đã phát hành ít nhất 2 tuần; không tự nâng phiên bản.
- Cửa sổ web của hồ sơ: không preload, không IPC, sandbox + contextIsolation.

## Chọn model (Phần 13)
Haiku: việc cơ học · Sonnet: lập trình thường ngày · Opus: kiến trúc, proxy, vân tay, mã hóa, API,
cập nhật, gỡ lỗi khó, kế hoạch · Codex CLI: kiểm tra độc lập.

## Skill riêng (`.claude/skills/`)
`no1td-plan-first` · `no1td-codex-verify`
