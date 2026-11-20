#!/usr/bin/env node
'use strict';

// M2 B4e — DIỄN TẬP KỊCH BẢN ĐO trên chính máy Windows (không cần Mac, không cần quyền quản trị).
// Máy đích + proxy thử (tools/test-net/mac-b4.js) chạy TRONG tiến trình này trên 127.0.0.1; kịch bản spike/thu-ranh-gioi.js chạy ở
// quyền thường với từng loại proxy, S11 rút ngắn (--thu-nhanh). Mục đích: bắt LỖI CỦA KỊCH BẢN (treo, ném lỗi, sót trình duyệt, theo
// dõi mạng báo sự cố giả) TRƯỚC khi tốn một buổi đo thật.
// KHÔNG chứng minh "không rò": không có bản ghi gói tin/WFP, không có mạng thật; đối chứng tên thử (DNS hệ thống không trỏ về máy
// đích) thường KHÔNG bắt được — đó là bình thường ở diễn tập. Không chấm bằng danh-gia-b4.
//
//   node tools/test-net/dien-tap-b4e.js [--loai=http,https,socks5] [--ca=S1,S2,...] [--s11-giay=20]
//
// Kết quả: .spike-data/dien-tap-<thời điểm>/<loai>/ke-khai-b4.json + kich-ban.log; tổng kết in ra và ghi tong-ket.json.
// ĐẠT diễn tập: mỗi loại — kịch bản thoát mã 0, không bản ghi CẤU HÌNH THẬT nào lỗi, không trình duyệt/phiên sót, theo dõi mạng không
// báo sự cố.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { taoMacB4 } = require('./mac-b4');

const GOC = path.resolve(__dirname, '../..');

function laQuanTri() {
  if (process.platform !== 'win32') return false;
  try { return /S-1-16-12288|S-1-16-16384/.test(execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), ['/groups'], { encoding: 'utf8', windowsHide: true })); } catch { return true; }
}

const TAT_CA = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14'];
// Bản ghi phải có cho từng ca (theo spike/thu-ranh-gioi.js). S12 có thể "không áp dụng" (Mac không IPv6 — luôn vậy khi diễn tập).
function banGhiMongDoi(ca, keKhai) {
  if (ca === 'S7') return ['S7kcj', 'S7kcn', 'S7kcd', 'S7ddj', 'S7ddn', 'S7ddd', 'S7doj', 'S7don', 'S7dod'];
  if (ca === 'S11') return ['S11t'];
  if (ca === 'S12' && keKhai && keKhai.khongApDung && keKhai.khongApDung.S12) return [];
  if (ca === 'S14') return ['S14at', 'S14ad', 'S14bt', 'S14bd'];
  return [`${ca}t`, `${ca}d`];
}

// Đánh giá MỘT lần chạy kịch bản từ kê khai + mã thoát. dsCa: các ca đã yêu cầu (mặc định tất cả).
// -> { dat, ly: [...], soBanGhi, loiDoiChung: [...] }
function danhGiaDienTap(keKhai, maThoat, dsCa = TAT_CA) {
  const ly = [];
  if (maThoat !== 0) ly.push(`kịch bản thoát mã ${maThoat}`);
  if (!keKhai) return { dat: false, ly: [...ly, 'không có kê khai'], soBanGhi: 0, loiDoiChung: [] };
  const banGhi = Array.isArray(keKhai.banGhi) ? keKhai.banGhi : [];
  if (!banGhi.length) ly.push('kê khai không có bản ghi nào');
  const coId = new Map(banGhi.map((x) => [x.id, x]));
  for (const ca of dsCa) for (const id of banGhiMongDoi(ca, keKhai)) if (!coId.has(id)) ly.push(`thiếu bản ghi ${id}`);
  for (const r of banGhi) {
    const muon = r.id && r.id.endsWith('t') || /^S7..[jn]$/.test(r.id || '') || /^S14[ab]t$/.test(r.id || '') ? 'that' : 'doi-chung';
    if (!['that', 'doi-chung'].includes(r.cauHinh)) ly.push(`${r.id}: cấu hình lạ "${r.cauHinh}"`);
    else if (r.cauHinh !== muon) ly.push(`${r.id}: cấu hình "${r.cauHinh}" không khớp tên bản ghi`);
  }
  for (const r of banGhi.filter((x) => x.cauHinh === 'that' && x.loi)) ly.push(`${r.id} (cấu hình thật) lỗi: ${String(r.loi).slice(0, 160)}`);
  for (const r of banGhi.filter((x) => x.cauHinh === 'that' && !x.loi && !(Number.isFinite(x.tBatDau) && Number.isFinite(x.tKetThuc)))) ly.push(`${r.id} thiếu khoảng thời gian`);
  if (Array.isArray(keKhai.conSot) && keKhai.conSot.length) ly.push(`${keKhai.conSot.length} trình duyệt/phiên chưa xác nhận đã thoát`);
  if (!keKhai.xong) ly.push('kịch bản không chạy tới cuối (kê khai thiếu "xong")');
  for (const e of keKhai.suCoMang || []) ly.push(`theo dõi mạng báo sự cố trên loopback: ${e.loai}`);
  const loiDoiChung = banGhi.filter((x) => x.cauHinh === 'doi-chung' && x.loi).map((x) => `${x.id}: ${String(x.loi).slice(0, 120)}`);
  return { dat: ly.length === 0, ly, soBanGhi: banGhi.length, loiDoiChung };
}

function docThamSo(argv) {
  const ts = {};
  for (const a of argv) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (!m) throw new Error(`tham số lạ: ${a}`); ts[m[1]] = m[2] ?? true; }
  const loai = String(ts.loai || 'http,https,socks5').split(',').map((x) => x.trim());
  if (!loai.length || loai.some((x) => !['http', 'https', 'socks5'].includes(x)) || new Set(loai).size !== loai.length) throw new Error('--loai: http,https,socks5');
  const ca = ts.ca ? String(ts.ca) : null;
  if (ca && !ca.split(',').every((c) => /^S([1-9]|1[0-4])$/.test(c) && c !== 'S8')) throw new Error('--ca: S1..S14, trừ S8');
  const s11 = Number(ts['s11-giay'] || 20);
  if (!Number.isInteger(s11) || s11 < 5 || s11 > 600) throw new Error('--s11-giay: 5–600');
  for (const k of Object.keys(ts)) if (!['loai', 'ca', 's11-giay'].includes(k)) throw new Error(`tham số không hỗ trợ: --${k}`);
  return { loai, ca, s11 };
}

async function chayKichBan(thuMuc, loai, { ca, s11 }) {
  const args = [path.join(GOC, 'spike', 'thu-ranh-gioi.js'), `--thu-muc=${thuMuc}`, '--may-dich=127.0.0.1', `--loai=${loai}`, '--ho=v4',
    `--s11-giay=${s11}`, '--thu-nhanh', ...(ca ? [`--ca=${ca}`] : [])];
  const log = fs.createWriteStream(path.join(thuMuc, 'kich-ban.log'));
  const p = spawn(process.execPath, args, { cwd: GOC, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { process.stdout.write(d); log.write(d); });
  const ma = await new Promise((r) => { p.once('exit', (c) => r(Number.isInteger(c) ? c : 99)); p.once('error', () => r(98)); });
  await new Promise((r) => log.end(r));
  return ma;
}

async function main() {
  let ts;
  try { ts = docThamSo(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
  if (laQuanTri()) { console.error('Đang có quyền quản trị — diễn tập phải chạy ở QUYỀN THƯỜNG (Chrome tự hạ quyền và thoát khỏi Job).'); process.exit(1); }
  const goc = path.join(GOC, '.spike-data', `dien-tap-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(goc, { recursive: true });
  const mac = taoMacB4({ ipMayThu: ['127.0.0.1', '::1'], ipMac: '127.0.0.1', thuMuc: goc, host: '127.0.0.1' });
  try { await mac.batDau(); } catch (e) { console.error(`Không khởi động được máy đích trên 127.0.0.1 (cổng đang bận?): ${e.message}`); process.exit(1); }
  const tongKet = [];
  try {
    for (const loai of ts.loai) {
      const thuMuc = path.join(goc, loai);
      fs.mkdirSync(thuMuc, { recursive: true });
      console.log(`\n================ DIỄN TẬP: proxy ${loai} ================`);
      const bd = Date.now();
      const ma = await chayKichBan(thuMuc, loai, ts);
      let keKhai = null;
      try { keKhai = JSON.parse(fs.readFileSync(path.join(thuMuc, 'ke-khai-b4.json'), 'utf8')); } catch { /* không có */ }
      tongKet.push({ loai, ma, phut: Math.round((Date.now() - bd) / 6000) / 10, ...danhGiaDienTap(keKhai, ma, ts.ca ? ts.ca.split(',') : TAT_CA) });
    }
  } finally {
    await mac.dung().catch(() => {});
  }
  fs.writeFileSync(path.join(goc, 'tong-ket.json'), JSON.stringify(tongKet, null, 1));
  console.log('\n================ TỔNG KẾT DIỄN TẬP ================');
  for (const k of tongKet) {
    console.log(`  ${k.loai.padEnd(7)} ${k.dat ? 'ĐẠT' : 'CHƯA ĐẠT'} — ${k.soBanGhi} bản ghi, ${k.phut} phút`);
    for (const l of k.ly) console.log(`      [LỖI] ${l}`);
    if (k.loiDoiChung.length) console.log(`      (đối chứng lỗi — thường gặp ở diễn tập: ${k.loiDoiChung.length})`);
  }
  console.log(`  Chi tiết: ${goc}`);
  process.exit(tongKet.every((k) => k.dat) ? 0 : 2);
}

if (require.main === module) main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });

module.exports = { danhGiaDienTap, docThamSo, banGhiMongDoi };
