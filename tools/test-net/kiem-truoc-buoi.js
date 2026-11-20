#!/usr/bin/env node
'use strict';

// M2 B4e — KIỂM TRA TRƯỚC BUỔI ĐO (chỉ đọc, không đổi gì trên máy). Mục đích: dừng NGAY khi điều kiện chắc chắn làm hỏng buổi đo, thay
// vì mất 25–30 phút mới biết (đo 20/11/2026: Mac rời mạng giữa buổi, Wi-Fi Windows rớt, Parsec nối tới Mac).
//
//   node tools/test-net/kiem-truoc-buoi.js --mac=<IPv4 Mac> [--mac-v6=<IPv6 Mac>] [--json]
//
// [CHẶN]  Mac không trả lời cổng điều khiển / không đọc được cấu hình; Mac IPv6 không tới được (khi có --mac-v6); Chrome THẬT đang chạy
//         (chrome.exe ngoài thư mục Chromium thử .spike-data\cft — DNS cả máy trỏ về Mac khi đo, lưu lượng Chrome thật làm nhiễu).
// [CHÚ Ý] Parsec đang chạy (buổi đo sẽ dừng dịch vụ Parsec rồi bật lại — ai đang điều khiển máy qua Parsec sẽ bị ngắt); OneDrive đang chạy;
//         máy đặt tự ngủ; USB selective suspend bật (bộ Wi-Fi USB có thể bị tắt nguồn ⇒ rớt mạng); không kiểm được mục nào.
// Mã thoát: 0 = được đo (có thể kèm CHÚ Ý) · 2 = CHẶN · 1 = lỗi tham số.
// Không in mật khẩu proxy giả từ cấu hình Mac (chỉ kiểm có đủ trường).

const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { phanTichDiaChi } = require('./lib/dia-chi');

const GOC = path.resolve(__dirname, '../..');
const CONG_DIEU_KHIEN = 18999;
const SPKI = /^[A-Za-z0-9+/]{43}=$/; // SHA-256 base64 (như cdp-pipe kiểm)
const HE = process.env.SystemRoot || 'C:\\Windows';

function thuTcp(host, port, ms = 3000) {
  return new Promise((res) => {
    const so = net.connect({ host, port });
    const xong = (ok, loi) => { clearTimeout(t); so.destroy(); res({ ok, loi }); };
    const t = setTimeout(() => xong(false, 'hết giờ'), ms);
    so.once('connect', () => xong(true));
    so.once('error', (e) => xong(false, e.code || e.message));
  });
}

function layCauHinh(host, ms = 5000) {
  return new Promise((resGoc) => {
    let daXong = false;
    const res = (v) => { if (!daXong) { daXong = true; clearTimeout(han); resGoc(v); } };
    // Hạn TỔNG luôn kết thúc lời hứa (timeout của http chỉ là hạn không hoạt động — đầu kia nhỏ giọt dữ liệu thì không bao giờ hết).
    const han = setTimeout(() => { res({ ok: false, loi: 'quá hạn tổng' }); try { rq.destroy(); } catch { /* đã đóng */ } }, ms + 3000);
    const rq = http.get({ host, port: CONG_DIEU_KHIEN, path: '/b4/cau-hinh', timeout: ms, agent: false }, (r) => {
      let s = ''; r.setEncoding('utf8'); r.on('data', (c) => { s += c; if (s.length > 1_000_000) rq.destroy(new Error('trả lời quá lớn')); });
      r.on('aborted', () => res({ ok: false, loi: 'trả lời bị ngắt' }));
      r.on('error', (e) => res({ ok: false, loi: e.code || e.message }));
      r.on('end', () => { try { const j = JSON.parse(s); res(r.statusCode === 200 && j.ok ? { ok: true, j } : { ok: false, loi: `HTTP ${r.statusCode}` }); } catch { res({ ok: false, loi: 'trả lời không phải JSON' }); } });
    });
    rq.on('timeout', () => rq.destroy(new Error('hết giờ')));
    rq.on('error', (e) => res({ ok: false, loi: e.code || e.message }));
  });
}

// Tiến trình theo tên → [{ pid, exe }] (exe rỗng nếu không đọc được, VD tiến trình quyền cao hơn).
function tienTrinh(ten) {
  if (process.platform !== 'win32') return [];
  const lenh = `$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -Filter "Name='${ten}'" | ForEach-Object { "$($_.ProcessId)|$($_.ExecutablePath)" }; '##XONG##'`;
  const out = execFileSync(path.join(HE, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', lenh], { encoding: 'utf8', windowsHide: true });
  if (!out.includes('##XONG##')) throw new Error('không quét được tiến trình');
  return out.split(/\r?\n/).filter((l) => /^\d+\|/.test(l)).map((l) => { const [pid, exe] = l.split('|'); return { pid: Number(pid), exe: exe || '' }; });
}

// Chỉ số AC của một thiết lập nguồn (powercfg /query). -> số | null
function chiSoNguon(nhom, muc) {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync(path.join(HE, 'System32', 'powercfg.exe'), ['/query', 'SCHEME_CURRENT', nhom, muc], { encoding: 'utf8', windowsHide: true });
    const m = /AC Power Setting Index:\s*0x([0-9a-f]+)/i.exec(out);
    return m ? parseInt(m[1], 16) : null;
  } catch { return null; }
}

async function kiemTra({ mac, macV6 = null, tienTrinhFn = tienTrinh, nguonFn = chiSoNguon, tcpFn = thuTcp, cauHinhFn = layCauHinh } = {}) {
  const chan = []; const chuY = []; const dat = [];
  // ---- Mac
  const dk = await tcpFn(mac, CONG_DIEU_KHIEN);
  if (!dk.ok) chan.push(`Mac ${mac} không trả lời cổng điều khiển ${CONG_DIEU_KHIEN} (${dk.loi}) — Mac có cùng mạng Wi-Fi, mac-b4 có đang chạy, Mac có đang ngủ không?`);
  else {
    const cf = await cauHinhFn(mac);
    if (!cf.ok) chan.push(`Mac trả lời nhưng không đọc được cấu hình máy đích (${cf.loi}) — khởi động lại mac-b4`);
    else {
      const j = cf.j;
      const cong = (x) => Number.isInteger(x) && x >= 1 && x <= 65535;
      const du = typeof j.vung === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(j.vung) && j.mayDich && cong(j.mayDich.http) && cong(j.mayDich.https)
        && SPKI.test(String(j.mayDich.spkiSha256)) && j.proxy && SPKI.test(String(j.proxy.https && j.proxy.https.spkiSha256)) && ['http', 'https', 'socks5'].every((l) => j.proxy[l] && cong(j.proxy[l].cong)
        && typeof j.proxy[l].ten === 'string' && j.proxy[l].ten && typeof j.proxy[l].matKhau === 'string' && j.proxy[l].matKhau.length >= 8);
      if (!du) chan.push('cấu hình máy đích thiếu cổng proxy/máy đích — mac-b4 có đúng phiên bản không?');
      else {
        dat.push(`Mac ${mac} trả lời, cấu hình máy đích đủ (vùng ${j.vung})`);
        if (macV6) {
          const v6 = (x) => { try { return phanTichDiaChi(String(x)).ip; } catch { return null; } };
          if (!j.ipMacV6 || v6(j.ipMacV6) !== v6(macV6)) chan.push(`Mac khai IPv6 ${j.ipMacV6 || '(không có)'} khác --mac-v6 ${macV6}`);
          const t6 = await tcpFn(macV6, j.mayDich.http);
          if (!t6.ok) chan.push(`Mac IPv6 ${macV6} không tới được (cổng ${j.mayDich.http}: ${t6.loi}) — các buổi chặng IPv6 và ca S12 sẽ hỏng`);
          else dat.push(`Mac IPv6 ${macV6} tới được`);
        }
      }
    }
  }
  // ---- tiến trình trên máy thử
  const cft = path.join(GOC, '.spike-data', 'cft').toLowerCase();
  try {
    const chrome = tienTrinhFn('chrome.exe');
    const that = chrome.filter((p) => !p.exe.toLowerCase().startsWith(cft));
    if (that.length) chan.push(`Chrome thật đang chạy (${that.length} tiến trình${that.some((p) => !p.exe) ? ', có tiến trình không đọc được đường dẫn' : ''}) — tắt hẳn Chrome (kể cả biểu tượng góc phải)`);
    else dat.push('Chrome thật đã tắt');
    if (chrome.length > that.length) chan.push(`Chromium thử còn sót ${chrome.length - that.length} tiến trình — chạy -KhoiPhuc hoặc đóng chúng trước`);
    const parsec = tienTrinhFn('parsecd.exe');
    if (parsec.length) chuY.push('Parsec đang chạy — buổi đo sẽ DỪNG dịch vụ Parsec rồi bật lại khi xong: ai đang điều khiển máy này qua Parsec sẽ bị ngắt suốt buổi');
    const od = tienTrinhFn('OneDrive.exe');
    if (od.length) chuY.push('OneDrive đang chạy — nên thoát (lưu lượng của nó làm nhiễu, dù bộ chấm tách được)');
  } catch (e) { chan.push(`không quét được tiến trình (${e.message}) — không biết Chrome thật có đang chạy`); }
  // ---- lần chạy chuỗi trước bị ngắt khi Parsec đang dừng
  if (fs.existsSync(path.join(GOC, '.spike-data', 'parsec-can-bat-lai.json'))) chuY.push('lần chạy chuỗi trước bị ngắt khi Parsec đang dừng — chuỗi kế tiếp sẽ bật lại trước; hoặc bật tay: Start-Service Parsec (quyền quản trị)');
  // ---- nguồn điện
  const ngu = nguonFn('SUB_SLEEP', 'STANDBYIDLE');
  if (ngu === null) chuY.push('không đọc được thời gian tự ngủ — kiểm tay: máy không được ngủ trong lúc đo');
  else if (ngu > 0 && ngu < 4 * 3600) chuY.push(`máy tự ngủ sau ${Math.round(ngu / 60)} phút khi cắm điện — chuỗi 6 buổi dài khoảng 3 giờ: đặt "Never" trước khi đo`);
  else dat.push(ngu === 0 ? 'máy không tự ngủ (cắm điện)' : `máy tự ngủ sau ${Math.round(ngu / 60)} phút (đủ dài)`);
  const usb = nguonFn('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'); // USB selective suspend
  if (usb === 1) chuY.push('USB selective suspend đang BẬT — bộ Wi-Fi USB có thể bị tắt nguồn giữa chừng (rớt mạng); nên tắt trước khi đo');
  else if (usb === 0) dat.push('USB selective suspend tắt');
  return { chan, chuY, dat, duocDo: chan.length === 0 };
}

if (require.main === module) {
  (async () => {
    const ts = {};
    let mac; let macV6 = null;
    try {
      for (const a of process.argv.slice(2)) {
        const m = /^--(mac|mac-v6|json)(?:=(.*))?$/.exec(a);
        if (!m) throw new Error(`tham số lạ: ${a}`);
        if (ts[m[1]] !== undefined) throw new Error(`tham số lặp: --${m[1]}`);
        ts[m[1]] = m[2] ?? true;
      }
      mac = String(ts.mac || '');
      if (phanTichDiaChi(mac).ho !== 4) throw new Error('--mac phải là IPv4');
      if (ts['mac-v6']) { macV6 = String(ts['mac-v6']); if (phanTichDiaChi(macV6).ho !== 6) throw new Error('--mac-v6 phải là IPv6'); }
    } catch (e) { console.error(`Tham số: ${e.message}. Dùng: --mac=<IPv4 Mac> [--mac-v6=<IPv6 Mac>] [--json]`); process.exit(1); }
    const kq = await kiemTra({ mac, macV6 });
    if (ts.json) process.stdout.write(`${JSON.stringify(kq)}\n`);
    else {
      for (const x of kq.dat) console.log(`  [ĐẠT]   ${x}`);
      for (const x of kq.chuY) console.log(`  [CHÚ Ý] ${x}`);
      for (const x of kq.chan) console.log(`  [CHẶN]  ${x}`);
      console.log(kq.duocDo ? 'KIỂM TRA TRƯỚC BUỔI ĐO: ĐƯỢC ĐO' : 'KIỂM TRA TRƯỚC BUỔI ĐO: KHÔNG ĐO — sửa các dòng [CHẶN]');
    }
    process.exit(kq.duocDo ? 0 : 2);
  })().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}

module.exports = { kiemTra };
