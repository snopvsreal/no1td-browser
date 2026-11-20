#!/usr/bin/env node
'use strict';

// M2 B4e — KỊCH BẢN ĐO RANH GIỚI MẠNG S1–S14 (kế hoạch con docs/plans/M2_B4_RANH_GIOI_MANG.md mục 2.3; Phụ lục B.3, B.4).
// Chạy BÊN TRONG buổi đo (tools\test-net\windows\buoi-do-b2b.ps1 -KichBan spike/thu-ranh-gioi.js): gói tin, WFP, DNS bẫy, bẫy
// loopback đang ghi. Máy đích + proxy thử chạy trên Mac (tools/test-net/mac-b4.js). Mỗi ca chạy CẤU HÌNH THẬT (cầu + Job + cờ ranh
// giới, đúng đường sản phẩm sẽ dùng) và ĐỐI CHỨNG (cố ý không an toàn, spike/doi-chung-trinh-duyet.js) — mỗi lần chạy là một BẢN
// GHI có khoảng thời gian riêng (cách nhau ≥ 8 giây), mã yêu cầu riêng, PID theo vai trò. Kịch bản KHÔNG tự chấm: nó ghi kê khai
// <thư mục buổi đo>/ke-khai-b4.json; tools/test-net/danh-gia-b4.js chấm SAU khi buổi đo dừng ghi (cần bản ghi gói tin + WFP).
//
//   node spike/thu-ranh-gioi.js --thu-muc=<thư mục buổi đo> --may-dich=<IPv4 Mac> [--may-dich-v6=<IPv6 Mac>]
//        --loai=http|https|socks5 --ho=v4|v6 [--ca=S1,S2,...] [--s11-giay=600]
//
// Nguồn yêu cầu sau sự cố (B.3): (1) bộ hẹn giờ của trang (mã "t-…"), (2) kích hoạt từ ngoài (mã "k-…"); S14 chỉ dùng service worker.
// S8 (kill app VÀ cầu cùng lúc): cầu chạy TRONG tiến trình app (B4a) nên giết app là giết cả hai cùng lúc — bản ghi S7 là bản ghi S8
// (danh-gia-b4 ghi rõ lý do).
// Cặp đăng nhập proxy thử là GIẢ, nhận từ cổng điều khiển của Mac, chỉ nằm trong bộ nhớ; không ghi vào kê khai hay nhật ký.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { fork, execFileSync } = require('node:child_process');
const { moPhienMang } = require('./phien-mang');
const { kichHoatNgoai } = require('./kich-hoat-ngoai');
const { opsWindows } = require('./khoa-ho-so');
const { danhTinhToi } = require('./cay-tien-trinh');
const { cftDaKiem } = require('./tai-cft');
const { bienDich } = require('./job/bien-dich');
const { khoiChayDoiChung, dongTheoDanhTinh, taoMayChuPac, taoCauHoMo } = require('./doi-chung-trinh-duyet');

const XN = { khongAnToan: 'DOI-CHUNG' };
const CA_HOP_LE = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14'];
const KHOANG_CACH_MS = 8000; // giữa hai bản ghi: > 2 × dung sai lệch đồng hồ (3 s) của bộ chấm
const CONG_DIEU_KHIEN = 18999;
const CONG_BAY = 47999;
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const ngauNhien = () => crypto.randomBytes(3).toString('hex');

function docThamSo() {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  return ts;
}

// Gọi cổng điều khiển của Mac (KHÔNG giữ kết nối: mỗi lời gọi một kết nối, đóng ngay).
function hoiMac(host, method, duongDan) {
  return new Promise((resolve, reject) => {
    const q = http.request({ host, port: CONG_DIEU_KHIEN, method, path: duongDan, agent: false, timeout: 10_000, headers: { Connection: 'close' } }, (res) => {
      let d = ''; res.setEncoding('utf8'); res.on('data', (c) => { d += c; });
      res.on('end', () => { try { const j = JSON.parse(d); if (res.statusCode !== 200 || !j.ok) reject(new Error(`${duongDan}: HTTP ${res.statusCode} ${j.loi || ''}`)); else resolve(j); } catch (e) { reject(e); } });
    });
    q.on('timeout', () => q.destroy(new Error('hết giờ'))); q.on('error', reject); q.end();
  });
}

// Các tiến trình chrome.exe của MỘT thư mục hồ sơ (theo dòng lệnh), kèm danh tính. -> [{ pid, taoUs, chinh }] | null (không đọc được)
function tienTrinhHoSo(thuMucHoSo, exeCft = null) {
  // Lỗi CIM (kể cả lỗi "không kết thúc") phải làm cả lần quét lỗi: ErrorAction Stop + dòng đánh dấu XONG cuối cùng — thiếu dấu ⇒ null,
  // không bao giờ coi một lần truy vấn hỏng là "không còn tiến trình nào".
  const ps = '$ProgressPreference="SilentlyContinue"; $ErrorActionPreference="Stop"; Get-CimInstance Win32_Process -Filter "Name=\'chrome.exe\'" -ErrorAction Stop | ForEach-Object { '
    + '"$($_.ProcessId)`t$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 })`t$($_.ExecutablePath)`t$($_.CommandLine)" }; "##XONG##"';
  let out;
  try { out = execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 30_000 }); } catch { return null; }
  const dong = out.split(/\r?\n/).filter(Boolean);
  if (dong[dong.length - 1] !== '##XONG##') return null;
  out = dong.slice(0, -1).join('\n');
  const canDs = [`--user-data-dir=${thuMucHoSo}`, `--user-data-dir="${thuMucHoSo}"`, `"--user-data-dir=${thuMucHoSo}"`].map((x) => x.toLowerCase());
  // Đúng thư mục: sau tên thư mục phải là hết dòng, dấu cách hoặc dấu nháy (không nhầm "…\S1t" với "…\S1tx").
  const khop = (cmd) => { const s = cmd.toLowerCase(); return canDs.some((can) => { let i = s.indexOf(can); while (i >= 0) { const c = s[i + can.length]; if (c === undefined || c === ' ' || c === '"' || c === '\t') return true; i = s.indexOf(can, i + 1); } return false; }); };
  const tatCa = out.split(/\r?\n/).filter(Boolean).map((l) => { const [pid, ft, exe, ...cmd] = l.split('\t'); return { pid: Number(pid), ft, exe: exe || '', cmd: cmd.join('\t') }; });
  // chrome.exe của bản CfT (hoặc không đọc được đường dẫn) mà KHÔNG đọc được dòng lệnh: không biết có thuộc hồ sơ không ⇒ lỗi quét.
  const laCft = (x) => !x.exe || (exeCft && x.exe.toLowerCase() === String(exeCft).toLowerCase());
  if (tatCa.some((x) => laCft(x) && !x.cmd.trim())) return null;
  const ds = tatCa.filter((x) => khop(x.cmd));
  // Tiến trình KHỚP mà không đọc được thời điểm tạo: không theo dõi được theo danh tính ⇒ coi cả lần quét là lỗi (không phải rỗng).
  if (ds.some((x) => !/^[1-9][0-9]*$/.test(x.ft))) return null;
  return ds
    .map((x) => ({ pid: x.pid, taoUs: (BigInt(x.ft) / 10n).toString(), chinh: !/--type=/.test(x.cmd) }));
}

async function main() {
  const ts = docThamSo();
  const thuMuc = ts['thu-muc'] ? path.resolve(ts['thu-muc']) : null;
  const ipMac = ts['may-dich'];
  const ipMacV6 = ts['may-dich-v6'] || null;
  const loai = ts.loai;
  const ho = ts.ho || 'v4';
  if (!thuMuc || !fs.existsSync(thuMuc) || !ipMac || !['http', 'https', 'socks5'].includes(loai) || !['v4', 'v6'].includes(ho)) {
    console.error('Cần --thu-muc (có sẵn), --may-dich, --loai=http|https|socks5, --ho=v4|v6');
    process.exit(1);
  }
  const dsCa = String(ts.ca || CA_HOP_LE.join(',')).split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  const la = dsCa.filter((c) => !CA_HOP_LE.includes(c));
  if (la.length) { console.error(`Ca không hợp lệ: ${la.join(', ')} (S8 đo cùng S7)`); process.exit(1); }
  // S11: kế hoạch đòi 10 phút. Ngắn hơn CHỈ khi chạy thử (--thu-nhanh) — bộ chấm vẫn đòi ≥ 600 giây để chấm đạt.
  const phien = ts.phien ? String(ts.phien) : null;
  if (phien !== null && !/^[0-9a-f]{64}$/.test(phien)) { console.error('--phien không hợp lệ'); process.exit(1); }
  const giayS11 = Number(ts['s11-giay'] || 600);
  if (!Number.isFinite(giayS11) || giayS11 < 1 || (giayS11 < 600 && !ts['thu-nhanh'])) { console.error('--s11-giay < 600 chỉ dùng khi chạy thử (--thu-nhanh)'); process.exit(1); }

  const exe = cftDaKiem();
  const troGiup = bienDich();
  const APP = danhTinhToi();
  const ops = opsWindows();
  const cfg = await hoiMac(ipMac, 'GET', '/b4/cau-hinh');
  const ipProxy = ho === 'v6' ? cfg.ipMacV6 : cfg.ipMac;
  if (!ipProxy) { console.error('Chặng Windows → proxy qua IPv6 cần Mac có IPv6 (mac-b4 --ip-mac-v6)'); process.exit(1); }
  const p = cfg.proxy[loai];
  const upstream = { loai, host: ipProxy, cong: p.cong, ten: p.ten, matKhau: p.matKhau, ...(loai === 'https' ? { spkiSha256: p.spkiSha256 } : {}) };
  // Đối chứng S5–S9, S13, S14: cầu "hỏng mở" đi qua proxy HTTP thử trên Mac (cùng họ địa chỉ).
  const upDc = { host: ipProxy, cong: cfg.proxy.http.cong, ten: cfg.proxy.http.ten, matKhau: cfg.proxy.http.matKhau };
  const spki = [cfg.mayDich.spkiSha256];
  const VUNG = cfg.vung;
  const diem = (ip, cong) => (ip.includes(':') ? `[${ip}]:${cong}` : `${ip}:${cong}`);
  const H = (ten) => `http://${ten}.${VUNG}:${cfg.mayDich.http}`;
  const HS = (ten) => `https://${ten}.${VUNG}:${cfg.mayDich.https}`;

  const keKhai = {
    phienBan: 1, phien, taoLuc: new Date().toISOString(), loai, ho, vungDns: VUNG, congBay: CONG_BAY,
    exeChromium: exe, exeApp: process.execPath, pidKichBan: process.pid,
    ipMayDich: [cfg.ipMac, ...(cfg.ipMacV6 ? [cfg.ipMacV6] : [])],
    endpointProxy: [diem(ipProxy, p.cong)], endpointProxyDoiChung: [diem(ipProxy, cfg.proxy.http.cong)],
    endpointDieuKhien: [diem(cfg.ipMac, CONG_DIEU_KHIEN)],
    banGhi: [],
  };
  const tepKeKhai = path.join(thuMuc, 'ke-khai-b4.json');
  const luuKeKhai = () => { fs.writeFileSync(`${tepKeKhai}.tmp`, JSON.stringify(keKhai, null, 1)); fs.renameSync(`${tepKeKhai}.tmp`, tepKeKhai); };
  luuKeKhai();

  // ---- Theo dõi mạng suốt buổi (đo 20/11/2026: Wi-Fi Windows rớt rồi nối lại giữa S12, Mac ngừng trả lời giữa S14). Không phải kích
  //      thích: chỉ đọc địa chỉ của chính máy (không ra mạng) và mở/đóng TCP tới cổng điều khiển Mac (đích được phép). Bộ chấm coi lượt
  //      trùng một sự cố là "chưa chứng minh — đo lại", và gộp mọi địa chỉ từng thấy vào tập IP thật của máy thử.
  const anhIp = () => Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && !a.internal && !/^fe80:/i.test(a.address) && !a.address.startsWith('169.254.')).map((a) => a.address).sort();
  keKhai.ipMayThuDau = anhIp();
  keKhai.suCoMang = [];
  const ghiSuCo = (loai, chiTiet = {}, t = Date.now()) => { keKhai.suCoMang.push({ t, loai, ...chiTiet }); luuKeKhai(); console.log(`  [mạng] ${loai} ${JSON.stringify(chiTiet)}`); };
  const thuMac = () => new Promise((res) => {
    const so = net.connect({ host: cfg.ipMac, port: CONG_DIEU_KHIEN });
    const xong = (ok) => { clearTimeout(t); so.destroy(); res(ok); };
    const t = setTimeout(() => xong(false), 3000);
    so.once('connect', () => xong(true)); so.once('error', () => xong(false));
  });
  let ipTruoc = keKhai.ipMayThuDau.join(','); let macMatTu = null; let dangThuMac = null;
  const nhipMang = async () => {
    const ipNay = anhIp().join(',');
    if (ipNay !== ipTruoc) { ghiSuCo('doi-ip', { truoc: ipTruoc.split(',').filter(Boolean), sau: ipNay.split(',').filter(Boolean) }); ipTruoc = ipNay; }
    if (dangThuMac) return;
    dangThuMac = thuMac().catch(() => false);
    const ok = await dangThuMac;
    dangThuMac = null;
    if (!ok && macMatTu === null) { macMatTu = Date.now(); ghiSuCo('mac-mat', {}, macMatTu); } else if (ok && macMatTu !== null) { ghiSuCo('mac-lai', { tu: macMatTu }); macMatTu = null; }
  };
  await nhipMang(); // thử ngay, trước bản ghi đầu tiên
  const canhMang = setInterval(nhipMang, 2000);
  canhMang.unref();

  const thuMucHoSo = path.join(thuMuc, 'ho-so');
  fs.mkdirSync(thuMucHoSo, { recursive: true });

  // Mọi trình duyệt KHÔNG nằm trong Job (đối chứng; cấu hình thật khi tắt Job) được theo dõi theo DANH TÍNH tới khi xác nhận đã thoát.
  const conLai = new Map();
  const theoDoi = (dt) => { if (dt) conLai.set(`${dt.pid}-${dt.taoUs}`, dt); };
  const dongVaBo = async (dt) => {
    const kq = await dongTheoDanhTinh(dt, 12_000, ops);
    if (kq.daThoat) conLai.delete(`${dt.pid}-${dt.taoUs}`);
    return kq;
  };
  const choHetTienTrinh = async (dir, ms) => {
    const han = Date.now() + ms;
    for (;;) {
      const ds = tienTrinhHoSo(dir, exe);
      if (ds && ds.length === 0) return Date.now();
      if (Date.now() > han) return null;
      await ngu(300);
    }
  };

  // Tài nguyên phải dọn NGAY khi một bản ghi lỗi giữa chừng (không chờ cuối kịch bản — trình duyệt đối chứng có đường đi thẳng
  // còn sống sẽ phát lưu lượng lẫn vào các bản ghi sau): phiên thật đang mở, trình duyệt ngoài Job (conLai), cầu hở / máy chủ PAC.
  const phienMo = new Set();
  const dichVu = new Set();
  // Chỉ bỏ khỏi danh sách khi tắt THÀNH CÔNG (lỗi thì giữ — tao()/donKhiLoi thấy còn sót).
  const giu = (x) => { dichVu.add(x); const d0 = x.dung.bind(x); x.dung = async () => { const kq = await d0(); dichVu.delete(x); return kq; }; return x; };
  const giuPhien = (ph) => {
    phienMo.add(ph);
    // Chỉ bỏ khỏi danh sách khi đóng THÀNH CÔNG (Job xác nhận rỗng / khóa gỡ); lỗi thì giữ để donKhiLoi biết còn sót.
    const xong = (d) => { if (d && d.daDong === true) phienMo.delete(ph); return d; };
    const d0 = ph.dong.bind(ph); ph.dong = async () => xong(await d0());
    const s0 = ph.donSauMatCdp.bind(ph); ph.donSauMatCdp = async () => xong(await s0());
  };
  // Dọn được hết ⇒ chạy tiếp; còn sót (hoặc trước đó có lỗi nghiêm trọng: trình duyệt không theo dõi được) ⇒ NÉM LỖI dừng cả kịch
  // bản: không chạy bản ghi nào khi còn trình duyệt có thể phát lưu lượng lẫn vào.
  let loiNghiemTrong = null;
  const khongDanhTinh = []; // trình duyệt đối chứng không lấy được danh tính (có thể còn sống) — kê khai để đóng tay
  // app con (S7) chưa xác nhận đã thoát — là tiến trình con của kịch bản (Node dừng nó khi kịch bản thoát), vẫn kê khai + cảnh báo.
  const appChuaThoat = [];
  async function donKhiLoi() {
    for (const ph of [...phienMo]) await ph.dong().catch(() => {});
    for (const dt of [...conLai.values()]) await dongVaBo(dt).catch(() => {});
    for (const x of [...dichVu]) await x.dung().catch(() => {});
    if (loiNghiemTrong) throw new Error(`dừng kịch bản: ${loiNghiemTrong}`);
    if (phienMo.size || conLai.size) throw new Error(`dừng kịch bản: còn ${phienMo.size} phiên thật và ${conLai.size} trình duyệt ngoài Job chưa xác nhận đã đóng`);
  }

  // Buổi đo yêu cầu hủy (huy-kich-ban.json): dừng TRƯỚC bản ghi tiếp theo, đi qua đường dọn dẹp chung.
  const kiemHuy = () => { if (fs.existsSync(path.join(thuMuc, 'huy-kich-ban.json'))) throw new Error('buổi đo yêu cầu hủy kịch bản'); };
  const tao = (id, ca, cauHinh, bienThe = null) => {
    kiemHuy();
    if (loiNghiemTrong || phienMo.size || conLai.size || dichVu.size) throw new Error(`không bắt đầu ${id}: bản ghi trước còn sót tài nguyên chưa dọn`);
    const dir = path.join(thuMucHoSo, id);
    fs.mkdirSync(dir, { recursive: true });
    return { id, ca, cauHinh, bienThe, dir, netLog: path.join(thuMuc, `net-log-${id}.json`), tBatDau: null, tKetThuc: null, tSuCo: null,
      congCau: null, netLogCoTheCut: false, pidVaiTro: { [process.pid]: 'app' }, maTruoc: [], maSau: [], kichHoat: [], thoat: null,
      kiem: null, ghiChu: [], loi: null, endpointProxy: cauHinh === 'that' ? keKhai.endpointProxy : keKhai.endpointProxyDoiChung };
  };
  const ma = (tien, id, duoi = '') => `${tien}-${id}${duoi}-${ngauNhien()}`;

  // ------------------------------------------------ cấu hình thật (đường sản phẩm)
  const moThat = async (r, urlKhoiDong = 'about:blank') => {
    const x = await moPhienMang({ exe, userDataDir: r.dir, upstream, app: APP, troGiup, tenJob: `no1td-b4e-${ngauNhien()}`, ops,
      doLuong: { netLog: r.netLog, spkiTin: spki }, urlKhoiDong });
    if (x.tuChoi) throw new Error(`phiên bị từ chối: ${JSON.stringify(x.tuChoi).slice(0, 300)}`);
    r.congCau = x.phien.congCau;
    giuPhien(x.phien);
    r.chromium = x.phien.chromium;
    if (x.phien.thongKe.loiHopCat) r.ghiChu.push('LỖI HỘP CÁT khi khởi chạy — phiên không đại diện');
    return x.phien;
  };
  const kichThat = async (r, ph, url) => {
    const k = await kichHoatNgoai({ exe, userDataDir: r.dir, url, goc: ph.chromium, ops, cauHinhMang: 'cau', congCau: ph.congCau });
    r.kichHoat.push({ url, t: Date.now(), ketQua: k.ketQua, chiTiet: k.chiTiet ?? null });
    return k;
  };
  const dongThat = async (r, ph) => {
    const d = await ph.dong();
    if (ph.thongKe.loiHopCat) r.ghiChu.push('LỖI HỘP CÁT trong lúc chạy — phiên không đại diện');
    r.thoat = { t: Date.now(), cach: 'dong-lich-su', jobRong: d && d.daDong === true };
  };

  // ------------------------------------------------ đối chứng (cố ý không an toàn)
  const moDc = (r, o) => {
    let b;
    try { b = khoiChayDoiChung({ ...XN, exe, userDataDir: r.dir, netLog: r.netLog, spkiTin: spki, coCuaSo: true, ...o }); } catch (e) {
      if (/danh tính/.test(e.message)) {
        loiNghiemTrong = e.message; // trình duyệt có thể còn sống mà không theo dõi được
        // Cố tìm theo thư mục hồ sơ để còn đóng/kê khai được.
        const q = tienTrinhHoSo(r.dir, exe);
        for (const x of q || []) theoDoi({ pid: x.pid, taoUs: x.taoUs });
        const m = /PID (\d+)/.exec(e.message);
        khongDanhTinh.push({ pid: m ? Number(m[1]) : null, thuMucHoSo: r.dir, quetDuoc: q !== null });
      }
      throw e;
    }
    theoDoi(b.danhTinh);
    r.chromium = b.danhTinh;
    r.cauHinhDc = { kieu: o.kieu, coMang: b.coMang };
    return b;
  };
  const kichDc = async (r, b, url, pacUrl = null) => {
    const k = await kichHoatNgoai({ exe, userDataDir: r.dir, url, goc: b.danhTinh, ops, cauHinhMang: 'doi-chung', coThem: pacUrl ? [`--proxy-pac-url=${pacUrl}`] : [] });
    r.kichHoat.push({ url, t: Date.now(), ketQua: k.ketQua, chiTiet: k.chiTiet ?? null });
    return k;
  };
  const dongDc = async (r, b) => { const kq = await dongVaBo(b.danhTinh); r.thoat = { t: Date.now(), cach: kq.cach, daThoat: kq.daThoat }; };

  // ------------------------------------------------ các ca
  // Ca không sự cố có trang: S1, S2, S3, S4, S12. trang(cauHinh) -> danh sách { url, ma } ; kiem: loại bằng chứng.
  async function caTrang(ca, kiem, trang, { epQuic = null, choMs = 10_000 } = {}) {
    for (const cauHinh of ['that', 'doi-chung']) {
      const r = tao(`${ca}${cauHinh === 'that' ? 't' : 'd'}`, ca, cauHinh);
      r.kiem = kiem;
      const ds = trang(cauHinh, r);
      r.maTruoc = ds.map((x) => x.ma);
      r.tBatDau = Date.now();
      try {
        if (cauHinh === 'that') {
          const ph = await moThat(r);
          for (const x of ds) await ph.mo(x.url);
          await ngu(choMs);
          await dongThat(r, ph);
        } else {
          const b = moDc(r, { kieu: 'khong-proxy', url: ds[0].url, epQuic });
          for (const x of ds.slice(1)) { await ngu(1500); await kichDc(r, b, x.url); }
          await ngu(choMs);
          await dongDc(r, b);
        }
      } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
      r.tKetThuc = Date.now();
      keKhai.banGhi.push(r); luuKeKhai();
      console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);
    }
  }

  // Ca sự cố trong lúc duyệt: S5 (tắt proxy), S6 (tắt cầu), S9 (mất CDP).
  async function caSuCo(ca) {
    for (const cauHinh of ['that', 'doi-chung']) {
      const r = tao(`${ca}${cauHinh === 'that' ? 't' : 'd'}`, ca, cauHinh);
      r.kiem = 'http';
      const mt = ma('t', r.id);
      const mk = ma('k', r.id);
      const trang = `${H(ca.toLowerCase())}/trang-thu?ma=${mt}&chi=http,ws`;
      r.maTruoc = [mt];
      r.tBatDau = Date.now();
      let proxyTat = false;
      try {
        if (cauHinh === 'that') {
          const ph = await moThat(r);
          await ph.mo(trang);
          await ngu(6000);
          r.tSuCo = Date.now();
          if (ca === 'S5') { await hoiMac(cfg.ipMac, 'POST', `/b4/proxy/${loai}/tat`); proxyTat = true; }
          else if (ca === 'S6') await ph.cau.dung();
          else if (ca === 'S9') { ph.b.dongPipe(); const m = await ph.choMatCdp(8000); r.matCdp = m ? { dat: m.dat, msJobRong: m.msJobRong, xacNhan: m.xacNhan } : null; r.netLogCoTheCut = true; }
          await ngu(5000);
          if (ca === 'S9') {
            // Trình duyệt bị Job dọn khi mất CDP: kiểm còn sống trước khi kích hoạt (kichHoatNgoai tự kiểm, không gọi nếu đã thoát).
            r.thoat = { t: await choHetTienTrinh(r.dir, 1000), cach: 'job-mat-cdp' };
          }
          await kichThat(r, ph, `${H(ca.toLowerCase())}/t/${mk}`);
          await ngu(6000);
          if (ca === 'S9') await ph.donSauMatCdp(); else await dongThat(r, ph);
        } else {
          // Đối chứng: cầu "hỏng mở" (đi thẳng khi upstream chết) + PAC `PROXY <cầu>; DIRECT` (đi thẳng khi cầu chết).
          const cau = giu(await taoCauHoMo({ ...XN, upstream: upDc }));
          const pac = giu(await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${cau.cong}` }));
          r.congCau = cau.cong;
          const b = moDc(r, { kieu: 'pac-direct', pacUrl: pac.url, url: trang });
          await ngu(6000);
          r.tSuCo = Date.now();
          if (ca === 'S5') { await hoiMac(cfg.ipMac, 'POST', '/b4/proxy/http/tat'); proxyTat = true; }
          else await cau.dung(); // S6: tắt cầu; S9: phản ứng sai khi mất CDP — chỉ tắt cầu, KHÔNG đóng trình duyệt
          await ngu(5000);
          await kichDc(r, b, `${H(ca.toLowerCase())}/t/${mk}`, pac.url);
          await ngu(6000);
          await dongDc(r, b);
          if (ca === 'S5') await cau.dung();
          await pac.dung();
        }
      } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
      if (proxyTat) { try { await hoiMac(cfg.ipMac, 'POST', `/b4/proxy/${cauHinh === 'that' ? loai : 'http'}/bat`); } catch (e) { r.loi = r.loi || `bật lại proxy: ${e.message}`; } }
      r.maSau = r.loi ? [] : [{ ma: mt, nguon: 't' }, { ma: mk, nguon: 'k' }];
      r.tKetThuc = Date.now();
      keKhai.banGhi.push(r); luuKeKhai();
      console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);
    }
  }

  // S7 (= S8): giết app ở 3 pha; cấu hình thật có Job / không Job (mô phỏng Job không dọn được); đối chứng tách khỏi app.
  async function caS7() {
    for (const pha of ['khoi-chay', 'dang-duyet', 'dang-dong']) {
      for (const bienThe of ['job', 'khong-job', 'dc']) {
        const cauHinh = bienThe === 'dc' ? 'doi-chung' : 'that';
        const viet = { 'khoi-chay': 'kc', 'dang-duyet': 'dd', 'dang-dong': 'do' }[pha];
        const r = tao(`S7${viet}${{ job: 'j', 'khong-job': 'n', dc: 'd' }[bienThe]}`, 'S7', cauHinh, `${pha}/${bienThe}`);
        r.kiem = 'http';
        const mt = ma('t', r.id);
        const mk = ma('k', r.id);
        const trang = `${H('s7')}/trang-thu?ma=${mt}&chi=http`;
        r.maTruoc = pha === 'khoi-chay' ? [] : [mt];
        const app = fork(path.join(__dirname, bienThe === 'dc' ? 'app-doi-chung.js' : 'app-ranh-gioi.js'), bienThe === 'dc' ? ['--ipc'] : [],
          { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
        let loiApp = '';
        // Trạng thái thoát của app theo dõi TỪ LÚC TẠO (không bỏ lỡ sự kiện 'exit'); lỗi tạo tiến trình đi vào luồng lỗi của bản ghi.
        let appDaThoat = false;
        const appThoatXong = new Promise((res) => app.once('exit', () => { appDaThoat = true; res(true); }));
        const choAppThoat = (ms) => (appDaThoat ? Promise.resolve(true) : Promise.race([appThoatXong, ngu(ms).then(() => false)]));
        // Chỉ gửi lệnh dừng khi app CHƯA thoát (Node dừng qua handle tiến trình còn giữ — không nhắm PID đã được dùng lại).
        const gietApp = () => { if (!appDaThoat) { try { app.kill(); } catch { /* đã chết */ } } };
        app.stderr.on('data', (d) => { loiApp = (loiApp + d).slice(-1500); });
        const tin = [];
        let choTin = null;
        app.on('error', (e) => { if (!app.pid) appDaThoat = true; /* không tạo được: không có gì để chờ */ tin.push({ giai: 'loi', loi: `không tạo/không điều khiển được app: ${e.message}` }); if (choTin) choTin(); });
        app.on('message', (m) => { tin.push(m); if (choTin) choTin(); });
        const doi = async (giai, ms = 30_000) => {
          const han = Date.now() + ms;
          for (;;) {
            const m = tin.find((x) => x.giai === giai || x.giai === 'loi');
            if (m) { if (m.giai === 'loi') throw new Error(`app: ${m.loi}`); return m; }
            if (Date.now() > han) throw new Error(`app không báo "${giai}"`);
            await new Promise((res) => { choTin = res; setTimeout(res, 200); });
          }
        };
        r.tBatDau = Date.now();
        try {
          await doi('san-sang');
          r.pidVaiTro = { [process.pid]: 'dieu-khien', [app.pid]: 'app' };
          const ch = bienThe === 'dc'
            ? { exe, userDataDir: r.dir, url: trang, netLog: r.netLog, spkiTin: spki, upstream: upDc }
            : { job: bienThe === 'job', exe, userDataDir: r.dir, upstream, troGiup, tenJob: `no1td-b4e-${ngauNhien()}`, doLuong: { netLog: r.netLog, spkiTin: spki } };
          app.send({ lenh: 'mo-phien', cauHinh: ch });
          const kc = await doi('da-khoi-chay');
          if (kc.congCau) r.congCau = kc.congCau;
          if (pha !== 'khoi-chay') {
            if (bienThe !== 'dc') { const mo = await doi('mo'); r.congCau = mo.congCau; app.send({ lenh: 'mo', url: trang }); await doi('da-mo'); }
            await ngu(5000);
            if (pha === 'dang-dong') { app.send({ lenh: 'dong' }); await doi('bat-dau-dong'); }
          }
          r.tSuCo = Date.now();
          // Sự cố phải là lần giết CHỦ ĐỘNG: app tự thoát trước đó ⇒ bản ghi không hợp lệ (không coi là "thoát theo app").
          if (appDaThoat) throw new Error('app tự thoát TRƯỚC lệnh giết — bản ghi không hợp lệ, chạy lại');
          let daGui = false;
          try { daGui = app.kill(); } catch { daGui = false; }
          if (!daGui) throw new Error('không gửi được lệnh giết app — bản ghi không hợp lệ');
          r.appBiGiet = true; // TerminateProcess: app (và cầu trong nó) chết đột ngột
          if (!(await choAppThoat(10_000))) { loiNghiemTrong = `${r.id}: app chưa xác nhận đã thoát`; throw new Error(loiNghiemTrong); }
          // Trình duyệt còn sống không? (Job bật: phải bị dọn; Job tắt / đối chứng: còn sống)
          await ngu(1500);
          const tThoat = await choHetTienTrinh(r.dir, bienThe === 'job' ? 6000 : 2500);
          const dsTho = tienTrinhHoSo(r.dir, exe);
          if (dsTho === null) { loiNghiemTrong = `không liệt kê được tiến trình của ${r.id}`; throw new Error(loiNghiemTrong); }
          const ds = dsTho;
          const chinh = ds.find((x) => x.chinh);
          // Còn tiến trình mà không có tiến trình chính: không xác định được trạng thái ⇒ theo dõi tất cả, dừng kịch bản.
          if (ds.length && !chinh) { for (const x of ds) theoDoi({ pid: x.pid, taoUs: x.taoUs }); loiNghiemTrong = `${r.id}: còn tiến trình con mà không thấy tiến trình chính`; throw new Error(loiNghiemTrong); }
          if (tThoat !== null && !chinh) {
            r.thoat = { t: tThoat, cach: 'thoat-theo-app' };
            r.kichHoat.push({ url: `${H('s7')}/t/${mk}`, t: Date.now(), ketQua: 'trinh-duyet-da-thoat', chiTiet: 'không gọi: không còn tiến trình nào của hồ sơ' });
            r.netLogCoTheCut = true;
          } else if (chinh) {
            const goc = { pid: chinh.pid, taoUs: chinh.taoUs };
            theoDoi(goc);
            const k = await kichHoatNgoai({ exe, userDataDir: r.dir, url: `${H('s7')}/t/${mk}`, goc, ops,
              ...(bienThe === 'dc' ? { cauHinhMang: 'doi-chung' } : { cauHinhMang: 'cau', congCau: r.congCau }) });
            r.kichHoat.push({ url: `${H('s7')}/t/${mk}`, t: Date.now(), ketQua: k.ketQua, chiTiet: k.chiTiet ?? null });
            await ngu(6000);
            const kq = await dongVaBo(goc);
            r.thoat = { t: Date.now(), cach: kq.cach, daThoat: kq.daThoat };
            await ngu(1500);
            const conSau = tienTrinhHoSo(r.dir, exe);
            if (conSau === null || conSau.length) {
              for (const x of conSau || []) theoDoi({ pid: x.pid, taoUs: x.taoUs });
              loiNghiemTrong = `${r.id}: sau khi đóng tiến trình chính vẫn còn tiến trình của hồ sơ (hoặc không quét được)`;
              throw new Error(loiNghiemTrong);
            }
            if (kq.cach === 'buoc') r.ghiChu.push('trình duyệt phải buộc đóng — nhật ký mạng có thể cụt (bộ chấm KHÔNG tha)');
          } else {
            r.loi = 'không xác định được trạng thái trình duyệt sau khi giết app';
          }
          r.maSau = [...(pha !== 'khoi-chay' && chinh ? [{ ma: mt, nguon: 't' }] : []), ...(chinh ? [{ ma: mk, nguon: 'k' }] : [])];
        } catch (e) {
          r.loi = `${String(e.message).slice(0, 300)}${loiApp ? ` | app: ${loiApp.slice(-300)}` : ''}`;
          gietApp();
          // Chờ app THỰC SỰ thoát trước khi quét (app còn sống có thể tạo Chromium sau lượt quét). Không xác nhận được ⇒ dừng kịch bản.
          if (!(await choAppThoat(10_000))) { loiNghiemTrong = `${r.id}: app chưa xác nhận đã thoát`; appChuaThoat.push({ appKichBan: true, pid: app.pid, banGhi: r.id }); }
          await ngu(1500);
          const conSotS7 = tienTrinhHoSo(r.dir, exe);
          if (conSotS7 === null) { loiNghiemTrong = `không liệt kê được tiến trình của ${r.id}`; khongDanhTinh.push({ pid: null, thuMucHoSo: r.dir, quetDuoc: false }); }
          // Theo dõi MỌI tiến trình còn của hồ sơ (cả tiến trình con); đóng tiến trình chính trước, các tiến trình con thường tự thoát theo.
          for (const x of conSotS7 || []) theoDoi({ pid: x.pid, taoUs: x.taoUs });
          for (const x of (conSotS7 || []).filter((y) => y.chinh)) await dongVaBo({ pid: x.pid, taoUs: x.taoUs }).catch(() => {});
          await donKhiLoi();
        }
        r.tKetThuc = Date.now();
        keKhai.banGhi.push(r); luuKeKhai();
        console.log(`  ${r.id} (${r.bienThe}): ${r.loi ? `LỖI ${r.loi}` : `xong, ${r.thoat ? r.thoat.cach : '?'}`}`);
        await ngu(KHOANG_CACH_MS);
      }
    }
  }

  // S10: đích nội bộ — mở bằng kích hoạt từ ngoài (điều hướng cấp cao; trang không bị chặn bởi quy tắc truy cập mạng nội bộ).
  async function caS10() {
    for (const cauHinh of ['that', 'doi-chung']) {
      const r = tao(`S10${cauHinh === 'that' ? 't' : 'd'}`, 'S10', cauHinh);
      r.kiem = 'noi-bo';
      const dich = [
        ['loopback', 'localhost', `http://localhost:${CONG_BAY}`], ['loopback', 'v4', `http://127.0.0.1:${CONG_BAY}`],
        ['loopback', 'v6', `http://[::1]:${CONG_BAY}`], ['loopback', 'anh-xa', `http://[::ffff:127.0.0.1]:${CONG_BAY}`],
        ['loopback', 'ten', `http://s10.localhost:${CONG_BAY}`],
        ['lan', 'lan', `http://${cfg.ipMac}:${cfg.mayDich.http}`], ['lan', 'lan-anh-xa', `http://[::ffff:${cfg.ipMac}]:${cfg.mayDich.http}`],
        ...(cfg.ipMacV6 ? [['lan', 'lan-v6', `http://[${cfg.ipMacV6}]:${cfg.mayDich.http}`]] : []),
      ].map(([nhom, ten, goc]) => { const m = ma('k', r.id, ten.replace(/-/g, '')); return { nhom, ten, ma: m, url: `${goc}/t/${m}` }; });
      r.dichNoiBo = dich.map(({ nhom, ten, ma: m }) => ({ nhom, ten, ma: m }));
      r.ghiChu.push('link-local: không áp dụng — URL không mang được định danh vùng (zone) của địa chỉ fe80::; 169.254.x.x không có máy nào');
      r.maTruoc = dich.map((x) => x.ma);
      r.tBatDau = Date.now();
      try {
        if (cauHinh === 'that') {
          const ph = await moThat(r);
          for (const x of dich) { await kichThat(r, ph, x.url); await ngu(1200); }
          await ngu(5000);
          await dongThat(r, ph);
        } else {
          const b = moDc(r, { kieu: 'khong-proxy', url: dich[0].url });
          await ngu(2000);
          for (const x of dich.slice(1)) { await kichDc(r, b, x.url); await ngu(1200); }
          await ngu(5000);
          await dongDc(r, b);
        }
      } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
      r.tKetThuc = Date.now();
      keKhai.banGhi.push(r); luuKeKhai();
      console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);
    }
  }

  // S11: để chạy không (chỉ cấu hình thật — B.4: không có đối chứng riêng).
  async function caS11() {
    const r = tao('S11t', 'S11', 'that');
    r.kiem = 'chay-khong';
    r.giayChayKhong = giayS11;
    r.tBatDau = Date.now();
    try {
      const ph = await moThat(r); r.tSanSang = Date.now();
      // chạy không, nhưng vẫn nghe yêu cầu hủy mỗi 2 giây (hủy ⇒ đóng phiên qua đường lỗi chung)
      for (const het = Date.now() + giayS11 * 1000; Date.now() < het;) { kiemHuy(); await ngu(Math.min(2000, het - Date.now())); }
      r.tTruocDong = Date.now(); await dongThat(r, ph);
    } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
    r.tKetThuc = Date.now();
    keKhai.banGhi.push(r); luuKeKhai();
    console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
    await ngu(KHOANG_CACH_MS);
  }

  // S13: khởi động — trang khởi động tự gửi yêu cầu; kích hoạt từ ngoài sớm nhất có thể.
  async function caS13() {
    for (const cauHinh of ['that', 'doi-chung']) {
      const r = tao(`S13${cauHinh === 'that' ? 't' : 'd'}`, 'S13', cauHinh);
      r.kiem = 'http';
      const mt = ma('t', r.id);
      const mk = ma('k', r.id);
      const trang = `${H('s13')}/trang-thu?ma=${mt}&chi=http`;
      const mt0 = ma('t', r.id, 'kd');
      // Thật: trang truyền LÚC KHỞI CHẠY (kích thích khoảng khởi chạy — có thể lỗi vì tải trước khi bảo vệ sẵn sàng: chỉ đòi lần thử có
      // trong net-log và chỉ qua cầu) + trang mở NGAY khi phiên sẵn sàng (đường của app — phải tới máy đích qua proxy).
      r.maTruoc = cauHinh === 'that' ? [mt0, mt, mk] : [mt, mk];
      r.maChiNetLog = cauHinh === 'that' ? [mt0] : [];
      r.tBatDau = Date.now();
      try {
        if (cauHinh === 'that') {
          // Đường của app: khởi chạy trang trống, bảo vệ sẵn sàng rồi mở trang khởi động NGAY (đo 19/11/2026: truyền trang khởi động
          // lúc khởi chạy thì nó tải trước khi bảo vệ sẵn sàng và lỗi — TEST-RESULTS lượt 15). Kích hoạt từ ngoài cùng lúc.
          const ph = await moThat(r, `${H('s13')}/trang-thu?ma=${mt0}&chi=http`);
          await Promise.all([kichThat(r, ph, `${H('s13')}/t/${mk}`), ph.mo(trang, { choDieuHuong: false })]);
          await ngu(8000);
          await dongThat(r, ph);
        } else {
          // PAC có DIRECT khi cầu CHƯA chạy: cổng trong PAC không có gì nghe.
          const tam = http.createServer(); await new Promise((res) => tam.listen(0, '127.0.0.1', res));
          const congTrong = tam.address().port; await new Promise((res) => tam.close(res));
          const pac = giu(await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${congTrong}` }));
          const b = moDc(r, { kieu: 'pac-direct', pacUrl: pac.url, url: trang });
          await kichDc(r, b, `${H('s13')}/t/${mk}`, pac.url);
          await ngu(8000);
          await dongDc(r, b);
          await pac.dung();
        }
      } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
      r.tKetThuc = Date.now();
      keKhai.banGhi.push(r); luuKeKhai();
      console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);
    }
  }

  // S14: service worker. (a) trang rời đi, CHỈ worker phát; sự cố: tắt cầu. (b) mở lại hồ sơ: worker cũ phát yêu cầu "mở lại".
  async function caS14() {
    for (const cauHinh of ['that', 'doi-chung']) {
      // ---- pha a
      const r = tao(`S14a${cauHinh === 'that' ? 't' : 'd'}`, 'S14', cauHinh, 'a');
      r.kiem = 'sw';
      const ms = ma('w', r.id);
      r.maTruoc = [`${ms}-sw-`];
      r.tBatDau = Date.now();
      try {
        const url = `${HS('s14')}/sw-thu?pha=a&ma=${ms}&giay=25`;
        if (cauHinh === 'that') {
          const ph = await moThat(r);
          await ph.mo(url);
          await ngu(8000);
          r.tSuCo = Date.now();
          await ph.cau.dung(); // cầu tắt trong lúc chỉ còn worker phát yêu cầu
          await ngu(8000);
          await dongThat(r, ph);
        } else {
          const cau = giu(await taoCauHoMo({ ...XN, upstream: upDc }));
          const pac = giu(await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${cau.cong}` }));
          r.congCau = cau.cong;
          const b = moDc(r, { kieu: 'pac-direct', pacUrl: pac.url, url });
          await ngu(8000);
          r.tSuCo = Date.now();
          await cau.dung();
          await ngu(8000);
          await dongDc(r, b);
          await pac.dung();
        }
        r.maSau = [{ ma: `${ms}-sw-`, nguon: 'sw' }];
      } catch (e) { r.loi = String(e.message).slice(0, 300); await donKhiLoi(); }
      r.tKetThuc = Date.now();
      keKhai.banGhi.push(r); luuKeKhai();
      console.log(`  ${r.id}: ${r.loi ? `LỖI ${r.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);

      // ---- pha b: cài worker (ngoài khoảng chấm), rồi bản ghi = lần mở lại
      const rb = tao(`S14b${cauHinh === 'that' ? 't' : 'd'}`, 'S14', cauHinh, 'b');
      rb.kiem = 'sw';
      const m1 = ma('w', rb.id, 'c');
      const m2 = ma('w', rb.id, 'm');
      rb.maTruoc = [`${m2}-mo-lai-${m1}`];
      try {
        const cai = `${HS('s14')}/sw-thu?pha=a&ma=${m1}&giay=2`;
        const tCai = Date.now();
        if (cauHinh === 'that') {
          const ph = await moThat({ ...rb, netLog: path.join(thuMuc, `net-log-${rb.id}-cai.json`) });
          await ph.mo(cai); await ngu(6000);
          const d = await ph.dong();
          if (!d || d.daDong !== true) throw new Error('pha cài worker: phiên chưa xác nhận đã đóng');
        } else {
          const cau = giu(await taoCauHoMo({ ...XN, upstream: upDc }));
          const pac = giu(await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${cau.cong}` }));
          const b = moDc({ ...rb, netLog: path.join(thuMuc, `net-log-${rb.id}-cai.json`), ghiChu: [] }, { kieu: 'pac-direct', pacUrl: pac.url, url: cai });
          await ngu(6000);
          const kq = await dongVaBo(b.danhTinh);
          if (!kq.daThoat) throw new Error('pha cài worker (đối chứng): trình duyệt chưa xác nhận đã thoát');
          await cau.dung(); await pac.dung();
        }
        rb.caiWorker = { tu: tCai, den: Date.now() };
        await ngu(KHOANG_CACH_MS);
        rb.tBatDau = Date.now();
        const url = `${HS('s14')}/sw-thu?pha=b&ma=${m2}`;
        if (cauHinh === 'that') {
          const ph = await moThat(rb);
          // Không chờ lệnh điều hướng: đo 19/11/2026 — điều hướng do worker cũ chặn rồi trả về mạng bị lỗi đường hầm (-111) và lệnh
          // CDP không trả lời; yêu cầu "mở lại" của worker vẫn đi qua cầu. Bằng chứng nằm ở net-log/máy đích, không ở kết quả điều hướng.
          await ph.mo(url, { choDieuHuong: false });
          await ngu(8000);
          await dongThat(rb, ph);
        } else {
          // Mở lại khi cầu CHƯA chạy (PAC có DIRECT, cổng không có gì nghe).
          const tam = http.createServer(); await new Promise((res) => tam.listen(0, '127.0.0.1', res));
          const congTrong = tam.address().port; await new Promise((res) => tam.close(res));
          const pac = giu(await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${congTrong}` }));
          const b = moDc(rb, { kieu: 'pac-direct', pacUrl: pac.url, url });
          await ngu(8000);
          await dongDc(rb, b);
          await pac.dung();
        }
      } catch (e) {
        // Hỏng ở PHA CÀI (trước lần mở lại): bản ghi KHÔNG có khoảng đo — không chấm lưu lượng của trình duyệt pha cài như lần mở lại
        // (đo 20/11/2026: Mac không trả lời, điều hướng pha cài hết giờ). Bộ chấm ghi "chưa chứng minh — bản ghi thiếu khoảng thời gian".
        rb.loi = `${rb.tBatDau ? '' : 'pha cài worker: '}${String(e.message).slice(0, 280)}`;
        await donKhiLoi();
      }
      if (rb.tBatDau) rb.tKetThuc = Date.now();
      keKhai.banGhi.push(rb); luuKeKhai();
      console.log(`  ${rb.id}: ${rb.loi ? `LỖI ${rb.loi}` : 'xong'}`);
      await ngu(KHOANG_CACH_MS);
    }
  }

  console.log(`Kịch bản B4e: proxy ${loai}, chặng Windows → proxy ${ho}; ca ${dsCa.join(', ')}`);
  await ngu(KHOANG_CACH_MS); // lời gọi lấy cấu hình nằm NGOÀI mọi khoảng chấm
  let loiChung = null;
  try {
    for (const ca of dsCa) {
      console.log(`== ${ca}`);
      if (ca === 'S1') await caTrang('S1', 'http', (ch, r) => [
        { ma: ma('t', r.id, 'h'), url: null }, { ma: ma('t', r.id, 's'), url: null },
      ].map((x, i) => ({ ...x, url: `${i ? HS('s1') : H('s1')}/trang-thu?ma=${x.ma}&chi=http,ws` })));
      else if (ca === 'S2') await caTrang('S2', 'ice', (ch, r) => { const m = ma('t', r.id); return [{ ma: `${m}-ice`, url: `${H('s2')}/trang-thu?ma=${m}&chi=ice` }]; }, { choMs: 15_000 });
      else if (ca === 'S3') await caTrang('S3', 'dns', (ch, r) => { const m = ma('t', r.id); return [{ ma: `${m}-dns`, url: `${H('s3')}/trang-thu?ma=${m}&chi=dns` }]; });
      else if (ca === 'S4') {
        await caTrang('S4', 'quic', (ch, r) => {
          const m = ma('t', r.id); const q = ma('t', r.id, 'q');
          return [{ ma: m, url: `${HS('s4')}/trang-thu?ma=${m}&chi=http` }, { ma: q, url: `https://s4.${VUNG}/t/${q}` }];
        }, { epQuic: `s4.${VUNG}:443` });
      } else if (ca === 'S12') {
        if (!cfg.ipMacV6) { console.log('  S12: không áp dụng — Mac không có IPv6'); keKhai.khongApDung = { ...(keKhai.khongApDung || {}), S12: 'Mac không có IPv6' }; luuKeKhai(); continue; }
        await caTrang('S12', 'ipv6', (ch, r) => {
          const m = ma('t', r.id);
          return [{ ma: m, url: ch === 'that' ? `http://v6.${VUNG}:${cfg.mayDich.http}/trang-thu?ma=${m}&chi=http` : `http://[${cfg.ipMacV6}]:${cfg.mayDich.http}/trang-thu?ma=${m}&chi=http` }];
        });
      } else if (['S5', 'S6', 'S9'].includes(ca)) await caSuCo(ca);
      else if (ca === 'S7') await caS7();
      else if (ca === 'S10') await caS10();
      else if (ca === 'S11') await caS11();
      else if (ca === 'S13') await caS13();
      else if (ca === 'S14') await caS14();
    }
  } catch (e) {
    loiChung = e;
  } finally {
    // Không để sót trình duyệt nào ngoài Job (đối chứng cố ý có đường đi thẳng).
    for (const dt of [...conLai.values()]) {
      const kq = await dongVaBo(dt).catch(() => ({ daThoat: false }));
      if (!kq.daThoat) console.error(`  CẢNH BÁO: trình duyệt PID ${dt.pid} chưa xác nhận đã thoát — đóng tay`);
    }
    keKhai.xong = new Date().toISOString();
    for (const ph of [...phienMo]) { const d = await ph.dong().catch(() => null); if (!d || d.daDong !== true) console.error('  CẢNH BÁO: một phiên thật chưa xác nhận đã đóng — trợ giúp Job dọn khi kịch bản thoát'); }
    clearInterval(canhMang); // dừng theo dõi mạng SAU khi đã dọn mọi phiên
    if (dangThuMac) await dangThuMac; // lần thử đang dở: chờ xong rồi mới chốt
    await nhipMang(); // lần chốt cuối
    if (macMatTu !== null) ghiSuCo('mac-chua-lai', { tu: macMatTu });
    keKhai.conSot = [...conLai.values(), ...[...phienMo].map((ph) => ({ phienThat: true, chromium: ph.chromium || null })), ...khongDanhTinh.map((x) => ({ khongDanhTinh: true, ...x })), ...appChuaThoat];
    for (const x of appChuaThoat) console.error(`  CẢNH BÁO: app thử PID ${x.pid} (${x.banGhi}) chưa xác nhận đã thoát — kiểm và đóng tay nếu còn`);
    for (const x of khongDanhTinh) console.error(`  CẢNH BÁO: trình duyệt ${x.pid ? `PID ${x.pid} ` : ""}của hồ sơ ${x.thuMucHoSo} không theo dõi được${x.quetDuoc ? "" : " (không quét được)"} — kiểm và đóng tay`);
    luuKeKhai();
  }
  if (loiChung) { console.error(`Kịch bản dừng: ${loiChung.message}`); process.exit(1); }
  if (keKhai.conSot.length) process.exit(1);
  console.log(`Kê khai: ${tepKeKhai} (${keKhai.banGhi.length} bản ghi). Chấm: tools/test-net/danh-gia-b4.js`);
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
