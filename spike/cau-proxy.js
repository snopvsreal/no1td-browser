'use strict';

// M2 B4a — CẦU PROXY (Phụ lục A.3; kế hoạch con docs/plans/M2_B4_RANH_GIOI_MANG.md mục 2.1). Mã THỬ NGHIỆM, không vào sản phẩm.
//
// Trình duyệt của một hồ sơ chỉ biết cầu (HTTP proxy trên 127.0.0.1, cổng ngẫu nhiên, Basic với cặp tên/mật khẩu ngẫu nhiên
// RIÊNG của phiên). Cầu chuyển mọi kết nối lên ĐÚNG MỘT proxy upstream cố định của phiên (HTTP CONNECT, HTTPS-tới-proxy có
// ghim khóa chứng thư, SOCKS5 tên/mật khẩu với tên miền phân giải PHÍA PROXY).
//
// BẤT BIẾN (có kiểm thử):
//   - Cầu KHÔNG BAO GIỜ kết nối tới đích. Hàm duy nhất mở socket ra ngoài là `moSocketUpstream`, và nó chỉ dùng
//     up.host/up.cong cố định lúc tạo cầu. Đích chỉ đi dưới dạng tham số gửi cho proxy (CONNECT host:port / SOCKS5).
//   - Cầu KHÔNG phân giải tên (không dùng DNS): tên miền được gửi nguyên cho proxy ⇒ không rò DNS từ máy thử.
//   - Upstream lỗi/chết ⇒ trả lỗi cho trình duyệt và đóng; KHÔNG có đường lùi nào khác.
//   - Đích nội bộ mà cầu nhận ra được từ chính chuỗi đích (IP loopback/LAN/link-local/multicast/không xác định, IPv4 ánh xạ
//     IPv6 và các dạng nhúng IPv4, `localhost`, `*.localhost`, `*.local`, dạng số mơ hồ) ⇒ từ chối. GIỚI HẠN: tên miền thường
//     trỏ về địa chỉ nội bộ KHÔNG bị phát hiện ở đây (cầu không phân giải tên; proxy phân giải) — kế hoạch tổng thể 8.3.
//   - Header proxy (Proxy-Authorization, Proxy-Connection…) KHÔNG bao giờ được chuyển tới đích.
//   - khoa(): từ chối mọi kết nối mới VÀ đóng ngay mọi kết nối đang mở (dùng khi mất CDP — NT6).
//
//   const cau = taoCauProxy({ upstream: { loai: 'http'|'https'|'socks5', host: <IP>, cong, ten, matKhau, spkiSha256?, tenTls? }, nhatKy? });
//   const { cong, ten, matKhau } = await cau.batDau();   // trình duyệt: --proxy-server=http://127.0.0.1:<cong>
//   cau.khoa(); await cau.dung();

const crypto = require('node:crypto');
const http = require('node:http'); // chỉ dùng làm MÁY CHỦ phía trình duyệt, không bao giờ làm client
const net = require('node:net');
const tls = require('node:tls');
const { phanTichDiaChi, ipv6SangByte } = require('../tools/test-net/lib/dia-chi');

const HET_GIO_UPSTREAM_MS = 15_000;
const GIOI_HAN_DAU_TRA_LOI = 16 * 1024; // byte tối đa của phần đầu trả lời CONNECT từ upstream

function soSanhAnToan(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- đích
// IPv4 dạng chấm thập phân chuẩn -> có phải địa chỉ nội bộ/không định tuyến công khai không.
function v4NoiBo(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19)) || a >= 224; // multicast, dành riêng, broadcast
}

// Buffer 16 byte IPv6 -> nội bộ? (gồm cả các dạng nhúng IPv4: ánh xạ, tương thích, NAT64 64:ff9b::/96, 6to4 2002::/16)
function v6NoiBo(b) {
  const v4 = (o) => `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`;
  if (b.subarray(0, 15).every((x) => x === 0)) return true; // :: và ::1
  if (b.subarray(0, 12).every((x) => x === 0)) return true; // ::a.b.c.d (tương thích, đã bỏ) — không cho
  if (b.subarray(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) return v4NoiBo(v4(12));
  if (b.readUInt32BE(0) === 0x0064ff9b && b.subarray(4, 12).every((x) => x === 0)) return v4NoiBo(v4(12));
  if (b.readUInt16BE(0) === 0x2002) return v4NoiBo(v4(2));
  if (b[0] === 0xff) return true; // multicast
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // link-local fe80::/10
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true; // site-local cũ fec0::/10
  if ((b[0] & 0xfe) === 0xfc) return true; // ULA fc00::/7
  if (b.readUInt32BE(0) === 0x20010db8) return true; // tài liệu
  return false;
}

// Chuỗi "host:port" (CONNECT) hoặc { host, cong } -> { host, cong, laIp } hợp lệ, hoặc { loi: 'lý do' }.
function kiemDich(hostGoc, cong) {
  if (!Number.isInteger(cong) || cong < 1 || cong > 65535) return { loi: 'cong-khong-hop-le' };
  if (typeof hostGoc !== 'string' || !hostGoc || hostGoc.length > 253) return { loi: 'host-khong-hop-le' };
  let host = hostGoc;
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (host.includes('%')) return { loi: 'co-zone' };
  const p = phanTichDiaChi(host);
  if (p.ho === 4) return v4NoiBo(p.ip) ? { loi: 'dich-noi-bo' } : { host: p.ip, cong, laIp: 4 };
  if (p.ho === 6) return v6NoiBo(ipv6SangByte(p.ip)) ? { loi: 'dich-noi-bo' } : { host: p.ip, cong, laIp: 6 };
  if (host.includes(':')) return { loi: 'host-khong-hop-le' }; // có ':' mà không phải IPv6 hợp lệ
  const ten = host.toLowerCase().replace(/\.$/, '');
  // Tên miền: chỉ ký tự hợp lệ của nhãn DNS; nhãn không rỗng, ≤ 63.
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(ten) || ten.split('.').some((n) => n.length > 63)) return { loi: 'host-khong-hop-le' };
  if (ten === 'localhost' || ten.endsWith('.localhost') || ten.endsWith('.local') || ten.endsWith('.internal')
    || ten.endsWith('.home.arpa') || ten.endsWith('.in-addr.arpa') || ten.endsWith('.ip6.arpa')) return { loi: 'dich-noi-bo' };
  // Dạng số mơ hồ (VD "2130706433", "127.1", "0x7f.0.0.1"): bộ phân giải có thể hiểu thành IP nội bộ ⇒ từ chối.
  if (/^(0x[0-9a-f]+|[0-9]+)(\.(0x[0-9a-f]+|[0-9]+))*$/.test(ten)) return { loi: 'dang-so-mo-ho' };
  return { host: ten, cong, laIp: 0 };
}

function tachHostCong(chuoi, congMacDinh) {
  const m = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(chuoi) || /^([^:[\]]+)(?::(\d{1,5}))?$/.exec(chuoi);
  if (!m) return null;
  return { host: m[1], cong: Number(m[2] ?? congMacDinh) };
}

// ---------------------------------------------------------------- upstream
// up.host PHẢI là địa chỉ IP (đã phân giải bên ngoài, một lần, ghi lại): cầu không phân giải tên kể cả của upstream.
// up.tenTls (tùy chọn): tên gửi trong SNI cho upstream HTTPS.
function kiemUpstream(up) {
  if (!up || !['http', 'https', 'socks5'].includes(up.loai)) throw new Error('cau-proxy: upstream.loai phải là http | https | socks5');
  if (typeof up.host !== 'string' || !net.isIP(up.host) || !Number.isInteger(up.cong) || up.cong < 1 || up.cong > 65535) {
    throw new Error('cau-proxy: upstream.host phải là địa chỉ IP (cầu không phân giải tên), cong 1–65535');
  }
  if (up.tenTls !== undefined && (typeof up.tenTls !== 'string' || !/^[a-z0-9.-]{1,253}$/i.test(up.tenTls))) throw new Error('cau-proxy: upstream.tenTls không hợp lệ');
  if (typeof up.ten !== 'string' || typeof up.matKhau !== 'string' || !up.ten || !up.matKhau) throw new Error('cau-proxy: thiếu tên/mật khẩu upstream');
  if (/[\r\n:]/.test(up.ten) || /[\r\n]/.test(up.matKhau)) throw new Error('cau-proxy: tên/mật khẩu upstream có ký tự cấm');
  if (up.loai === 'socks5' && (Buffer.byteLength(up.ten) > 255 || Buffer.byteLength(up.matKhau) > 255)) throw new Error('cau-proxy: tên/mật khẩu SOCKS5 quá dài');
  if (up.loai === 'https' && !/^[A-Za-z0-9+/]{43}=$/.test(String(up.spkiSha256 || ''))) {
    throw new Error('cau-proxy: upstream HTTPS bắt buộc ghim khóa (spkiSha256 = base64 SHA-256 của SPKI)');
  }
  return Object.freeze({ ...up });
}

const dongGoc = (h) => (h.includes(':') ? `[${h}]` : h);

// Mở MỘT đường hầm qua upstream tới dich { host, cong, laIp }.
//   dangKy(socket) -> false nếu cầu đã khóa: được gọi NGAY khi tạo socket (để khoa() đóng được cả lúc đang bắt tay).
//   cb(loi, socket, duLieuThua). Trả { huy() }: hủy khi phía trình duyệt bỏ đi giữa chừng.
// ĐÂY LÀ NƠI DUY NHẤT trong cầu mở socket ra ngoài, và chỉ tới up.host:up.cong.
function moDuongHam(up, dich, dangKy, cb) {
  let xong = false;
  const ketThuc = (loi, du) => {
    if (xong) return;
    xong = true;
    clearTimeout(hen);
    if (loi) { s.destroy(); cb(loi); return; }
    s.removeAllListeners('data');
    cb(null, s, du || Buffer.alloc(0));
  };
  const hen = setTimeout(() => ketThuc(new Error('upstream-het-gio')), HET_GIO_UPSTREAM_MS);
  const s = moSocketUpstream(up);
  s.once('error', (e) => ketThuc(new Error(`upstream-loi:${e.code || e.message}`)));
  s.once('close', () => ketThuc(new Error('upstream-dong')));
  if (!dangKy(s)) { ketThuc(new Error('cau-da-khoa')); return { huy() {} }; }
  // Mọi lần GHI lên upstream (kể cả mật khẩu) đi qua đây: socket đã hủy (khoa(), hủy, lỗi) thì không ghi gì nữa.
  const viet = (du) => { if (!s.destroyed && !xong) s.write(du); };
  const batDauGiaoThuc = () => {
    if (s.destroyed || xong) return;
    if (up.loai === 'socks5') socks5(s, up, dich, ketThuc, viet);
    else connectHttp(s, up, dich, ketThuc, viet);
  };
  if (up.loai === 'https') {
    s.once('secureConnect', () => {
      // Ghim khóa: so SPKI của chứng thư upstream với giá trị cấu hình TRƯỚC khi gửi bất cứ gì (kể cả mật khẩu).
      let spki = null;
      try {
        const raw = s.getPeerCertificate(false)?.raw;
        const der = new crypto.X509Certificate(raw).publicKey.export({ type: 'spki', format: 'der' });
        spki = crypto.createHash('sha256').update(der).digest('base64');
      } catch { spki = null; }
      if (!spki || !soSanhAnToan(spki, up.spkiSha256)) { ketThuc(new Error('upstream-chung-thu-sai')); return; }
      batDauGiaoThuc();
    });
  } else {
    s.once('connect', batDauGiaoThuc);
  }
  return { huy() { ketThuc(new Error('huy')); } };
}

function moSocketUpstream(up) {
  if (up.loai === 'https') {
    // rejectUnauthorized: false vì proxy thử dùng chứng thư tự ký; thay vào đó GHIM KHÓA (spkiSha256) ở 'secureConnect',
    // trước khi gửi bất kỳ byte ứng dụng nào.
    return tls.connect({ host: up.host, port: up.cong, rejectUnauthorized: false, servername: up.tenTls, ALPNProtocols: ['http/1.1'] });
  }
  return net.connect({ host: up.host, port: up.cong });
}

function connectHttp(s, up, dich, ketThuc, viet) {
  const hp = `${dongGoc(dich.host)}:${dich.cong}`;
  const auth = Buffer.from(`${up.ten}:${up.matKhau}`).toString('base64');
  viet(`CONNECT ${hp} HTTP/1.1\r\nHost: ${hp}\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
  let dem = Buffer.alloc(0);
  s.on('data', (d) => {
    dem = Buffer.concat([dem, d]);
    const k = dem.indexOf('\r\n\r\n');
    if ((k < 0 ? dem.length : k) > GIOI_HAN_DAU_TRA_LOI) { ketThuc(new Error('upstream-tra-loi-qua-dai')); return; }
    if (k < 0) return;
    const dong = dem.subarray(0, dem.indexOf('\r\n')).toString('latin1');
    const m = /^HTTP\/1\.[01] (\d{3})/.exec(dong);
    if (!m || m[1] !== '200') { ketThuc(new Error(`upstream-tu-choi:${m ? m[1] : 'khong-ro'}`)); return; }
    ketThuc(null, dem.subarray(k + 4));
  });
}

function socks5(s, up, dich, ketThuc, viet) {
  let buoc = 'chao';
  let dem = Buffer.alloc(0);
  viet(Buffer.from([5, 1, 2])); // chỉ đề nghị tên/mật khẩu
  s.on('data', (d) => {
    dem = Buffer.concat([dem, d]);
    // Giới hạn chỉ cho phần BẮT TAY: các bước dưới tách đúng số byte của từng câu trả lời; dữ liệu đích đến kèm câu trả lời
    // cuối được giữ làm phần dư. Ở bước "yeu-cau" câu trả lời dài tối đa 262 byte, nên chỉ chưa đủ mà đã > 1024 mới là lỗi.
    if (buoc !== 'yeu-cau' && dem.length > 1024) { ketThuc(new Error('upstream-socks-qua-dai')); return; }
    if (buoc === 'chao') {
      if (dem.length < 2) return;
      if (dem[0] !== 5 || dem[1] !== 2) { ketThuc(new Error('upstream-socks-khong-xac-thuc')); return; }
      dem = dem.subarray(2);
      const t = Buffer.from(up.ten);
      const m = Buffer.from(up.matKhau);
      viet(Buffer.concat([Buffer.from([1, t.length]), t, Buffer.from([m.length]), m]));
      buoc = 'xac-thuc';
    }
    if (buoc === 'xac-thuc') {
      if (dem.length < 2) return;
      if (dem[1] !== 0) { ketThuc(new Error('upstream-tu-choi:socks-xac-thuc')); return; }
      dem = dem.subarray(2);
      let diaChi;
      if (dich.laIp === 4) diaChi = Buffer.from([1, ...dich.host.split('.').map(Number)]);
      else if (dich.laIp === 6) diaChi = Buffer.concat([Buffer.from([4]), ipv6SangByte(dich.host)]);
      else { const h = Buffer.from(dich.host, 'latin1'); diaChi = Buffer.concat([Buffer.from([3, h.length]), h]); } // phân giải phía proxy
      const cong = Buffer.alloc(2); cong.writeUInt16BE(dich.cong);
      viet(Buffer.concat([Buffer.from([5, 1, 0]), diaChi, cong]));
      buoc = 'yeu-cau';
    }
    if (buoc === 'yeu-cau') {
      if (dem.length < 5) return;
      if (dem[0] !== 5 || dem[1] !== 0) { ketThuc(new Error(`upstream-tu-choi:socks-${dem[1]}`)); return; }
      const kieu = dem[3];
      const dai = kieu === 1 ? 10 : kieu === 4 ? 22 : kieu === 3 ? 7 + dem[4] : -1;
      if (dai < 0) { ketThuc(new Error('upstream-socks-tra-loi-la')); return; }
      if (dem.length < dai) return;
      ketThuc(null, dem.subarray(dai));
    }
  });
}

// Header hop-by-hop + header do "Connection" liệt kê + mọi header proxy: không bao giờ chuyển tới đích.
function headerBo(req) {
  const bo = new Set(['connection', 'keep-alive', 'te', 'trailer', 'upgrade', 'host', 'transfer-encoding']);
  for (const t of String(req.headers.connection || '').split(',')) if (t.trim()) bo.add(t.trim().toLowerCase());
  return (k) => bo.has(k.toLowerCase()) || /^proxy-/i.test(k);
}

// ---------------------------------------------------------------- cầu
function taoCauProxy({ upstream, nhatKy = null } = {}) {
  const up = kiemUpstream(upstream);
  const ten = `cau-${crypto.randomBytes(16).toString('hex')}`; // 128 bit
  const matKhau = crypto.randomBytes(24).toString('base64url'); // 192 bit; cả hai riêng phiên, chỉ trong bộ nhớ
  const ghi = (suKien, chiTiet = {}) => { if (nhatKy) nhatKy.ghi('cau', { suKien, ...chiTiet }); };
  const socket = new Set();
  const duongHamMo = new Map(); // socket upstream của đường hầm CONNECT đang mở -> đích (để báo byte, không ghi nội dung)
  const daChiem = new WeakSet(); // socket phía trình duyệt đã được dùng cho một yêu cầu HTTP (đã chiếm, không nhận yêu cầu thứ hai)
  let may = null;
  let khoa = false;
  let soTuChoi = 0;

  const theoDoi = (s) => {
    if (khoa) { s.destroy(); return false; }
    if (socket.has(s)) return true;
    socket.add(s);
    s.on('close', () => socket.delete(s));
    s.on('error', () => {});
    return true;
  };
  const xacThucDung = (header) => {
    const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(String(header || '').trim());
    if (!m) return false;
    const g = Buffer.from(m[1], 'base64').toString('utf8');
    const i = g.indexOf(':');
    return i > 0 && soSanhAnToan(g.slice(0, i), ten) && soSanhAnToan(g.slice(i + 1), matKhau);
  };
  const DAU_407 = 'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="no1td"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n';

  function xuLyConnect(req, s, dau) {
    if (!theoDoi(s)) return;
    if (daChiem.has(s)) { s.destroy(); return; } // CONNECT nối sau một yêu cầu HTTP trên cùng socket: không mở thêm đường hầm
    daChiem.add(s);
    if (!xacThucDung(req.headers['proxy-authorization'])) { soTuChoi += 1; ghi('tu-choi-xac-thuc', { kieu: 'connect' }); s.end(DAU_407); return; }
    const hc = tachHostCong(String(req.url), 443);
    const d = hc ? kiemDich(hc.host, hc.cong) : { loi: 'host-khong-hop-le' };
    if (d.loi) { ghi('tu-choi-dich', { ly: d.loi }); s.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); return; }
    // Dữ liệu trình duyệt gửi sớm được GIỮ TẠM (vẫn đọc socket để phát hiện trình duyệt bỏ đi ⇒ hủy upstream ngay).
    const som = [];
    const giuSom = (du) => { som.push(du); if (som.reduce((n, x) => n + x.length, 0) > 1 << 20) s.destroy(); };
    s.on('data', giuSom);
    s.resume(); // máy chủ HTTP của Node để socket CONNECT ở trạng thái dừng; phải đọc để thấy trình duyệt đóng
    // Trình duyệt bỏ đi khi đang chờ upstream ⇒ hủy upstream ngay. Socket máy chủ HTTP cho phép nửa mở: trình duyệt đóng (FIN)
    // chỉ gây 'end', không 'close' ⇒ nghe cả hai. Gắn TRƯỚC khi mở đường hầm (callback có thể chạy đồng bộ khi cầu đã khóa).
    let h = null;
    const huy = () => { if (h) h.huy(); };
    const ketThucSom = () => { huy(); s.destroy(); };
    s.once('close', huy);
    s.once('end', ketThucSom);
    h = moDuongHam(up, d, theoDoi, (loi, ra, thua) => {
      s.off('close', huy);
      s.off('end', ketThucSom);
      s.off('data', giuSom);
      if (loi) { ghi('loi-upstream', { ly: loi.message }); if (!s.destroyed) s.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); return; }
      if (s.destroyed || khoa) { ra.destroy(); s.destroy(); return; }
      ghi('duong-ham', { dich: `${dongGoc(d.host)}:${d.cong}` });
      // Mốc byte SAU bắt tay upstream: chỉ đếm dữ liệu ứng dụng qua đường hầm (phần dư "thua" đã đọc cùng câu trả lời bắt tay
      // là dữ liệu từ đích nên được cộng vào chiều xuống).
      const moc = { w: ra.bytesWritten, r: ra.bytesRead - thua.length };
      const byteUngDung = () => ({ byteLen: ra.bytesWritten - moc.w, byteXuong: ra.bytesRead - moc.r });
      duongHamMo.set(ra, { dich: `${dongGoc(d.host)}:${d.cong}`, byteUngDung });
      ra.once('close', () => duongHamMo.delete(ra));
      s.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (thua.length) s.write(thua);
      if (dau && dau.length) ra.write(dau);
      for (const du of som) ra.write(du);
      ra.pipe(s); s.pipe(ra);
      ra.on('close', () => s.destroy()); s.on('close', () => ra.destroy());
      // Bằng chứng đường hầm đã phục vụ: số byte ỨNG DỤNG hai chiều khi đóng (không gồm bắt tay upstream, không ghi nội dung).
      ra.once('close', () => ghi('dong-duong-ham', { dich: `${dongGoc(d.host)}:${d.cong}`, ...byteUngDung() }));
    });
  }

  function xuLyYeuCau(req, res) {
    const cs = req.socket;
    // Một socket phía trình duyệt chỉ phục vụ MỘT yêu cầu HTTP thường (sau đó trả lời upstream được chuyển thô lên socket).
    // Yêu cầu thứ hai trên cùng socket (pipelining/keep-alive) ⇒ hủy socket, không để hai trả lời xen nhau.
    if (daChiem.has(cs)) { cs.destroy(); return; }
    if (!xacThucDung(req.headers['proxy-authorization'])) {
      soTuChoi += 1; ghi('tu-choi-xac-thuc', { kieu: 'http' });
      res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="no1td"', 'Content-Length': 0, Connection: 'close' });
      res.end(); return;
    }
    let u;
    try { u = new URL(req.url); } catch { u = null; }
    if (!u || u.protocol !== 'http:' || u.username || u.password) { res.writeHead(400, { Connection: 'close' }); res.end(); return; }
    const d = kiemDich(u.hostname, Number(u.port || 80));
    if (d.loi) { ghi('tu-choi-dich', { ly: d.loi }); res.writeHead(403, { Connection: 'close' }); res.end(); return; }
    daChiem.add(cs);
    // Thân yêu cầu được GIỮ TẠM trong lúc chờ đường hầm (vẫn đọc socket để phát hiện trình duyệt bỏ đi ⇒ hủy upstream ngay).
    const than = [];
    let hetThan = false;
    let ghiThan = null; // sau khi có đường hầm: hàm chuyển thân lên upstream
    let thanCho = 0;
    // Chưa có đường hầm: giữ tạm; giữ quá 256 KiB thì NGỪNG ĐỌC (áp lực ngược) thay vì giữ thêm — đọc tiếp khi đường hầm xong.
    const chuyenThan = (du) => { if (ghiThan) ghiThan(du); else { than.push(du); thanCho += du.length; if (thanCho > 256 * 1024) req.pause(); } };
    req.on('data', chuyenThan);
    req.on('end', () => { hetThan = true; if (ghiThan) ghiThan(null); });
    let h = null;
    const huy = () => { if (h) h.huy(); };
    const ketThucSom = () => { huy(); cs.destroy(); };
    cs.once('close', huy);
    cs.once('end', ketThucSom);
    h = moDuongHam(up, d, theoDoi, (loi, ra, thua) => {
      cs.off('close', huy);
      cs.off('end', ketThucSom);
      if (loi) { ghi('loi-upstream', { ly: loi.message }); if (!cs.destroyed) { res.writeHead(502, { Connection: 'close' }); res.end(); } return; }
      if (cs.destroyed || khoa) { ra.destroy(); cs.destroy(); return; }
      // Chuyển yêu cầu QUA ĐƯỜNG HẦM bằng tay (KHÔNG dùng http.request: đã thấy nó bỏ qua createConnection khi agent: false
      // và tự kết nối thẳng tới đích — 19/11/2026). Bỏ MỌI header proxy, hop-by-hop và header do Connection liệt kê.
      const bo = headerBo(req);
      const dong = [`${req.method} ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.host}`]; // Host luôn theo URL đích
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = req.rawHeaders[i + 1];
        if (bo(k)) continue;
        if (/[\r\n]/.test(k) || /[\r\n]/.test(v)) { ra.destroy(); cs.destroy(); return; }
        dong.push(`${k}: ${v}`);
      }
      const chunked = /chunked/i.test(String(req.headers['transfer-encoding'] || ''));
      if (chunked) dong.push('Transfer-Encoding: chunked');
      dong.push('Connection: close');
      ghi('http', { dich: `${dongGoc(d.host)}:${d.cong}` });
      if (thua.length) cs.write(thua); // byte trả lời đã đến cùng lúc với "200" của upstream
      ra.pipe(cs);
      ra.on('close', () => cs.destroy());
      cs.on('close', () => ra.destroy());
      ra.write(`${dong.join('\r\n')}\r\n\r\n`);
      ghiThan = (du) => {
        if (du === null) { if (chunked) ra.write('0\r\n\r\n'); return; }
        const ok = ra.write(chunked ? Buffer.concat([Buffer.from(`${du.length.toString(16)}\r\n`), du, Buffer.from('\r\n')]) : du);
        // Áp lực ngược: upstream nhận chậm ⇒ ngừng đọc thân từ trình duyệt tới khi hàng đợi ghi rút xuống.
        if (!ok) { req.pause(); ra.once('drain', () => req.resume()); }
      };
      for (const du of than) ghiThan(du);
      than.length = 0;
      if (hetThan) ghiThan(null);
      else if (req.isPaused() && ra.writableNeedDrain === false) req.resume();
    });
  }

  return {
    ten,
    async batDau() {
      if (may) throw new Error('cau-proxy: đã chạy');
      may = http.createServer({ keepAlive: false }, xuLyYeuCau);
      may.on('connection', (s) => { theoDoi(s); });
      may.on('connect', xuLyConnect);
      may.on('upgrade', (req, s) => { s.end('HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n'); }); // WebSocket đi qua CONNECT
      may.on('clientError', (_e, s) => { s.destroy(); });
      await new Promise((resolve, reject) => { may.once('error', reject); may.listen(0, '127.0.0.1', () => { may.off('error', reject); resolve(); }); });
      return { cong: may.address().port, ten, matKhau };
    },
    // Mất CDP / dừng khẩn: từ chối mọi kết nối mới VÀ đóng ngay mọi kết nối đang mở (cả hai phía, kể cả upstream đang bắt tay).
    khoa() {
      khoa = true;
      for (const s of socket) s.destroy();
      ghi('khoa');
    },
    get daKhoa() { return khoa; },
    get soKetNoi() { return socket.size; },
    // Đường hầm đang mở: đích + số byte hai chiều tới lúc gọi (bằng chứng đã phục vụ, không có nội dung).
    duongHamDangMo() { return [...duongHamMo.values()].map((x) => ({ dich: x.dich, ...x.byteUngDung() })); },
    get soTuChoi() { return soTuChoi; },
    async dung() {
      this.khoa();
      if (may && may.listening) await new Promise((r) => may.close(() => r()));
    },
  };
}

module.exports = { taoCauProxy, kiemDich, HET_GIO_UPSTREAM_MS };
