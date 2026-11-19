# Bàn giao sang máy Windows — 18/11/2026

Dành cho chủ dự án và cho Claude trên máy Windows. Khi mở dự án lần đầu trên Windows, nói với Claude:
*"Đây là máy Windows, đọc docs/BAN_GIAO_WINDOWS.md, CLAUDE.md và docs/KE_HOACH_TONG_THE.md trước khi làm gì."*

## Quyết định của chủ dự án (18/11/2026)
- **Từ nay làm trên máy Windows**, làm lại quá trình từ đầu trên Windows.
- **Chỉ đẩy kế hoạch lên GitHub, không đẩy code** cho tới khi chủ dự án nói khác.
- D1: M2 là đợt thử nghiệm có quyền dừng (đã duyệt). D2: ưu tiên Windows (đã duyệt).

## Cập nhật 19/11/2026 (trên máy Windows)
- Đã clone, `npm test` đạt trên Windows (33/33, 66/66, 29/29) sau khi sửa lỗi dọn thư mục tạm của test Node
  (commit `460e57c` lên `main` theo yêu cầu rõ của chủ dự án).
- Chủ dự án quyết **giữ mã M0–M1 cũ** (mục 1 dưới đã xong).
- Kế hoạch M2 **đã duyệt** (M2-0, 1, 4, 5; M2-2 chưa mua proxy; Mac vẫn là máy đích). Làm trên nhánh `m2-thu-nghiem`,
  được đẩy nhánh này lên GitHub; không hợp nhất vào `main` trước nghiệm thu.

## Trạng thái tài liệu
| Tài liệu | Trạng thái |
|---|---|
| `docs/KE_HOACH_TONG_THE.md` | v1.4, Codex kiểm 4 lần, không còn vấn đề nghiêm trọng. D1, D2 đã ghi. Còn chờ trả lời D3–D9 (Phần 17) |
| `docs/plans/M2_THU_NGHIEM_KIEN_TRUC.md` | v2.0, Codex kiểm 10 lần, lần 10 không còn vấn đề nghiêm trọng. **CHỜ DUYỆT** các câu M2-0 đến M2-5 (mục 9). Chưa có code M2 |
| `CLAUDE.md`, `.claude/skills/` | Quy tắc làm việc, quy trình lập kế hoạch và kiểm tra bằng Codex |

## Những điều cần biết khi làm lại trên Windows
1. **Mã M0–M1 cũ trên GitHub:** chờ chủ dự án quyết giữ hay làm lại (xem câu hỏi gửi chủ dự án ngày 18/11/2026). Không tự xóa.
   Nếu làm lại từ đầu: M0, M1 trong kế hoạch tổng thể phải được đánh dấu "làm lại trên Windows", và mọi kết quả kiểm thử cũ
   (macOS) không còn dùng làm bằng chứng.
2. **Codex CLI** phải được cài và đăng nhập trên Windows. Khi chạy nền, luôn đóng đầu vào, nếu không Codex đứng chờ mãi:
   - PowerShell: `$null | codex exec --skip-git-repo-check --sandbox read-only -C <thư mục> -o <tệp kết quả> "<yêu cầu>"`
   - Git Bash: thêm `< /dev/null` ở cuối lệnh.
   - **Bắt buộc thêm `-c 'windows.sandbox="unelevated"'`** (codex-cli 0.164.0, 19/11/2026): thiếu nó, chế độ
     `read-only` trên Windows từ chối **mọi** lệnh, kể cả lệnh đọc ("blocked by policy"), và Codex trả lời là không kiểm được gì.
     Cờ này chỉ áp cho lần chạy đó, không sửa `~/.codex/config.toml`.
3. **Kế hoạch M2 viết khi máy phát triển là Mac.** Khi làm trên Windows: máy Windows vừa là máy phát triển vừa là máy đo chính;
   máy Mac vẫn làm "máy đích bên ngoài" (mục 3, Phụ lục B). Nếu không dùng Mac nữa, phải sửa kế hoạch M2 (cần một máy thứ hai
   làm máy đích) và cho Codex kiểm lại trước khi duyệt.
4. Cấu hình máy Mac đã ghi ở M2 mục 4.2. Cấu hình máy Windows: Claude trên Windows tự đọc và ghi vào 4.2, chủ dự án xác nhận.
5. Thư mục dữ liệu thử (`.test-data/`, `.no1td-data/`) không có trên GitHub; tạo lại khi chạy.

## Cài đặt tối thiểu trên Windows
Git, GitHub CLI (`gh auth login` với tài khoản `snopvsreal`), Node.js ≥ 22.13, ứng dụng Claude (thẻ Code), Codex CLI.
Sau đó: `git clone https://github.com/snopvsreal/no1td-browser.git` và mở thư mục này trong ứng dụng Claude.
