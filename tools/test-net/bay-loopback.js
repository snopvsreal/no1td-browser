#!/usr/bin/env node
'use strict';

// BẪY LOOPBACK của M2 (B2) — chạy trên CHÍNH máy thử. Máy đích không thấy được lưu lượng loopback của máy thử, nên bẫy này là
// bằng chứng độc lập cho ca S10 (Phụ lục B.4): trình duyệt có hồ sơ được bảo vệ KHÔNG được kết nối tới 127.0.0.1 / [::1]
// ở cổng khác cổng của cầu. Ghi mọi kết nối TCP và gói UDP tới cổng bẫy, trả lời HTTP 200 có mã thử.
//
//   node tools/test-net/bay-loopback.js [--cong=47999]

const dgram = require('node:dgram');
const http = require('node:http');
const path = require('node:path');
const { taoNhatKy, layMaThu } = require('./lib/nhat-ky');

// taoBayLoopback({ cong, nhatKy }) -> { batDau(): Promise<{ cong, ipv6 }>, dung() }
function taoBayLoopback({ cong = 47999, nhatKy }) {
  const may = [];
  const udp = [];
  async function dung() {
    for (const u of udp) { try { u.close(); } catch { /* đã đóng */ } }
    await Promise.all(may.filter((m) => m.listening).map((m) => new Promise((r) => { m.closeAllConnections?.(); m.close(() => r()); })));
  }
  return {
    dung,
    // Mở hỏng giữa chừng => đóng mọi thứ đã mở rồi mới báo lỗi (không để cổng TCP treo).
    async batDau() {
      try {
        return await this.batDauTho();
      } catch (err) {
        await dung().catch(() => {});
        throw err;
      }
    },
    async batDauTho() {
      let congThat = cong;
      let ipv6 = true;
      for (const host of ['127.0.0.1', '::1']) {
        const m = http.createServer((req, res) => {
          nhatKy.ghi('http', { ip: req.socket.remoteAddress, cong: req.socket.remotePort, diaChiBay: host, phuongThuc: req.method, ma: layMaThu(req.url) });
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('bay-loopback no1td');
        });
        m.on('connection', (s) => nhatKy.ghi('tcp', { ip: s.remoteAddress, cong: s.remotePort, diaChiBay: host }));
        try {
          await new Promise((resolve, reject) => { m.once('error', reject); m.listen(congThat, host, () => { m.off('error', reject); resolve(); }); });
        } catch (err) {
          // Chỉ coi là "máy không có IPv6 loopback" khi đúng lỗi đó; cổng bị chiếm thì báo lỗi, không lặng lẽ bỏ ::1.
          if (host === '::1' && (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT')) { ipv6 = false; continue; }
          throw err;
        }
        congThat = m.address().port; // cổng 0 => dùng cùng cổng đã cấp cho ::1
        may.push(m);
        const u = dgram.createSocket(host === '::1' ? 'udp6' : 'udp4');
        udp.push(u); // đưa vào danh sách TRƯỚC khi mở để dung() đóng được cả khi mở hỏng
        u.on('message', (msg, r) => nhatKy.ghi('udp', { ip: r.address, cong: r.port, diaChiBay: host, doDai: msg.length }));
        // Lỗi khi mở (VD cổng UDP đã bị chiếm) => báo lỗi, không treo. Lỗi sau khi mở => ghi vào nhật ký, không nuốt.
        await new Promise((resolve, reject) => {
          u.once('error', reject);
          u.bind(congThat, host, () => { u.off('error', reject); resolve(); });
        });
        u.on('error', (err) => nhatKy.ghi('loi', { noi: `udp ${host}`, loi: String(err.message).slice(0, 200) }));
      }
      return { cong: congThat, ipv6 };
    },
  };
}

if (require.main === module) {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  const tep = ts['nhat-ky'] || path.join(process.cwd(), '.spike-data', `bay-loopback-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const nhatKy = taoNhatKy({ tep, nguon: 'bay-loopback', onSuKien: (e) => console.log(`${e.t.slice(11, 19)}  ${e.loai.toUpperCase().padEnd(4)} từ ${e.ip}:${e.cong} tới ${e.diaChiBay}${e.ma ? `  ma=${e.ma}` : ''}`) });
  const bay = taoBayLoopback({ cong: Number(ts.cong || 47999), nhatKy });
  bay.batDau().then(({ cong, ipv6 }) => {
    console.log(`BẪY LOOPBACK đang nghe 127.0.0.1:${cong}${ipv6 ? ` và [::1]:${cong}` : ' (máy không có IPv6 loopback)'} (TCP + UDP). Nhật ký: ${tep}\nCtrl+C để dừng.`);
    const thoat = async () => { await bay.dung(); nhatKy.dong(); process.exit(0); };
    process.on('SIGINT', thoat);
    process.on('SIGTERM', thoat);
  }).catch((err) => { console.error(`Không mở được bẫy: ${err.message}`); process.exit(1); });
}

module.exports = { taoBayLoopback };
