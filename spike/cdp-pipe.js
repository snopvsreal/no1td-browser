'use strict';

// M2 B3a — MÃ THỬ NGHIỆM (spike/, không vào sản phẩm; NT12): khởi chạy Chromium với `--remote-debugging-pipe` và nói chuyện
// CDP qua hai pipe (fd 3: app ghi -> Chromium đọc; fd 4: Chromium ghi -> app đọc). Không mở cổng TCP debug nào (8.4 kế hoạch
// tổng thể: "không bao giờ mở cổng --remote-debugging-port thô"). Mỗi thông điệp là JSON kết thúc bằng byte 0.
//
// Luôn dùng --user-data-dir riêng (Chrome ≥ 136 không cho cờ debug trên hồ sơ mặc định).

const { spawn } = require('node:child_process');
const fs = require('node:fs');

// Cờ cơ bản cho mọi lần thử: không hỏi lần đầu, không tự cập nhật/đồng bộ nền khi đang đo.
// Cờ thêm được phép (M2): chỉ chế độ không cửa sổ. Thêm cờ mới phải qua duyệt.
const CO_THEM_CHO_PHEP = new Set(['--headless=new']);

const CO_CO_BAN = [
  '--remote-debugging-pipe',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
];

// Cờ RANH GIỚI MẠNG (B4, Phụ lục A.2) khi phiên dùng cầu proxy. Dựng ở ĐÂY từ một số cổng — người gọi không truyền được cờ
// mạng tùy ý (không PAC, không DIRECT, không proxy khác). Danh sách cuối do đo quyết định (ADR 0002).
//   - chỉ một proxy là cầu trên loopback; bỏ ngoại lệ loopback mặc định (<-loopback>) để cả localhost cũng đi qua cầu (cầu chặn);
//   - WebRTC: không cho UDP không qua proxy; tắt QUIC; không tự đoán trước DNS / kết nối trước;
//   - tắt các dịch vụ nền đã biết (đo ở B4 sẽ cho thấy còn gì).
function coRanhGioiMang(congCau) {
  if (!Number.isInteger(congCau) || congCau < 1 || congCau > 65535) throw new Error('cdp-pipe: congCau không hợp lệ');
  return [
    `--proxy-server=http://127.0.0.1:${congCau}`,
    '--proxy-bypass-list=<-loopback>',
    // Cố định hồ sơ "Default": chính sách WebRTC (phien-mang.datChinhSachWebRtc) được ghi vào ĐÚNG hồ sơ này (B4e).
    '--profile-directory=Default',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--disable-quic',
    '--dns-prefetch-disable',
    '--no-pings',
    '--disable-domain-reliability',
    '--disable-client-side-phishing-detection',
    '--disable-features=DnsOverHttps,NetworkPrediction,OptimizationHints,MediaRouter,Translate,AutofillServerCommunication',
  ];
}

// Cờ ĐO LƯỜNG (B4e, chỉ cho buổi đo; Phụ lục B.3): dựng ở ĐÂY từ giá trị đã kiểm chặt, người gọi không truyền cờ thô.
//   doLuong.netLog: đường dẫn tuyệt đối Windows tới tệp .json => --log-net-log (nhật ký mạng của Chromium, chế độ mặc định).
//   doLuong.spkiTin: [mã SPKI base64 SHA-256] => --ignore-certificate-errors-spki-list: CHỈ chấp nhận đúng khóa của chứng thư tự ký
//     trên máy đích thử (không tắt kiểm chứng thư nói chung). Không đổi đường mạng (proxy/DNS/QUIC/WebRTC) theo bất kỳ cách nào.
function coDoLuong(doLuong) {
  if (doLuong === null || doLuong === undefined) return [];
  if (typeof doLuong !== 'object') throw new Error('cdp-pipe: doLuong không hợp lệ');
  const la = Object.keys(doLuong).filter((k) => !['netLog', 'spkiTin'].includes(k));
  if (la.length) throw new Error(`cdp-pipe: doLuong có khóa lạ: ${la.join(' ')}`);
  const co = [];
  if (doLuong.netLog !== undefined) {
    if (typeof doLuong.netLog !== 'string' || !/^[A-Za-z]:\\[^"*?<>|\r\n\t]+\.json$/.test(doLuong.netLog) || /\\\.\.?(\\|$)/.test(doLuong.netLog)) {
      throw new Error('cdp-pipe: doLuong.netLog phải là đường dẫn tuyệt đối Windows tới tệp .json');
    }
    co.push(`--log-net-log=${doLuong.netLog}`);
  }
  if (doLuong.spkiTin !== undefined) {
    if (!Array.isArray(doLuong.spkiTin) || !doLuong.spkiTin.length || doLuong.spkiTin.length > 4 || !doLuong.spkiTin.every((x) => /^[A-Za-z0-9+/]{43}=$/.test(String(x)))) {
      throw new Error('cdp-pipe: doLuong.spkiTin phải là 1–4 mã SPKI base64 SHA-256');
    }
    co.push(`--ignore-certificate-errors-spki-list=${doLuong.spkiTin.join(',')}`);
  }
  return co;
}

// khoiChay({ exe, userDataDir, coThem, url, hetGioMs, troGiupJob, congCau, doLuong }) -> { proc, gui(method, params, sessionId), onSuKien, dong(), daThoat, kenhDong, ... }
//   congCau: cổng cầu proxy của phiên (B4) => thêm cờ ranh giới mạng ở coRanhGioiMang. Không có => không cờ proxy (chỉ dùng
//     cho thử B3 và cấu hình đối chứng không proxy).
//   troGiupJob: { exe: no1td-job.exe, tenJob, app: {pid, taoUs}, tepKhoa } => Chromium được tạo qua tiến trình trợ giúp, NẰM
//     TRONG Windows Job ngay lúc tạo. proc khi đó là tiến trình trợ giúp. Trợ giúp báo `batDau` (danh tính của nó) rồi CHỜ tới khi
//     tepKhoa chứa "choPhep":"<pid>-<taoUs>" của nó mới tạo Chromium (người gọi ghi — xem khoa-ho-so.js). tepKhoa = null (chỉ
//     dùng trong kịch bản thử Job, không qua khóa hồ sơ): cdp-pipe tự ghi tệp cho phép <userDataDir>.no1td-cho-phep.
//     PID Chromium đến qua kênh báo cáo (fd 5) — chờ bằng `daTao`.
function khoiChay({ exe, userDataDir, coThem = [], url = 'about:blank', hetGioMs = 15000, spawnFn = spawn, troGiupJob = null, congCau = null, doLuong = null }) {
  if (!exe || !fs.existsSync(exe)) throw new Error(`cdp-pipe: không thấy tệp chạy ${exe}`);
  if (!userDataDir) throw new Error('cdp-pipe: thiếu userDataDir');
  // Cờ thêm: DANH SÁCH CHO PHÉP (không phải danh sách cấm — Chromium trên Windows nhận cả "--", "-" và "/" làm tiền tố cờ, danh
  // sách cấm dễ bị lách). Bất biến: không cổng/ổ debug nào ngoài pipe, không đổi thư mục hồ sơ đã khóa.
  const coLa = coThem.filter((c) => !CO_THEM_CHO_PHEP.has(c));
  if (coLa.length) throw new Error(`cdp-pipe: cờ bị cấm (không trong danh sách cho phép): ${coLa.join(' ')}`);
  // url là đối số vị trí cuối: phải là about:blank hoặc http(s)://, không bao giờ bắt đầu như một cờ ("-" hay "/").
  if (typeof url !== 'string' || !/^(about:blank|https?:\/\/[^\s]+)$/.test(url)) throw new Error('cdp-pipe: url không hợp lệ');
  const coMang = congCau === null ? [] : coRanhGioiMang(congCau);
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [...CO_CO_BAN, `--user-data-dir=${userDataDir}`, ...coMang, ...coDoLuong(doLuong), ...coThem, url];
  // stdio[3] và stdio[4] là pipe: Chromium đọc lệnh ở fd 3, ghi trả lời ở fd 4 (cả Windows và macOS/Linux).
  // Qua trợ giúp Job: thêm stdio[5] là kênh báo cáo của trợ giúp; fd 0..4 được trợ giúp chuyển nguyên cho Chromium.
  let tepChoPhep = null;
  if (troGiupJob) {
    const a = troGiupJob.app;
    if (!a || !Number.isInteger(a.pid) || typeof a.taoUs !== 'string' || !/^[1-9][0-9]{0,18}$/.test(a.taoUs)) throw new Error('cdp-pipe: thiếu danh tính app cho trợ giúp Job');
    if (a.pid !== process.pid) throw new Error('cdp-pipe: danh tính app phải là của chính tiến trình này');
    tepChoPhep = troGiupJob.tepKhoa || `${userDataDir}.no1td-cho-phep`;
  }
  const proc = troGiupJob
    // detached: KHÔNG để libuv đưa trợ giúp vào Job riêng của Node (KILL_ON_JOB_CLOSE): nếu ở trong đó, app chết thì Windows giết
    // trợ giúp ngay, trợ giúp không kịp dọn Job của nó và ghi xác nhận Job rỗng (gặp 19/11/2026). Trợ giúp tự theo dõi app.
    // stdio[6]: kênh LỆNH cho trợ giúp ("don" = dọn cả Job ngay; kênh đóng = cũng dọn). Không chuyển cho Chromium.
    ? spawnFn(troGiupJob.exe, [String(troGiupJob.app.pid), troGiupJob.app.taoUs, troGiupJob.tenJob || '-', tepChoPhep, '--', exe, ...args], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true, detached: true })
    : spawnFn(exe, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: false });
  // Không chạy được tệp (mất tệp, thiếu quyền) => 'error': phải bắt, nếu không Node dừng cả app.
  let loiSpawn = null;
  proc.on('error', (e) => { loiSpawn = e; });
  const ghiVao = proc.stdio[3];
  const docRa = proc.stdio[4];
  const baoCao = [];
  let daTao = Promise.resolve({ pid: proc.pid, cachGan: 'khong-job' });
  let batDau = Promise.resolve(null);
  // jobRong: true khi trợ giúp báo "job-rong" (đã xác nhận Job không còn tiến trình); false khi kênh báo cáo đóng mà chưa báo.
  let baoJobRong;
  const jobRong = troGiupJob ? new Promise((r) => { baoJobRong = r; }) : Promise.resolve(true);
  if (troGiupJob) {
    let baoBatDau;
    let tuChoiBatDau;
    batDau = new Promise((resolve, reject) => { baoBatDau = resolve; tuChoiBatDau = reject; });
    batDau.catch(() => {});
    if (!troGiupJob.tepKhoa) {
      // Kịch bản thử Job không qua khóa hồ sơ: tự cho phép ngay khi trợ giúp báo danh tính.
      batDau.then((e) => fs.writeFileSync(tepChoPhep, JSON.stringify({ choPhep: `${e.pidTroGiup}-${e.taoUsTroGiup}` }))).catch(() => {});
    }
    daTao = new Promise((resolve, reject) => {
      const tuChoi = (e) => { tuChoiBatDau(e); reject(e); };
      proc.on('error', (e) => tuChoi(new Error(`không chạy được trợ giúp Job: ${e.message}`)));
      let dongDo = '';
      proc.stdio[5].on('data', (d) => {
        dongDo += d;
        let i;
        while ((i = dongDo.indexOf('\n')) >= 0) {
          const dong = dongDo.slice(0, i).trim();
          dongDo = dongDo.slice(i + 1);
          if (!dong) continue;
          let e; try { e = JSON.parse(dong); } catch { continue; }
          baoCao.push(e);
          if (e.suKien === 'bat-dau') {
            if (e.pidTroGiup !== proc.pid) tuChoi(new Error('trợ giúp Job báo PID lạ'));
            else baoBatDau(e);
          }
          if (e.suKien === 'da-tao') resolve(e);
          if (e.suKien === 'job-rong') baoJobRong(true);
          if (e.loi) tuChoi(new Error(`trợ giúp Job: ${e.loi}`));
        }
      });
      proc.stdio[5].on('error', () => baoJobRong(false));
      if (proc.stdio[6]) proc.stdio[6].on('error', () => {});
      proc.stdio[5].on('close', () => baoJobRong(false)); // sau mọi 'data' => nếu đã báo thì true đã được nhận trước
      proc.once('exit', (code) => tuChoi(new Error(`trợ giúp Job thoát (mã ${code}) trước khi tạo Chromium`)));
    });
    daTao.catch(() => {});
  }
  const choTraLoi = new Map();
  const ngheSuKien = new Set();
  let id = 0;
  let dem = Buffer.alloc(0);
  let stderr = '';
  proc.stderr.on('data', (d) => { if (stderr.length < 20000) stderr += d; });

  const daThoat = new Promise((resolve) => {
    proc.once('exit', (code, signal) => resolve({ code, signal }));
    proc.once('error', () => { if (proc.exitCode === null && !proc.pid) resolve({ code: null, signal: null, loi: loiSpawn && loiSpawn.message }); });
  });
  daThoat.then(() => {
    for (const { reject } of choTraLoi.values()) reject(new Error('Chromium đã thoát'));
    choTraLoi.clear();
  });

  docRa.on('data', (phan) => {
    dem = Buffer.concat([dem, phan]);
    let i;
    while ((i = dem.indexOf(0)) >= 0) {
      const tho = dem.subarray(0, i).toString('utf8');
      dem = dem.subarray(i + 1);
      let tin;
      try { tin = JSON.parse(tho); } catch { continue; }
      if (tin.id !== undefined && choTraLoi.has(tin.id)) {
        const { resolve, reject } = choTraLoi.get(tin.id);
        choTraLoi.delete(tin.id);
        if (tin.error) reject(Object.assign(new Error(tin.error.message), { cdp: tin.error })); else resolve(tin.result);
      } else if (tin.method) {
        for (const f of ngheSuKien) f(tin);
      }
    }
  });
  // kenhDong: kênh CDP (pipe) không còn dùng được — phía Chromium đóng (thoát/crash) hoặc pipe lỗi. Phiên có cầu dùng tín hiệu
  // này để khóa cầu NGAY (NT6 "mất CDP").
  let baoKenhDong;
  const kenhDong = new Promise((r) => { baoKenhDong = r; });
  let kenhDaDong = false;
  kenhDong.then(() => {
    kenhDaDong = true;
    for (const { reject } of choTraLoi.values()) reject(new Error('kênh CDP đã mất'));
    choTraLoi.clear();
  });
  docRa.on('end', () => baoKenhDong('doc-ket-thuc'));
  docRa.on('close', () => baoKenhDong('doc-dong'));
  docRa.on('error', () => baoKenhDong('doc-loi'));
  ghiVao.on('error', () => baoKenhDong('ghi-loi'));
  ghiVao.on('close', () => baoKenhDong('ghi-dong'));

  function gui(method, params = {}, sessionId = undefined) {
    id += 1;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    if (kenhDaDong || ghiVao.destroyed) return Promise.reject(new Error(`CDP ${method}: kênh đã mất`));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { choTraLoi.delete(msg.id); reject(new Error(`CDP ${method}: hết giờ`)); }, hetGioMs);
      choTraLoi.set(msg.id, { resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } });
      ghiVao.write(`${JSON.stringify(msg)}\0`);
    });
  }

  return {
    proc,
    pid: proc.pid,
    batDau,          // Promise<{ pidTroGiup, taoUsTroGiup }> — trợ giúp đã chạy, đang chờ cho phép
    daTao,           // Promise<{ pid (Chromium), taoUs, taoUsTroGiup, job, cachGan }>
    jobRong,         // Promise<boolean>
    baoCao,          // các dòng trợ giúp Job đã báo
    args,
    gui,
    onSuKien(f) { ngheSuKien.add(f); return () => ngheSuKien.delete(f); },
    daThoat,
    kenhDong,        // Promise<string> — lý do kênh CDP mất
    layStderr: () => stderr,
    // Đóng pipe phía app (mô phỏng app mất kênh điều khiển) — không gửi lệnh đóng.
    dongPipe() { ghiVao.destroy(); docRa.destroy(); },
    // Lệnh cho trợ giúp Job: dọn cả Job NGAY (kết thúc mọi tiến trình Chromium) và xác nhận rỗng. -> true nếu đã gửi được lệnh.
    donNgay() {
      const k = troGiupJob ? proc.stdio[6] : null;
      if (!k || k.destroyed) return false;
      try { k.write('don\n'); return true; } catch { return false; }
    },
    // Chờ (không gửi lệnh gì) tới khi trợ giúp thoát VÀ đã báo Job rỗng. -> true | false (hết giờ / không báo)
    async choXacNhan(choMs = 15000) {
      let hen;
      const kq = await Promise.race([Promise.all([daThoat, jobRong]).then(([, j]) => j === true), new Promise((r) => { hen = setTimeout(() => r(false), choMs); })]);
      clearTimeout(hen);
      return kq;
    },
    // Đóng lịch sự: Browser.close, rồi chờ thoát. Qua trợ giúp Job: chỉ coi là đã đóng khi trợ giúp đã báo Job rỗng.
    // -> { code, signal } | null (hết giờ hoặc chưa xác nhận Job rỗng)
    async dong(choMs = 10000) {
      let hen;
      const hetGio = new Promise((r) => { hen = setTimeout(() => r(null), choMs); });
      try { await Promise.race([gui('Browser.close'), hetGio]); } catch { /* có thể đã thoát */ }
      const kq = await Promise.race([Promise.all([daThoat, jobRong]), hetGio]);
      clearTimeout(hen);
      if (!kq || kq[1] !== true) return null;
      return kq[0];
    },
  };
}

module.exports = { khoiChay, coRanhGioiMang, coDoLuong, CO_CO_BAN, CO_THEM_CHO_PHEP };
