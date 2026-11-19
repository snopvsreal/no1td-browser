# Chuẩn bị máy cho M2 (máy Windows và máy Mac)

Hướng dẫn cho chủ dự án, viết ở bước B1 của [kế hoạch M2](../plans/M2_THU_NGHIEM_KIEN_TRUC.md). Không cần đọc code.
Từ 18/11/2026 máy Windows vừa là máy phát triển vừa là **máy đo chính**; máy Mac là **máy đích bên ngoài**
(ghi lại địa chỉ IP nào thực sự kết nối tới nó, để chứng minh trình duyệt không lộ IP thật).

Nguyên tắc an toàn:
- Không gõ mật khẩu (Windows, Apple, proxy, GitHub) vào khung chat. Khi máy hỏi mật khẩu hoặc hiện hộp thoại
  "Cho phép thay đổi?" (UAC), **bạn tự xem và tự bấm**.
- Tệp cài `scripts\cai-dat-windows.ps1` **không cài phần mềm hệ thống, không đổi thiết lập Windows, tường lửa, mạng**,
  không cần mật khẩu hay quyền quản trị. Nó **có ghi**: gói của dự án (`node_modules\`), báo cáo máy (`.spike-data\`),
  dữ liệu kiểm thử (`.test-data\`), và bộ nhớ đệm của npm/Electron trong thư mục người dùng — đều là dữ liệu của dự án hoặc bộ nhớ đệm, xóa được; `npm ci` xóa và tạo lại `node_modules`.
- Báo cáo máy (có tên máy, tài khoản, địa chỉ mạng) nằm ở `.spike-data\` — thư mục này bị `.gitignore` chặn, không lên GitHub.
- Màn hình khi chạy tệp cài có **tên tài khoản Windows, tài khoản GitHub và đường dẫn thư mục**. Claude trong ứng dụng đọc
  trực tiếp trên máy này nên không cần chép gửi. Nếu muốn chép gửi ai khác, xóa những thông tin đó trước.

---

## 1. Máy Windows

### 1.1. Cài công cụ (một lần, bạn tự cài)
| Công cụ | Lấy ở đâu | Ghi chú |
|---|---|---|
| Git | https://git-scm.com/download/win | Cài mặc định |
| Node.js bản LTS (≥ 22.13) | https://nodejs.org | Cài mặc định, có kèm npm |
| GitHub CLI | https://cli.github.com | Sau khi cài: mở PowerShell, gõ `gh auth login`, đăng nhập tài khoản `snopvsreal` trên trình duyệt |
| Codex CLI | trong PowerShell: `npm install -g @openai/codex` rồi `codex login` | Dùng cho bước kiểm tra độc lập |
| Ứng dụng Claude (thẻ Code) | https://claude.ai/download | Mở thư mục dự án trong ứng dụng |

Máy đang dùng (19/11/2026) đã có đủ các công cụ trên.

### 1.2. Lấy dự án và chạy tệp cài
Đặt dự án ở **thư mục có đường dẫn ngắn (tối đa 80 ký tự)**. Đây là giới hạn thận trọng chọn cho bộ kiểm thử: kiểm thử
tạo thêm ~150 ký tự thư mục con, và Chromium không ghi được tệp ở đường dẫn quá dài (đo 19/11/2026: thư mục dự án
101 ký tự thì kiểm thử trượt, 26 và 35 ký tự thì chạy được). Thư mục dài hơn, tệp cài báo `[THIẾU]`.

Mở PowerShell (không cần "Run as administrator"). Lệnh `cd C:\` đưa dự án về `C:\no1td-browser` (đường dẫn ngắn):
```powershell
cd C:\
git clone https://github.com/snopvsreal/no1td-browser.git
cd no1td-browser
git switch m2-thu-nghiem
powershell -ExecutionPolicy Bypass -File scripts\cai-dat-windows.ps1 -KiemThu
```
`-ExecutionPolicy Bypass` chỉ áp cho lần chạy đó, không đổi thiết lập Windows. Chạy mất khoảng 3–5 phút
(lần đầu tải Electron ~100 MB). Hoặc nói với Claude: *"chạy tệp cài máy Windows"*.

**Bạn sẽ thấy** từng dòng `[ĐẠT]`, `[CHÚ Ý]`, `[THIẾU]`, rồi dòng cuối:
- `KẾT QUẢ: ĐẠT B1` — máy đủ điều kiện **và** mọi kiểm thử đạt. `CHÚ Ý` không chặn (VD nguồn điện chưa xác định,
  không có mạng dây), chỉ cần bạn kiểm lại và ghi nhận.
- `KẾT QUẢ: SẴN SÀNG, CHƯA KIỂM THỬ` — chạy thiếu `-KiemThu`; **chưa** phải B1 đạt.
- `KẾT QUẢ: THIẾU …` — sửa dòng `[THIẾU]` (cài công cụ ở bảng 1.1, chuyển dự án lên thư mục ngắn…) rồi chạy lại.
- `KẾT QUẢ: … KIỂM THỬ KHÔNG ĐẠT` — nói với Claude trong ứng dụng; Claude đọc kết quả trên máy.

Các chế độ khác: `-ChiKiemTra` (không cài gì; vẫn ghi báo cáo `.spike-data\may-windows.json`) · không có `-KiemThu`
(cài nhưng không chạy kiểm thử).

### 1.3. Điều kiện cố định khi đo (kế hoạch M2 mục 4.2)
Áp dụng cho mọi phép đo nghiệm thu từ B3 trở đi:
- Cắm điện. Máy này: Windows không thấy pin nên tệp cài **không biết** máy có đang cắm điện — bạn tự kiểm mỗi buổi đo.
- Mạng: dây nếu có; máy này đang dùng **Wi-Fi** (card USB Ugreen), không thấy mạng dây — được phép, đã ghi vào cấu hình.
- Đóng ứng dụng khác (trình duyệt, game, đồng bộ đám mây…); không cập nhật Windows giữa buổi đo.
- Không đổi phần cứng / phiên bản Windows sau khi đã xác nhận cấu hình (mục 3). Nếu đổi, báo Claude: số đo phải làm lại.

---

## 2. Máy Mac (máy đích bên ngoài)

Mac **không** chạy trình duyệt trong M2 (trừ bước B9). Ở các bước B2–B8 Mac chỉ chạy "máy đích": một chương trình nhỏ
lắng nghe và ghi lại ai kết nối tới. Chương trình này được viết ở bước B2; bây giờ chỉ cần chuẩn bị:

1. Mac và máy Windows **cùng mạng nhà** (cùng Wi-Fi/router). Không dùng VPN trên cả hai máy khi đo.
2. Cài Node.js bản LTS (≥ 22.13) từ https://nodejs.org và Git (Mac sẽ hỏi cài "Command Line Tools" — bấm Cài).
3. Lấy dự án:
   ```bash
   git clone https://github.com/snopvsreal/no1td-browser.git
   cd no1td-browser
   git switch m2-thu-nghiem
   ```
4. Khi chạy máy đích lần đầu (từ B2), macOS sẽ hỏi *"Cho phép node nhận kết nối đến?"* — bấm **Cho phép**.
   Đây là quyền cho chương trình máy đích, không đổi tường lửa cho ứng dụng khác.
5. Cắm sạc Mac và tắt chế độ ngủ trong buổi đo (Cài đặt hệ thống → Màn hình khóa / Pin).

Cấu hình Mac đã ghi ở kế hoạch M2 mục 4.2 (MacBook Air M1, 8 GB RAM, macOS 27.2).

---

## 3. Xác nhận cấu hình (cuối B1)

Kế hoạch M2 yêu cầu bạn **xác nhận cấu hình máy Windows** trước mọi phép đo nghiệm thu. Cách kiểm:
1. Mở **Settings → System → About** trên máy Windows; so với dòng "Windows" ở bảng mục 4.2 của kế hoạch M2:
   - [ ] Máy: Dell G5 5590
   - [ ] CPU: Intel Core i5-8300H
   - [ ] RAM lắp đặt ("Installed RAM"): 8 GB
   - [ ] Windows: Windows 10 IoT Enterprise LTSC, phiên bản 21H2 (build 19044)
2. Ổ đĩa: mở **Device Manager → Disk drives** (bấm chuột phải nút Start → Device Manager): có "BC501 NVMe SK hynix 128GB" (SSD, là ổ C chứa dự án) và "TOSHIBA MQ04ABF100" (HDD 1 TB).
3. Mạng: máy đang nối Wi-Fi qua card USB Ugreen, **không cắm dây mạng**; Mac và máy này cùng mạng nhà.
4. Nguồn: máy sẽ được cắm điện trong mọi buổi đo.
5. Trả lời Claude: "đúng" hoặc chỉ ra chỗ sai. Sau khi xác nhận, ngưỡng và N (**N = 15** hồ sơ đồng thời vì máy có
   dưới 16 GB RAM) không đổi nữa.

---

## 4. Sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| "running scripts is disabled on this system" | Windows chặn chạy tệp `.ps1` | Chạy đúng lệnh có `-ExecutionPolicy Bypass` ở mục 1.2 |
| Kiểm thử Electron báo thiếu `electron.exe` | Electron 45 **không tự tải** khi `npm install`/`npm ci` | Chạy tệp cài (mục 1.2), hoặc `node node_modules\electron\install.js` |
| Kiểm thử báo "Đường dẫn thư mục dự án dài … ký tự", hoặc lỗi IndexedDB "Unable to create writable file" | Dự án nằm ở thư mục quá sâu | Chuyển dự án lên thư mục ngắn (mục 1.2) |
| App hoặc kiểm thử báo cổng 47321 đang bận | Đang có một cửa sổ no1td khác chạy | Đóng cửa sổ no1td kia rồi chạy lại |
| Codex trả lời "không đọc được tệp", "blocked by policy" | Chế độ chỉ đọc của Codex trên Windows | Thêm `-c 'windows.sandbox="unelevated"'` (Claude đã làm sẵn) |
| Codex báo `unexpected argument` | Yêu cầu có dấu nháy kép, PowerShell 5.1 làm vỡ | Claude dùng «» thay cho nháy kép |
| Chữ tiếng Việt bị lỗi trong cửa sổ PowerShell | Bảng mã hiển thị của PowerShell 5.1 | Chỉ là hiển thị; tệp và kết quả vẫn đúng |
