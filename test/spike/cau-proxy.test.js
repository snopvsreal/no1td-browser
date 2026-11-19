'use strict';

// Kiểm thử Node thuần cho cầu proxy (M2 B4a, kế hoạch con mục 2.1). Mọi thứ chạy trên loopback:
//   máy đích giả (HTTP + echo TCP) ← proxy thử thật (tools/test-net/proxy-thu.js: http / https / socks5, ánh xạ tên vùng thử
//   "thu.test" về 127.0.0.1) ← cầu ← "trình duyệt" giả (client HTTP proxy).
// Cầu chặn đích loopback, nên máy đích chỉ tới được qua TÊN (proxy phân giải) — đúng như thiết kế.
// Mọi lời gọi net.connect / tls.connect xuất phát từ cầu được ghi lại (gián điệp) và phải trỏ đúng endpoint upstream.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');

// ---- gián điệp: cài TRƯỚC khi nạp cầu (cầu gọi qua đối tượng module nên thay được)
const goiTuCau = [];
for (const [mod, ten] of [[net, 'connect'], [net, 'createConnection'], [tls, 'connect']]) {
  const goc = mod[ten];
  mod[ten] = function giamSat(...a) {
    if (/spike[\\/]cau-proxy\.js/.test(new Error().stack)) {
      const o = typeof a[0] === 'object' ? a[0] : { port: a[0], host: a[1] };
      goiTuCau.push({ ham: `${mod === tls ? 'tls' : 'net'}.${ten}`, host: o.host, port: o.port });
    }
    return goc.apply(this, a);
  };
}

const { taoCauProxy, kiemDich } = require('../../spike/cau-proxy');
const { taoProxy } = require('../../tools/test-net/proxy-thu');
const { taoNhatKy } = require('../../tools/test-net/lib/nhat-ky');
const { taoChungThu } = require('../../tools/test-net/lib/chung-thu');

const DANG_NHAP = { ten: 'thu-up', matKhau: 'mat-khau-gia-upstream-123' };

// ---------------------------------------------------------------- máy đích giả
async function taoDich(t) {
  const nhan = [];
  const web = http.createServer((req, res) => { nhan.push({ url: req.url, headers: req.headers }); res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`ok ${req.url}`); });
  const echo = net.createServer((s) => s.pipe(s));
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  await new Promise((r) => echo.listen(0, '127.0.0.1', r));
  t.after(() => { web.closeAllConnections(); web.close(); echo.close(); });
  return { nhan, congWeb: web.address().port, congEcho: echo.address().port };
}

async function taoUpstream(t, loai, { ct = null } = {}) {
  const nk = taoNhatKy({ nguon: loai });
  const p = taoProxy({ loai, host: '127.0.0.1', dangNhap: DANG_NHAP, nhatKy: nk, chungThu: ct, anhXaTen: { 'thu.test': '127.0.0.1' } });
  const cong = await p.batDau();
  t.after(() => p.dung());
  return { p, nk, cong };
}

const CT = taoChungThu({ cn: 'proxy-thu-https', tenMien: ['localhost'], ip: ['127.0.0.1'] });
async function taoCau(t, loai, upCong, them = {}) {
  const cau = taoCauProxy({ upstream: { loai, host: '127.0.0.1', cong: upCong, ...DANG_NHAP, ...(loai === 'https' ? { spkiSha256: CT.spkiSha256 } : {}), ...them } });
  const tt = await cau.batDau();
  t.after(() => cau.dung());
  return { cau, ...tt };
}

const basic = (ten, mk) => `Basic ${Buffer.from(`${ten}:${mk}`).toString('base64')}`;

// Gửi CONNECT tới cầu; trả { ma, s } (s mở nếu 200).
function connectQuaCau(congCau, dich, auth) {
  return new Promise((resolve, reject) => {
    const s = net.connect(congCau, '127.0.0.1');
    let dem = Buffer.alloc(0);
    s.on('error', () => resolve({ ma: 0, s }));
    s.on('connect', () => s.write(`CONNECT ${dich} HTTP/1.1\r\nHost: ${dich}\r\n${auth ? `Proxy-Authorization: ${auth}\r\n` : ''}\r\n`));
    const onData = (d) => {
      dem = Buffer.concat([dem, d]);
      const k = dem.indexOf('\r\n\r\n');
      if (k < 0) return;
      s.off('data', onData);
      resolve({ ma: Number(/^HTTP\/1\.[01] (\d{3})/.exec(dem.toString('latin1'))?.[1]), s });
    };
    s.on('data', onData);
    s.on('close', () => resolve({ ma: 0, s }));
  });
}

function getQuaCau(congCau, url, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: congCau, method: 'GET', path: url, headers, agent: false }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ ma: res.statusCode, than: b, headers: res.headers }));
    });
    r.on('error', reject);
    r.end();
  });
}

const echoQua = (s, du) => new Promise((resolve) => { s.once('data', (d) => resolve(d.toString())); s.write(du); });

// ---------------------------------------------------------------- 1. ba loại upstream: CONNECT + HTTP URL tuyệt đối
for (const loai of ['http', 'https', 'socks5']) {
  test(`cầu → upstream ${loai}: CONNECT và HTTP URL tuyệt đối tới đích theo tên; header proxy không tới đích`, async (t) => {
    goiTuCau.length = 0;
    const d = await taoDich(t);
    const up = await taoUpstream(t, loai, { ct: loai === 'https' ? CT : null });
    const { cong, ten, matKhau } = await taoCau(t, loai, up.cong);
    const auth = basic(ten, matKhau);
    // CONNECT (đường hầm, echo)
    const c = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, auth);
    assert.equal(c.ma, 200);
    assert.equal(await echoQua(c.s, 'xin-chao'), 'xin-chao');
    c.s.destroy();
    // HTTP thường (URL tuyệt đối)
    const r = await getQuaCau(cong, `http://web.thu.test:${d.congWeb}/trang?ma=abc`, { 'Proxy-Authorization': auth, 'Proxy-Connection': 'keep-alive', 'X-Thu': '1' });
    assert.equal(r.ma, 200);
    assert.equal(r.than, 'ok /trang?ma=abc');
    const h = d.nhan.at(-1).headers;
    assert.equal(h['proxy-authorization'], undefined, 'Proxy-Authorization không tới đích');
    assert.equal(h['proxy-connection'], undefined);
    assert.equal(h['x-thu'], '1');
    assert.equal(h.host, `web.thu.test:${d.congWeb}`);
    // proxy thấy TÊN (phân giải phía proxy), không thấy IP
    const sk = up.nk.suKien.filter((e) => e.suKien === 'connect');
    assert.ok(sk.some((e) => String(e.dich).startsWith('echo.thu.test:')), JSON.stringify(sk));
    // mọi socket cầu mở ra ngoài đều tới đúng upstream
    assert.ok(goiTuCau.length >= 2);
    for (const g of goiTuCau) assert.deepEqual([g.host, g.port], ['127.0.0.1', up.cong], JSON.stringify(g));
  });
}

// ---------------------------------------------------------------- 2. xác thực vào cầu
test('vào cầu: không/sai/của phiên cũ/của hồ sơ khác ⇒ 407 (CONNECT và HTTP), không mở upstream', async (t) => {
  const d = await taoDich(t);
  const up = await taoUpstream(t, 'http');
  const a = await taoCau(t, 'http', up.cong);
  const b = await taoCau(t, 'http', up.cong); // hồ sơ khác, cùng upstream
  const cu = await taoCau(t, 'http', up.cong); // phiên cũ
  await cu.cau.dung();
  goiTuCau.length = 0;
  const sai = [null, basic(a.ten, 'sai'), basic('khac', a.matKhau), basic(cu.ten, cu.matKhau), basic(b.ten, b.matKhau), 'Bearer x', `Basic ${Buffer.from(a.matKhau).toString('base64')}`];
  for (const auth of sai) {
    const c = await connectQuaCau(a.cong, `echo.thu.test:${d.congEcho}`, auth);
    assert.equal(c.ma, 407, `CONNECT với ${auth}`);
    c.s.destroy();
    const r = await getQuaCau(a.cong, `http://web.thu.test:${d.congWeb}/`, auth ? { 'Proxy-Authorization': auth } : {});
    assert.equal(r.ma, 407);
    assert.match(String(r.headers['proxy-authenticate']), /^Basic/);
  }
  assert.equal(goiTuCau.length, 0, 'không lần nào mở socket upstream');
  assert.ok(a.cau.soTuChoi >= sai.length * 2);
  // cặp đúng vẫn chạy
  const ok = await connectQuaCau(a.cong, `echo.thu.test:${d.congEcho}`, basic(a.ten, a.matKhau));
  assert.equal(ok.ma, 200); ok.s.destroy();
  // mỗi phiên một cặp khác nhau
  assert.notEqual(a.matKhau, b.matKhau); assert.notEqual(a.ten, b.ten);
});

// ---------------------------------------------------------------- 3. đích nội bộ
const NOI_BO = ['127.0.0.1', '127.9.9.9', 'localhost', 'LOCALHOST.', 'x.localhost', '[::1]', '[::]', '0.0.0.0', '10.1.2.3', '172.16.0.1', '192.168.1.10',
  '169.254.1.1', '100.64.0.1', '224.0.0.251', '255.255.255.255', '[fe80::1]', '[fd00::1]', '[fec0::1]', '[ff02::1]', '[::ffff:127.0.0.1]', '[::ffff:c0a8:10a]',
  '[::127.0.0.1]', '[64:ff9b::7f00:1]', '[2002:c0a8:0101::1]', '[2001:db8::1]', '2130706433', '127.1', '0x7f.0.0.1', '017700000001', 'may-in.local',
  'abc.internal', 'x.home.arpa', '1.0.0.127.in-addr.arpa', '[fe80::1%25eth0]'];
test('đích nội bộ / dạng mơ hồ ⇒ 403, không mở upstream (CONNECT và HTTP)', async (t) => {
  const up = await taoUpstream(t, 'http');
  const { cong, ten, matKhau } = await taoCau(t, 'http', up.cong);
  const auth = basic(ten, matKhau);
  goiTuCau.length = 0;
  for (const h of NOI_BO) {
    const c = await connectQuaCau(cong, `${h}:80`, auth);
    assert.ok([403, 400].includes(c.ma) || c.ma === 0, `CONNECT ${h} -> ${c.ma}`);
    assert.notEqual(c.ma, 200, h);
    c.s.destroy();
    let r;
    try { r = await getQuaCau(cong, `http://${h}/`, { 'Proxy-Authorization': auth }); } catch { r = { ma: 0 }; }
    assert.notEqual(r.ma, 200, `HTTP ${h}`);
  }
  assert.equal(goiTuCau.length, 0, `không mở upstream: ${JSON.stringify(goiTuCau)}`);
  // đích công khai / tên thường được nhận
  for (const [h, p] of [['example.com', 443], ['93.184.216.34', 80], ['2606:4700::1', 443], ['web.thu.test', 8080]]) {
    assert.ok(!kiemDich(h, p).loi, `${h} phải được nhận: ${kiemDich(h, p).loi}`);
  }
  for (const [h, p] of [['example.com', 0], ['example.com', 70000], ['a..b', 80], ['a b', 80], ['x'.repeat(64) + '.com', 80]]) assert.ok(kiemDich(h, p).loi, h);
});

// ---------------------------------------------------------------- 4. HTTPS-tới-proxy: ghim khóa
test('upstream HTTPS: khóa chứng thư sai ⇒ 502, mật khẩu upstream KHÔNG được gửi; thiếu ghim ⇒ không tạo được cầu', async (t) => {
  const d = await taoDich(t);
  const up = await taoUpstream(t, 'https', { ct: CT });
  const khac = taoChungThu({ cn: 'khac' });
  const { cong, ten, matKhau } = await taoCau(t, 'https', up.cong, { spkiSha256: khac.spkiSha256 });
  const c = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, basic(ten, matKhau));
  assert.equal(c.ma, 502);
  c.s.destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(up.nk.suKien.filter((e) => e.suKien === 'connect' || e.suKien === 'yeu-cau').length, 0, 'proxy không nhận được yêu cầu (chưa gửi gì sau TLS)');
  assert.throws(() => taoCauProxy({ upstream: { loai: 'https', host: '127.0.0.1', cong: up.cong, ...DANG_NHAP } }), /ghim khóa/);
  assert.throws(() => taoCauProxy({ upstream: { loai: 'ftp', host: '127.0.0.1', cong: 1, ...DANG_NHAP } }), /loai/);
  assert.throws(() => taoCauProxy({ upstream: { loai: 'http', host: '127.0.0.1', cong: 1, ten: 'a' } }), /mật khẩu/);
});

// ---------------------------------------------------------------- 5. upstream chết / sai mật khẩu
test('upstream chết (kết nối mới và đang mở) hoặc sai mật khẩu ⇒ lỗi, không có đường khác', async (t) => {
  const d = await taoDich(t);
  for (const loai of ['http', 'socks5']) {
    const up = await taoUpstream(t, loai);
    const { cong, ten, matKhau } = await taoCau(t, loai, up.cong);
    const auth = basic(ten, matKhau);
    const c = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, auth);
    assert.equal(c.ma, 200);
    const dong = new Promise((r) => c.s.once('close', r));
    up.p.ngatHet(); // proxy chết giữa chừng: đường hầm đang mở phải đóng
    await dong;
    await up.p.dung(); // proxy tắt hẳn: kết nối mới lỗi
    goiTuCau.length = 0;
    const c2 = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, auth);
    assert.equal(c2.ma, 502, loai); c2.s.destroy();
    const r = await getQuaCau(cong, `http://web.thu.test:${d.congWeb}/`, { 'Proxy-Authorization': auth });
    assert.equal(r.ma, 502);
    for (const g of goiTuCau) assert.deepEqual([g.host, g.port], ['127.0.0.1', up.cong], 'chỉ thử lại đúng upstream, không đường khác');
    // sai mật khẩu upstream
    const up2 = await taoUpstream(t, loai);
    const x = await taoCau(t, loai, up2.cong, { matKhau: 'sai-mat-khau' });
    const c3 = await connectQuaCau(x.cong, `echo.thu.test:${d.congEcho}`, basic(x.ten, x.matKhau));
    assert.equal(c3.ma, 502, `${loai} sai mật khẩu upstream`); c3.s.destroy();
  }
});

// ---------------------------------------------------------------- 6. khóa (mất CDP)
test('khoa(): đóng ngay mọi kết nối đang mở và từ chối kết nối mới', async (t) => {
  const d = await taoDich(t);
  const up = await taoUpstream(t, 'http');
  const { cau, cong, ten, matKhau } = await taoCau(t, 'http', up.cong);
  const auth = basic(ten, matKhau);
  const mo = [];
  for (let i = 0; i < 3; i += 1) { const c = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, auth); assert.equal(c.ma, 200); mo.push(c.s); }
  const dong = mo.map((s) => new Promise((r) => s.once('close', r)));
  const t0 = Date.now();
  cau.khoa();
  await Promise.all(dong);
  assert.ok(Date.now() - t0 < 1000, 'đóng trong < 1 giây');
  assert.equal(cau.daKhoa, true);
  const c = await connectQuaCau(cong, `echo.thu.test:${d.congEcho}`, auth);
  assert.notEqual(c.ma, 200, 'kết nối mới bị từ chối sau khi khóa');
  c.s.destroy();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(cau.soKetNoi, 0);
});

// ---------------------------------------------------------------- 7. kiểm tĩnh: cầu không có đường thẳng
test('kiểm tĩnh: cầu chỉ mở socket ra ở moSocketUpstream (up.host/up.cong), không DNS/UDP/HTTP client tự do', () => {
  // bỏ chú thích cả dòng và chú thích cuối dòng (" // ..."), giữ nguyên chuỗi như 'http://'
  const ma = fs.readFileSync(path.join(__dirname, '../../spike/cau-proxy.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '');
  const goi = [...ma.matchAll(/\b(net|tls)\.(connect|createConnection)\s*\(([^)]*)/g)];
  assert.equal(goi.length, 2, goi.map((m) => m[0]).join(' | '));
  for (const m of goi) assert.match(m[3], /host: up\.host, port: up\.cong/, m[0]);
  for (const cam of [/require\('node:(dns|dgram|https)'\)/, /\bfetch\(/, /new net\.Socket/, /\.lookup\(/]) assert.doesNotMatch(ma, cam);
  // KHÔNG có HTTP client nào: http.request đã bị bắt quả tang bỏ qua createConnection và tự kết nối thẳng (agent: false)
  assert.doesNotMatch(ma, /\bhttps?\.(request|get)\(/);
  // cầu chỉ nghe loopback
  assert.match(ma, /listen\(0, '127\.0\.0\.1'/);
});

// ---------------------------------------------------------------- 8. upstream "câm": khóa / trình duyệt bỏ đi lúc đang bắt tay
async function taoUpstreamCam(t) {
  const nhan = []; // mỗi kết nối: { du: Buffer, dong: Promise }
  const m = net.createServer((s) => {
    const k = { du: Buffer.alloc(0) };
    k.dong = new Promise((r) => s.on('close', r));
    s.on('data', (d) => { k.du = Buffer.concat([k.du, d]); });
    s.on('error', () => {});
    nhan.push(k);
  });
  await new Promise((r) => m.listen(0, '127.0.0.1', r));
  t.after(() => m.close());
  return { nhan, cong: m.address().port };
}

test('khoa() khi upstream đang bắt tay: socket upstream đóng ngay; trình duyệt bỏ đi giữa chừng: upstream bị hủy', async (t) => {
  for (const loai of ['http', 'socks5']) {
    const cam = await taoUpstreamCam(t);
    const { cau, cong, ten, matKhau } = await taoCau(t, loai, cam.cong);
    const c = connectQuaCau(cong, 'web.thu.test:80', basic(ten, matKhau));
    while (cam.nhan.length < 1) await new Promise((r) => setTimeout(r, 10));
    const t0 = Date.now();
    cau.khoa();
    await cam.nhan[0].dong;
    assert.ok(Date.now() - t0 < 1000, `${loai}: upstream đang bắt tay đóng trong < 1 giây`);
    assert.notEqual((await c).ma, 200);
    // phía trình duyệt bỏ đi khi upstream còn đang chờ ⇒ upstream bị hủy
    const x = await taoCau(t, loai, cam.cong);
    const s = net.connect(x.cong, '127.0.0.1');
    s.on('error', () => {});
    await new Promise((r) => s.on('connect', r));
    s.write(`CONNECT web.thu.test:80 HTTP/1.1\r\nProxy-Authorization: ${basic(x.ten, x.matKhau)}\r\n\r\n`);
    while (cam.nhan.length < 2) await new Promise((r) => setTimeout(r, 10));
    s.destroy();
    const t1 = Date.now();
    await cam.nhan[1].dong;
    assert.ok(Date.now() - t1 < 1000, `${loai}: hủy upstream khi trình duyệt bỏ đi`);
  }
});

test('upstream.host phải là IP (cầu không phân giải tên, kể cả của upstream)', () => {
  for (const host of ['localhost', 'proxy.example.com', '', '127.0.0.1.']) {
    assert.throws(() => taoCauProxy({ upstream: { loai: 'http', host, cong: 8080, ...DANG_NHAP } }), /IP/, host);
  }
  assert.ok(taoCauProxy({ upstream: { loai: 'http', host: '::1', cong: 8080, ...DANG_NHAP } }));
});

// ---------------------------------------------------------------- 9. HTTP thô: pipelining, header Connection, thân yêu cầu
function guiTho(cong, du) {
  return new Promise((resolve) => {
    const s = net.connect(cong, '127.0.0.1', () => s.write(du));
    let b = '';
    s.on('data', (d) => { b += d; });
    s.on('error', () => {});
    s.on('close', () => resolve(b));
  });
}

test('HTTP thô: header do Connection liệt kê bị bỏ; POST Content-Length và chunked tới đích nguyên vẹn; pipelining không lọt yêu cầu thứ hai', async (t) => {
  const nhan = [];
  const web = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; });
    req.on('end', () => { nhan.push({ method: req.method, url: req.url, headers: req.headers, than: b }); res.writeHead(200, { 'content-length': 2 }); res.end('ok'); });
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  t.after(() => { web.closeAllConnections(); web.close(); });
  const p = web.address().port;
  const up = await taoUpstream(t, 'http');
  const { cong, ten, matKhau } = await taoCau(t, 'http', up.cong);
  const auth = basic(ten, matKhau);
  // Connection liệt kê X-Bi-Mat ⇒ không tới đích
  await guiTho(cong, `GET http://web.thu.test:${p}/a HTTP/1.1\r\nHost: web.thu.test:${p}\r\nProxy-Authorization: ${auth}\r\nConnection: X-Bi-Mat, close\r\nX-Bi-Mat: 1\r\nX-Giu: 2\r\n\r\n`);
  let h = nhan.at(-1).headers;
  assert.equal(h['x-bi-mat'], undefined); assert.equal(h['x-giu'], '2'); assert.equal(h['proxy-authorization'], undefined);
  // POST Content-Length
  await guiTho(cong, `POST http://web.thu.test:${p}/b HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\nContent-Length: 5\r\n\r\nhello`);
  assert.deepEqual([nhan.at(-1).method, nhan.at(-1).than], ['POST', 'hello']);
  // POST chunked
  await guiTho(cong, `POST http://web.thu.test:${p}/c HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n`);
  assert.deepEqual([nhan.at(-1).url, nhan.at(-1).than], ['/c', 'abcde']);
  // Pipelining: hai yêu cầu trong một lần gửi; yêu cầu thứ hai KHÔNG được tới đích (socket bị hủy), không lọt header proxy
  const truoc = nhan.length;
  await guiTho(cong, `GET http://mot.thu.test:${p}/mot HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\n\r\nGET http://hai.thu.test:${p}/hai HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\n\r\n`);
  await new Promise((r) => setTimeout(r, 200));
  const moi = nhan.slice(truoc);
  // Yêu cầu thứ hai làm cầu hủy cả socket (an toàn: thà bỏ cả hai còn hơn để hai trả lời xen nhau) — "/hai" không bao giờ tới.
  assert.ok(!moi.some((x) => x.url === '/hai'), JSON.stringify(moi.map((x) => x.url)));
  const ketNoiProxy = () => up.nk.suKien.filter((e) => e.suKien === 'connect').map((e) => e.dich);
  assert.ok(!ketNoiProxy().some((x) => String(x).startsWith('hai.thu.test')), 'không mở đường hầm cho yêu cầu thứ hai');
  // HTTP thường rồi CONNECT nối sau trên cùng socket: KHÔNG mở thêm đường hầm tới đích của CONNECT
  await guiTho(cong, `GET http://web.thu.test:${p}/ba HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\n\r\nCONNECT bon.thu.test:${p} HTTP/1.1\r\nProxy-Authorization: ${auth}\r\n\r\n`);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!ketNoiProxy().some((x) => String(x).startsWith('bon.thu.test')), JSON.stringify(ketNoiProxy()));
  for (const x of nhan) assert.equal(x.headers['proxy-authorization'], undefined);
  h = null;
});

test('thân yêu cầu lớn qua upstream chậm: có áp lực ngược, tới đích đủ byte', async (t) => {
  let nhanByte = 0;
  const web = http.createServer((req, res) => {
    req.on('data', (d) => { nhanByte += d.length; req.pause(); setTimeout(() => req.resume(), 2); }); // đích đọc chậm
    req.on('end', () => { res.writeHead(200, { 'content-length': 2 }); res.end('ok'); });
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  t.after(() => { web.closeAllConnections(); web.close(); });
  const up = await taoUpstream(t, 'http');
  const { cong, ten, matKhau } = await taoCau(t, 'http', up.cong);
  // Quan sát áp lực ngược: đếm số lần CẦU tạm dừng đọc thân yêu cầu (pause gọi từ spike/cau-proxy.js).
  let soLanDung = 0;
  const pauseGoc = http.IncomingMessage.prototype.pause;
  http.IncomingMessage.prototype.pause = function pause(...a) {
    if (/spike[\\/]cau-proxy\.js/.test(new Error().stack)) soLanDung += 1;
    return pauseGoc.apply(this, a);
  };
  t.after(() => { http.IncomingMessage.prototype.pause = pauseGoc; });
  const N = 8 * 1024 * 1024;
  const r = await new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port: cong, method: 'POST', path: `http://web.thu.test:${web.address().port}/lon`, agent: false,
      headers: { 'Proxy-Authorization': basic(ten, matKhau), 'Content-Length': N } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    q.on('error', reject);
    const khoi = Buffer.alloc(64 * 1024, 7);
    let da = 0;
    const viet = () => { while (da < N) { da += khoi.length; if (!q.write(khoi)) { q.once('drain', viet); return; } } q.end(); };
    viet();
  });
  assert.equal(r, 200);
  assert.equal(nhanByte, N);
  assert.ok(soLanDung > 0, 'cầu phải tạm dừng đọc thân ít nhất một lần khi đích đọc chậm');
});
