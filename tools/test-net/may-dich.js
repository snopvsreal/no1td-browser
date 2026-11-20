#!/usr/bin/env node
'use strict';

// MÁY ĐÍCH của M2 (B2) — chạy trên máy KHÁC máy thử (kế hoạch: Mac khi đo trên Windows). Ghi lại địa chỉ IP nào
// THỰC SỰ kết nối tới, theo từng loại lưu lượng (Phụ lục B.4): TCP/HTTP, HTTPS, WebSocket, STUN (WebRTC), DNS, UDP/443 (QUIC).
// Nếu một kết nối đến từ IP thật của máy thử (--ip-may-thu) thì dòng đó được đánh dấu "⚠ IP THẬT".
//
//   node tools/test-net/may-dich.js --ip-may-thu=192.168.1.10 [--ip-tra-loi=192.168.1.20] [--vung-dns=thu.no1td]
//   (hoặc: npm run spike:dich -- --ip-may-thu=…)
//
// Cổng mặc định: HTTP 8080, HTTPS 8443, STUN 3478/udp, DNS 53/udp+tcp, QUIC-bẫy 443/udp. Đổi bằng --cong-http=… v.v.
// Nhật ký: .spike-data/may-dich-<thời điểm>.jsonl (không lên git). Chứng thư HTTPS tự ký sinh mỗi lần chạy; mã SPKI in ra
// để trình duyệt thử chấp nhận đúng chứng thư này (--ignore-certificate-errors-spki-list).
// Chỉ ghi nhận và trả lời; KHÔNG chuyển tiếp lưu lượng đi đâu cả.

const dgram = require('node:dgram');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { taoNhatKy, chuanHoaDiaChi, layMaThu } = require('./lib/nhat-ky');
const { taoChungThu } = require('./lib/chung-thu');
const g = require('./lib/giao-thuc');

const THU_MUC_TRANG = path.join(__dirname, 'trang-thu');
const KHONG_LUU_DEM = { 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache' };

function docThan(req, gioiHan = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const phan = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > gioiHan) { reject(new Error('thân quá lớn')); req.destroy(); return; }
      phan.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(phan).toString('utf8')));
    req.on('error', reject);
  });
}

// Lắng nghe hai ngăn xếp nếu được: '::' (ipv6Only=false nhận cả IPv4). Máy không có IPv6 thì lùi về 0.0.0.0.
function ngheTcp(server, host, cong) {
  return new Promise((resolve, reject) => {
    const thu = (h, lui) => {
      const loi = (err) => {
        server.off('listening', xong);
        if (lui && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) thu('0.0.0.0', false);
        else reject(err);
      };
      const xong = () => { server.off('error', loi); resolve(server.address().port); };
      server.once('error', loi);
      server.once('listening', xong);
      server.listen({ port: cong, host: h, ipv6Only: false });
    };
    thu(host, host === '::');
  });
}

// onLoi: lỗi socket SAU khi đã mở (phép đo có thể đã mất tín hiệu) — phải được ghi, không được nuốt.
function ngheUdp(host, cong, onGoi, onLoi) {
  return new Promise((resolve, reject) => {
    const tao = (h, lui) => {
      const s = dgram.createSocket({ type: net.isIP(h) === 6 ? 'udp6' : 'udp4', ipv6Only: false });
      s.on('message', (m, r) => {
        try { onGoi(s, m, r); } catch (err) { onLoi(err); } // gói hỏng không được làm sập tiến trình
      });
      s.once('error', (err) => {
        s.close();
        if (lui && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) tao('0.0.0.0', false);
        else reject(err);
      });
      s.bind(cong, h, () => { s.removeAllListeners('error'); s.on('error', onLoi); resolve(s); });
    };
    tao(host, host === '::');
  });
}

// taoMayDich(opts) -> { batDau(): Promise<{http, https, stun, dns, quic, spkiSha256}>, dung(): Promise }
function taoMayDich({
  host = '::',
  cong = { http: 8080, https: 8443, stun: 3478, dns: 53, quic: 443 },
  ipTraLoi = { v4: null, v6: null }, // DNS trả về địa chỉ này (máy đích); null = không có bản ghi
  vungDns = null, // ghi chú cho trang thử: tên miền thuộc vùng này hỏi về DNS bẫy
  nhatKy,
  chungThu = null,
  // chiTraLoiVung (B4e): chỉ trả địa chỉ cho tên thuộc vungDns; tên khác vẫn GHI nhật ký nhưng nhận NXDOMAIN — để ứng dụng khác
  // trên máy thử (DNS cả máy trỏ về đây trong buổi đo) không nối nhầm tới máy đích, làm nhiễu phép đo.
  chiTraLoiVung = false,
  choTaiNhatKyTu = [], // IP được tải nhật ký qua GET /nhat-ky.jsonl (máy thử, để công cụ phân tích tự lấy); rỗng = tắt
} = {}) {
  if (!nhatKy) throw new Error('may-dich: thiếu nhatKy');
  const ct = chungThu || taoChungThu({ cn: 'no1td-may-dich', tenMien: ['localhost', ...(vungDns ? [`*.${vungDns}`] : [])],
    ip: ['127.0.0.1', '::1', ...[ipTraLoi.v4, ipTraLoi.v6].filter(Boolean)] });
  const ketNoi = new Set();
  const diaChiDns = { ipv4: ipTraLoi.v4 || null, ipv6: ipTraLoi.v6 || null };
  const vungChuan = vungDns ? String(vungDns).toLowerCase().replace(/\.$/, '') : null;
  const traLoiCho = (q) => {
    const t = String(q.ten || '').toLowerCase().replace(/\.$/, '');
    const trongVung = vungChuan && (t === vungChuan || t.endsWith(`.${vungChuan}`));
    return chiTraLoiVung && !trongVung ? { ...diaChiDns, khongTonTai: true } : diaChiDns;
  };
  const choTaiNhatKy = new Set(choTaiNhatKyTu.map(chuanHoaDiaChi));
  const udp = [];
  let mayHttp = null;
  let mayHttps = null;
  let mayDnsTcp = null;
  let congThat = null;

  function ghiKetNoi(socket, dich) {
    ketNoi.add(socket);
    socket.on('close', () => ketNoi.delete(socket));
    nhatKy.ghi('tcp', { ip: socket.remoteAddress, cong: socket.remotePort, dich, congDich: socket.localPort });
  }

  // Lỗi bất kỳ ở đây không được làm sập máy đích (mất bằng chứng cho mọi kết nối sau): mọi lời gọi đi qua xuLyAnToan.
  const loiNoiBo = (noi, err) => nhatKy.ghi('loi', { noi, loi: String(err && err.message).slice(0, 200) });

  async function xuLy(req, res, dich) {
    const ip = req.socket.remoteAddress;
    let u = null;
    try { u = new URL(req.url, 'http://x'); } catch { /* URL hỏng: vẫn ghi yêu cầu, trả 400 */ }
    const ma = layMaThu(req.url);
    nhatKy.ghi('http', { ip, cong: req.socket.remotePort, congDich: req.socket.localPort, dich, phuongThuc: req.method, duongDan: u ? u.pathname : null,
      urlHong: !u, ma, host: req.headers.host || null, ua: req.headers['user-agent'] || null });
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...KHONG_LUU_DEM }); res.end(JSON.stringify(obj)); };
    if (!u) return json(400, { ok: false });
    // Ca S4 (B4e): tên bắt đầu "s4." qua HTTPS được báo có HTTP/3 ở cổng QUIC-bẫy — mời trình duyệt thử QUIC (UDP).
    if (dich === 'https' && congThat.quic && /^s4\./i.test(String(req.headers.host || ''))) res.setHeader('Alt-Svc', `h3=":${congThat.quic}"; ma=300`);
    const tep = (ten, kieu) => { res.writeHead(200, { 'Content-Type': `${kieu}; charset=utf-8`, ...KHONG_LUU_DEM }); return res.end(fs.readFileSync(path.join(THU_MUC_TRANG, ten))); };
    try {
      if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/trang-thu')) return tep('index.html', 'text/html');
      if (req.method === 'GET' && u.pathname === '/trang-thu.js') return tep('trang-thu.js', 'text/javascript');
      // Ca S14 (B4e): trang đăng ký service worker và chính service worker.
      if (req.method === 'GET' && u.pathname === '/sw-thu') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...KHONG_LUU_DEM });
        return res.end('<!doctype html><meta charset="utf-8"><title>no1td S14</title><p id="tt">…</p><script src="/sw-thu.js"></script>');
      }
      if (req.method === 'GET' && u.pathname === '/sw-thu.js') return tep('sw-thu.js', 'text/javascript');
      if (req.method === 'GET' && u.pathname === '/sw.js') return tep('sw.js', 'text/javascript');
      if (req.method === 'GET' && u.pathname === '/cau-hinh.json') {
        return json(200, { congStun: congThat.stun, congHttp: congThat.http, vungDns });
      }
      if (u.pathname.startsWith('/t/') || u.pathname === '/ip') return json(200, { ok: true, ma, ipThay: chuanHoaDiaChi(ip) });
      if (req.method === 'GET' && u.pathname === '/nhat-ky.jsonl') {
        // Nhật ký có IP thật: chỉ trả cho đúng IP được cho phép; mặc định tắt (404 như đường dẫn không tồn tại).
        if (!choTaiNhatKy.has(chuanHoaDiaChi(ip))) return json(404, { ok: false });
        // Chỉ trả sự kiện từ thời điểm ?tu=<ISO> (bắt buộc): bên tải chỉ nhận đúng khoảng buổi đo, không phải cả nhật ký.
        const tu = Date.parse(u.searchParams.get('tu') || '');
        if (!Number.isFinite(tu)) return json(400, { ok: false, loi: 'cần ?tu=<thời điểm ISO>' });
        // Không cho lấy lùi quá 2 giờ: chỉ dùng cho buổi đo vừa chạy, không phải để tải lịch sử.
        if (tu < Date.now() - 2 * 3600_000) return json(400, { ok: false, loi: 'chỉ lấy được trong 2 giờ gần nhất' });
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', ...KHONG_LUU_DEM });
        return res.end(nhatKy.suKien.filter((e) => Date.parse(e.t) >= tu).map((e) => `${JSON.stringify(e)}\n`).join(''));
      }
      if (req.method === 'POST' && u.pathname === '/ice') {
        const than = JSON.parse(await docThan(req));
        const ung = Array.isArray(than.ungVien) ? than.ungVien.slice(0, 50).map((c) => String(c).slice(0, 300)) : [];
        nhatKy.ghi('ice', { ip, ma: typeof than.ma === 'string' && than.ma.length <= 80 ? than.ma : null, ungVien: ung });
        return json(200, { ok: true });
      }
      return json(404, { ok: false });
    } catch (err) {
      return json(400, { ok: false, loi: String(err.message).slice(0, 200) });
    }
  }

  function xuLyWs(req, socket, dich) {
    const khoa = req.headers['sec-websocket-key'];
    const ma = layMaThu(req.url);
    nhatKy.ghi('ws', { ip: socket.remoteAddress, cong: socket.remotePort, congDich: socket.localPort, dich, suKien: 'mo', ma });
    if (!khoa) { socket.destroy(); return; }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${g.chapNhanWs(khoa)}\r\n\r\n`);
    const doc = g.boDocKhungWs(({ opcode, du }) => {
      if (opcode === 0x8) { socket.end(Buffer.from([0x88, 0])); return; }
      if (opcode === 0x9) { socket.write(Buffer.concat([Buffer.from([0x8a, du.length]), du])); return; }
      if (opcode !== 0x1) return;
      const chu = du.toString('utf8').slice(0, 200);
      nhatKy.ghi('ws', { ip: socket.remoteAddress, cong: socket.remotePort, dich, suKien: 'tin', ma: layMaThu(`/?ma=${encodeURIComponent(chu)}`) || ma });
      socket.write(g.khungVanBan(JSON.stringify({ ok: true, ipThay: chuanHoaDiaChi(socket.remoteAddress) })));
    });
    socket.on('data', (d) => { try { doc(d); } catch { socket.destroy(); } });
    socket.on('error', () => {});
  }

  async function batDauTho() {
    mayHttp = http.createServer((q, r) => { xuLy(q, r, 'http').catch((e) => { loiNoiBo('http', e); r.destroy(); }); });
    mayHttp.on('connection', (s) => ghiKetNoi(s, 'http'));
    mayHttp.on('upgrade', (q, s) => { try { xuLyWs(q, s, 'http'); } catch (e) { loiNoiBo('ws', e); s.destroy(); } });
    // Yêu cầu HTTP hỏng mà bộ phân tích từ chối: kết nối đã được ghi ở 'connection'; ghi thêm lỗi, trả 400.
    const loiPhanTich = (noi) => (e, s) => {
      loiNoiBo(noi, e);
      if (s.writable) s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else s.destroy();
    };
    mayHttp.on('clientError', loiPhanTich('http-phan-tich'));
    mayHttps = https.createServer({ cert: ct.certPem, key: ct.keyPem }, (q, r) => { xuLy(q, r, 'https').catch((e) => { loiNoiBo('https', e); r.destroy(); }); });
    mayHttps.on('connection', (s) => ghiKetNoi(s, 'https'));
    mayHttps.on('upgrade', (q, s) => { try { xuLyWs(q, s, 'https'); } catch (e) { loiNoiBo('ws', e); s.destroy(); } });
    mayHttps.on('clientError', loiPhanTich('https-phan-tich'));
    // Bắt tay TLS hỏng: kết nối TCP đã được ghi ở 'connection'; ghi thêm lý do để đối chiếu.
    mayHttps.on('tlsClientError', (e) => loiNoiBo('tls', e));
    mayDnsTcp = net.createServer((s) => {
      ghiKetNoi(s, 'dns-tcp');
      let dem = Buffer.alloc(0);
      s.on('data', (d) => {
        dem = Buffer.concat([dem, d]);
        while (dem.length >= 2 && dem.length >= 2 + dem.readUInt16BE(0)) {
          const goi = dem.subarray(2, 2 + dem.readUInt16BE(0));
          dem = dem.subarray(2 + goi.length);
          const q = g.docDns(goi);
          nhatKy.ghi('dns', { ip: s.remoteAddress, cong: s.remotePort, congDich: s.localPort, giaoThuc: 'tcp', ten: q ? q.ten : null, kieu: q ? q.tenKieu : null, hong: !q });
          if (q) { const tl = g.traLoiDns(goi, q, traLoiCho(q)); const dd = Buffer.alloc(2); dd.writeUInt16BE(tl.length); s.write(Buffer.concat([dd, tl])); }
        }
      });
      s.on('error', () => {});
    });

    congThat = {
      http: await ngheTcp(mayHttp, host, cong.http),
      https: await ngheTcp(mayHttps, host, cong.https),
      dns: null, stun: null, quic: null,
    };
    if (cong.stun !== null) {
      const s = await ngheUdp(host, cong.stun, (sock, m, r) => {
        const yc = g.docStun(m);
        nhatKy.ghi('stun', { ip: r.address, cong: r.port, congDich: congThat.stun, hopLe: Boolean(yc), kieu: yc ? yc.kieu : null });
        if (yc && yc.kieu === 0x0001) sock.send(g.traLoiStun(yc, r.address, r.port), r.port, r.address);
      }, (e) => loiNoiBo('udp-stun', e));
      udp.push(s);
      congThat.stun = s.address().port;
    }
    if (cong.dns !== null) {
      const s = await ngheUdp(host, cong.dns, (sock, m, r) => {
        const q = g.docDns(m);
        nhatKy.ghi('dns', { ip: r.address, cong: r.port, congDich: congThat.dns, giaoThuc: 'udp', ten: q ? q.ten : null, kieu: q ? q.tenKieu : null, hong: !q });
        if (q) sock.send(g.traLoiDns(m, q, traLoiCho(q)), r.port, r.address);
      }, (e) => loiNoiBo('udp-dns', e));
      udp.push(s);
      congThat.dns = s.address().port;
      await ngheTcp(mayDnsTcp, host, congThat.dns);
    }
    if (cong.quic !== null) {
      const s = await ngheUdp(host, cong.quic, (_sock, m, r) => {
        nhatKy.ghi('udp', { ip: r.address, cong: r.port, congDich: congThat.quic, doDai: m.length });
      }, (e) => loiNoiBo('udp-quic', e));
      udp.push(s);
      congThat.quic = s.address().port;
    }
    return { ...congThat, spkiSha256: ct.spkiSha256 };
  }

  async function dung() {
    for (const s of ketNoi) s.destroy();
    for (const s of udp) { try { s.close(); } catch { /* đã đóng */ } }
    await Promise.all([mayHttp, mayHttps, mayDnsTcp].filter((m) => m && m.listening).map((m) => new Promise((r) => m.close(() => r()))));
  }

  // Khởi động hỏng giữa chừng (VD cổng thứ ba bị chiếm): đóng mọi thứ đã mở rồi mới báo lỗi, không để cổng treo.
  async function batDau() {
    try {
      return await batDauTho();
    } catch (err) {
      await dung().catch(() => {});
      throw err;
    }
  }

  return { batDau, dung };
}

// ---------------------------------------------------------------- dòng lệnh
function docThamSo(argv) {
  const o = {};
  for (const a of argv) {
    const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a);
    if (m) o[m[1]] = m[2] === undefined ? true : m[2];
  }
  return o;
}

function diaChiLan() {
  const out = [];
  for (const [ten, ds] of Object.entries(os.networkInterfaces())) {
    for (const d of ds || []) if (!d.internal) out.push(`${d.address} (${ten})`);
  }
  return out;
}

async function chayDongLenh() {
  const ts = docThamSo(process.argv.slice(2));
  if (ts.help || ts['tro-giup']) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(0, 14).join('\n'));
    return;
  }
  const ipMayThu = new Set(String(ts['ip-may-thu'] || '').split(',').filter(Boolean).map(chuanHoaDiaChi));
  const so = (k, md) => (ts[k] === 'tat' ? null : Number(ts[k] ?? md));
  const tep = ts['nhat-ky'] || path.join(process.cwd(), '.spike-data', `may-dich-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const mau = process.stdout.isTTY ? { do: '\x1b[31;1m', vang: '\x1b[33m', het: '\x1b[0m' } : { do: '', vang: '', het: '' };
  const nhatKy = taoNhatKy({
    tep, nguon: 'may-dich',
    onSuKien(e) {
      const gio = e.t.slice(11, 19);
      if (e.loai === 'loi') { console.log(`${mau.vang}${gio}  LỖI  ${e.noi}: ${e.loi}${mau.het}`); return; }
      const that = ipMayThu.has(e.ip);
      const chiTiet = e.loai === 'http' ? `${e.phuongThuc} ${e.duongDan}` : e.loai === 'dns' ? `${e.kieu} ${e.ten}`
        : e.loai === 'ice' ? `${e.ungVien.length} ứng viên ICE trang thấy` : e.loai === 'tcp' ? `kết nối ${e.dich}` : (e.suKien || '');
      const dong = `${gio}  ${e.loai.toUpperCase().padEnd(5)} ${String(e.ip).padEnd(40)} [${e.nhom}]${e.ma ? `  ma=${e.ma}` : ''}  ${chiTiet}`;
      console.log(that ? `${mau.do}${dong}   ⚠ IP THẬT CỦA MÁY THỬ${mau.het}` : dong);
    },
  });
  const may = taoMayDich({
    host: ts.host || '::',
    cong: { http: so('cong-http', 8080), https: so('cong-https', 8443), stun: so('cong-stun', 3478), dns: so('cong-dns', 53), quic: so('cong-quic', 443) },
    ipTraLoi: { v4: ts['ip-tra-loi'] || null, v6: ts['ip-tra-loi-v6'] || null },
    vungDns: ts['vung-dns'] || null,
    choTaiNhatKyTu: String(ts['cho-tai-nhat-ky-tu'] || '').split(',').filter(Boolean),
    nhatKy,
  });
  let c;
  try {
    c = await may.batDau();
  } catch (err) {
    console.error(`Không mở được cổng: ${err.message}${err.code === 'EACCES' ? ' (cổng < 1024 cần quyền; thử --cong-dns=5353 --cong-quic=4433)' : ''}`);
    process.exit(1);
  }
  console.log('MÁY ĐÍCH no1td M2 — chỉ ghi nhận, không chuyển tiếp.');
  console.log(`  Địa chỉ máy này: ${diaChiLan().join(', ') || '(không thấy)'}`);
  console.log(`  HTTP ${c.http} · HTTPS ${c.https} · STUN ${c.stun ?? 'tắt'}/udp · DNS ${c.dns ?? 'tắt'}/udp+tcp · QUIC-bẫy ${c.quic ?? 'tắt'}/udp`);
  console.log(`  Trang thử: http://<địa chỉ máy này>:${c.http}/trang-thu?ma=<mã>`);
  console.log(`  SPKI chứng thư HTTPS (cho --ignore-certificate-errors-spki-list): ${c.spkiSha256}`);
  console.log(`  IP thật của máy thử cần cảnh báo: ${[...ipMayThu].join(', ') || `${mau.vang}(chưa đặt --ip-may-thu)${mau.het}`}`);
  console.log(`  Nhật ký: ${tep}`);
  console.log('  Ctrl+C để dừng.\n');
  const thoat = async () => { await may.dung(); nhatKy.dong(); process.exit(0); };
  process.on('SIGINT', thoat);
  process.on('SIGTERM', thoat);
}

if (require.main === module) chayDongLenh();

module.exports = { taoMayDich };
