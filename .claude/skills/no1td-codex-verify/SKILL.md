---
name: no1td-codex-verify
description: Dùng sau khi làm xong và tự kiểm một phần việc trong no1td-browser (mã, kế hoạch mốc, ADR), trước khi báo cáo hoàn thành, để Codex CLI kiểm tra độc lập ở chế độ chỉ đọc rồi đánh giá từng phát hiện.
---

# Kiểm tra độc lập bằng Codex CLI

Nguồn: `docs/KE_HOACH_TONG_THE.md` Phần 12 ("Cách chạy Codex"). Chạy sau bước tự kiểm (`npm test`).

## Lệnh mẫu
```bash
codex exec --skip-git-repo-check --sandbox read-only -C <thư mục dự án> -o <tệp-kết-quả> "<yêu cầu>" < /dev/null
```
- **Trên Windows thêm `-c 'windows.sandbox="unelevated"'`.** Thiếu nó, `read-only` từ chối cả lệnh đọc
  ("blocked by policy") và Codex không kiểm được gì (codex-cli 0.164.0, 19/11/2026). Kiểm tra tệp kết quả:
  nếu Codex nói không đọc được tệp thì lần chạy đó **không tính**.
- **PowerShell 5.1: yêu cầu không được chứa dấu nháy kép `"`** (dùng «» hoặc nháy đơn). PowerShell 5.1 không
  thoát nháy kép khi truyền cho chương trình ngoài, Codex báo `unexpected argument` và không chạy (19/11/2026).
- **Luôn có `< /dev/null`.** Thiếu nó, khi chạy nền Codex có thể đứng chờ đầu vào ("Reading additional input from stdin...") mãi không làm gì (đã gặp 18/11/2026).
- `<tệp-kết-quả>` đặt ngoài kho mã nguồn (thư mục tạm của phiên), không để lên git.
- `--sandbox read-only` là bắt buộc; không đổi sang chế độ ghi.
- Việc dài: chạy nền, chờ xong mới đọc kết quả.

## Nội dung yêu cầu
- Gồm: yêu cầu ban đầu của chủ dự án, phạm vi đã duyệt, các tệp thay đổi, tiêu chí nghiệm thu, và những
  điểm cần soi: **rò rỉ IP (WebRTC, DNS, QUIC, proxy chết), tách biệt hồ sơ, bí mật trên đĩa/log, IPC và
  API cục bộ, kiểm tra đầu vào, migration CSDL, chuỗi cung ứng (tải nhân, cập nhật), sai phạm vi, vi phạm
  danh sách "Không làm"**.
- Yêu cầu Codex phân mức: Nghiêm trọng / Quan trọng / Nhỏ, kèm tệp:dòng và tình huống gây lỗi cụ thể.
- **Không kèm kết luận hay nhận định của Claude** để giữ độc lập.
- Nội dung gửi tới OpenAI: **không đưa** cookie, mật khẩu proxy, token, thư mục dữ liệu hồ sơ thật,
  `.no1td-data/`, `.manual-data/`. Dùng dữ liệu giả.

## Xử lý kết quả
1. Đọc toàn bộ tệp kết quả, liệt kê từng phát hiện.
2. Với từng phát hiện, tự kiểm chứng: **có thật / không có thật / chưa rõ**, kèm lý do ngắn.
   Không sửa mù quáng, không bỏ qua mù quáng.
3. Sửa lỗi có thật trong phạm vi đã duyệt; ngoài phạm vi thì báo, không tự làm.
4. Chạy lại `npm test`, rồi cho Codex kiểm tra lại phần đã sửa nếu có lỗi nghiêm trọng.
5. Bất đồng về tính năng/đánh đổi: trình cả hai cho chủ dự án. Bất đồng về **bảo mật, rò rỉ, dữ liệu**:
   chọn phương án an toàn hơn.
6. Ghi tóm tắt vào Phụ lục A của kế hoạch tổng thể (kế hoạch) hoặc `TEST-RESULTS.md` (mã).

## Báo cáo trung thực (lời thường)
Nêu: Codex đã chạy hay không (lỗi công cụ thì nói rõ); số phát hiện; từng phát hiện thật hay không và đã
xử lý ra sao; **phần chưa kiểm tra lại** và lý do; lỗi còn tồn tại. Không viết "Codex đạt" khi chưa chạy
hoặc chưa đọc hết kết quả.
