# Kiểm thử thủ công Facebook / TikTok (macOS và Windows)

Mục tiêu: xác nhận trên trang thật rằng **phiên đăng nhập của A và B tách biệt** và
**còn nguyên sau khi thoát hẳn rồi mở lại**.

## Nguyên tắc

- Chỉ dùng **tài khoản thử nghiệm riêng cho việc này** (tài khoản phụ tạo để test,
  hoặc test user của Meta for Developers). Không dùng tài khoản chính/tài khoản thật của người dùng.
- Đăng nhập **bằng tay**: tự gõ, tự giải captcha/2FA. Không dùng script, autofill tự động hay công cụ tự động hóa.
- Không chỉnh User-Agent, fingerprint, proxy. Prototype dùng nguyên cấu hình mặc định của Electron.
- Tuân thủ điều khoản của Facebook/TikTok. Nếu trang báo "trình duyệt không được hỗ trợ" hoặc chặn,
  **ghi nhận kết quả đó**, không tìm cách vượt qua.
- Dùng một thư mục dữ liệu riêng cho kiểm thử thủ công (`.manual-data`), xóa khi xong.

## Chuẩn bị

```bash
npm install --save-dev electron   # nếu chưa cài
```

Đóng mọi cửa sổ no1td đang mở.

## Quy trình (làm riêng cho Facebook và cho TikTok)

Thay `<URL>` bằng `https://www.facebook.com` hoặc `https://www.tiktok.com`.

**macOS (Terminal):**
```bash
npm start -- --no1td-data-dir=./.manual-data --start-url=<URL>
```

**Windows (PowerShell hoặc cmd):**
```powershell
npm start -- --no1td-data-dir=.\.manual-data --start-url=<URL>
```

1. Cửa sổ **Quản lý hồ sơ** mở ra. Bấm **Mở** ở `Hồ sơ A` và ở `Hồ sơ B`: hai cửa sổ mở ra, tiêu đề bắt đầu bằng `no1td · Hồ sơ A` và `no1td · Hồ sơ B`.
2. Ở cửa sổ **A**: đăng nhập bằng tay tài khoản thử **T1**.
3. Ở cửa sổ **B**: tải lại trang (macOS `Cmd+R`, Windows `Ctrl+R`). B **vẫn phải ở trạng thái chưa đăng nhập**.
   Nếu B đã đăng nhập T1 thì cô lập **THẤT BẠI**.
4. Ở **B**: đăng nhập bằng tay tài khoản thử **T2**.
5. Tải lại cả hai cửa sổ: A hiện T1, B hiện T2.
6. **Thoát hẳn**:
   - macOS: `Cmd+Q` (hoặc đóng cả hai cửa sổ). Mở **Activity Monitor**, tìm `Electron`:
     không còn tiến trình `Electron` / `Electron Helper` nào.
     Hoặc trong Terminal: `pgrep -fl "node_modules/electron/dist"` không trả về gì.
   - Windows: đóng cả hai cửa sổ. Mở **Task Manager** → Details: không còn `electron.exe`.
     Hoặc trong PowerShell: `Get-Process electron -ErrorAction SilentlyContinue` không trả về gì.
7. Chạy lại **đúng lệnh ở trên** (cùng `--no1td-data-dir`), rồi bấm **Mở** ở A và B.
8. Kiểm tra: A vẫn đăng nhập T1, B vẫn đăng nhập T2, không cần đăng nhập lại, không đảo/lẫn tài khoản.
9. Kiểm tra độc lập khi đăng xuất: đăng xuất ở A → tải lại B → B vẫn là T2.
10. Dọn dẹp: thoát hẳn, xóa thư mục `.manual-data`
    (macOS: `rm -rf .manual-data`; Windows PowerShell: `Remove-Item -Recurse -Force .manual-data`).

Tùy chọn kiểm tra sâu hơn: menu **View → Toggle Developer Tools** → tab **Application**
để xem Cookies/Local Storage/IndexedDB của từng cửa sổ.

## Mẫu ghi kết quả

| Ngày | Hệ điều hành (phiên bản, CPU) | Electron | Trang | Bước 3: B chưa đăng nhập | Bước 8: A=T1, B=T2 sau khởi động lại | Bước 9: đăng xuất A không ảnh hưởng B | Ghi chú (captcha, cảnh báo trình duyệt, lỗi…) |
|---|---|---|---|---|---|---|---|
| | macOS … | | Facebook | | | | |
| | macOS … | | TikTok | | | | |
| | Windows … | | Facebook | | | | |
| | Windows … | | TikTok | | | | |

Phiên bản Electron: `npx electron --version`.

## Rủi ro đã biết

- User-Agent của Electron có chứa `Electron/<phiên bản>` và tên ứng dụng. Facebook/TikTok có thể
  hiện cảnh báo, yêu cầu xác minh thêm hoặc từ chối đăng nhập. Đợt 0 cố ý không thay đổi điều này.
- Đăng nhập lần đầu từ "thiết bị mới" có thể kích hoạt kiểm tra bảo mật/email xác nhận. Đó là hành vi bình thường.
- Popup đăng nhập (vd. "Đăng nhập bằng Google") mở trong cùng hồ sơ với cửa sổ đã mở nó.
- Quyền camera/micro/vị trí/thông báo bị từ chối mặc định, nên một số tính năng (livestream, gọi video) sẽ không chạy.
