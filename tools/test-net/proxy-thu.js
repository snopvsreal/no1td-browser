#!/usr/bin/env node
'use strict';

// PROXY THỬ của M2 (B2): HTTP (CONNECT + yêu cầu dạng URL tuyệt đối), HTTPS-tới-proxy (TLS giữa trình duyệt/cầu và proxy),
// SOCKS5 (tên/mật khẩu RFC 1929, phân giải tên ở phía proxy). Bắt buộc xác thực. Ghi nhật ký ai kết nối, xác thực đúng/sai,
// đích nào — KHÔNG BAO GIỜ ghi mật khẩu.
//
//   node tools/test-net/proxy-thu.js --loai=http   --cong=18080 --ten=proxy-1 [--chi-nhan-tu=192.168.1.10]
//   node tools/test-net/proxy-thu.js --loai=https  --cong=18443 --ten=proxy-2
//   node tools/test-net/proxy-thu.js --loai=socks5 --cong=11080 --ten=proxy-3
//   thêm --anh-xa=thu.no1td=<IP máy đích> để proxy đưa tên vùng thử về máy đích (B4)
//
// Thông tin đăng nhập: .spike-secrets/proxy-thu.json, mỗi --ten một cặp tên/mật khẩu GIẢ sinh ngẫu nhiên lần đầu.
// Tệp này bị .gitignore chặn, không gửi Codex, không gõ vào khung chat. Proxy thật (nếu mua) chủ dự án tự nhập vào đó.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const { taoNhatKy, chuanHoaDiaChi, phanNhom } = require('./lib/nhat-ky');
const { phanTichDiaChi } = require('./lib/dia-chi');
const { taoChungThu } = require('./lib/chung-thu');

function soSanhAnToan(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Proxy-Authorization: Basic base64(user:pass) -> 'dung' | 'sai' | 'thieu'
function kiemTraBasic(header, dangNhap) {
  if (!header) return 'thieu';
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header.trim());
  if (!m) return 'sai';
  const giai = Buffer.from(m[1], 'base64').toString('utf8');
  const i = giai.indexOf(':');
  if (i < 0) return 'sai';
  return soSanhAnToan(giai.slice(0, i), dangNhap.ten) && soSanhAnToan(giai.slice(i + 1), dangNhap.matKhau) ? 'dung' : 'sai';
}

function tachDich(chuoi, congMacDinh) {
  const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(chuoi) || /^([^:]+)(?::(\d+))?$/.exec(chuoi);
  if (!m) return null;
  const cong = Number(m[2] || congMacDinh);
  if (!Number.isInteger(cong) || cong < 1 || cong > 65535) return null;
  return { host: m[1], cong };
}

// taoProxy({ loai, host, cong, dangNhap: { ten, matKhau }, nhatKy, chiNhanTu: [ip], chungThu, anhXaTen })
//   anhXaTen: { 'thu.no1td': '192.168.1.10' } — tên bằng hoặc kết thúc bằng '.<khóa>' được proxy phân giải thành IP đó
//   (B4: trình duyệt thử chỉ gửi TÊN cho cầu; proxy thử trên Mac đưa tên vùng thử về máy đích). Không khớp: phân giải bình thường.
//   -> { batDau(): Promise<cong>, dung(): Promise, ngatHet() }
function taoProxy({ loai, host = '127.0.0.1', cong = 0, dangNhap, nhatKy, chiNhanTu = [], chungThu = null, anhXaTen = {} }) {
  const anhXa = Object.entries(anhXaTen).map(([k, v]) => {
    if (!phanTichDiaChi(v).ho) throw new Error('proxy-thu: anhXaTen[' + k + '] không phải IP: ' + v);
    return [k.toLowerCase().replace(/[.]$/, ''), phanTichDiaChi(v).ip];
  });
  const phanGiai = (h) => {
    const t = String(h).toLowerCase().replace(/[.]$/, '');
    const m = anhXa.find(([k]) => t === k || t.endsWith('.' + k));
    return m ? m[1] : h;
  };
  if (!['http', 'https', 'socks5'].includes(loai)) throw new Error(`proxy-thu: loại không hỗ trợ: ${loai}`);
  if (!dangNhap || !dangNhap.ten || !dangNhap.matKhau) throw new Error('proxy-thu: thiếu thông tin đăng nhập');
  if (!nhatKy) throw new Error('proxy-thu: thiếu nhatKy');
  // Danh sách nguồn phải là IP hợp lệ; nghe ngoài loopback BẮT BUỘC có danh sách (áp cho cả API, không chỉ dòng lệnh).
  const choPhep = new Set(chiNhanTu.map((ip) => {
    const p = phanTichDiaChi(ip);
    if (!p.ho) throw new Error(`proxy-thu: --chi-nhan-tu không phải IP hợp lệ: ${ip}`);
    return p.ip;
  }));
  if (phanNhom(host) !== 'loopback' && choPhep.size === 0) {
    throw new Error(`proxy-thu: nghe trên ${host} (ngoài máy) cần danh sách chiNhanTu`);
  }
  const ketNoi = new Set();
  let may = null;

  const theoDoi = (s) => { ketNoi.add(s); s.on('close', () => ketNoi.delete(s)); s.on('error', () => {}); };
  function nhanKetNoi(s) {
    theoDoi(s);
    const ip = chuanHoaDiaChi(s.remoteAddress); // so danh sách theo IP (không theo zone)
    if (choPhep.size && !choPhep.has(ip)) {
      nhatKy.ghi('proxy', { ip: s.remoteAddress, cong: s.remotePort, loai, suKien: 'tu-choi-nguon' });
      s.destroy();
      return false;
    }
    nhatKy.ghi('proxy', { ip: s.remoteAddress, cong: s.remotePort, loai, suKien: 'ket-noi' }); // địa chỉ gốc: giữ zone
    return true;
  }

  function noiToi(dich, ip, onOk, onLoi) {
    const ra = net.connect({ host: phanGiai(dich.host), port: dich.cong });
    theoDoi(ra);
    ra.once('connect', () => {
      nhatKy.ghi('proxy', { ip, loai, suKien: 'noi-dich', dich: `${dich.host}:${dich.cong}`, diaChiDich: ra.remoteAddress });
      onOk(ra);
    });
    ra.once('error', (err) => {
      nhatKy.ghi('proxy', { ip, loai, suKien: 'loi-dich', dich: `${dich.host}:${dich.cong}`, loi: err.code || err.message });
      onLoi(err);
    });
  }

  // ---- HTTP / HTTPS-tới-proxy
  function taoMayHttp() {
    const tl407 = (res) => { res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="no1td-proxy-thu"', 'Content-Length': 0 }); res.end(); };
    const xuLyYeuCau = (req, res) => {
      const ip = chuanHoaDiaChi(req.socket.remoteAddress);
      const xt = kiemTraBasic(req.headers['proxy-authorization'], dangNhap);
      nhatKy.ghi('proxy', { ip, loai, suKien: 'yeu-cau', phuongThuc: req.method, xacThuc: xt });
      if (xt !== 'dung') return tl407(res);
      let u;
      try { u = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
      if (u.protocol !== 'http:') { res.writeHead(400); return res.end(); }
      const dauRa = { ...req.headers };
      delete dauRa['proxy-authorization'];
      delete dauRa['proxy-connection'];
      const di = http.request({ host: phanGiai(u.hostname.replace(/^\[|\]$/g, '')), port: u.port || 80, method: req.method, path: `${u.pathname}${u.search}`, headers: dauRa }, (r) => {
        nhatKy.ghi('proxy', { ip, loai, suKien: 'noi-dich', dich: `${u.hostname}:${u.port || 80}`, diaChiDich: r.socket.remoteAddress });
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      di.on('error', (err) => {
        nhatKy.ghi('proxy', { ip, loai, suKien: 'loi-dich', dich: `${u.hostname}:${u.port || 80}`, loi: err.code || err.message });
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(di);
    };
    const m = loai === 'https'
      ? https.createServer({ cert: chungThu.certPem, key: chungThu.keyPem }, xuLyYeuCau)
      : http.createServer(xuLyYeuCau);
    m.on('connection', (s) => { nhanKetNoi(s); });
    m.on('tlsClientError', () => {});
    m.on('connect', (req, s, dau) => {
      theoDoi(s);
      const ip = chuanHoaDiaChi(s.remoteAddress);
      const xt = kiemTraBasic(req.headers['proxy-authorization'], dangNhap);
      // Chưa xác thực thì không ghi đích (bên gửi có thể nhét dữ liệu tùy ý vào đó), chỉ ghi độ dài.
      nhatKy.ghi('proxy', { ip, loai, suKien: 'connect', xacThuc: xt, ...(xt === 'dung' ? { dich: req.url } : { doDaiDich: String(req.url).length }) });
      if (xt !== 'dung') {
        s.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="no1td-proxy-thu"\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      const dich = tachDich(req.url, 443);
      if (!dich) { s.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
      noiToi(dich, ip, (ra) => {
        s.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (dau && dau.length) ra.write(dau);
        ra.pipe(s); s.pipe(ra);
      }, () => s.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
    });
    return m;
  }

  // ---- SOCKS5 (RFC 1928 + RFC 1929), chỉ CONNECT
  function taoMaySocks() {
    return net.createServer((s) => {
      if (!nhanKetNoi(s)) return;
      const ip = chuanHoaDiaChi(s.remoteAddress);
      let dem = Buffer.alloc(0);
      let buoc = 'chao';
      const doc = (d) => {
        dem = Buffer.concat([dem, d]);
        if (buoc === 'chao') {
          if (dem.length < 2 || dem.length < 2 + dem[1]) return;
          if (dem[0] !== 5) { s.destroy(); return; }
          const phuongThuc = [...dem.subarray(2, 2 + dem[1])];
          dem = dem.subarray(2 + dem[1]);
          if (!phuongThuc.includes(2)) {
            nhatKy.ghi('proxy', { ip, loai, suKien: 'chao', xacThuc: 'thieu' });
            s.end(Buffer.from([5, 0xff]));
            return;
          }
          s.write(Buffer.from([5, 2]));
          buoc = 'xac-thuc';
        }
        if (buoc === 'xac-thuc') {
          if (dem.length < 2) return;
          if (dem[0] !== 1) { nhatKy.ghi('proxy', { ip, loai, suKien: 'xac-thuc', xacThuc: 'sai-phien-ban' }); s.end(Buffer.from([1, 1])); return; }
          const ulen = dem[1];
          if (dem.length < 3 + ulen) return;
          const plen = dem[2 + ulen];
          if (dem.length < 3 + ulen + plen) return;
          const ten = dem.subarray(2, 2 + ulen).toString('utf8');
          const mk = dem.subarray(3 + ulen, 3 + ulen + plen).toString('utf8');
          dem = dem.subarray(3 + ulen + plen);
          const dung = soSanhAnToan(ten, dangNhap.ten) && soSanhAnToan(mk, dangNhap.matKhau);
          nhatKy.ghi('proxy', { ip, loai, suKien: 'xac-thuc', xacThuc: dung ? 'dung' : 'sai' });
          if (!dung) { s.end(Buffer.from([1, 1])); return; }
          s.write(Buffer.from([1, 0]));
          buoc = 'yeu-cau';
        }
        if (buoc === 'yeu-cau') {
          if (dem.length < 5) return;
          const [ver, lenh, , kieu] = dem;
          let host;
          let i;
          if (kieu === 1) { if (dem.length < 10) return; host = [...dem.subarray(4, 8)].join('.'); i = 8; }
          else if (kieu === 3) { const n = dem[4]; if (dem.length < 7 + n) return; host = dem.subarray(5, 5 + n).toString('latin1'); i = 5 + n; }
          else if (kieu === 4) {
            if (dem.length < 22) return;
            const nhom = [];
            for (let k = 4; k < 20; k += 2) nhom.push(dem.readUInt16BE(k).toString(16));
            host = nhom.join(':'); i = 20;
          } else { s.end(Buffer.from([5, 8, 0, 1, 0, 0, 0, 0, 0, 0])); return; }
          const congDich = dem.readUInt16BE(i);
          const conLai = dem.subarray(i + 2);
          s.removeListener('data', doc);
          if (ver !== 5 || lenh !== 1) {
            nhatKy.ghi('proxy', { ip, loai, suKien: 'lenh-khong-ho-tro', lenh });
            s.end(Buffer.from([5, 7, 0, 1, 0, 0, 0, 0, 0, 0]));
            return;
          }
          nhatKy.ghi('proxy', { ip, loai, suKien: 'connect', dich: `${host}:${congDich}`, phanGiaiTaiProxy: kieu === 3 });
          noiToi({ host, cong: congDich }, ip, (ra) => {
            s.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
            if (conLai.length) ra.write(conLai);
            ra.pipe(s); s.pipe(ra);
          }, () => s.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0])));
        }
      };
      s.on('data', doc);
    });
  }

  return {
    async batDau() {
      may = loai === 'socks5' ? taoMaySocks() : taoMayHttp();
      await new Promise((resolve, reject) => { may.once('error', reject); may.listen(cong, host, () => { may.off('error', reject); resolve(); }); });
      return may.address().port;
    },
    // Ngắt mọi kết nối đang mở (mô phỏng proxy chết giữa chừng, ca S5) mà không ngừng lắng nghe.
    ngatHet() { for (const s of ketNoi) s.destroy(); },
    async dung() {
      for (const s of ketNoi) s.destroy();
      if (may && may.listening) await new Promise((r) => may.close(() => r()));
    },
  };
}

// Đọc/sinh thông tin đăng nhập giả trong .spike-secrets/proxy-thu.json (quyền 600 trên macOS/Linux).
function layDangNhap(thuMucBiMat, ten) {
  const tep = path.join(thuMucBiMat, 'proxy-thu.json');
  fs.mkdirSync(thuMucBiMat, { recursive: true, mode: 0o700 });
  let tatCa = {};
  if (fs.existsSync(tep)) tatCa = JSON.parse(fs.readFileSync(tep, 'utf8'));
  if (!tatCa[ten]) {
    tatCa[ten] = { ten: `thu-${crypto.randomBytes(3).toString('hex')}`, matKhau: crypto.randomBytes(18).toString('base64url'), gia: true };
    fs.writeFileSync(tep, `${JSON.stringify(tatCa, null, 2)}\n`, { mode: 0o600 });
  }
  return { dangNhap: tatCa[ten], tep };
}

async function chayDongLenh() {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  const loai = ts.loai || 'http';
  const ten = String(ts.ten || `proxy-${loai}`);
  if (!/^[a-z0-9-]{1,40}$/.test(ten)) { console.error('--ten chỉ gồm a-z, 0-9, -'); process.exit(1); }
  const goc = process.cwd();
  // Mặc định chỉ nghe loopback. Nghe trên LAN (--host=0.0.0.0 / IP LAN) BẮT BUỘC có --chi-nhan-tu: không để proxy thử
  // mở cho mọi máy trong mạng (dù có mật khẩu).
  const host = ts.host || '127.0.0.1';
  const chiNhanTu = String(ts['chi-nhan-tu'] || '').split(',').filter(Boolean);
  if (phanNhom(host) !== 'loopback' && chiNhanTu.length === 0) {
    console.error(`Proxy nghe trên ${host} (ngoài máy) cần --chi-nhan-tu=<IP máy thử>.`);
    process.exit(1);
  }
  const { dangNhap, tep: tepBiMat } = layDangNhap(path.join(goc, '.spike-secrets'), ten);
  const tep = ts['nhat-ky'] || path.join(goc, '.spike-data', `${ten}-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const nhatKy = taoNhatKy({
    tep, nguon: ten, anGiaTri: [dangNhap.matKhau],
    onSuKien(e) { console.log(`${e.t.slice(11, 19)}  ${String(e.ip ?? '').padEnd(40)} ${e.suKien}${e.dich ? ` → ${e.dich}` : ''}${e.xacThuc ? ` (xác thực: ${e.xacThuc})` : ''}${e.loi ? ` lỗi ${e.loi}` : ''}`); },
  });
  const ct = loai === 'https' ? taoChungThu({ cn: `no1td-${ten}`, tenMien: ['localhost'], ip: ['127.0.0.1', '::1', ...String(ts['ip-chung-thu'] || '').split(',').filter(Boolean)] }) : null;
  let p;
  let cong;
  try {
    // --anh-xa=thu.no1td=192.168.1.10[,ten2=ip2]
    const anhXaTen = Object.fromEntries(String(ts['anh-xa'] || '').split(',').filter(Boolean).map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
    p = taoProxy({ loai, host, cong: Number(ts.cong || 0), dangNhap, nhatKy, chiNhanTu, chungThu: ct, anhXaTen });
    cong = await p.batDau();
  } catch (err) {
    console.error(`Không mở được proxy: ${err.message}`);
    process.exit(1);
  }
  console.log(`PROXY THỬ ${ten} (${loai}) đang nghe ${host}:${cong}. Tên đăng nhập: ${dangNhap.ten} · mật khẩu (GIẢ): trong ${tepBiMat}`);
  if (ct) console.log(`  SPKI chứng thư proxy: ${ct.spkiSha256}`);
  console.log(`  Chỉ nhận từ: ${chiNhanTu.join(', ') || 'chỉ máy này (loopback)'} · Nhật ký: ${tep}\n  Ctrl+C để dừng.`);
  const thoat = async () => { await p.dung(); nhatKy.dong(); process.exit(0); };
  process.on('SIGINT', thoat);
  process.on('SIGTERM', thoat);
}

if (require.main === module) chayDongLenh();

module.exports = { taoProxy, kiemTraBasic, layDangNhap };
