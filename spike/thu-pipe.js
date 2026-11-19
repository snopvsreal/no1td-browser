#!/usr/bin/env node
'use strict';

// M2 B3a — thử bắt tay CDP qua pipe trên Windows (Phụ lục A.1 "Pipe trước tiên"). Với từng tệp chạy Chromium:
//   1. khởi chạy với --remote-debugging-pipe + --user-data-dir riêng (trong .spike-data/), chế độ không cửa sổ;
//   2. bắt tay CDP: Browser.getVersion, Target.getTargets;
//   3. liệt kê cây tiến trình và socket: KHÔNG được có cổng TCP nào đang nghe (không cổng debug);
//   4. đóng pipe phía app (không gửi lệnh đóng): Chromium phải tự thoát cả cây trong ≤ 10 giây.
//
//   node spike/thu-pipe.js [--exe=<chrome.exe>] [--co-cua-so]

const fs = require('node:fs');
const path = require('node:path');
const { khoiChay } = require('./cdp-pipe');
const { cayCon, danhSachTienTrinh, socketCuaPid } = require('./cay-tien-trinh');
const { timHauDue } = require('./khoa-ho-so');

const GOC = path.resolve(__dirname, '..');

async function thuMot(exe, { coCuaSo = false } = {}) {
  const thuMuc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'pipe-'));
  const kq = { exe, thuMuc, buoc: [] };
  const buoc = (ten, dat, chiTiet) => { kq.buoc.push({ ten, dat, chiTiet }); console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${ten}${chiTiet !== undefined ? `  -> ${typeof chiTiet === 'string' ? chiTiet : JSON.stringify(chiTiet)}` : ''}`); };
  const b = khoiChay({ exe, userDataDir: path.join(thuMuc, 'ho-so'), coThem: coCuaSo ? [] : ['--headless=new'] });
  try {
    const v = await b.gui('Browser.getVersion');
    buoc('bắt tay CDP qua pipe (Browser.getVersion)', Boolean(v.product), `${v.product} · giao thức ${v.protocolVersion}`);
    kq.phienBan = v.product;
    const t = await b.gui('Target.getTargets');
    buoc('Target.getTargets trả danh sách', Array.isArray(t.targetInfos), `${t.targetInfos.length} target`);
    await new Promise((r) => setTimeout(r, 1500)); // để các tiến trình con khởi động xong
    // Lấy cây HAI lần (trước và sau khi truy vấn socket), hợp lại; cây phải thật (> 2 tiến trình), không được rỗng (đạt giả).
    const cay1 = cayCon(b.pid);
    const s = socketCuaPid(cay1.map((p) => p.pid));
    const cay2 = cayCon(b.pid);
    const cay = [...cay1, ...cay2.filter((p) => !cay1.some((x) => x.pid === p.pid))];
    const s2 = socketCuaPid(cay2.filter((p) => !cay1.some((x) => x.pid === p.pid)).map((p) => p.pid));
    kq.soTienTrinh = cay.length;
    buoc(`không có cổng TCP nào đang nghe trong cây ${cay.length} tiến trình`, cay1.length > 2 && s.tcpNghe.length === 0 && s2.tcpNghe.length === 0, [...s.tcpNghe, ...s2.tcpNghe]);
    kq.udp = s.udp.length;
    const tDong = Date.now();
    b.dongPipe();
    const thoat = await Promise.race([b.daThoat, new Promise((r) => setTimeout(() => r(null), 10_000))]);
    buoc('đóng pipe phía app => tiến trình chính tự thoát trong ≤ 10 giây', thoat !== null, thoat ? `${Date.now() - tDong} ms, mã ${thoat.code}` : 'vẫn chạy');
    // CẢ CÂY (mọi tiến trình đã ghi) phải thoát trong ≤ 10 giây TÍNH TỪ LÚC đóng pipe — không chỉ tiến trình chính.
    // Ngoài tập đã ghi, mỗi lần kiểm còn tìm MỌI hậu duệ còn sống của tiến trình chính (con sinh sau ảnh chụp hoặc trong lúc
    // đóng); không liệt kê được => coi là còn sót (không đạt giả).
    const pidCay = new Set(cay.map((p) => `${p.pid}:${p.taoUs}`));
    const goc = cay1.find((p) => p.pid === b.pid);
    let sot = [];
    for (;;) {
      const ds = danhSachTienTrinh();
      sot = ds.filter((p) => pidCay.has(`${p.pid}:${p.taoUs}`));
      const hd = goc ? timHauDue(ds, { pid: goc.pid, taoUs: goc.taoUs }) : null;
      if (hd === null) sot.push({ ten: 'không liệt kê được hậu duệ', pid: '?' });
      else for (const p of hd) if (!sot.some((x) => x.pid === p.pid)) sot.push(p);
      if (!sot.length || Date.now() - tDong >= 10_000) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const msCay = Date.now() - tDong;
    buoc(`cả cây (${cay.length} tiến trình) thoát trong ≤ 10 giây từ lúc đóng pipe`, sot.length === 0 && msCay <= 10_000, sot.length ? sot.map((p) => `${p.ten}#${p.pid}`) : `${msCay} ms`);
  } catch (e) {
    buoc('lỗi', false, `${e.message}\n${b.layStderr().slice(-1500)}`);
  } finally {
    if (b.proc.exitCode === null) { try { b.proc.kill(); } catch { /* đã thoát */ } }
  }
  kq.dat = kq.buoc.every((x) => x.dat);
  return kq;
}

if (require.main === module) {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  // Mặc định (lần chạy tính nghiệm thu B3): BẮT BUỘC cả hai — Chrome đã cài (có chữ ký) VÀ CfT đã ghim (mã băm khớp khóa).
  // Thiếu hoặc CfT không khớp => KHÔNG ĐẠT (không lặng lẽ bỏ qua). --exe=<tệp>: chạy thử một tệp tùy ý, KHÔNG tính nghiệm thu.
  const CHROME_CAI = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  (async () => {
    const tatCa = [];
    let exes;
    if (ts.exe) {
      console.log('(--exe: chạy thử, KHÔNG tính nghiệm thu B3)');
      exes = [ts.exe];
    } else {
      let cft = null;
      try { cft = require('./tai-cft').cftDaKiem(); } catch (e) { console.log(`TRƯỢT  CfT: ${e.message}`); }
      // Chrome đã cài: phải có chữ ký Authenticode HỢP LỆ của Google LLC (không chạy một chrome.exe lạ ở đường dẫn đó).
      let chuKy = 'không thấy tệp';
      if (fs.existsSync(CHROME_CAI)) {
        try {
          chuKy = require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command',
            '$s = Get-AuthenticodeSignature -LiteralPath $env:NO1TD_EXE; "$($s.Status)|$($s.SignerCertificate.Subject)"'],
          { encoding: 'utf8', windowsHide: true, env: { ...process.env, NO1TD_EXE: CHROME_CAI } }).trim();
        } catch (e) { chuKy = `lỗi kiểm chữ ký: ${e.message}`; }
      }
      const chuKyDung = /^Valid\|CN=Google LLC,/.test(chuKy);
      console.log(`${chuKyDung ? 'ĐẠT ' : 'TRƯỢT'}  Chrome đã cài có chữ ký Google LLC hợp lệ  -> ${chuKy}`);
      if (!cft || !chuKyDung) process.exit(1);
      exes = [CHROME_CAI, cft];
    }
    for (const exe of exes) {
      console.log(`\n${exe}`);
      tatCa.push(await thuMot(exe, { coCuaSo: Boolean(ts['co-cua-so']) }));
    }
    fs.writeFileSync(path.join(GOC, '.spike-data', `thu-pipe-${Date.now()}.json`), JSON.stringify(tatCa, null, 2));
    const dat = tatCa.length === exes.length && tatCa.every((k) => k.dat);
    console.log(`\nKết quả: ${dat ? (ts.exe ? 'chạy thử không lỗi (KHÔNG tính nghiệm thu)' : 'ĐẠT (Chrome đã cài + CfT đã ghim)') : 'KHÔNG ĐẠT'}`);
    process.exit(dat && !ts.exe ? 0 : 1);
  })();
}

module.exports = { thuMot };
