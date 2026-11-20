'use strict';

// Kiểm thử Node thuần cho phần B4b không cần trình duyệt: quyết định xác thực (A.3) và cờ ranh giới mạng (A.2).
// Phần chạy với Chrome for Testing thật: spike/thu-phien-mang.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { quyetDinhXacThuc } = require('../../spike/phien-mang');
const { coRanhGioiMang, khoiChay } = require('../../spike/cdp-pipe');

const GOC = 'http://127.0.0.1:41234';
const CAP = { ten: 'cau-x', matKhau: 'mk-x' };

test('xác thực: chỉ trả cặp của cầu cho source=Proxy + đúng origin cầu', () => {
  assert.deepEqual(quyetDinhXacThuc({ source: 'Proxy', origin: GOC, scheme: 'basic' }, GOC, CAP), { response: 'ProvideCredentials', username: 'cau-x', password: 'mk-x' });
  const khongTra = [
    [{ origin: GOC, scheme: 'basic' }, 'CancelAuth'], // thiếu source (trường không bắt buộc trong giao thức)
    [{ source: null, origin: GOC }, 'CancelAuth'],
    [{ source: 'Proxy', origin: 'http://127.0.0.1:41235' }, 'CancelAuth'], // cầu khác (phiên/hồ sơ khác)
    [{ source: 'Proxy', origin: 'http://localhost:41234' }, 'CancelAuth'],
    [{ source: 'Proxy', origin: `${GOC}/` }, 'CancelAuth'],
    [{ source: 'Proxy' }, 'CancelAuth'],
    [{ source: 'proxy', origin: GOC }, 'CancelAuth'],
    [{ source: 'Server', origin: GOC }, 'Default'], // website (kể cả giả origin giống cầu) không bao giờ nhận cặp
    [{ source: 'Server', origin: 'http://web.thu.test' }, 'Default'],
    [{}, 'CancelAuth'],
    [undefined, 'CancelAuth'],
  ];
  for (const [a, kv] of khongTra) {
    const r = quyetDinhXacThuc(a, GOC, CAP);
    assert.equal(r.response, kv, JSON.stringify(a));
    assert.equal(r.username, undefined); assert.equal(r.password, undefined);
  }
});

test('cờ ranh giới mạng: chỉ cầu trên loopback, không PAC/DIRECT, có WebRTC chỉ qua proxy và tắt QUIC', () => {
  const co = coRanhGioiMang(41234);
  assert.ok(co.includes('--proxy-server=http://127.0.0.1:41234'));
  assert.ok(co.includes('--proxy-bypass-list=<-loopback>'));
  assert.ok(co.includes('--force-webrtc-ip-handling-policy=disable_non_proxied_udp'));
  assert.ok(co.includes('--disable-quic'));
  assert.equal(co.filter((c) => /^--proxy-server=/.test(c)).length, 1);
  // "direct" như một TỪ (DIRECT, direct://), không phải chuỗi con của "--profile-directory" (cờ cố định hồ sơ, B4e).
  for (const c of co) assert.doesNotMatch(c, /pac-url|proxy-pac|\bpac\b|\bdirect\b|direct:\/\/|proxy-auto-detect|no-proxy-server/i, c);
  assert.ok(co.includes('--profile-directory=Default'), 'cố định hồ sơ có chính sách WebRTC');
  for (const sai of [0, -1, 65536, 1.5, '8080', null, undefined, NaN]) assert.throws(() => coRanhGioiMang(sai), /congCau/);
  // khoiChay: congCau sai bị từ chối trước khi chạy gì; cờ người gọi tự thêm vẫn qua danh sách cho phép (không lách bằng coThem)
  const exe = process.execPath; // tệp có thật, không bao giờ được chạy ở đây
  assert.throws(() => khoiChay({ exe, userDataDir: 'x', congCau: 'abc', spawnFn: () => { throw new Error('không được chạy'); } }), /congCau/);
  assert.throws(() => khoiChay({ exe, userDataDir: 'x', coThem: ['--proxy-pac-url=http://x/p.pac'], spawnFn: () => { throw new Error('không được chạy'); } }), /cờ bị cấm/);
  assert.throws(() => khoiChay({ exe, userDataDir: 'x', coThem: ['--proxy-server=direct://'], spawnFn: () => { throw new Error('không được chạy'); } }), /cờ bị cấm/);
});
