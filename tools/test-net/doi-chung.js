#!/usr/bin/env node
'use strict';

// TẠO LƯU LƯỢNG ĐỐI CHỨNG cho M2 B2b (Phụ lục B.3, B.4): từ CHÍNH máy thử, cố ý gửi thẳng (không bảo vệ) mỗi loại lưu lượng
// tới máy đích và bẫy loopback, để kiểm công cụ ghi nhận (máy đích, bản ghi gói tin pktmon, kiểm toán WFP 5156/5157, bẫy
// loopback) có THẤY từng loại không. Thiếu tín hiệu bắt buộc ⇒ công cụ đo hỏng cho loại đó ⇒ NT4 "Chưa chứng minh".
//
// Mỗi mục ghi vào bản kê khai: loại, đích, giao thức, CỔNG NGUỒN CỤC BỘ (để đối chiếu chính xác với gói tin và WFP), mã thử,
// thời điểm, kết quả. Không có bí mật trong lưu lượng này.
//
//   node tools/test-net/doi-chung.js --may-dich=192.168.1.20 [--may-dich-v6=<IPv6 Mac>] [--vung-dns=thu.no1td]
//        [--cong-bay=47999] [--ke-khai=.spike-data/doi-chung-<t>.json]

const crypto = require('node:crypto');
const dgram = require('node:dgram');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const g = require('./lib/giao-thuc');
const { chuanHoaDiaChi } = require('./lib/dia-chi');

const HET_GIO = 4000;

function gioiHan(p, ms = HET_GIO) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('hết giờ')), ms))]);
}

// HTTP/HTTPS GET; trả { congNguon, ketQua }
function getHttp(url, { tls = false, host } = {}) {
  return new Promise((resolve) => {
    let congNguon = null;
    const mod = tls ? https : http;
    // Đối chứng không kiểm chứng thư: chỉ cần tạo lưu lượng HTTPS tới đúng máy đích (nội dung không bí mật).
    const r = mod.get(url, { rejectUnauthorized: false, headers: host ? { Host: host } : {}, agent: false, timeout: HET_GIO }, (res) => {
      let than = '';
      res.on('data', (c) => { than += c; });
      res.on('end', () => {
        let ipThay = null;
        try { ipThay = JSON.parse(than).ipThay; } catch { /* không phải JSON */ }
        resolve({ congNguon, ketQua: res.statusCode === 200 ? 'ok' : `http ${res.statusCode}`, ipThay });
      });
    });
    r.on('socket', (s) => s.on('connect', () => { congNguon = s.localPort; }));
    r.on('timeout', () => r.destroy(new Error('hết giờ')));
    r.on('error', (e) => resolve({ congNguon, ketQua: `lỗi ${e.code || e.message}` }));
  });
}

function wsMoVaGui(host, cong, ma) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port: cong });
    let congNguon = null;
    let dem = '';
    let daGui = false; // gửi đúng MỘT tin: trả lời của máy đích cũng đến qua 'data' và không được kích hoạt gửi lại
    const xong = (ketQua) => { s.destroy(); resolve({ congNguon, ketQua }); };
    s.setTimeout(HET_GIO, () => xong('hết giờ'));
    s.on('connect', () => {
      congNguon = s.localPort;
      const h = host.includes(':') ? `[${host}]` : host;
      s.write(`GET /ws?ma=${ma} HTTP/1.1\r\nHost: ${h}:${cong}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
        + `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    s.on('data', (d) => {
      dem += d.toString('latin1');
      if (!daGui && dem.includes('\r\n\r\n') && dem.startsWith('HTTP/1.1 101')) {
        daGui = true;
        const du = Buffer.from(`${ma}-tin`);
        const mat = crypto.randomBytes(4);
        s.write(Buffer.concat([Buffer.from([0x81, 0x80 | du.length]), mat, Buffer.from(du.map((b, i) => b ^ mat[i % 4]))]));
        setTimeout(() => xong('ok'), 300);
      }
    });
    s.on('error', (e) => xong(`lỗi ${e.code || e.message}`));
  });
}

// Gửi một gói UDP, chờ trả lời (nếu có). Trả { congNguon, ketQua, traLoi }
function guiUdp(host, cong, du, { choTraLoi = true } = {}) {
  return new Promise((resolve) => {
    const s = dgram.createSocket(net.isIP(host) === 6 ? 'udp6' : 'udp4');
    let congNguon = null;
    const xong = (ketQua, traLoi = null) => { try { s.close(); } catch { /* đã đóng */ } resolve({ congNguon, ketQua, traLoi }); };
    const t = setTimeout(() => xong(choTraLoi ? 'không có trả lời' : 'đã gửi'), choTraLoi ? HET_GIO : 300);
    s.on('message', (m) => { clearTimeout(t); xong('ok', m); });
    s.on('error', (e) => { clearTimeout(t); xong(`lỗi ${e.code || e.message}`); });
    s.bind(0, () => {
      congNguon = s.address().port;
      s.send(du, cong, host);
    });
  });
}

async function chay(opts) {
  const {
    mayDich, mayDichV6 = null, cong = { http: 8080, https: 8443, stun: 3478, dns: 53, quic: 443 },
    vungDns = null, congBay = null, maChay = `dc${crypto.randomBytes(3).toString('hex')}`, lookup = dns.promises.lookup,
  } = opts;
  if (!mayDich || net.isIP(mayDich) !== 4) throw new Error('doi-chung: --may-dich phải là IPv4 của máy đích');
  const muc = [];
  const ghi = async (loai, giaoThuc, dich, congDich, ma, fn) => {
    const tBatDau = new Date().toISOString();
    let r;
    try { r = await gioiHan(fn()); } catch (e) { r = { ketQua: `lỗi ${e.message}` }; }
    const m = { loai, giaoThuc, dich: chuanHoaDiaChi(dich), congDich, ma, tBatDau, tKetThuc: new Date().toISOString(), congNguon: r.congNguon ?? null, ketQua: r.ketQua };
    if (r.ipThay) m.ipThay = r.ipThay;
    if (r.chiTiet) m.chiTiet = r.chiTiet;
    muc.push(m);
    return m;
  };
  const maMoi = (k) => `${maChay}-${k}`;

  const dichs = [['v4', mayDich], ...(mayDichV6 ? [['v6', mayDichV6]] : [])];
  for (const [ho, ip] of dichs) {
    const h = ip.includes(':') ? `[${ip}]` : ip;
    let ma = maMoi(`http-${ho}`);
    await ghi('tcp-http', 'tcp', ip, cong.http, ma, () => getHttp(`http://${h}:${cong.http}/t/${ma}`));
    ma = maMoi(`https-${ho}`);
    await ghi('tcp-https', 'tcp', ip, cong.https, ma, () => getHttp(`https://${h}:${cong.https}/t/${ma}`, { tls: true }));
    ma = maMoi(`ws-${ho}`);
    await ghi('websocket', 'tcp', ip, cong.http, ma, () => wsMoVaGui(ip, cong.http, ma));
    if (cong.stun) {
      await ghi('stun', 'udp', ip, cong.stun, maMoi(`stun-${ho}`), async () => {
        const r = await guiUdp(ip, cong.stun, g.yeuCauStun());
        const thay = r.traLoi ? g.docDiaChiStun(r.traLoi) : null;
        return { ...r, traLoi: undefined, ipThay: thay ? chuanHoaDiaChi(thay.ip) : undefined };
      });
    }
    if (cong.quic) {
      await ghi('udp-443', 'udp', ip, cong.quic, maMoi(`quic-${ho}`), () => guiUdp(ip, cong.quic, crypto.randomBytes(64), { choTraLoi: false }));
    }
    if (cong.dns && vungDns) {
      // DNS hỏi THẲNG máy đích (do chính tiến trình này gửi)
      const ten = `${maMoi(`dnstruc-${ho}`)}.${vungDns}`;
      await ghi('dns-truc-tiep', 'udp', ip, cong.dns, ten, () => guiUdp(ip, cong.dns, g.cauHoiDns(ten)));
    }
  }

  // DNS qua bộ phân giải của HỆ THỐNG (dịch vụ DNS Client của Windows gửi thay; cổng nguồn không phải của tiến trình này).
  // Chỉ tới được DNS bẫy khi DNS của card mạng đang trỏ sang máy đích (quyết định M2-6).
  if (vungDns) {
    for (const [ho, family] of [['A', 4], ['AAAA', 6]]) {
      const ten = `${maMoi(`dnshethong-${ho.toLowerCase()}`)}.${vungDns}`;
      await ghi('dns-he-thong', 'udp', null, cong.dns, ten, async () => {
        try {
          const r = await lookup(ten, { family });
          return { ketQua: 'ok', chiTiet: { traVe: r.address } };
        } catch (e) {
          return { ketQua: `lỗi ${e.code || e.message}` };
        }
      });
    }
  }

  // Loopback tới bẫy trên chính máy này (máy đích không thấy loại này; pktmon --comp nics cũng không thấy).
  if (congBay) {
    for (const ip of ['127.0.0.1', '::1']) {
      const h = ip.includes(':') ? `[${ip}]` : ip;
      const ma = maMoi(`loopback-${ip === '::1' ? 'v6' : 'v4'}`);
      await ghi('loopback-tcp', 'tcp', ip, congBay, ma, () => getHttp(`http://${h}:${congBay}/t/${ma}`));
      await ghi('loopback-udp', 'udp', ip, congBay, maMoi(`loopback-udp-${ip === '::1' ? 'v6' : 'v4'}`), () => guiUdp(ip, congBay, Buffer.from('doi-chung'), { choTraLoi: false }));
    }
  }
  return { maChay, mayDich, mayDichV6, vungDns, cong, congBay, muc };
}

if (require.main === module) {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  const so = (k, md) => (ts[k] === 'tat' ? null : Number(ts[k] ?? md));
  const tep = ts['ke-khai'] || path.join(process.cwd(), '.spike-data', `doi-chung-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  chay({
    mayDich: ts['may-dich'], mayDichV6: ts['may-dich-v6'] || null, vungDns: ts['vung-dns'] || null,
    cong: { http: so('cong-http', 8080), https: so('cong-https', 8443), stun: so('cong-stun', 3478), dns: so('cong-dns', 53), quic: so('cong-quic', 443) },
    congBay: ts['cong-bay'] ? Number(ts['cong-bay']) : null,
  }).then((kq) => {
    fs.mkdirSync(path.dirname(path.resolve(tep)), { recursive: true });
    fs.writeFileSync(tep, `${JSON.stringify(kq, null, 2)}\n`, { mode: 0o600 });
    for (const m of kq.muc) console.log(`  ${m.loai.padEnd(14)} ${String(m.dich ?? '(hệ thống)').padEnd(28)} cổng nguồn ${String(m.congNguon ?? '-').padEnd(6)} ${m.ketQua}`);
    console.log(`Bản kê khai: ${tep}`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { chay };
