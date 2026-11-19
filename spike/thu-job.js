#!/usr/bin/env node
'use strict';

// M2 B3b — thử Windows Job Object (Phụ lục A.1, C). Chromium được tạo qua spike/job/no1td-job.exe, NẰM TRONG Job ngay lúc tạo.
//   A. CDP qua pipe vẫn chạy qua trợ giúp; MỌI tiến trình của cây Chromium (sandbox bật như mặc định) đều thuộc Job.
//   B. App bị giết đột ngột => trợ giúp thấy app chết => cả cây bị dọn.
//   C. Chính trợ giúp bị giết => handle Job cuối đóng => cả cây bị dọn.
//   D. Đóng bình thường (Browser.close) => Chromium và trợ giúp thoát, không sót.
// Đối chiếu tiến trình theo PID + thời điểm tạo (chống PID bị dùng lại).
//
//   node spike/thu-job.js [--exe=<chrome.exe>]

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { khoiChay } = require('./cdp-pipe');
const { cayCon, danhSachTienTrinh, danhTinhToi } = require('./cay-tien-trinh');
const { timHauDue } = require('./khoa-ho-so');
const { bienDich } = require('./job/bien-dich');

const GOC = path.resolve(__dirname, '..');
const { cftDaKiem } = require('./tai-cft');

const ketQua = [];
function ghi(ten, dat, chiTiet) {
  ketQua.push({ ten, dat, chiTiet });
  console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${ten}${chiTiet !== undefined ? `  -> ${typeof chiTiet === 'string' ? chiTiet : JSON.stringify(chiTiet)}` : ''}`);
}
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const tenJobMoi = () => `no1td-thu-${crypto.randomBytes(4).toString('hex')}`;
const khoa = (p) => `${p.pid}:${p.taoUs}`;

// -> mảng PID | null (Job KHÔNG tồn tại — mã 4). Mọi lỗi khác (thiếu quyền, trợ giúp lỗi, kết quả lạ) => NÉM, không được
//    trông giống "Job đã mất" (đạt giả).
function pidTrongJob(troGiup, tenJob) {
  let out;
  try {
    out = execFileSync(troGiup, ['--liet-ke', tenJob], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    if (e.status === 4) return null;
    throw new Error(`liệt kê Job ${tenJob} lỗi (mã ${e.status}): ${String(e.stderr || '').trim()}`);
  }
  const ds = out.split(/\r?\n/).filter(Boolean);
  if (!ds.every((x) => /^[0-9]+$/.test(x))) throw new Error(`liệt kê Job ${tenJob}: kết quả lạ`);
  return ds.map(Number);
}

// Chờ tới khi không còn tiến trình nào trong tập (pid+thời điểm tạo); trả số ms hoặc null nếu hết giờ.
async function choHetCay(tap, hetMs = 10_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < hetMs) {
    const con = danhSachTienTrinh().filter((p) => tap.has(khoa(p)));
    if (con.length === 0) return Date.now() - t0;
    await ngu(250);
  }
  return null;
}

async function chay(exe) {
  const troGiup = bienDich();
  const thuMuc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'job-'));
  console.log(`Chromium: ${exe}\nTrợ giúp: ${troGiup}`);

  // ---- A + D: khởi chạy qua trợ giúp, kiểm Job, đóng bình thường
  console.log('\nA. CDP qua trợ giúp + mọi tiến trình thuộc Job;  D. đóng bình thường');
  const tenJob = tenJobMoi();
  const b = khoiChay({ exe, userDataDir: path.join(thuMuc, 'a'), coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob, app: danhTinhToi() } });
  try {
    const tao = await b.daTao;
    ghi('trợ giúp tạo Chromium bằng PROC_THREAD_ATTRIBUTE_JOB_LIST (không có khoảng hở)', tao.cachGan === 'job-list', tao);
    const v = await b.gui('Browser.getVersion');
    ghi('CDP qua pipe đi xuyên trợ giúp', Boolean(v.product), v.product);
    await b.gui('Target.createTarget', { url: 'about:blank' }); // thêm một renderer
    await ngu(2500);
    const cay = cayCon(tao.pid);
    const trongJob = pidTrongJob(troGiup, tenJob);
    const ngoaiJob = cay.filter((p) => !trongJob || !trongJob.includes(p.pid));
    ghi(`mọi tiến trình của cây Chromium (${cay.length}) đều thuộc Job (${trongJob ? trongJob.length : '?'} PID)`, trongJob !== null && cay.length > 1 && ngoaiJob.length === 0,
      ngoaiJob.map((p) => `${p.ten}#${p.pid}`));
    const tap = new Set(cay.map(khoa));
    const tapTroGiup = new Set(cayCon(b.pid).filter((p) => p.pid === b.pid).map(khoa));
    const daDongA = await b.dong(); // null = trợ giúp KHÔNG xác nhận Job rỗng
    const ms = await choHetCay(new Set([...tap, ...tapTroGiup]));
    ghi('đóng bình thường: trợ giúp xác nhận Job rỗng, Chromium + trợ giúp thoát, không sót', daDongA !== null && tap.size > 2 && ms !== null, ms !== null ? `${ms} ms` : 'còn sót');
    ghi('Job không còn tồn tại sau khi đóng', pidTrongJob(troGiup, tenJob) === null);
  } catch (e) {
    ghi('A/D lỗi', false, `${e.message}\n${b.layStderr().slice(-800)}`);
    try { b.proc.kill(); } catch { /* đã thoát */ }
  }

  // ---- B: app bị giết đột ngột
  console.log('\nB. App bị giết đột ngột (TerminateProcess)');
  {
    const tenJobB = tenJobMoi();
    const app = spawn(process.execPath, [path.join(__dirname, 'app-gia.js'), troGiup, tenJobB, exe, path.join(thuMuc, 'b')], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    const thongTin = await new Promise((resolve, reject) => {
      let d = '';
      app.stdout.on('data', (c) => { d += c; const i = d.indexOf('\n'); if (i >= 0) resolve(JSON.parse(d.slice(0, i))); });
      app.once('exit', () => reject(new Error('app giả thoát sớm')));
      setTimeout(() => reject(new Error('app giả không báo')), 20_000);
    }).catch((e) => ({ loi: e.message }));
    if (thongTin.loi) { ghi('B: khởi chạy qua app giả', false, thongTin.loi); }
    else {
      await ngu(2000);
      const tap = new Set([...cayCon(thongTin.chromium).map(khoa), ...cayCon(thongTin.troGiup).filter((p) => p.pid === thongTin.troGiup).map(khoa)]);
      ghi('B: app giả đã mở Chromium qua trợ giúp', tap.size > 2, `${tap.size} tiến trình (cây Chromium + trợ giúp), ${thongTin.cdp}`);
      app.kill(); // Windows: TerminateProcess — không có cơ hội dọn dẹp
      const ms = await choHetCay(tap);
      ghi('B: app chết => trợ giúp thoát và cả cây Chromium bị dọn', ms !== null, ms !== null ? `${ms} ms` : 'còn sót');
    }
  }

  // ---- C: chính trợ giúp bị giết
  console.log('\nC. Trợ giúp Job bị giết');
  {
    const tenJobC = tenJobMoi();
    const c = khoiChay({ exe, userDataDir: path.join(thuMuc, 'c'), coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob: tenJobC, app: danhTinhToi() } });
    try {
      const tao = await c.daTao;
      await c.gui('Browser.getVersion');
      await ngu(2000);
      const tap = new Set(cayCon(tao.pid).map(khoa));
      execFileSync('taskkill', ['/F', '/PID', String(c.pid)], { stdio: 'ignore', windowsHide: true });
      const ms = await choHetCay(tap);
      ghi(`C: trợ giúp bị giết => handle Job đóng => cả cây (${tap.size}) bị dọn`, tap.size > 2 && ms !== null, ms !== null ? `${ms} ms` : 'còn sót');
    } catch (e) {
      ghi('C lỗi', false, e.message);
      try { c.proc.kill(); } catch { /* đã thoát */ }
    }
  }

  // ---- E: đối chứng "cháu mất liên hệ cha" (Phụ lục A.1; Codex lần 5): trợ giúp -> M (tiến trình chính, sống) -> I (trung gian)
  //      -> G (cháu, detached), rồi I thoát. Ảnh chụp cây từ M KHÔNG thấy G nữa; phải chứng minh G VẪN trong Job và bị dọn khi
  //      tiến trình chính thoát, trợ giúp xác nhận Job rỗng (báo + tệp xác nhận). Dùng node làm tiến trình thử (không phải Chromium).
  console.log('\nE. Cháu mất liên hệ cha vẫn ở trong Job và bị dọn');
  {
    const tenJobE = tenJobMoi();
    const tepE = path.join(thuMuc, 'e.no1td-lock');
    const tepG = path.join(thuMuc, 'e-pid-chau.txt');
    const toi = danhTinhToi();
    const kichBanI = "const g=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e9)'],{stdio:'ignore',detached:true});"
      + "require('fs').writeFileSync(process.env.NO1TD_TEP_G,String(g.pid));g.unref();process.exit(0)";
    const kichBanM = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(kichBanI)}],{stdio:'ignore'});setInterval(()=>{},1e9)`;
    const h = spawn(troGiup, [String(toi.pid), toi.taoUs, tenJobE, tepE, '--', process.execPath, '-e', kichBanM],
      { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true, detached: true, env: { ...process.env, NO1TD_TEP_G: tepG } });
    const baoCao = [];
    let dem = '';
    h.stdio[5].on('data', (d) => {
      dem += d;
      let i;
      while ((i = dem.indexOf('\n')) >= 0) {
        const o = JSON.parse(dem.slice(0, i)); dem = dem.slice(i + 1); baoCao.push(o);
        if (o.suKien === 'bat-dau') fs.writeFileSync(tepE, JSON.stringify({ choPhep: `${o.pidTroGiup}-${o.taoUsTroGiup}` }));
      }
    });
    const hThoat = new Promise((r) => h.once('exit', (code) => r(code)));
    try {
      let tao = null;
      for (let i = 0; i < 100 && !tao; i += 1) { await ngu(100); tao = baoCao.find((o) => o.suKien === 'da-tao'); }
      if (!tao) throw new Error(`trợ giúp không tạo tiến trình chính: ${JSON.stringify(baoCao)}`);
      for (let i = 0; i < 100 && !fs.existsSync(tepG); i += 1) await ngu(100);
      await ngu(1500); // để I chắc chắn đã thoát
      const pidG = Number(fs.readFileSync(tepG, 'utf8'));
      const ds = danhSachTienTrinh();
      const g = ds.find((p) => p.pid === pidG);
      const thayQuaCay = timHauDue(ds, { pid: tao.pid, taoUs: tao.taoUs }).some((p) => p.pid === pidG);
      const trongJob = pidTrongJob(troGiup, tenJobE);
      ghi('E: cháu còn sống, cha trung gian đã thoát (ảnh chụp cây từ tiến trình chính KHÔNG thấy nó) nhưng VẪN nằm trong Job',
        Boolean(g) && !ds.some((p) => p.pid === g.ppid) && !thayQuaCay && trongJob !== null && trongJob.includes(pidG),
        { chau: g && `${g.ten}#${g.pid}`, chaConSong: Boolean(g) && ds.some((p) => p.pid === g.ppid), thayQuaCay, trongJob });
      execFileSync('taskkill', ['/F', '/PID', String(tao.pid)], { stdio: 'ignore', windowsHide: true }); // tiến trình chính thoát
      const ma = await Promise.race([hThoat, ngu(15_000).then(() => 'het-gio')]);
      const ms = await choHetCay(new Set([khoa(g)]));
      const xacNhan = fs.existsSync(`${tepE}.job-rong`) ? fs.readFileSync(`${tepE}.job-rong`, 'utf8') : null;
      const bt = baoCao.find((o) => o.suKien === 'bat-dau');
      ghi('E: tiến trình chính thoát => trợ giúp dọn cả Job (cháu bị dọn), báo + ghi xác nhận Job rỗng đúng danh tính',
        ms !== null && baoCao.some((o) => o.suKien === 'job-rong') && xacNhan === `${bt.pidTroGiup}-${bt.taoUsTroGiup}` && ma !== 'het-gio',
        { donChauMs: ms, maThoatTroGiup: ma, xacNhan });
    } catch (e) {
      ghi('E lỗi', false, e.message);
      try { h.kill(); } catch { /* đã thoát */ }
    }
  }

  const dat = ketQua.every((k) => k.dat);
  fs.writeFileSync(path.join(thuMuc, 'ket-qua.json'), JSON.stringify({ exe, ketQua }, null, 2));
  console.log(`\nKết quả: ${ketQua.filter((k) => k.dat).length}/${ketQua.length} ĐẠT`);
  return dat;
}

if (require.main === module) {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  chay(ts.exe || cftDaKiem()).then((dat) => process.exit(dat ? 0 : 1), (e) => { console.error(e); process.exit(1); });
}

module.exports = { chay };
