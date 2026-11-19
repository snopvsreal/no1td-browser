#!/usr/bin/env node
'use strict';

// M2 B3b — NT3 phần vòng đời: N hồ sơ (mặc định 5) chạy SONG SONG, mỗi hồ sơ V vòng (mặc định 100) mở/đóng qua khóa + trợ
// giúp Job. Sau MỖI vòng: cả cây tiến trình của vòng đó (ghi lại khi đang mở, theo PID + thời điểm tạo tới micro giây) phải
// thoát trong ≤ 10 giây TÍNH TỪ LÚC BẮT ĐẦU ĐÓNG, đóng phải được xác nhận (trợ giúp báo Job rỗng), khóa no1td đã gỡ, thư mục
// dữ liệu được Chromium nhả. Tiêu chí: 0 tiến trình sót, 0 khóa kẹt, 0 lần mở bị từ chối, 0 lần đóng không xác nhận, 0 lỗi.
// Mã thoát 0 CHỈ khi đạt và chạy đủ tiêu chí NT3 (≥ 5 hồ sơ × ≥ 100 vòng).
//
//   node spike/thu-vong-lap.js [--ho-so=5] [--vong=100]

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { khoiChay } = require('./cdp-pipe');
const { moHoSo, opsWindows, tepKhoa } = require('./khoa-ho-so');
const { cayCon, danhSachTienTrinh } = require('./cay-tien-trinh');
const { bienDich } = require('./job/bien-dich');
const { cftDaKiem } = require('./tai-cft');

const GOC = path.resolve(__dirname, '..');
let CFT; // gán trong chay() sau khi kiểm mã băm chrome.exe
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const khoa = (p) => `${p.pid}:${p.taoUs}`;

// Lỗi truy vấn (Job không mở được, trợ giúp lỗi) => NÉM: không được trông giống "Job rỗng" (đạt giả).
function pidTrongJob(troGiup, tenJob) {
  const ds = execFileSync(troGiup, ['--liet-ke', tenJob], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    .split(/\r?\n/).filter(Boolean);
  if (!ds.every((x) => /^[0-9]+$/.test(x))) throw new Error(`liệt kê Job ${tenJob}: kết quả lạ`);
  return ds.map(Number);
}

async function motVong(troGiup, hoSo, v, app, ops, thongKe) {
  const ten = path.basename(hoSo);
  const tenJob = `no1td-thu-${crypto.randomBytes(4).toString('hex')}`; // Job có tên (chế độ kiểm thử) để liệt kê PID trong Job
  const r = await moHoSo({
    userDataDir: hoSo, app, ops,
    khoiChayFn: (x) => khoiChay({ exe: CFT, userDataDir: hoSo, coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob, ...x } }),
  });
  if (!r.mo) { thongKe.tuChoi.push({ hoSo: ten, v, tuChoi: r.tuChoi }); return; }
  const tao = await r.mo.b.daTao;
  // Gom cây tiến trình NHIỀU lần (hậu duệ sinh muộn; lần cuối ngay trước khi đóng) và gồm mọi PID trong Job (kể cả tiến trình đã
  // mất liên hệ cha). Liệt kê Job TRƯỚC, chụp danh sách tiến trình SAU: PID có trong Job mà không có trong ảnh chụp = đã thoát.
  // Giới hạn đã biết: tiến trình sinh rồi thoát GIỮA hai lần lấy mẫu không được ghi; phần đó dựa vào trợ giúp báo Job rỗng
  // (ActiveProcesses = 0 tính MỌI tiến trình từng vào Job, và tiến trình trong Job không tự tách ra được — không bật BREAKAWAY).
  const tap = new Set([`${r.mo.b.pid}:${tao.taoUsTroGiup}`]);
  try {
    for (const cho of [400, 600, 0]) {
      if (cho) await ngu(cho);
      const trongJob = pidTrongJob(troGiup, tenJob);
      const ds = danhSachTienTrinh();
      for (const p of cayCon(tao.pid, ds)) tap.add(khoa(p));
      for (const pid of trongJob) { const p = ds.find((x) => x.pid === pid); if (p) tap.add(khoa(p)); }
    }
  } finally {
    thongKe.soTienTrinh.push(tap.size);
    // Đồng hồ 10 giây tính TỪ LÚC bắt đầu đóng (gồm Browser.close + trợ giúp xác nhận Job rỗng).
    const t0 = Date.now();
    const d = await r.mo.dong();
    if (!d.daDong) thongKe.dongLoi.push({ hoSo: ten, v, lyDo: d.lyDo });
    else if (d.cachDong !== 'lich-su') thongKe.dongKhongLichSu.push({ hoSo: ten, v, cachDong: d.cachDong });
    // Ngoài tập đã ghi: mọi hậu duệ CÒN SỐNG của trợ giúp và Chromium (theo PID cha + thời điểm tạo) cũng phải hết — bắt cả
    // tiến trình sinh sau lần lấy mẫu cuối hoặc đã lọt khỏi Job.
    const goc = [{ pid: r.mo.b.pid, taoUs: tao.taoUsTroGiup }, { pid: tao.pid, taoUs: tao.taoUs }];
    let con = [];
    for (;;) {
      con = danhSachTienTrinh().filter((p) => tap.has(khoa(p)));
      for (const g of goc) {
        const h = ops.hauDue(g);
        if (h === null) throw new Error('không liệt kê được hậu duệ');
        for (const p of h) if (!con.some((x) => x.pid === p.pid)) con.push(p);
      }
      if (!con.length || Date.now() - t0 >= 10_000) break;
      await ngu(200);
    }
    thongKe.thoiGianDong.push(Date.now() - t0);
    if (con.length) thongKe.sot.push({ hoSo: ten, v, con: con.map((p) => `${p.ten}#${p.pid}`) });
    if (fs.existsSync(tepKhoa(hoSo))) thongKe.khoaKet.push({ hoSo: ten, v });
    if (ops.chromiumGiuThuMuc(hoSo) !== false) thongKe.thuMucChuaNha.push({ hoSo: ten, v });
  }
  thongKe.vongXong += 1;
}

async function chayHoSo(troGiup, hoSo, soVong, app, ops, thongKe) {
  for (let v = 1; v <= soVong; v += 1) {
    try { await motVong(troGiup, hoSo, v, app, ops, thongKe); } catch (e) { thongKe.loi.push({ hoSo: path.basename(hoSo), v, loi: e.message }); }
  }
}

async function chay({ soHoSo = 5, soVong = 100 } = {}) {
  CFT = cftDaKiem();
  const troGiup = bienDich();
  const goc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'vong-lap-'));
  const ops = opsWindows();
  const toi = danhSachTienTrinh().find((p) => p.pid === process.pid);
  const app = { pid: process.pid, taoUs: toi.taoUs };
  const thongKe = { vongXong: 0, sot: [], khoaKet: [], thuMucChuaNha: [], tuChoi: [], dongLoi: [], dongKhongLichSu: [], loi: [], thoiGianDong: [], soTienTrinh: [] };
  const batDau = Date.now();
  const tienDo = setInterval(() => console.log(`  ... ${thongKe.vongXong}/${soHoSo * soVong} vòng, sót ${thongKe.sot.length}, khóa kẹt ${thongKe.khoaKet.length}, lỗi ${thongKe.loi.length + thongKe.dongLoi.length}`), 60_000);
  await Promise.all(Array.from({ length: soHoSo }, (_, i) => chayHoSo(troGiup, path.join(goc, `p${i + 1}`), soVong, app, ops, thongKe)));
  clearInterval(tienDo);
  const ds = thongKe.thoiGianDong.sort((a, b) => a - b);
  const tom = {
    soHoSo, soVong, vongXong: thongKe.vongXong, phut: Math.round((Date.now() - batDau) / 600) / 100,
    tienTrinhSot: thongKe.sot.length, khoaKet: thongKe.khoaKet.length, thuMucChuaNha: thongKe.thuMucChuaNha.length,
    tuChoi: thongKe.tuChoi.length, dongKhongXacNhan: thongKe.dongLoi.length, dongPhaiChoThemHoacDung: thongKe.dongKhongLichSu.length, loi: thongKe.loi.length,
    dongMsTrungVi: ds[Math.floor(ds.length / 2)], dongMsP95: ds[Math.floor(ds.length * 0.95)], dongMsLonNhat: ds[ds.length - 1],
    tienTrinhMoiVongItNhat: Math.min(...thongKe.soTienTrinh), tienTrinhMoiVongNhieuNhat: Math.max(...thongKe.soTienTrinh),
  };
  fs.writeFileSync(path.join(goc, 'ket-qua.json'), JSON.stringify({ tom, chiTiet: thongKe }, null, 2));
  console.log(JSON.stringify(tom, null, 2));
  const dat = tom.vongXong === soHoSo * soVong && !tom.tienTrinhSot && !tom.khoaKet && !tom.thuMucChuaNha && !tom.tuChoi
    && !tom.dongKhongXacNhan && !tom.loi
    && tom.dongMsLonNhat <= 10_000
    && tom.tienTrinhMoiVongItNhat > 2; // mỗi vòng phải ghi được cây thật (trợ giúp + Chromium + con), không rỗng
  const duTieuChi = soHoSo >= 5 && soVong >= 100;
  console.log(`Kết quả NT3 (phần vòng đời): ${!dat ? 'KHÔNG ĐẠT' : duTieuChi ? 'ĐẠT' : 'chạy thử ngắn không lỗi (KHÔNG tính là NT3 đạt)'}`);
  return dat && duTieuChi; // mã thoát 0 CHỈ khi đạt đủ tiêu chí NT3
}

if (require.main === module) {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  chay({ soHoSo: Number(ts['ho-so'] || 5), soVong: Number(ts.vong || 100) }).then((d) => process.exit(d ? 0 : 1), (e) => { console.error(e); process.exit(1); });
}

module.exports = { chay };
