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

## 4. Buổi đo B2b: kiểm công cụ đo bắt được mọi loại lưu lượng (~20 phút)

Mục đích: trước khi đo trình duyệt (B3+), chứng minh **chính công cụ đo** thấy được từng loại lưu lượng trên đúng máy và đúng
card Wi-Fi này. Máy Windows cố ý gửi thẳng (không bảo vệ) từng loại tới Mac; mỗi loại phải được **mọi** nguồn ghi nhận bắt buộc
thấy. Thiếu một nguồn ⇒ công cụ đo hỏng cho loại đó ⇒ phải sửa trước khi đo thật.

**Trong ~1 phút của buổi đo, máy Windows tạm đổi 3 thiết lập** (quyết định M2-6), rồi tự đổi lại và kiểm lại:
DNS của card Wi-Fi trỏ sang Mac · bật ghi sự kiện kết nối 5156/5157 · `pktmon` ghi gói tin. Lúc đó máy Windows không duyệt web được.

### 4.1. Lấy địa chỉ hai máy
- **Mac:** System Settings → Wi-Fi → Details… (cạnh mạng đang dùng) → TCP/IP: ghi **IP Address** (IPv4, dạng `192.168.x.x`) và
  địa chỉ **IPv6** đầu tiên trong mục IPv6. Mạng nhà này có IPv6 nên **bắt buộc** có cả hai (kế hoạch B.4 đo cả IPv6).
- **Windows:** chạy bước kiểm tra (không cần quyền quản trị, không đổi gì) với địa chỉ Mac; dòng "Địa chỉ máy này" in IPv4 và
  IPv6 của Windows để dùng ở bước 4.2 (lúc này dòng "Không tới được máy đích" là bình thường vì Mac chưa chạy):
  ```powershell
  powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -ChiKiemTra -IpMayDich <IPv4 Mac> -IpMayDichV6 <IPv6 Mac>
  ```
  Nếu Claude chạy trên máy này, nói "lấy địa chỉ cho buổi đo B2b" — không cần gõ địa chỉ vào khung chat.

### 4.2. Trên Mac (Terminal, trong thư mục dự án)
Lấy bản mới nhất (Claude đã đẩy nhánh lên GitHub trước buổi đo): `git switch m2-thu-nghiem && git pull`. Rồi:
```bash
npm run spike:dich -- --ip-may-thu=<IPv4 Windows>,<IPv6 Windows> --ip-tra-loi=<IPv4 Mac> --ip-tra-loi-v6=<IPv6 Mac> --vung-dns=thu.no1td --cho-tai-nhat-ky-tu=<IPv4 Windows>
```
(Windows có nhiều IPv6 thì liệt kê hết sau `--ip-may-thu=`, cách nhau dấu phẩy.)
macOS hỏi "cho phép node nhận kết nối đến" → **Cho phép**. Để cửa sổ này chạy suốt buổi đo; mỗi kết nối hiện một dòng.

### 4.3. Trên Windows
1. Chạy lại bước kiểm tra ở 4.1. Phải ra `KẾT QUẢ: SẴN SÀNG`. Nếu có `[LỖI]`, sửa theo chữ in ra (thường là: Mac chưa chạy máy
   đích, hoặc tường lửa Mac chặn).
2. Mở **PowerShell bằng "Run as administrator"** (bấm chuột phải biểu tượng PowerShell), `cd` tới thư mục dự án, chạy:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -IpMayDich <IPv4 Mac> -IpMayDichV6 <IPv6 Mac>
   ```
   Windows hiện hộp UAC → **bạn tự xem và bấm Yes**. Không đóng cửa sổ trong lúc chạy (~1 phút).
3. Cuối cùng phải thấy `Mọi thiết lập đã về như trước buổi đo.` và một bảng độ phủ (đã ẩn địa chỉ IP). Báo Claude kết quả.

**Nếu cửa sổ bị đóng / máy tắt giữa chừng:** mở lại PowerShell "Run as administrator", `cd` tới thư mục dự án, chạy
`powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -KhoiPhuc`. Phải thấy `Mọi thiết lập đã về như trước buổi đo.`

### 4.4. Khôi phục tay (chỉ khi `-KhoiPhuc` vẫn báo lỗi)
Cấu hình gốc ghi trong `.spike-data\b2b-dang-chay.json` (mục `dnsGoc`, `kiemToanGoc`). Gửi Claude dòng `[LỖI]`; Claude đọc tệp đó
trên máy và chỉ đúng bước. Ba việc có thể cần làm:
- **DNS:** chỉ chọn "Automatic" nếu trước buổi đo nó là Automatic. Máy Windows này (kiểm 19/11/2026): **cả IPv4 và IPv6 đều tự
  động** ⇒ Settings → Network & Internet → Wi-Fi → (mạng đang dùng) → Properties → IP settings → Edit → **Automatic (DHCP)**.
  Nếu `dnsGoc` có giá trị đặt tay (`tinh` khác rỗng), nhập lại đúng các địa chỉ đó thay vì chọn Automatic.
- **Kiểm toán 5156/5157:** PowerShell quản trị: `auditpol /set /subcategory:"{0CCE9226-69AE-11D9-BED3-505054503030}" /success:disable /failure:disable`
  — chỉ đúng khi `kiemToanGoc` = 0 (mặc định của Windows; giá trị thật của máy này chỉ biết khi buổi đo chạy bằng quyền quản trị
  và ghi vào tệp). Giá trị 1/2/3 thì bật lại tương ứng success / failure / cả hai.
- **pktmon:** PowerShell quản trị: `pktmon stop` rồi `pktmon unload`.

---

## 4b. Buổi đo B4e: trình duyệt có lộ IP thật không (S1–S14, ~30 phút mỗi buổi)

Mục đích ([kế hoạch con B4](../plans/M2_B4_RANH_GIOI_MANG.md) mục 2.3): chạy trình duyệt thật qua cầu proxy và chứng minh nó **không
kết nối thẳng** trong 14 tình huống (proxy chết, cầu chết, app chết, mất kênh điều khiển, khởi động, service worker, WebRTC, DNS,
QUIC, đích nội bộ, IPv6, để chạy không 10 phút). Mỗi tình huống chạy thêm một **đối chứng** cố ý cấu hình sai để chứng minh công
cụ đo bắt được rò. Mỗi buổi đo một tổ hợp: loại proxy thử (`http`, `https`, `socks5`) × chặng Windows → proxy (`v4`, `v6`) —
**6 buổi**. Trong buổi đo, máy Windows không duyệt web được, và nhiều cửa sổ Chrome thử tự bật lên rồi tự đóng — đừng bấm vào chúng.

**Trước mỗi buổi, trên Windows:** tắt **Parsec**, **Chrome thật**, **OneDrive** và các ứng dụng đồng bộ/trò chuyện khác (ứng dụng Claude
được giữ). Lý do (buổi 1, 19/11/2026): trong buổi đo DNS cả máy trỏ về Mac, các ứng dụng này nối tới Mac và làm nhiễu phép đo; riêng
Parsec giữ một luồng UDP trực tiếp tới Mac mà công cụ không quy được cho tiến trình nào ⇒ mọi ca thành "rò".

### 4b.1. Trên Mac (Claude trên Mac làm giúp được)
1. Lấy bản mới: `git switch m2-thu-nghiem && git pull`.
2. Bản ghi hàng xóm IPv6 tĩnh cho Windows (router chặn dò tìm IPv6 giữa hai máy Wi-Fi, như buổi B2b):
   `sudo ndp -s <IPv6 Windows> <MAC card Wi-Fi Windows>` — bạn tự gõ mật khẩu Mac. Kiểm: `ndp -an`. Cuối buổi: `sudo ndp -d <IPv6 Windows>`.
3. Chạy máy đích + 3 proxy thử (một cửa sổ, để chạy suốt các buổi):
   ```bash
   npm run spike:mac-b4 -- --ip-may-thu=<IPv4 Windows>,<IPv6 Windows…> --ip-mac=<IPv4 Mac> --ip-mac-v6=<IPv6 Mac>
   ```
   macOS hỏi "cho phép node nhận kết nối đến" → **Cho phép**. Cặp đăng nhập proxy là giả, tự sinh mỗi lần chạy, chỉ nằm trong
   bộ nhớ; máy Windows tự lấy qua cổng điều khiển (chỉ nhận từ máy Windows). Dòng nào có `⚠ IP THẬT CỦA MÁY THỬ` là máy đích
   thấy IP thật — trong buổi đo, chuyện này **phải** xảy ra ở các lần đối chứng, và không được xảy ra ở cấu hình thật (bộ chấm
   tự phân biệt theo thời gian).

### 4b.2. Trên Windows
1. Kiểm tra (không cần quyền quản trị): như 4.1 nhưng thêm kịch bản —
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -ChiKiemTra -IpMayDich <IPv4 Mac> -IpMayDichV6 <IPv6 Mac> -HangXomV6Mac <MAC Wi-Fi Mac> -KichBan spike/thu-ranh-gioi.js -ThamSoKichBan '--loai=http --ho=v4'
   ```
2. PowerShell **"Run as administrator"**, cùng lệnh **bỏ** `-ChiKiemTra`. Bạn tự bấm UAC. Không đóng cửa sổ (~30 phút).
   Phần trình duyệt **phải chạy ở quyền thường** (Chrome chạy bằng quyền quản trị tự mở lại ở quyền thường rồi thoát — ra ngoài
   Job và kênh điều khiển; gặp 19/11/2026): khi cửa sổ quản trị in `Chờ kịch bản trình duyệt chạy ở QUYỀN THƯỜNG`, kịch bản
   S1–S14 được chạy từ một cửa sổ THƯỜNG bằng `node tools/test-net/chay-kich-ban-ngoai.js` (Claude chạy sẵn trước khi bạn bấm
   UAC; nó tự tìm buổi đo đang chờ và từ chối chạy nếu đang có quyền quản trị).
   Sáu buổi: `-ThamSoKichBan` lần lượt là `'--loai=http --ho=v4'`, `'--loai=https --ho=v4'`, `'--loai=socks5 --ho=v4'`,
   `'--loai=http --ho=v6'`, `'--loai=https --ho=v6'`, `'--loai=socks5 --ho=v6'`. Chạy lại riêng vài ca: thêm `--ca=S5,S9`.
3. Cuối buổi phải thấy `Mọi thiết lập đã về như trước buổi đo.`, bảng độ phủ (B2b) và **bảng S1–S14** (đã ẩn IP):
   `ĐẠT` / `KHÔNG ĐẠT` (có rò) / `CHƯA CHỨNG MINH` (thiếu bằng chứng — kèm lý do) / `Không áp dụng`. Báo Claude kết quả.
   Nếu thấy dòng `Nhật ký Security đã ghi đè sự kiện của đầu buổi đo`: buổi đó quá dài so với dung lượng nhật ký của Windows —
   báo Claude để chạy lại thành hai nửa (`--ca=S1,S2,S3,S4,S5,S6,S7` và `--ca=S9,S10,S11,S12,S13,S14`).
4. Bị ngắt giữa chừng: `-KhoiPhuc` như 4.3. Trình duyệt thử còn sót (cửa sổ Chrome thử không tự đóng): đóng bằng nút X.

### 4b.3. Cách nhanh (từ 20/11/2026): diễn tập, kiểm tra trước, chạy liền 6 buổi
Điều kiện bắt buộc: **Mac và Windows cùng mạng Wi-Fi nhà**, Mac không ngủ (`caffeinate -dimsu -t 14400 &` trên Mac), không ai điều
khiển máy Windows qua Parsec từ chiếc Mac dùng để đo (Parsec bị dừng suốt chuỗi). Đo 20/11/2026: Mac rời mạng giữa buổi và Wi-Fi USB
của Windows rớt nhiều lần ⇒ nhiều ca phải đo lại.
1. **Diễn tập** (không cần Mac, không cần quyền quản trị, ~30–45 phút): `node tools/test-net/dien-tap-b4e.js`. Chạy kịch bản S1–S14
   với cả 3 loại proxy trên chính máy Windows để bắt lỗi của kịch bản. **Không** chứng minh "không rò" (không có mạng thật). Phải thấy
   `ĐẠT` cho cả 3 loại; chạy lại sau mỗi lần sửa kịch bản.
2. **Kiểm tra trước** (chỉ đọc, ~5 giây): `node tools/test-net/kiem-truoc-buoi.js --mac=<IPv4 Mac> --mac-v6=<IPv6 Mac>`. `[CHẶN]` ⇒ sửa
   rồi mới đo. `[CHÚ Ý]` nên xử lý: máy tự ngủ (đặt "Never" khi cắm điện), **USB selective suspend** (bộ Wi-Fi USB có thể bị tắt nguồn
   ⇒ rớt mạng; tắt trong Power Options → Change advanced power settings → USB settings — bạn tự đổi).
3. **Chạy liền nhiều buổi** (~3 giờ cho 6 buổi; để máy yên, VD qua đêm):
   - Cửa sổ THƯỜNG (Claude chạy sẵn): `node tools/test-net/chay-kich-ban-ngoai.js --so-buoi=6`
   - PowerShell **"Run as administrator"**:
     ```powershell
     powershell -ExecutionPolicy Bypass -File tools\test-net\windows\chay-chuoi-b4e.ps1 -IpMayDich <IPv4 Mac> -IpMayDichV6 <IPv6 Mac> -HangXomV6Mac <MAC Wi-Fi Mac>
     ```
   Mỗi buổi tự kiểm tra trước (chặn ⇒ thử lại 10 phút rồi dừng chuỗi), tự đo, tự khôi phục máy, tự chấm. Buổi nào **chưa khôi phục được
   máy** (mã 4) ⇒ chuỗi **dừng ngay** — chạy `buoi-do-b2b.ps1 -KhoiPhuc`. Parsec được bật lại khi chuỗi kết thúc, kể cả khi lỗi. Tổng
   kết: `.spike-data\chuoi-b4e-<thời điểm>.json`. Chỉ chạy vài buổi: `-Buoi 'https:v4,socks5:v4'`.

---

## 5. Sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| "running scripts is disabled on this system" | Windows chặn chạy tệp `.ps1` | Chạy đúng lệnh có `-ExecutionPolicy Bypass` ở mục 1.2 |
| Kiểm thử Electron báo thiếu `electron.exe` | Electron 45 **không tự tải** khi `npm install`/`npm ci` | Chạy tệp cài (mục 1.2), hoặc `node node_modules\electron\install.js` |
| Kiểm thử báo "Đường dẫn thư mục dự án dài … ký tự", hoặc lỗi IndexedDB "Unable to create writable file" | Dự án nằm ở thư mục quá sâu | Chuyển dự án lên thư mục ngắn (mục 1.2) |
| App hoặc kiểm thử báo cổng 47321 đang bận | Đang có một cửa sổ no1td khác chạy | Đóng cửa sổ no1td kia rồi chạy lại |
| Codex trả lời "không đọc được tệp", "blocked by policy" | Chế độ chỉ đọc của Codex trên Windows | Thêm `-c 'windows.sandbox="unelevated"'` (Claude đã làm sẵn) |
| Codex báo `unexpected argument` | Yêu cầu có dấu nháy kép, PowerShell 5.1 làm vỡ | Claude dùng «» thay cho nháy kép |
| Chữ tiếng Việt bị lỗi trong cửa sổ PowerShell | Bảng mã hiển thị của PowerShell 5.1 | Chỉ là hiển thị; tệp và kết quả vẫn đúng |
