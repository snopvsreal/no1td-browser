#!/usr/bin/env node
'use strict';

// M2 B3b — vòng đời THẬT với CfT (Phụ lục C, NT9): khóa hồ sơ + trợ giúp Job, các tiến trình thật, giết thật.
//   1. Khóa riêng của Chromium (lockfile) nhận ra được khi đang chạy, nhả khi đã đóng.
//   2. Ở TỪNG khoảng (lấy khóa, trợ giúp đã chạy, đã cho phép tạo, đã tạo/gán Job, đã ghi danh tính, đang chạy, đang đóng):
//      app thứ hai mở cùng hồ sơ => "đang mở"; giết app thứ nhất => cây cũ bị dọn; mở lại thành công ĐÚNG MỘT LẦN.
//   3. Hai app mở cùng hồ sơ cùng lúc => đúng một mở được, cái kia "đang mở".
//   4. PID bị dùng lại: khóa cũ trỏ PID của một tiến trình KHÁC đang chạy => không đụng nó, vẫn mở lại được.
//   5. Chromium NGOÀI app chiếm thư mục đúng lúc đang khởi chạy => KHÔNG mở, không đụng Chromium ngoài, không để khóa kẹt.
//   6. Một tiến trình con treo (bị tạm dừng) => đóng vẫn dọn hết trong 10 giây => mở lại được.
// Ca KHÔNG dựng thật được (chỉ kiểm bằng kiểm thử giả test/spike/khoa-ho-so.test.js): tiến trình không dừng được vì thiếu quyền.
//
//   node spike/thu-vong-doi.js

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { khoiChay } = require('./cdp-pipe');
const { moHoSo, opsWindows, tepKhoa } = require('./khoa-ho-so');
const { cayCon, danhSachTienTrinh, danhTinhToi } = require('./cay-tien-trinh');
const { bienDich } = require('./job/bien-dich');
const { cftDaKiem } = require('./tai-cft');

const GOC = path.resolve(__dirname, '..');
let CFT; // gán trong chay() sau khi kiểm mã băm chrome.exe
const ketQua = [];
const ghi = (ten, dat, chiTiet) => { ketQua.push({ ten, dat, chiTiet }); console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${ten}${chiTiet !== undefined ? `  -> ${typeof chiTiet === 'string' ? chiTiet : JSON.stringify(chiTiet)}` : ''}`); };
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const khoa = (p) => `${p.pid}:${p.taoUs}`;

async function choHet(tap, hetMs = 10_000) {
  const t0 = Date.now();
  for (;;) {
    if (!danhSachTienTrinh().some((p) => tap.has(khoa(p)))) return Date.now() - t0;
    if (Date.now() - t0 >= hetMs) return null;
    await ngu(250);
  }
}

// Chỉ để KIỂM (không bao giờ dùng để quyết định giết/gỡ khóa): số tiến trình chrome.exe có dòng lệnh chứa thư mục hồ sơ.
function soChromeCuaHoSo(hoSo) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    '$d = $env:NO1TD_HO_SO; @(Get-CimInstance Win32_Process -Filter "Name=\'chrome.exe\'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($d) }).Count'],
  { encoding: 'utf8', windowsHide: true, env: { ...process.env, NO1TD_HO_SO: hoSo } });
  const n = Number(out.trim());
  if (!Number.isInteger(n)) throw new Error('không đếm được tiến trình chrome.exe');
  return n;
}

// Tạm dừng một tiến trình (mô phỏng tiến trình con treo) bằng NtSuspendProcess. -> '0' khi thành công.
function tamDung(pid) {
  const ps = 'Add-Type -Name N -Namespace W -MemberDefinition \'[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); '
    + '[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a, bool b, int p);\'; '
    + `$h = [W.N]::OpenProcess(0x800, $false, ${Number(pid)}); if ($h -eq [IntPtr]::Zero) { 'loi' } else { [W.N]::NtSuspendProcess($h) }`;
  return execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true }).trim();
}

// Chạy app-khoa.js; trả { proc, cho(dieuKien) } — cho() đợi một dòng JSON thỏa điều kiện.
function chayApp(troGiup, hoSo, dung) {
  const proc = spawn(process.execPath, [path.join(__dirname, 'app-khoa.js'), troGiup, CFT, hoSo, ...(dung ? [dung] : [])], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const dong = [];
  let d = '';
  const nghe = new Set();
  proc.stdout.on('data', (c) => {
    d += c;
    let i;
    while ((i = d.indexOf('\n')) >= 0) {
      const o = JSON.parse(d.slice(0, i)); d = d.slice(i + 1); dong.push(o);
      for (const f of nghe) f(o);
    }
  });
  const thoat = new Promise((r) => proc.once('exit', (code) => r(code)));
  return {
    proc, dong, thoat,
    cho(dk, hetMs = 30_000) {
      const san = dong.find(dk);
      if (san) return Promise.resolve(san);
      return new Promise((resolve, reject) => {
        const f = (o) => { if (dk(o)) { nghe.delete(f); resolve(o); } };
        nghe.add(f);
        thoat.then((code) => reject(new Error(`app thoát (mã ${code}) trước khi đạt điều kiện; đã báo: ${JSON.stringify(dong)}`)));
        setTimeout(() => reject(new Error(`hết giờ; đã báo: ${JSON.stringify(dong)}`)), hetMs);
      });
    },
  };
}

function moLaiTuTest(troGiup, hoSo, hook) {
  return moHoSo({
    userDataDir: hoSo, app: danhTinhToi(), ops: opsWindows(), hook,
    khoiChayFn: (x) => khoiChay({ exe: CFT, userDataDir: hoSo, coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob: `no1td-thu-${crypto.randomBytes(4).toString('hex')}`, ...x } }),
  });
}

async function chay() {
  CFT = cftDaKiem();
  const troGiup = bienDich();
  const goc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'vong-doi-'));
  const ops = opsWindows();

  console.log('\n1. Khóa riêng của Chromium (lockfile)');
  {
    const hoSo = path.join(goc, 'lockfile');
    const r = await moLaiTuTest(troGiup, hoSo);
    ghi('mở hồ sơ qua khóa + trợ giúp Job', Boolean(r.mo), r.tuChoi);
    if (r.mo) {
      await ngu(1500);
      ghi('đang chạy: thư mục bị Chromium giữ (lockfile)', ops.chromiumGiuThuMuc(hoSo) === true, String(ops.chromiumGiuThuMuc(hoSo)));
      const d = await r.mo.dong();
      await ngu(500);
      ghi('đã đóng (trợ giúp xác nhận Job rỗng): thư mục được nhả, khóa no1td đã gỡ', d.daDong && ops.chromiumGiuThuMuc(hoSo) === false && !fs.existsSync(tepKhoa(hoSo)), d);
    }
  }

  console.log('\n2. Ở từng khoảng: app thứ hai => "đang mở"; giết app thứ nhất => cây cũ bị dọn; mở lại đúng một lần');
  // [tên, bước dừng, số tiến trình cũ tối thiểu phải ghi được (bằng chứng không rỗng)]
  for (const [pha, dung, toiThieu] of [
    ['đã lấy khóa, chưa chạy trợ giúp', 'lay-khoa', 0],
    ['trợ giúp đã chạy, chưa được cho phép tạo Chromium', 'bat-dau', 1],
    ['đã cho phép tạo (đang spawn / gán Job)', 'da-cho-phep', 1],
    ['Chromium đã tạo trong Job, chưa ghi danh tính', 'da-tao', 3],
    ['đã ghi danh tính', 'da-ghi-danh-tinh', 3],
    ['đang chạy', 'san-sang', 3],
    ['đang đóng', 'dong-roi-cho', 3],
  ]) {
    const hoSo = path.join(goc, `pha-${dung}`);
    const app = chayApp(troGiup, hoSo, dung);
    try {
      await app.cho((o) => o.buoc === (dung === 'dong-roi-cho' ? 'san-sang' : dung));
      // Bằng chứng: trợ giúp (nếu đã chạy) + cây Chromium (nếu đã tạo), theo PID + thời điểm tạo tới micro giây.
      const tg = app.dong.find((o) => Number.isInteger(o.troGiup));
      const cr = app.dong.find((o) => Number.isInteger(o.chromium));
      if (cr) await ngu(1000); // để Chromium sinh đủ tiến trình con
      const ds = danhSachTienTrinh();
      const tapCu = new Set();
      if (tg) for (const p of cayCon(tg.troGiup, ds)) if (p.pid !== tg.troGiup || p.taoUs === tg.taoUsTroGiup) tapCu.add(khoa(p));
      if (cr) for (const p of cayCon(cr.chromium, ds)) if (p.pid !== cr.chromium || p.taoUs === cr.taoUs) tapCu.add(khoa(p));
      // Ca "đang đóng": cây đã chụp lúc còn chạy; app thứ hai thử mở và app bị giết SAU KHI app đã gửi lệnh đóng.
      if (dung === 'dong-roi-cho') await app.cho((o) => o.buoc === 'dang-dong');
      // App thứ hai (chính tiến trình kiểm thử) mở cùng hồ sơ ĐÚNG LÚC NÀY => phải "đang mở", không tạo gì.
      const b = await moLaiTuTest(troGiup, hoSo);
      const bDangMo = Boolean(b.tuChoi && b.tuChoi.hanhDong === 'dang-mo');
      if (b.mo) await b.mo.dong();
      app.proc.kill(); // TerminateProcess
      await app.thoat;
      const ms = await choHet(tapCu);
      const conChrome = soChromeCuaHoSo(hoSo);
      const r = await moLaiTuTest(troGiup, hoSo);
      ghi(`${pha}: app thứ hai "đang mở"; giết app => cây cũ (${tapCu.size}) bị dọn, không còn chrome.exe của hồ sơ; mở lại đúng một lần`,
        bDangMo && tapCu.size >= toiThieu && ms !== null && conChrome === 0 && Boolean(r.mo),
        { appThuHai: b.tuChoi ? b.tuChoi.hanhDong : 'MỞ ĐƯỢC (sai)', soTienTrinhCu: tapCu.size, donMs: ms, conChrome, lichSu: (r.lichSu || []).map((x) => x.hanhDong), tuChoi: r.tuChoi && r.tuChoi.lyDo });
      if (r.mo) await r.mo.dong();
    } catch (e) {
      ghi(`${pha}`, false, e.message);
      try { app.proc.kill(); } catch { /* đã thoát */ }
    }
  }

  console.log('\n3. Hai app mở cùng hồ sơ cùng lúc');
  {
    const hoSo = path.join(goc, 'tranh-chap');
    const a = chayApp(troGiup, hoSo);
    const b = chayApp(troGiup, hoSo);
    const kq = await Promise.all([a, b].map((x) => x.cho((o) => o.mo || o.tuChoi || o.loi).catch((e) => ({ loi: e.message }))));
    const soMo = kq.filter((o) => o.mo).length;
    const tuChoi = kq.find((o) => o.tuChoi);
    ghi('đúng một app mở được, app kia bị từ chối "đang mở"', soMo === 1 && tuChoi && tuChoi.tuChoi.hanhDong === 'dang-mo', kq.map((o) => (o.mo ? 'mo' : o.tuChoi ? o.tuChoi.hanhDong : o.loi)));
    for (const x of [a, b]) { try { x.proc.kill(); } catch { /* đã thoát */ } }
    await Promise.all([a.thoat, b.thoat]);
    await ngu(1500);
  }

  console.log('\n4. PID bị dùng lại');
  {
    const hoSo = path.join(goc, 'pid-dung-lai');
    fs.mkdirSync(hoSo, { recursive: true });
    const ke = spawn(process.execPath, ['-e', 'setInterval(()=>{},1e9)'], { stdio: 'ignore', windowsHide: true }); // tiến trình KHÔNG thuộc hồ sơ
    await ngu(800);
    const keThat = danhSachTienTrinh().find((p) => p.pid === ke.pid);
    // Khóa cũ: app + trợ giúp đã chết (PID không tồn tại); "Chromium" trỏ đúng PID của tiến trình lạ nhưng thời điểm tạo lệch 1 µs.
    fs.writeFileSync(tepKhoa(hoSo), JSON.stringify({ phien: 'cu', buoc: 'san-sang', app: { pid: 999991, taoUs: '1' }, troGiup: { pid: 999993, taoUs: '2' }, choPhep: '999993-2', chromium: { pid: ke.pid, taoUs: (BigInt(keThat.taoUs) - 1n).toString() } }));
    fs.writeFileSync(`${tepKhoa(hoSo)}.job-rong`, '999993-2'); // trợ giúp cũ đã xác nhận Job rỗng trước khi chết
    const r = await moLaiTuTest(troGiup, hoSo);
    const keConSong = danhSachTienTrinh().some((p) => p.pid === ke.pid && p.taoUs === keThat.taoUs);
    ghi('khóa trỏ PID đã thuộc tiến trình khác: KHÔNG đóng tiến trình đó, vẫn mở lại được', keConSong && Boolean(r.mo), { keConSong, lichSu: (r.lichSu || []).map((x) => x.hanhDong), tuChoi: r.tuChoi });
    if (r.mo) await r.mo.dong();
    ke.kill();
  }

  console.log('\n5. Chromium ngoài app chiếm thư mục đúng lúc đang khởi chạy');
  {
    const hoSo = path.join(goc, 'chromium-ngoai');
    let ngoai = null;
    let pidTroGiup = null;
    const r = await moLaiTuTest(troGiup, hoSo, async (ten, ctx = {}) => {
      if (ten !== 'bat-dau') return; // ĐÃ qua kiểm lockfile, CHƯA cho phép trợ giúp tạo Chromium
      pidTroGiup = ctx.bd.pidTroGiup;
      ngoai = spawn(CFT, ['--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${hoSo}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
      for (let i = 0; i < 40 && ops.chromiumGiuThuMuc(hoSo) !== true; i += 1) await ngu(250);
    });
    await ngu(500);
    const ngoaiThat = ngoai && danhSachTienTrinh().find((p) => p.pid === ngoai.pid);
    const troGiupCon = Boolean(pidTroGiup) && danhSachTienTrinh().some((p) => p.pid === pidTroGiup);
    ghi('không mở; Chromium ngoài vẫn chạy nguyên; phiên của ta đã dọn; không để khóa kẹt',
      !r.mo && Boolean(ngoaiThat) && !troGiupCon && !fs.existsSync(tepKhoa(hoSo)),
      { ketQua: r.mo ? 'MỞ ĐƯỢC (sai)' : r.tuChoi, ngoaiConChay: Boolean(ngoaiThat), troGiupCon, conKhoa: fs.existsSync(tepKhoa(hoSo)) });
    if (r.mo) await r.mo.dong();
    if (ngoai) { try { execFileSync('taskkill', ['/F', '/T', '/PID', String(ngoai.pid)], { stdio: 'ignore', windowsHide: true }); } catch { /* đã thoát */ } }
    for (let i = 0; i < 40 && ops.chromiumGiuThuMuc(hoSo) !== false; i += 1) await ngu(250);
    const r2 = await moLaiTuTest(troGiup, hoSo);
    ghi('Chromium ngoài đã đóng => mở lại được', Boolean(r2.mo), r2.tuChoi);
    if (r2.mo) await r2.mo.dong();
  }

  console.log('\n6. Một tiến trình con treo (bị tạm dừng)');
  {
    const hoSo = path.join(goc, 'con-treo');
    const r = await moLaiTuTest(troGiup, hoSo);
    if (!r.mo) ghi('mở hồ sơ', false, r.tuChoi);
    else {
      const tao = await r.mo.b.daTao;
      await r.mo.b.gui('Target.createTarget', { url: 'about:blank' });
      await ngu(1500);
      const cay = cayCon(tao.pid).filter((p, i) => i > 0 || p.taoUs === tao.taoUs);
      const con = cay.find((p) => p.pid !== tao.pid);
      const kqTamDung = con ? tamDung(con.pid) : 'không có tiến trình con';
      const tap = new Set([...cay.map(khoa), `${r.mo.b.pid}:${tao.taoUsTroGiup}`]);
      const t0 = Date.now();
      const d = await r.mo.dong();
      const ms = await choHet(tap, Math.max(0, 10_000 - (Date.now() - t0)));
      const tong = Date.now() - t0;
      const r2 = await moLaiTuTest(troGiup, hoSo);
      ghi('con bị tạm dừng: đóng vẫn xác nhận Job rỗng, cả cây thoát trong 10 giây; mở lại được',
        kqTamDung === '0' && d.daDong && ms !== null && tong <= 10_000 && Boolean(r2.mo),
        { tienTrinhTreo: con && `${con.ten}#${con.pid}`, ketQuaTamDung: kqTamDung, daDong: d.daDong, tongMs: tong, soTienTrinh: tap.size });
      if (r2.mo) await r2.mo.dong();
    }
  }

  console.log('\n7. Mất bằng chứng: trợ giúp bị giết đột ngột rồi app chết (không có xác nhận Job rỗng)');
  {
    const hoSo = path.join(goc, 'mat-bang-chung');
    const app = chayApp(troGiup, hoSo, 'san-sang');
    try {
      const tg = await app.cho((o) => Number.isInteger(o.troGiup));
      const cr = await app.cho((o) => o.buoc === 'san-sang');
      await ngu(1000);
      const tap = new Set([...cayCon(cr.chromium).filter((p, i) => i > 0 || p.taoUs === cr.taoUs).map(khoa), `${tg.troGiup}:${tg.taoUsTroGiup}`]);
      execFileSync('taskkill', ['/F', '/PID', String(tg.troGiup)], { stdio: 'ignore', windowsHide: true }); // trợ giúp chết, không kịp xác nhận
      app.proc.kill();
      await app.thoat;
      const ms = await choHet(tap);
      const r = await moLaiTuTest(troGiup, hoSo);
      ghi('không có xác nhận Job rỗng => GIỮ KHÓA + hướng dẫn (dù cây đã bị Job dọn)', !r.mo && r.tuChoi && r.tuChoi.hanhDong === 'giu-khoa' && Boolean(r.tuChoi.huongDan),
        { donMs: ms, tuChoi: r.tuChoi && r.tuChoi.lyDo });
      if (r.mo) await r.mo.dong();
      // Phục hồi theo hướng dẫn: kiểm không còn chrome.exe của hồ sơ, xóa tệp khóa, mở lại.
      const conChrome = soChromeCuaHoSo(hoSo);
      if (conChrome === 0) fs.rmSync(tepKhoa(hoSo), { force: true });
      const r2 = await moLaiTuTest(troGiup, hoSo);
      ghi('làm theo hướng dẫn (không còn chrome.exe của hồ sơ, xóa tệp khóa) => mở lại được', conChrome === 0 && Boolean(r2.mo), { conChrome, tuChoi: r2.tuChoi });
      if (r2.mo) await r2.mo.dong();
    } catch (e) {
      ghi('mất bằng chứng', false, e.message);
      try { app.proc.kill(); } catch { /* đã thoát */ }
    }
  }

  fs.writeFileSync(path.join(goc, 'ket-qua.json'), JSON.stringify(ketQua, null, 2));
  console.log(`\nKết quả: ${ketQua.filter((k) => k.dat).length}/${ketQua.length} ĐẠT`);
  return ketQua.every((k) => k.dat);
}

if (require.main === module) chay().then((d) => process.exit(d ? 0 : 1), (e) => { console.error(e); process.exit(1); });

module.exports = { chay };
