#!/usr/bin/env node
'use strict';

// Chạy kịch bản B4e (spike/thu-ranh-gioi.js) Ở QUYỀN THƯỜNG cho một buổi đo đang chạy bằng quyền quản trị (buoi-do-b2b.ps1).
// Vì sao: Chrome khi được chạy bằng quyền quản trị TỰ MỞ LẠI chính nó ở quyền thường rồi thoát (đo 19/11/2026, buổi B4e đầu tiên) —
// bản mở lại nằm ngoài Job và ngoài kênh CDP ⇒ phép đo vô nghĩa và trình duyệt thoát khỏi sự theo dõi. Nên phần trình duyệt phải
// chạy ở quyền thường, đúng như sản phẩm sẽ chạy.
// Giao ước: buổi đo ghi <thư mục buổi đo>/cho-kich-ban.json { mayDich, mayDichV6, thamSo: [...] } rồi CHỜ; chương trình này chạy
// kịch bản và ghi <thư mục buổi đo>/kich-ban-xong.json { maThoat }. Mọi giá trị trong tệp chờ được kiểm chặt; chỉ chạy đúng
// spike/thu-ranh-gioi.js.
//
//   node tools/test-net/chay-kich-ban-ngoai.js [--so-buoi=N]   (chờ buổi đo MỚI — tệp chờ tạo SAU lúc chương trình này bắt đầu — tối đa
//   30 phút mỗi buổi; chạy chương trình này TRƯỚC khi khởi động buổi đo / chuỗi buổi đo)
// --so-buoi=N (1–6): chạy lần lượt N buổi (chuỗi buổi đo tools/test-net/windows/chay-chuoi-b4e.ps1). Dừng sớm khi chuỗi ghi
// .spike-data/chuoi-b4e-ket-thuc.json SAU lúc chương trình này bắt đầu (chuỗi kết thúc / bị dừng), hoặc hết 30 phút không có buổi mới.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { phanTichDiaChi } = require('./lib/dia-chi');

const GOC = path.resolve(__dirname, '../..');
const THU_MUC = path.join(GOC, '.spike-data');
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
// Tham số cho phép và giá trị cho phép (mỗi khóa tối đa MỘT lần).
const GIA_TRI = {
  loai: (v) => ['http', 'https', 'socks5'].includes(v),
  ho: (v) => ['v4', 'v6'].includes(v),
  ca: (v) => v.split(',').every((c) => /^S([1-9]|1[0-4])$/.test(c)) && !v.split(',').includes('S8'),
  's11-giay': (v) => /^\d{3,4}$/.test(v) && Number(v) >= 600 && Number(v) <= 3600,
};
const TEP = { cho: 'cho-kich-ban.json', nhan: 'kich-ban-nhan.json', song: 'kich-ban-song.json', xong: 'kich-ban-xong.json', huy: 'huy-kich-ban.json' };

function laQuanTri() {
  try { return /S-1-16-12288|S-1-16-16384/.test(execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), ['/groups'], { encoding: 'utf8', windowsHide: true })); } catch { return true; } // không kiểm được ⇒ coi như quản trị (không chạy)
}

function docCho(tep) {
  const j = JSON.parse(fs.readFileSync(tep, 'utf8').replace(/^﻿/, ''));
  if (phanTichDiaChi(String(j.mayDich)).ho !== 4) throw new Error('mayDich không phải IPv4');
  if (j.mayDichV6 && phanTichDiaChi(String(j.mayDichV6)).ho !== 6) throw new Error('mayDichV6 không phải IPv6');
  // PowerShell có thể ghi mảng một phần tử thành chuỗi: nhận cả hai.
  if (!/^[0-9a-f]{64}$/.test(String(j.phien))) throw new Error('thiếu/sai mã phiên');
  const ts = Array.isArray(j.thamSo) ? j.thamSo.map(String) : typeof j.thamSo === 'string' && j.thamSo ? [j.thamSo] : [];
  const daCo = new Set();
  for (const x of ts) {
    const m = /^--([a-z0-9-]+)=(.+)$/.exec(x);
    if (!m || !GIA_TRI[m[1]] || !GIA_TRI[m[1]](m[2])) throw new Error(`tham số không cho phép: ${x}`);
    if (daCo.has(m[1])) throw new Error(`tham số lặp: ${m[1]}`);
    daCo.add(m[1]);
  }
  if (!daCo.has('loai')) throw new Error('thiếu --loai');
  return { phien: j.phien, mayDich: j.mayDich, mayDichV6: j.mayDichV6 || null, thamSo: ts };
}

function ghiXong(thuMuc, phien, maThoat) {
  const tep = path.join(thuMuc, TEP.xong);
  fs.writeFileSync(`${tep}.tmp`, JSON.stringify({ phien, maThoat }));
  fs.renameSync(`${tep}.tmp`, tep);
}

const TEP_KET_THUC_CHUOI = path.join(THU_MUC, 'chuoi-b4e-ket-thuc.json');

// Một buổi: chờ đúng MỘT ứng viên, nhận độc quyền, chạy kịch bản. -> mã thoát kịch bản (0 = xong) | 97 (buổi đã hủy) | -1 (lỗi giao ước)
// | null (không có buổi nào / chuỗi đã dừng)
async function motBuoi(batDauLuc) {
  const chuoiDaDung = () => { try { return fs.statSync(TEP_KET_THUC_CHUOI).mtimeMs >= batDauLuc; } catch { return false; } };
  // Ứng viên: buổi có tệp chờ (≤ 3 giờ), CHƯA bị nhận/xong/hủy. Đúng MỘT ứng viên mới chạy (nhiều ⇒ từ chối, không đoán).
  const ungVien = () => fs.readdirSync(THU_MUC).filter((x) => /^b2b-\d{8}-\d{6}$/.test(x)).map((d) => path.join(THU_MUC, d)).filter((d) => {
    const cho = path.join(d, TEP.cho);
    // Chỉ buổi có tệp chờ tạo SAU lúc chương trình này bắt đầu: buổi cũ chết dở (chưa kịp ghi hủy) không bao giờ bị nhận nhầm.
    return fs.existsSync(cho) && fs.statSync(cho).mtimeMs >= batDauLuc && ![TEP.nhan, TEP.xong, TEP.huy].some((t) => fs.existsSync(path.join(d, t)));
  });
  let thuMuc = null;
  for (const han = Date.now() + 30 * 60_000; Date.now() < han && !thuMuc; await ngu(2000)) {
    if (chuoiDaDung()) { console.log('Chuỗi buổi đo đã kết thúc — dừng chờ.'); return null; }
    const u = ungVien();
    if (u.length > 1) { console.error(`Có ${u.length} buổi đo cùng đang chờ — không đoán; dừng các buổi thừa rồi chạy lại: ${u.join(', ')}`); return -1; }
    if (u.length === 1) thuMuc = u[0];
  }
  if (!thuMuc) { console.error('Không thấy buổi đo nào đang chờ kịch bản (30 phút).'); return null; }
  let cho;
  try { cho = docCho(path.join(thuMuc, TEP.cho)); } catch (e) { console.error(`Tệp chờ không hợp lệ: ${e.message}`); return -1; }
  // Nhận việc ĐỘC QUYỀN (tạo tệp, thất bại nếu đã có): hai chương trình không bao giờ cùng chạy một buổi.
  try { fs.writeFileSync(path.join(thuMuc, TEP.nhan), JSON.stringify({ phien: cho.phien, pid: process.pid, t: Date.now() }), { flag: 'wx' }); }
  catch (e) { console.error(`Buổi đo đã được nhận bởi chương trình khác (${e.code}).`); return -1; }
  // Buổi đo có thể đã hủy/kết thúc trong lúc chọn ứng viên: kiểm lại SAU khi nhận việc và NGAY trước khi chạy.
  const daHuy = () => fs.existsSync(path.join(thuMuc, TEP.huy));
  if (daHuy()) { ghiXong(thuMuc, cho.phien, 97); console.error('Buổi đo đã hủy — không chạy.'); return 97; }
  const baoSong = () => { try { fs.writeFileSync(path.join(thuMuc, TEP.song), JSON.stringify({ phien: cho.phien, t: Date.now() })); } catch { /* lần sau */ } };
  baoSong();
  const hb = setInterval(baoSong, 5000);
  const args = [path.join(GOC, 'spike', 'thu-ranh-gioi.js'), `--thu-muc=${thuMuc}`, `--may-dich=${cho.mayDich}`,
    ...(cho.mayDichV6 ? [`--may-dich-v6=${cho.mayDichV6}`] : []), `--phien=${cho.phien}`, ...cho.thamSo];
  console.log(`Buổi đo: ${thuMuc}\nChạy (quyền thường): node spike/thu-ranh-gioi.js ${args.slice(1).filter((a) => !a.startsWith('--phien=')).join(' ')}`);
  if (daHuy()) { clearInterval(hb); ghiXong(thuMuc, cho.phien, 97); console.error('Buổi đo đã hủy — không chạy.'); return 97; }
  const p = spawn(process.execPath, args, { cwd: GOC, stdio: 'inherit', windowsHide: true });
  const ma = await new Promise((r) => { p.once('exit', (code) => r(Number.isInteger(code) ? code : 99)); p.once('error', () => r(98)); });
  clearInterval(hb);
  ghiXong(thuMuc, cho.phien, ma);
  console.log(`Kịch bản xong, mã ${ma}.`);
  return ma;
}

(async () => {
  if (laQuanTri()) { console.error('Đang có quyền quản trị — chương trình này phải chạy ở QUYỀN THƯỜNG.'); process.exit(1); }
  const ts = process.argv.slice(2);
  if (ts.some((a) => !/^--so-buoi=\d+$/.test(a)) || ts.length > 1) { console.error('Tham số duy nhất cho phép: --so-buoi=N (1–6)'); process.exit(1); }
  const soBuoi = ts.length ? Number(ts[0].slice('--so-buoi='.length)) : 1;
  if (!Number.isInteger(soBuoi) || soBuoi < 1 || soBuoi > 6) { console.error('--so-buoi phải là số nguyên 1–6'); process.exit(1); }
  const batDauLuc = Date.now();
  const ketQua = [];
  for (let i = 1; i <= soBuoi; i += 1) {
    if (soBuoi > 1) console.log(`=== Buổi ${i}/${soBuoi}: chờ buổi đo ===`);
    const ma = await motBuoi(batDauLuc);
    if (ma === null) break;
    ketQua.push(ma);
    if (ma === -1) break; // lỗi giao ước (nhiều ứng viên / tệp chờ sai / bị nhận): không đoán tiếp
  }
  console.log(`Đã chạy ${ketQua.length}/${soBuoi} buổi; mã: ${ketQua.join(', ') || '(không có)'}.`);
  process.exit(ketQua.length === soBuoi && ketQua.every((m) => m === 0) ? 0 : 1);
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
