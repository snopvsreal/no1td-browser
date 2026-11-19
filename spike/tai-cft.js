#!/usr/bin/env node
'use strict';

// M2 B3a — tải Chrome for Testing (CfT) theo phiên bản GHIM (Phụ lục A.1). Nguồn: endpoint JSON chính thức của Google
// (googlechromelabs.github.io/chrome-for-testing), tải qua HTTPS từ storage.googleapis.com.
//   - Lần đầu (chưa có spike/kernel-lock.json): chọn bản Stable "last known good", tải, tính SHA-256, ghi tệp khóa.
//   - Các lần sau: tải ĐÚNG phiên bản + URL trong tệp khóa; SHA-256 phải KHỚP, không khớp => xóa bản tải, báo lỗi.
// Giới hạn đã biết (6.2 kế hoạch M2): CfT không có chữ ký riêng để xác minh nguồn gốc lần tải ĐẦU; chỉ chấp nhận cho M2.
// Tệp tải và bản giải nén nằm trong .spike-data/cft/ (không lên git).
//
//   node spike/tai-cft.js            # tải/kiểm theo khóa
//   node spike/tai-cft.js --chon-moi # (lần đầu) chọn bản Stable mới và ghi khóa

const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const GOC = path.resolve(__dirname, '..');
const TEP_KHOA = path.join(__dirname, 'kernel-lock.json');
const THU_MUC = path.join(GOC, '.spike-data', 'cft');
const ENDPOINT = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';
const NEN_TANG = 'win64';
// tar có sẵn của Windows (bsdtar, đọc được zip) theo ĐƯỜNG DẪN TUYỆT ĐỐI — không phụ thuộc PATH (Git Bash có GNU tar khác).
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const MAY_CHU_CHO_PHEP = new Set(['googlechromelabs.github.io', 'storage.googleapis.com']);

function layHttps(url, { duongDanTep = null, toiDa = 400 * 1024 * 1024, chuyenHuong = 0 } = {}) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !MAY_CHU_CHO_PHEP.has(u.hostname)) throw new Error(`tai-cft: không tải từ ${u.origin}`);
  return new Promise((resolve, reject) => {
    https.get(u, { timeout: 60_000 }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && chuyenHuong < 3) {
        res.resume();
        resolve(layHttps(new URL(res.headers.location, u).href, { duongDanTep, toiDa, chuyenHuong: chuyenHuong + 1 }));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`tai-cft: HTTP ${res.statusCode} cho ${url}`)); return; }
      const bam = crypto.createHash('sha256');
      let n = 0;
      const phan = [];
      // Ghi vào tệp .part, chỉ đổi tên thành tệp đích khi tải ĐỦ: tải dở không bao giờ nằm ở đường dẫn tệp đích.
      const tam = duongDanTep ? `${duongDanTep}.part` : null;
      const ra = tam ? fs.createWriteStream(tam, { mode: 0o600 }) : null;
      let daXong = false;
      const huy = (e) => {
        if (daXong) return;
        daXong = true;
        res.destroy();
        if (ra) { ra.destroy(); try { fs.rmSync(tam, { force: true }); } catch { /* xóa không được: lần sau ghi đè */ } }
        reject(e);
      };
      if (ra) ra.on('error', huy);
      res.on('data', (c) => {
        n += c.length;
        if (n > toiDa) { huy(new Error('tai-cft: tệp quá lớn')); return; }
        bam.update(c);
        if (ra) { if (!ra.write(c)) { res.pause(); ra.once('drain', () => res.resume()); } } else phan.push(c);
      });
      res.on('end', () => {
        if (daXong) return;
        const xong = () => { daXong = true; resolve({ sha256: bam.digest('hex'), doDai: n, noiDung: ra ? null : Buffer.concat(phan) }); };
        if (!ra) { xong(); return; }
        ra.end(() => {
          try { fs.renameSync(tam, duongDanTep); } catch (e) { huy(new Error(`tai-cft: không đổi tên được tệp tải: ${e.code || e.message}`)); return; }
          xong();
        });
      });
      res.on('error', huy);
    }).on('error', reject).on('timeout', function hetGio() { this.destroy(new Error('tai-cft: hết giờ')); });
  });
}

async function chonPhienBanMoi() {
  const { noiDung } = await layHttps(ENDPOINT, { toiDa: 5 * 1024 * 1024 });
  const ds = JSON.parse(noiDung.toString('utf8'));
  const stable = ds.channels && ds.channels.Stable;
  const muc = stable && stable.downloads && stable.downloads.chrome && stable.downloads.chrome.find((d) => d.platform === NEN_TANG);
  if (!muc) throw new Error('tai-cft: endpoint không có bản Stable win64');
  return { phienBan: stable.version, revision: stable.revision, url: muc.url };
}

async function chay({ chonMoi = false } = {}) {
  let khoa = fs.existsSync(TEP_KHOA) ? JSON.parse(fs.readFileSync(TEP_KHOA, 'utf8')) : null;
  if (!khoa && !chonMoi) throw new Error('tai-cft: chưa có spike/kernel-lock.json — chạy với --chon-moi lần đầu');
  if (khoa && chonMoi) throw new Error('tai-cft: đã có tệp khóa; đổi phiên bản phải sửa tay tệp khóa (có duyệt), không tự nâng');
  const moi = !khoa;
  if (moi) khoa = { nguon: ENDPOINT, kenh: 'Stable', nenTang: NEN_TANG, ...(await chonPhienBanMoi()) };

  const thuMucBan = path.join(THU_MUC, khoa.phienBan);
  const zip = path.join(thuMucBan, `chrome-${NEN_TANG}.zip`);
  const exe = path.join(thuMucBan, `chrome-${NEN_TANG}`, 'chrome.exe');
  fs.mkdirSync(thuMucBan, { recursive: true });

  if (!fs.existsSync(zip)) {
    console.log(`Tải CfT ${khoa.phienBan} (${NEN_TANG}) từ ${new URL(khoa.url).hostname} ...`);
    await layHttps(khoa.url, { duongDanTep: zip });
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  const doDai = fs.statSync(zip).size;
  if (moi) {
    khoa = { ...khoa, sha256, doDai, ghiLuc: new Date().toISOString(),
      ghiChu: 'Ghim cho M2 (thử nghiệm). CfT không có chữ ký riêng; mã băm chỉ bảo đảm các lần tải sau giống lần đầu.' };
    fs.writeFileSync(TEP_KHOA, `${JSON.stringify(khoa, null, 2)}\n`);
    console.log(`Đã ghim: ${khoa.phienBan}, SHA-256 ${sha256}, ${doDai} byte -> spike/kernel-lock.json`);
  } else if (sha256 !== khoa.sha256 || doDai !== khoa.doDai) {
    fs.rmSync(zip, { force: true });
    throw new Error(`tai-cft: SHA-256 KHÔNG KHỚP (khóa ${khoa.sha256}, tải được ${sha256}) — đã xóa bản tải`);
  } else {
    console.log(`SHA-256 khớp tệp khóa (${khoa.phienBan}).`);
  }
  // Mã băm chrome.exe và của CẢ cây giải nén chỉ được GHI ngay sau khi giải nén từ zip vừa kiểm khớp khóa. Khóa chưa có các
  // mã băm này mà cây đã có sẵn (không rõ nguồn gốc) => xóa cây, giải nén lại từ zip đã kiểm rồi mới ghi.
  const thuMucExe = path.join(thuMucBan, `chrome-${NEN_TANG}`);
  const canGhiBam = !khoa.exeSha256 || !khoa.treeSha256;
  if (canGhiBam && fs.existsSync(thuMucExe)) {
    console.log('Khóa chưa có mã băm cây CfT: xóa bản giải nén cũ, giải nén lại từ zip đã kiểm.');
    fs.rmSync(thuMucExe, { recursive: true, force: true });
  }
  let vuaGiaiNen = false;
  if (!fs.existsSync(exe)) {
    vuaGiaiNen = true;
    // Kiểm mọi đường dẫn trong zip TRƯỚC khi giải nén: phải nằm trong chrome-win64/, không tuyệt đối, không có "..".
    const ds = execFileSync(TAR, ['-tf', zip], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
    const xau = ds.filter((p) => !p.startsWith(`chrome-${NEN_TANG}/`) || p.split(/[\\/]/).includes('..') || /^([A-Za-z]:|[\\/])/.test(p));
    if (xau.length) throw new Error(`tai-cft: zip có đường dẫn ngoài thư mục chờ đợi: ${xau.slice(0, 3).join(', ')}`);
    // Windows 10 có sẵn tar (bsdtar) đọc được zip; giải nén vào thư mục của phiên bản.
    execFileSync(TAR, ['-xf', zip, '-C', thuMucBan], { stdio: 'inherit', windowsHide: true });
  }
  if (!fs.existsSync(exe)) throw new Error(`tai-cft: giải nén xong nhưng không thấy ${exe}`);
  // chrome.exe và mọi tệp khác Chromium nạp (DLL, tài nguyên) phải đúng bản giải nén từ zip đã kiểm.
  const exeSha256 = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  const cay = bamCay(thuMucExe);
  if (canGhiBam) {
    if (!vuaGiaiNen) throw new Error('tai-cft: không ghi mã băm cho cây không vừa giải nén từ zip đã kiểm');
    khoa = { ...khoa, exeSha256, treeSha256: cay.sha256, soTepCay: cay.soTep };
    fs.writeFileSync(TEP_KHOA, `${JSON.stringify(khoa, null, 2)}\n`);
    console.log(`Ghi mã băm vào khóa: chrome.exe ${exeSha256}; cả cây (${cay.soTep} tệp) ${cay.sha256}`);
  } else if (exeSha256 !== khoa.exeSha256 || cay.sha256 !== khoa.treeSha256) {
    throw new Error(`tai-cft: bản giải nén KHÔNG KHỚP khóa (chrome.exe hoặc tệp khác bị đổi/thêm/xóa) — xóa thư mục ${thuMucExe} rồi chạy lại`);
  }
  return { ...khoa, exe };
}

// Mã băm của CẢ cây thư mục: mọi tệp theo đường dẫn tương đối (sắp xếp) + SHA-256 từng tệp => phát hiện tệp bị sửa, thêm, xóa.
// Liên kết tượng trưng / mục lạ => lỗi (không đi theo).
function bamCay(goc) {
  const tep = [];
  const di = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) di(p);
      else if (e.isFile()) {
        const rel = path.relative(goc, p).split(path.sep).join('/');
        // Ngoại lệ DUY NHẤT: debug.log ở gốc — Chromium tự ghi nhật ký cạnh chrome.exe (VD crashpad báo lỗi khi bị dừng đột
        // ngột; gặp 19/11/2026). Mọi tệp thêm khác (DLL, exe...) vẫn làm mã băm lệch => từ chối.
        if (rel !== 'debug.log') tep.push(rel);
      }
      else throw new Error(`tai-cft: mục lạ (liên kết hoặc thiết bị) trong cây CfT: ${p}`);
    }
  };
  di(goc);
  tep.sort();
  const tom = crypto.createHash('sha256');
  for (const p of tep) tom.update(`${p}\t${crypto.createHash('sha256').update(fs.readFileSync(path.join(goc, p))).digest('hex')}\n`);
  return { sha256: tom.digest('hex'), soTep: tep.length };
}

if (require.main === module) {
  chay({ chonMoi: process.argv.includes('--chon-moi') })
    .then((k) => console.log(`Sẵn sàng: ${k.exe}`))
    .catch((e) => { console.error(e.message); process.exit(1); });
}

// Đường dẫn chrome.exe CfT đã ghim, CHỈ trả về sau khi mã băm chrome.exe VÀ của cả cây giải nén khớp tệp khóa. Mọi kịch bản
// thử lấy exe qua đây (không tự ghép đường dẫn) => không bao giờ chạy một bản CfT khác bản đã kiểm.
function cftDaKiem() {
  const khoa = JSON.parse(fs.readFileSync(TEP_KHOA, 'utf8'));
  if (!/^[0-9]+(\.[0-9]+){3}$/.test(String(khoa.phienBan))) throw new Error('tai-cft: phiên bản trong tệp khóa không hợp lệ');
  if (!/^[0-9a-f]{64}$/.test(String(khoa.exeSha256)) || !/^[0-9a-f]{64}$/.test(String(khoa.treeSha256))) {
    throw new Error('tai-cft: tệp khóa chưa có mã băm chrome.exe / cây CfT — chạy npm run spike:tai-cft');
  }
  const thuMucExe = path.join(THU_MUC, khoa.phienBan, `chrome-${NEN_TANG}`);
  const exe = path.join(thuMucExe, 'chrome.exe');
  if (!fs.existsSync(exe)) throw new Error(`tai-cft: chưa có CfT ${khoa.phienBan} — chạy npm run spike:tai-cft`);
  const h = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  if (h !== khoa.exeSha256) throw new Error(`tai-cft: chrome.exe KHÔNG KHỚP khóa (khóa ${khoa.exeSha256}, hiện ${h}) — không chạy`);
  const cay = bamCay(thuMucExe);
  if (cay.sha256 !== khoa.treeSha256) throw new Error(`tai-cft: cây CfT KHÔNG KHỚP khóa (có tệp bị sửa/thêm/xóa; ${cay.soTep} tệp) — không chạy`);
  capQuyenHopCat(thuMucExe);
  return exe;
}

// Quyền cho HỘP CÁT của Chromium (B4d, 19/11/2026): bản CfT giải nén tay chỉ có quyền của tài khoản; các tiến trình hộp cát của
// Chromium (AppContainer: "ALL APPLICATION PACKAGES" S-1-15-2-1, "ALL RESTRICTED APPLICATION PACKAGES" S-1-15-2-2) không đọc được
// chrome.exe ⇒ dịch vụ mạng sập và khởi động lại liên tục ("Sandbox cannot access executable", "Network service crashed"), trang
// không tải được hoặc chạy không có hộp cát. Bộ cài Chrome thật cấp sẵn các quyền này. Chỉ cấp ĐỌC + CHẠY, trên đúng thư mục CfT
// (kế thừa xuống cây), không đổi nội dung tệp (mã băm cây không đổi). Đã có thì không làm gì.
// Phạm vi: CHỈ thư mục CfT (không chứa bí mật; chỉ tệp nhị phân công khai của Chromium). Không cấp quyền ghi. Mọi ứng dụng hộp cát
// AppContainer trên máy (cùng hai nhóm SID) đọc/chạy được cây này — chấp nhận được vì nội dung là bản Chromium công khai.
const SID_HOP_CAT = ['S-1-15-2-1', 'S-1-15-2-2'];
// Kiểm QUYỀN HỮU HIỆU theo SID (không theo tên hiển thị — Windows bản địa hóa đổi tên nhóm) trên chrome.exe và một DLL trong cây:
// mỗi SID phải có quyền ĐỌC + CHẠY (ReadAndExecute) dạng Allow. -> true | false
function coQuyenHopCat(thuMucExe) {
  const { execFileSync } = require('node:child_process');
  const dll = fs.readdirSync(thuMucExe).find((t) => /\.dll$/i.test(t));
  const tep = [path.join(thuMucExe, 'chrome.exe'), ...(dll ? [path.join(thuMucExe, dll)] : [])];
  // GetAccessRules(..., [SecurityIdentifier]) trả SID trực tiếp (dịch tên "ALL APPLICATION PACKAGES" ngược sang SID thì lỗi).
  const ps = `$ErrorActionPreference='Stop'; foreach ($t in $env:NO1TD_TEP.Split('|')) { (Get-Acl -LiteralPath $t).GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { `
    + `"$t|$($_.IdentityReference.Value)|$($_.AccessControlType)|$([int]$_.FileSystemRights)" } }`;
  const ra = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, env: { ...process.env, NO1TD_TEP: tep.join('|') } });
  const RX = 0x1200a9; // ReadAndExecute + Synchronize
  const dong = ra.split(/\r?\n/).filter(Boolean).map((d) => { const [tt, s, kieu, quyen] = d.split('|'); return { tt, s, kieu, quyen: Number(quyen) }; });
  // Bất kỳ quy tắc CẤM (Deny) nào cho các SID có trong token hộp cát (hai nhóm hộp cát, Everyone, Authenticated Users, Users) mà chạm
  // quyền đọc/chạy => không coi là đủ (Deny được xét trước Allow). Bằng chứng chức năng cuối cùng: phiên không có lỗi hộp cát (phien-mang).
  const SID_TOKEN = [...SID_HOP_CAT, 'S-1-1-0', 'S-1-5-11', 'S-1-5-32-545'];
  if (dong.some((d) => d.kieu === 'Deny' && SID_TOKEN.includes(d.s) && (d.quyen & RX) !== 0)) return false;
  return tep.every((t) => SID_HOP_CAT.every((sid) => dong.some((d) => d.tt === t && d.s === sid && d.kieu === 'Allow' && (d.quyen & RX) === RX)));
}
function capQuyenHopCat(thuMucExe) {
  if (process.platform !== 'win32') return;
  if (coQuyenHopCat(thuMucExe)) return;
  const { execFileSync } = require('node:child_process');
  const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  execFileSync(icacls, [thuMucExe, '/grant', ...SID_HOP_CAT.map((s) => `*${s}:(OI)(CI)(RX)`), '/T', '/Q'], { windowsHide: true, stdio: 'ignore' });
  if (!coQuyenHopCat(thuMucExe)) throw new Error('tai-cft: không cấp được quyền đọc/chạy cho hộp cát của Chromium trên thư mục CfT');
}

module.exports = { chay, cftDaKiem, bamCay, capQuyenHopCat, coQuyenHopCat, TEP_KHOA };
