'use strict';

// M2 B4e — "APP THẬT" cho ca S7/S8 (kill app ở 3 pha; kế hoạch con 2.3). Chạy như tiến trình con của kịch bản đo (fork, kênh IPC);
// cấu hình — kể cả cặp đăng nhập proxy GIẢ — nhận qua IPC, KHÔNG qua dòng lệnh. Kịch bản giết tiến trình này (TerminateProcess)
// ở đúng pha; tiến trình này không bao giờ tự dọn khi bị giết (đúng là điều cần đo).
//
// Hai chế độ:
//   job: true   — đường thật: moPhienMang (cầu + khóa hồ sơ + trợ giúp Job + Fetch xác thực + bộ canh mất CDP).
//   job: false  — MÔ PHỎNG "Job không dọn được" (Phụ lục B.3: cấu hình thật thử cả khi tắt Job): cùng cầu thật, cùng cờ ranh giới
//                 mạng, cùng xác thực qua CDP — nhưng Chromium tạo TÁCH (không Job, không khóa hồ sơ) nên sống tiếp khi app chết.
//                 KHÔNG có đường mạng nào khác cấu hình thật: không PAC, không DIRECT.
// IPC: nhận { lenh: 'mo-phien', cauHinh } rồi { lenh: 'mo', url } | { lenh: 'dong' }; gửi { giai: 'da-khoi-chay' | 'mo' | 'da-mo' |
// 'bat-dau-dong' | 'da-dong' | 'loi', ... }.

const { spawn } = require('node:child_process');
const { moPhienMang, quyetDinhXacThuc, datChinhSachWebRtc } = require('./phien-mang');
const { khoiChay } = require('./cdp-pipe');
const { taoCauProxy } = require('./cau-proxy');
const { danhTinhToi, danhSachTienTrinh } = require('./cay-tien-trinh');

const bao = (x) => { try { process.send(x); } catch { /* kịch bản đã đi */ } };

async function moKhongJob(ch) {
  const cau = taoCauProxy({ upstream: ch.upstream });
  const c = await cau.batDau();
  const goc = `http://127.0.0.1:${c.cong}`;
  datChinhSachWebRtc(ch.userDataDir); // như đường thật
  const b = khoiChay({ exe: ch.exe, userDataDir: ch.userDataDir, congCau: c.cong, doLuong: ch.doLuong,
    spawnFn: (e, a, o) => spawn(e, a, { ...o, detached: true }) });
  b.onSuKien((m) => {
    if (m.method === 'Fetch.requestPaused') b.gui('Fetch.continueRequest', { requestId: m.params.requestId }, m.sessionId).catch(() => {});
    else if (m.method === 'Fetch.authRequired') {
      b.gui('Fetch.continueWithAuth', { requestId: m.params.requestId, authChallengeResponse: quyetDinhXacThuc(m.params.authChallenge || {}, goc, c) }, m.sessionId).catch(() => {});
    }
  });
  const fetchSanSang = b.gui('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: '*' }] });
  bao({ giai: 'da-khoi-chay', pidChromium: b.proc.pid, congCau: c.cong }); // báo NGAY (pha khởi chạy); danh tính đầy đủ lấy sau
  await fetchSanSang;
  const p = danhSachTienTrinh().find((x) => x.pid === b.proc.pid);
  const chromium = p ? { pid: p.pid, taoUs: p.taoUs } : null;
  return {
    congCau: c.cong, chromium,
    async mo(url) {
      const { targetId } = await b.gui('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await b.gui('Target.attachToTarget', { targetId, flatten: true });
      await b.gui('Page.enable', {}, sessionId);
      await b.gui('Page.navigate', { url }, sessionId);
    },
    async dong() { cau.khoa(); try { await b.gui('Browser.close'); } catch { /* đã đóng */ } await cau.dung(); },
  };
}

async function moCoJob(ch) {
  const r = await moPhienMang({ exe: ch.exe, userDataDir: ch.userDataDir, upstream: ch.upstream, app: danhTinhToi(), troGiup: ch.troGiup,
    tenJob: ch.tenJob, doLuong: ch.doLuong, onDaKhoiChay: ({ pidTroGiup }) => bao({ giai: 'da-khoi-chay', pidTroGiup }) });
  if (r.tuChoi) throw new Error(`phiên bị từ chối: ${JSON.stringify(r.tuChoi).slice(0, 300)}`);
  const ph = r.phien;
  return {
    congCau: ph.congCau, chromium: ph.chromium,
    async mo(url) { await ph.mo(url); },
    async dong() { await ph.dong(); },
  };
}

let phien = null;
process.on('message', async (m) => {
  try {
    if (m.lenh === 'mo-phien') {
      phien = m.cauHinh.job ? await moCoJob(m.cauHinh) : await moKhongJob(m.cauHinh);
      bao({ giai: 'mo', congCau: phien.congCau, chromium: phien.chromium });
    } else if (m.lenh === 'mo' && phien) {
      await phien.mo(m.url);
      bao({ giai: 'da-mo' });
    } else if (m.lenh === 'dong' && phien) {
      // Bắt đầu đóng TRƯỚC (khóa cầu, gửi lệnh đóng — phần đồng bộ chạy ngay), RỒI mới báo: kịch bản giết app khi nhận tin này,
      // nên lần giết chắc chắn rơi vào lúc ĐANG đóng (pha "đang đóng").
      const dangDong = phien.dong();
      bao({ giai: 'bat-dau-dong' });
      await dangDong;
      bao({ giai: 'da-dong' });
    }
  } catch (e) {
    bao({ giai: 'loi', loi: String(e && e.message).slice(0, 300) });
  }
});
bao({ giai: 'san-sang', pid: process.pid });
