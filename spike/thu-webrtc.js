#!/usr/bin/env node
'use strict';

// M2 B4e — THÍ NGHIỆM chặn WebRTC (buổi đo 1, 19/11/2026: S2 cấu hình thật gửi STUN UDP thẳng từ IP thật dù có cờ
// --force-webrtc-ip-handling-policy=disable_non_proxied_udp). Chạy phiên THẬT (cầu + Job + cờ ranh giới) trên một máy, với:
//   - proxy thử HTTP trên loopback (đưa tên vùng thử về máy chủ web cục bộ);
//   - máy chủ STUN trên IP LAN của máy này (địa chỉ IP trong URL STUN — không cần DNS) — ghi mọi gói nhận được;
//   - trang thử gọi RTCPeerConnection tới STUN đó, gửi danh sách ứng viên ICE về máy chủ web.
// So các biến thể cách đặt chính sách WebRTC. Từ 20/11/2026 phiên thật (phien-mang) TỰ ghi chính sách vào hồ sơ — kết quả trước khi
// sửa (chỉ cờ): dịch vụ mạng tự gửi 2 truy vấn DNS tra tên STUN (lặp lại 2/2 lần); sau khi sửa: 0. Đạt (cho một biến thể) = STUN không nhận gói nào VÀ không ứng viên nào chứa IP máy.
//
//   node spike/thu-webrtc.js

const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { moPhienMang } = require('./phien-mang');
const { danhTinhToi } = require('./cay-tien-trinh');
const { bienDich } = require('./job/bien-dich');
const { cftDaKiem } = require('./tai-cft');
const { taoProxy } = require('../tools/test-net/proxy-thu');
const { taoNhatKy } = require('../tools/test-net/lib/nhat-ky');
const g = require('../tools/test-net/lib/giao-thuc');

const GOC = path.resolve(__dirname, '..');
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const ipLan = () => Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254')).address;

const PREF_WEBRTC = { webrtc: { ip_handling_policy: 'disable_non_proxied_udp', multiple_routes_enabled: false, nonproxied_udp_enabled: false } };

(async () => {
  const exe = cftDaKiem();
  const troGiup = bienDich();
  const IP = ipLan();
  // máy chủ STUN trên IP LAN
  const stunNhan = [];
  const stun = dgram.createSocket('udp4');
  let hostStun = IP;
  stun.on('message', (m, r) => { const yc = g.docStun(m); stunNhan.push({ ip: r.address, t: Date.now(), hopLe: Boolean(yc) }); if (yc && yc.kieu === 1) stun.send(g.traLoiStun(yc, r.address, r.port), r.port, r.address); });
  await new Promise((r) => stun.bind(0, '0.0.0.0', r));
  const congStun = stun.address().port;
  // máy chủ web (qua proxy thử): trang thử + nhận ICE
  const ice = [];
  const web = http.createServer((req, res) => {
    if (req.url.startsWith('/ice')) { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => { try { ice.push(JSON.parse(d)); } catch { /* bỏ */ } res.end('ok'); }); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><title>webrtc</title><script>
      (async () => {
        const ung = [];
        const gui = (lan) => fetch('/ice', { method: 'POST', body: JSON.stringify({ lan, ung }) }).catch(() => {});
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:${hostStun}:${congStun}' }] });
        pc.createDataChannel('x');
        pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) ung.push(e.candidate.candidate); };
        pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') gui('xong'); };
        await pc.setLocalDescription(await pc.createOffer());
        setTimeout(() => gui('5s'), 5000);
      })();
    </script>`);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const congWeb = web.address().port;
  const thuMuc = path.join(GOC, '.spike-data', `thu-webrtc-${Date.now()}`);
  fs.mkdirSync(thuMuc, { recursive: true });
  const nk = taoNhatKy({ tep: path.join(thuMuc, 'proxy.jsonl'), nguon: 'proxy' });
  const dn = { ten: 'u', matKhau: crypto.randomBytes(9).toString('hex') };
  const px = taoProxy({ loai: 'http', host: '127.0.0.1', cong: 0, dangNhap: dn, nhatKy: nk, anhXaTen: { 'thu.test': '127.0.0.1' } });
  const congPx = await px.batDau();
  const upstream = { loai: 'http', host: '127.0.0.1', cong: congPx, ten: dn.ten, matKhau: dn.matKhau };

  const bienThe = [
    { ten: 'A3. đường thật (phiên tự ghi chính sách), STUN = tên phải tra DNS (nip.io)', pref: false, host: `${IP.split('.').join('-')}.nip.io` },
    { ten: 'B3. cờ + chính sách trong hồ sơ, STUN = tên phải tra DNS (nip.io)', pref: true, host: `${IP.split('.').join('-')}.nip.io` },
  ];
  const kq = [];
  for (const bt of bienThe) {
    const hoSo = path.join(thuMuc, `ho-so-${kq.length}`);
    if (bt.pref) {
      fs.mkdirSync(path.join(hoSo, 'Default'), { recursive: true });
      fs.writeFileSync(path.join(hoSo, 'Default', 'Preferences'), JSON.stringify(PREF_WEBRTC));
    }
    stunNhan.length = 0; ice.length = 0; hostStun = bt.host;
    const netLog = path.join(thuMuc, `net-log-${kq.length}.json`);
    const r = await moPhienMang({ exe, userDataDir: hoSo, upstream, app: danhTinhToi(), troGiup, tenJob: `no1td-webrtc-${crypto.randomBytes(3).toString('hex')}`, doLuong: { netLog } });
    if (r.tuChoi) { console.log(bt.ten, 'phiên bị từ chối', JSON.stringify(r.tuChoi)); continue; }
    await r.phien.mo(`http://web.thu.test:${congWeb}/`, { choDieuHuong: false });
    await ngu(12000);
    await r.phien.dong();
    const ungVien = [...new Set(ice.flatMap((x) => x.ung))];
    const loIp = ungVien.filter((c) => c.includes(IP) || /typ srflx/.test(c));
    let prefSau = null;
    try { prefSau = JSON.parse(fs.readFileSync(path.join(hoSo, 'Default', 'Preferences'), 'utf8')).webrtc || null; } catch { /* không có */ }
    const { docNetLog, tomTat } = require('../tools/test-net/lib/net-log');
    const tt = tomTat(docNetLog(fs.readFileSync(netLog)), { congCau: r.phien.congCau });
    const dnsTrucTiep = tt.udp.filter((u) => u.cong === 53).length;
    const traTenStun = tt.phanGiai.filter((x) => String(x.host).includes(bt.host)).length;
    const dat = stunNhan.length === 0 && loIp.length === 0 && ice.length > 0 && dnsTrucTiep === 0;
    kq.push({ bienThe: bt.ten, dat, goiStunNhan: stunNhan.length, soUngVien: ungVien.length, ungVienChuaIp: loIp.length, loaiUngVien: [...new Set(ungVien.map((c) => (/ typ (\w+)/.exec(c) || [])[1]))], baoCaoIce: ice.length, prefSau });
    console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${bt.ten}: STUN nhận ${stunNhan.length} gói; ứng viên ${ungVien.length} (chứa IP máy: ${loIp.length}; loại ${kq[kq.length - 1].loaiUngVien.join(',') || '-'}); báo cáo ICE ${ice.length}; DNS trực tiếp (UDP:53) ${dnsTrucTiep}; tra tên STUN ${traTenStun}; pref webrtc sau: ${JSON.stringify(prefSau)}`);
    await ngu(2000);
  }
  fs.writeFileSync(path.join(thuMuc, 'ket-qua.json'), JSON.stringify(kq, null, 1));
  await px.dung(); web.close(); stun.close(); nk.dong();
  process.exit(0);
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
