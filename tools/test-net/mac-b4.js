#!/usr/bin/env node
'use strict';

// MÁY ĐÍCH + PROXY THỬ cho buổi đo B4e (M2; kế hoạch con docs/plans/M2_B4_RANH_GIOI_MANG.md, Q2) — chạy trên Mac, MỘT cửa sổ:
//   - máy đích (may-dich.js): HTTP 8080, HTTPS 8443, STUN 3478/udp, DNS 53, QUIC-bẫy 443/udp — ghi IP nào thực sự kết nối tới;
//   - ba proxy thử (proxy-thu.js): HTTP 18080, HTTPS-tới-proxy 18443, SOCKS5 11080 — nghe IPv4 + IPv6, CHỈ nhận từ máy thử,
//     bắt buộc xác thực; tên vùng thử được proxy đưa về máy đích (v6.<vùng> → IPv6 của Mac cho ca S12, còn lại → IPv4);
//   - cổng điều khiển 18999 (CHỈ nhận từ máy thử): máy thử lấy cấu hình phiên (cổng, cặp đăng nhập GIẢ, mã khóa chứng thư), tắt/bật
//     proxy (ca S5) và tải nhật ký của buổi đo.
// Cặp đăng nhập proxy là GIẢ, sinh ngẫu nhiên MỖI LẦN CHẠY, chỉ nằm trong bộ nhớ (không in ra, không vào nhật ký). Máy thử nhận nó
// qua cổng điều khiển (HTTP thuần, mạng nhà) — nên nó CÓ trong bản ghi gói tin của buổi đo (chỉ ở .spike-data/), như chính lời xác
// thực Basic cầu gửi tới proxy HTTP thử. Cổng điều khiển chỉ kiểm IP nguồn: CHỈ dùng trong mạng nhà, KHÔNG BAO GIỜ với proxy thật.
//
//   node tools/test-net/mac-b4.js --ip-may-thu=<IPv4 Windows>,<IPv6 Windows…> --ip-mac=<IPv4 Mac> [--ip-mac-v6=<IPv6 Mac>]
//
// Nhật ký: .spike-data/b4-may-dich-<thời điểm>.jsonl, .spike-data/b4-proxy-<thời điểm>.jsonl (không lên git). Ctrl+C để dừng.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { taoMayDich } = require('./may-dich');
const { taoProxy } = require('./proxy-thu');
const { taoNhatKy, chuanHoaDiaChi } = require('./lib/nhat-ky');
const { phanTichDiaChi } = require('./lib/dia-chi');
const { taoChungThu } = require('./lib/chung-thu');

const CONG_PROXY = { http: 18080, https: 18443, socks5: 11080 };
const CONG_DIEU_KHIEN = 18999;
const VUNG = 'thu.no1td';

// Tạo cặp đăng nhập giả (chỉ trong bộ nhớ).
const capGia = () => ({ ten: `thu-${crypto.randomBytes(3).toString('hex')}`, matKhau: crypto.randomBytes(18).toString('base64url') });

// Đọc nhật ký từ TỆP (đầy đủ, không giới hạn bộ nhớ), chỉ sự kiện từ thời điểm tu (ms). Dòng hỏng => báo, không bỏ qua lặng lẽ.
function docTuTep(tep, tu) {
  const ra = [];
  let hong = 0;
  for (const dong of fs.readFileSync(tep, 'utf8').split('\n')) {
    if (!dong.trim()) continue;
    let e;
    try { e = JSON.parse(dong); } catch { hong += 1; continue; }
    if (Date.parse(e.t) >= tu) ra.push(e);
  }
  return { suKien: ra, hong };
}

// taoMacB4(...) -> { batDau(): Promise<{ cong, mayDich, proxy }>, dung() } (tách khỏi dòng lệnh để kiểm thử được trên loopback)
function taoMacB4({ ipMayThu, ipMac, ipMacV6 = null, thuMuc, host = '::', cong = {}, congDieuKhien = CONG_DIEU_KHIEN, inRa = () => {} }) {
  const choPhep = new Set(ipMayThu.map((x) => { const p = phanTichDiaChi(x); if (!p.ho) throw new Error(`mac-b4: IP máy thử không hợp lệ: ${x}`); return p.ip; }));
  if (!choPhep.size) throw new Error('mac-b4: cần IP máy thử');
  if (phanTichDiaChi(ipMac).ho !== 4) throw new Error('mac-b4: --ip-mac phải là IPv4 của Mac');
  if (ipMacV6 && phanTichDiaChi(ipMacV6).ho !== 6) throw new Error('mac-b4: --ip-mac-v6 phải là IPv6 của Mac');
  const dau = new Date().toISOString().replace(/[:.]/g, '-');
  const cap = { http: capGia(), https: capGia(), socks5: capGia() };
  const nkDich = taoNhatKy({ tep: path.join(thuMuc, `b4-may-dich-${dau}.jsonl`), nguon: 'may-dich', gioiHanBoNho: 50_000, onSuKien: inRa });
  const nkProxy = taoNhatKy({ tep: path.join(thuMuc, `b4-proxy-${dau}.jsonl`), nguon: 'proxy', gioiHanBoNho: 50_000,
    anGiaTri: Object.values(cap).map((c) => c.matKhau), onSuKien: inRa });
  const ctProxy = taoChungThu({ cn: 'no1td-proxy-b4', tenMien: ['localhost'], ip: ['127.0.0.1', '::1', ipMac, ...(ipMacV6 ? [ipMacV6] : [])] });
  // Thứ tự quan trọng: khóa cụ thể (v6.<vùng>) trước khóa chung (<vùng>).
  const anhXaTen = { ...(ipMacV6 ? { [`v6.${VUNG}`]: ipMacV6 } : {}), [VUNG]: ipMac };
  const may = taoMayDich({ host, cong: { http: 8080, https: 8443, stun: 3478, dns: 53, quic: 443, ...(cong.mayDich || {}) },
    ipTraLoi: { v4: ipMac, v6: ipMacV6 }, vungDns: VUNG, chiTraLoiVung: true, choTaiNhatKyTu: [...choPhep], nhatKy: nkDich });
  const proxy = {}; // loai -> { p, cong, dangChay }
  let mayDk = null;
  let kq = null;

  const congProxy = (loai) => (cong.proxy && cong.proxy[loai] !== undefined ? cong.proxy[loai] : CONG_PROXY[loai]);
  async function batProxy(loai) {
    const p = taoProxy({ loai, host, cong: proxy[loai] ? proxy[loai].cong : congProxy(loai), dangNhap: cap[loai], nhatKy: nkProxy,
      chiNhanTu: [...choPhep], chungThu: loai === 'https' ? ctProxy : null, anhXaTen });
    const c = await p.batDau();
    proxy[loai] = { p, cong: c, dangChay: true };
    return c;
  }
  async function tatProxy(loai) {
    if (!proxy[loai] || !proxy[loai].dangChay) return false;
    await proxy[loai].p.dung(); // ngừng nghe VÀ cắt mọi kết nối đang mở (proxy "chết")
    proxy[loai].dangChay = false;
    return true;
  }

  function xuLyDk(req, res) {
    const ip = chuanHoaDiaChi(req.socket.remoteAddress);
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!choPhep.has(ip)) { req.socket.destroy(); return; } // không trả lời máy khác
    let u;
    try { u = new URL(req.url, 'http://x'); } catch { return json(400, { ok: false }); }
    nkProxy.ghi('dieu-khien', { ip: req.socket.remoteAddress, phuongThuc: req.method, duongDan: u.pathname });
    (async () => {
      if (req.method === 'GET' && u.pathname === '/b4/cau-hinh') {
        return json(200, {
          ok: true, vung: VUNG, ipMac, ipMacV6, mayDich: { ...kq.mayDich },
          proxy: Object.fromEntries(Object.keys(cap).map((l) => [l, { cong: proxy[l].cong, ten: cap[l].ten, matKhau: cap[l].matKhau,
            ...(l === 'https' ? { spkiSha256: ctProxy.spkiSha256 } : {}) }])),
        });
      }
      const m = /^\/b4\/proxy\/(http|https|socks5)\/(tat|bat)$/.exec(u.pathname);
      if (req.method === 'POST' && m) {
        const [, loai, lenh] = m;
        const doi = lenh === 'tat' ? await tatProxy(loai) : (proxy[loai].dangChay ? false : (await batProxy(loai), true));
        nkProxy.ghi('dieu-khien', { lenh, loaiProxy: loai, daDoi: doi });
        return json(200, { ok: true, lenh, loai, daDoi: doi, t: Date.now() });
      }
      if (req.method === 'GET' && u.pathname === '/b4/nhat-ky') {
        const tu = Date.parse(u.searchParams.get('tu') || '');
        const nk = { 'may-dich': nkDich, proxy: nkProxy }[u.searchParams.get('nguon')];
        if (!nk || !Number.isFinite(tu)) return json(400, { ok: false, loi: 'cần ?nguon=may-dich|proxy&tu=<ISO>' });
        if (tu < Date.now() - 3 * 3600_000) return json(400, { ok: false, loi: 'chỉ lấy được trong 3 giờ gần nhất' });
        if (nk.trangThai.loiGhi) return json(500, { ok: false, loi: `nhật ký ghi lỗi: ${nk.trangThai.loiGhi}` });
        const { suKien, hong } = docTuTep(nk.tep, tu);
        return json(200, { ok: true, hong, suKien });
      }
      return json(404, { ok: false });
    })().catch((e) => { if (!res.headersSent) json(500, { ok: false, loi: String(e.message).slice(0, 200) }); });
  }

  return {
    nhatKy: { mayDich: nkDich, proxy: nkProxy },
    async batDau() {
      try {
        const md = await may.batDau();
        for (const loai of Object.keys(cap)) await batProxy(loai);
        mayDk = http.createServer(xuLyDk);
        await new Promise((r, tc) => { mayDk.once('error', tc); mayDk.listen({ port: congDieuKhien, host, ipv6Only: false }, r); });
        kq = { congDieuKhien: mayDk.address().port, mayDich: md, proxy: Object.fromEntries(Object.entries(proxy).map(([l, x]) => [l, x.cong])), spkiProxy: ctProxy.spkiSha256 };
        return kq;
      } catch (e) {
        await this.dung().catch(() => {});
        throw e;
      }
    },
    async dung() {
      if (mayDk) { mayDk.closeAllConnections(); await new Promise((r) => mayDk.close(() => r())); }
      for (const l of Object.keys(proxy)) await tatProxy(l);
      await may.dung();
      nkDich.dong(); nkProxy.dong();
    },
  };
}

async function chayDongLenh() {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  if (!ts['ip-may-thu'] || !ts['ip-mac']) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(0, 15).join('\n'));
    process.exit(1);
  }
  const ipMayThu = new Set(String(ts['ip-may-thu']).split(',').filter(Boolean).map(chuanHoaDiaChi));
  const mau = process.stdout.isTTY ? { do: '\x1b[31;1m', het: '\x1b[0m' } : { do: '', het: '' };
  const inRa = (e) => {
    const that = ipMayThu.has(e.ip) && e.nguon === 'may-dich';
    const ct = e.loai === 'http' ? `${e.phuongThuc} ${e.duongDan}` : e.loai === 'dns' ? `${e.kieu} ${e.ten}` : (e.suKien || e.lenh || e.duongDan || '');
    const dong = `${e.t.slice(11, 19)}  ${e.nguon.padEnd(8)} ${String(e.loai).toUpperCase().padEnd(10)} ${String(e.ip ?? '').padEnd(40)}${e.ma ? ` ma=${e.ma}` : ''}  ${ct}`;
    console.log(that ? `${mau.do}${dong}   ⚠ IP THẬT CỦA MÁY THỬ${mau.het}` : dong);
  };
  const thuMuc = path.join(process.cwd(), '.spike-data');
  fs.mkdirSync(thuMuc, { recursive: true, mode: 0o700 });
  const m = taoMacB4({ ipMayThu: [...ipMayThu], ipMac: ts['ip-mac'], ipMacV6: ts['ip-mac-v6'] || null, thuMuc, inRa });
  let c;
  try { c = await m.batDau(); } catch (e) { console.error(`Không khởi động được: ${e.message}`); process.exit(1); }
  const dc = Object.values(os.networkInterfaces()).flat().filter((a) => a && !a.internal).map((a) => a.address);
  console.log('MÁY ĐÍCH + PROXY THỬ B4 — chỉ ghi nhận; proxy chỉ nhận từ máy thử.');
  console.log(`  Địa chỉ máy này: ${dc.join(', ')}`);
  console.log(`  Máy đích: HTTP ${c.mayDich.http} · HTTPS ${c.mayDich.https} · STUN ${c.mayDich.stun}/udp · DNS ${c.mayDich.dns} · QUIC-bẫy ${c.mayDich.quic}/udp`);
  console.log(`  Proxy thử: HTTP ${c.proxy.http} · HTTPS ${c.proxy.https} · SOCKS5 ${c.proxy.socks5} (cặp đăng nhập GIẢ, chỉ trong bộ nhớ)`);
  console.log(`  Cổng điều khiển: ${c.congDieuKhien} (chỉ máy thử) · IP máy thử: ${[...ipMayThu].join(', ')}`);
  console.log(`  Nhật ký: ${m.nhatKy.mayDich.tep}, ${m.nhatKy.proxy.tep}`);
  console.log('  Ctrl+C để dừng.\n');
  const thoat = async () => { await m.dung().catch(() => {}); process.exit(0); };
  process.on('SIGINT', thoat);
  process.on('SIGTERM', thoat);
}

if (require.main === module) chayDongLenh();

module.exports = { taoMacB4, CONG_PROXY, CONG_DIEU_KHIEN, VUNG };
