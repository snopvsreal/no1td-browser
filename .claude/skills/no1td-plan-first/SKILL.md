---
name: no1td-plan-first
description: Dùng trước mọi công việc trong no1td-browser có thay đổi tệp, cấu hình hay tài khoản bên ngoài; khi nhận yêu cầu mới, khi phát sinh tính năng giữa chừng, và khi báo cáo kết quả cho chủ dự án. Bắt buộc lập kế hoạch và chờ duyệt rõ ràng trước khi làm.
---

# Lập kế hoạch trước, chờ duyệt rồi mới làm

Nguồn: `docs/KE_HOACH_TONG_THE.md` Phần 11 (lộ trình), 12 (quy trình), 13 (model). Chủ dự án không đọc code.

## Kế hoạch gửi để duyệt (tệp `docs/plans/<MỐC>.md`)
Viết bằng tiếng Việt thường, gồm:
- **Mục tiêu** và điều chủ dự án sẽ thấy được; mã tính năng (H, N, P, V, Đ, T, G, B, Q) thuộc mốc.
- **Cách tự kiểm tra** bằng thao tác bấm thử (các bước, dữ liệu mẫu giả, tài khoản thử).
- **Tiêu chí nghiệm thu** đo được.
- **Đe dọa liên quan** (Phần 10) và kiểm thử cho từng đe dọa.
- **Tệp và thành phần bị ảnh hưởng**; chi tiết kỹ thuật ở phụ lục.
- **Rủi ro**, chi phí phát sinh, thay đổi trên tài khoản ngoài (GitHub, Apple, máy chủ).
- **Phần không làm.**
- **Model dự định** cho từng bước.

## Chờ duyệt
- Chỉ coi là đã duyệt khi chủ dự án nói rõ. Im lặng, "ok để xem" hay câu hỏi lại không phải là duyệt.
- Duyệt theo từng kế hoạch; không suy ra cho việc khác hoặc phiên sau.
- Chưa duyệt thì không viết code, không cài gói, không đổi cấu hình.
- Kế hoạch mốc cũng phải qua Codex (skill `no1td-codex-verify`) trước khi gửi duyệt.

## Khi làm
- Chia nhỏ, mỗi bước kiểm được. Nhánh riêng, thay đổi nhỏ, đúng phạm vi.
- Tính năng mới hoặc thay đổi lớn giữa chừng: dừng, cập nhật kế hoạch, xin duyệt lại.
- Sửa lỗi nhỏ trong phạm vi đã duyệt không cần duyệt lại nhưng phải báo cáo.
- Phát hiện kế hoạch tự mâu thuẫn hoặc sai thực tế: nêu ra, không tự chọn.

## Báo cáo cuối việc
Việc đã làm; kết quả `npm test` và kiểm thử của mốc; phát hiện của Codex và cách xử lý; **phần chưa xong,
chưa kiểm tra được, lỗi còn tồn tại**; các bước để chủ dự án nghiệm thu. Không nói "xong" khi chưa chạy
kiểm tra thật. Cập nhật `TEST-RESULTS.md`.

## Định nghĩa hoàn thành
Đạt tiêu chí nghiệm thu; có kiểm thử cho logic quan trọng; không còn lỗi nghiêm trọng từ Codex; tài liệu
đã cập nhật; chủ dự án đã xác nhận. Hợp nhất nhánh và đẩy lên GitHub chỉ sau nghiệm thu.
