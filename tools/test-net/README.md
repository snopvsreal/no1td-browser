# Bộ công cụ đo mạng M2 (`tools/test-net/`)

Viết ở bước B2 của [kế hoạch M2](../../docs/plans/M2_THU_NGHIEM_KIEN_TRUC.md) (Phụ lục A.2, B.3, B.4). **Chỉ dùng cho thử
nghiệm**, giữ lại cho M3–M5. Node thuần, không phụ thuộc gói ngoài; chạy giống nhau trên macOS và Windows.
Không thuộc sản phẩm: `src/` không được tham chiếu tới đây (NT12).

| Công cụ | Chạy ở đâu | Làm gì |
|---|---|---|
| `may-dich.js` (`npm run spike:dich`) | Máy **khác** máy thử (Mac khi đo trên Windows) | Ghi IP nguồn của các kết nối **tới cổng nó đang nghe và tiến trình nhận được**: TCP/HTTP, HTTPS, WebSocket, STUN (WebRTC), DNS (UDP+TCP), UDP/443 (bẫy QUIC). Phục vụ trang thử. Đánh dấu đỏ "⚠ IP THẬT" khi nguồn là IP thật của máy thử (`--ip-may-thu`, so sau khi chuẩn hóa địa chỉ nên mọi cách viết IPv6 đều khớp) |
| `proxy-thu.js` (`npm run spike:proxy`) | Thường cùng máy đích | Proxy thử HTTP / HTTPS-tới-proxy / SOCKS5, bắt buộc tên + mật khẩu (GIẢ, sinh vào `.spike-secrets/`). Mặc định chỉ nghe `127.0.0.1`; nghe trên LAN (`--host=0.0.0.0`) bắt buộc `--chi-nhan-tu=<IP máy thử>` |
| `bay-loopback.js` (`npm run spike:bay`) | **Trên** máy thử | Bẫy cho ca S10: ghi mọi kết nối tới `127.0.0.1` / `[::1]` ở cổng bẫy |
| `trang-thu/` | Do máy đích phục vụ | Mỗi giây 1 yêu cầu có mã tăng dần; WebSocket; WebRTC qua STUN bẫy (gửi danh sách ứng viên ICE trang thấy về máy đích); DNS tên ngẫu nhiên (khi đặt `--vung-dns`) |

## Ví dụ (máy đích trên Mac, máy thử Windows có IP 192.168.1.50)
```bash
# Trên Mac (trong thư mục dự án):
npm run spike:dich -- --ip-may-thu=192.168.1.50,<IPv6 của máy thử> --ip-tra-loi=<IP LAN của Mac>
npm run spike:proxy -- --loai=http   --host=0.0.0.0 --cong=18080 --ten=proxy-1 --chi-nhan-tu=192.168.1.50
npm run spike:proxy -- --loai=socks5 --host=0.0.0.0 --cong=11080 --ten=proxy-2 --chi-nhan-tu=192.168.1.50
# Trên Windows:
npm run spike:bay
```
Rồi mở `http://<IP Mac>:8080/trang-thu?ma=<mã>` từ trình duyệt thử.

Cổng mặc định của máy đích: HTTP 8080, HTTPS 8443, STUN 3478/udp, DNS 53/udp+tcp, bẫy QUIC 443/udp. Cổng < 1024 trên macOS
(từ 10.14) mở được không cần quyền quản trị; nếu bị chặn: `--cong-dns=5353 --cong-quic=4433`. Tắt một dịch vụ: `--cong-dns=tat`.
Lần đầu chạy, macOS hỏi cho phép `node` nhận kết nối đến — bấm **Cho phép**.

## Giới hạn: nhật ký trống KHÔNG chứng minh không rò
Máy đích chỉ thấy lưu lượng **tới các cổng nó nghe** mà **tiến trình nhận được**. Nó không thấy: kết nối tới cổng/máy khác,
gói bị tường lửa hay mạng chặn trước khi tới, gói UDP rơi khi quá tải. Vì vậy kết luận "không rò" luôn phải kèm (1) ca đối chứng
cho thấy công cụ **bắt được** rò trong cùng điều kiện, và (2) bản ghi gói tin toàn máy (B2b) — đúng như Phụ lục B.3, B.4.
Lỗi nội bộ của công cụ (gói hỏng, lỗi socket) được ghi thành sự kiện `loi` và in màu vàng; có `loi` thì xem lại lần đo đó.

## Dữ liệu và bí mật
- Nhật ký: `.spike-data/<công cụ>-<thời điểm>.jsonl` — mỗi dòng một sự kiện (thời điểm, IP nguồn đã chuẩn hóa, zone nếu có, nhóm
  loopback/lan/link-local/public, mã thử, chi tiết). Công cụ **từ chối** ghi nhật ký ở ngoài `.spike-data/`. Có địa chỉ IP thật,
  User-Agent, tên miền ⇒ **không lên git, không gửi Codex**; báo cáo chỉ dùng bảng đã lọc.
- Mật khẩu proxy thử: `.spike-secrets/proxy-thu.json` (giả, sinh ngẫu nhiên; quyền 600 trên macOS). Nhật ký từ chối ghi trường
  có **tên** giống mật khẩu/token, và **thay giá trị** mật khẩu proxy bằng `[ĐÃ ẨN]` ở mọi trường. CONNECT chưa xác thực không ghi đích.
  Bí mật mà công cụ không biết, do bên ngoài tự nhét vào URL/tên miền, vẫn có thể bị ghi — thêm một lý do nhật ký chỉ ở `.spike-data/`.
- Chứng thư HTTPS tự ký sinh mới mỗi lần chạy (`lib/chung-thu.js`, không cần openssl). Trình duyệt thử chấp nhận đúng chứng thư
  đó bằng `--ignore-certificate-errors-spki-list=<SPKI in ra khi chạy>`, không tắt kiểm chứng thư nói chung.

## Kiểm thử
`npm run test:net` (cũng nằm trong `npm test`): chạy máy đích, ba loại proxy, bẫy loopback trên 127.0.0.1 với cổng ngẫu nhiên.

## B2b: đo độ phủ ghi nhận (Windows)
| Công cụ | Làm gì |
|---|---|
| `doi-chung.js` (`npm run spike:doi-chung`) | Từ máy thử, cố ý gửi thẳng mỗi loại lưu lượng (HTTP, HTTPS, WebSocket, STUN, UDP/443, DNS trực tiếp, DNS qua bộ phân giải hệ thống, loopback TCP/UDP; IPv4 + IPv6) tới máy đích/bẫy. Ghi bản kê khai có **cổng nguồn cục bộ** của từng mục |
| `lib/pcapng.js` | Đọc tệp pcapng (`pktmon etl2pcap`): IP, cổng, SYN, tên DNS; đếm gói không đọc được; tệp bị cắt ⇒ lỗi |
| `do-phu.js` (`npm run spike:do-phu`) | Đối chiếu từng mục với máy đích, bẫy loopback, gói tin, WFP 5156/5157 theo bảng B.4; thiếu tín hiệu bắt buộc hoặc kích thích lỗi ⇒ "CHƯA CHỨNG MINH". Xuất báo cáo đầy đủ và bản ẩn IP |
| `windows/buoi-do-b2b.ps1` | Cả buổi đo, quyền quản trị: lưu trạng thái gốc → bật kiểm toán WFP, đổi DNS sang máy đích (M2-6), `pktmon` ghi → chạy đối chứng → **luôn khôi phục và đọc lại để xác nhận** (khối finally; `-KhoiPhuc` nếu bị ngắt) → phân tích. `-ChiKiemTra`: không cần quyền, không đổi gì |

Hướng dẫn từng bước cho chủ dự án: `docs/runbooks/MAY_WINDOWS_PHU.md` mục 4.
`pktmon --comp nics` không thấy lưu lượng loopback; theo B.4 nguồn gói tin cho loopback là "nếu card loopback được ghi" nên
không bắt buộc — loopback được chứng minh bằng bẫy + WFP. macOS (`tcpdump -i pktap,all -k`) làm ở B9.

## Chưa có
- Ca đối chứng dùng trình duyệt thật (PAC `PROXY <cầu>; DIRECT`, cầu "hỏng mở") cần cầu proxy và cách khởi chạy Chromium của B3–B4.
