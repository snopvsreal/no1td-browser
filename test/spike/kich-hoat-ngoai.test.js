'use strict';

// Kiểm thử logic kích hoạt từ ngoài (spike/kich-hoat-ngoai.js) không cần trình duyệt: tiến trình gọi lại GIẢ (spawnFn).
// Phần chạy với Chrome for Testing thật: đã đo 19/11/2026 (có cửa sổ: URL tới đích, mã 0; --headless: thoát mã 21, URL không tới).

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { kichHoatNgoai } = require('../../spike/kich-hoat-ngoai');

function spawnGia(hanhVi) {
  const goi = [];
  const fn = (exe, args) => {
    const p = new EventEmitter();
    p.pid = 4242; p.daGiet = false;
    p.kill = () => { p.daGiet = true; };
    goi.push({ exe, args, p });
    if (hanhVi === 'loi') setImmediate(() => p.emit('error', new Error('ENOENT')));
    else if (hanhVi !== 'treo') setTimeout(() => p.emit('exit', hanhVi), 5);
    return p;
  };
  return { fn, goi };
}
const HS = 'C:\\hs';
const coBan = { exe: 'chrome.exe', userDataDir: HS, url: 'http://web.thu.test/k-1', goc: { pid: 1, taoUs: '1' }, congCau: 41234 };
const song = { trangThai: () => 'song' };

test('không gọi khi gốc đã thoát / không kiểm được; url, cấu hình mạng, cờ được kiểm trước', async () => {
  for (const [tt, kv] of [['chet', 'trinh-duyet-da-thoat'], ['khac', 'trinh-duyet-da-thoat'], ['khong-biet', 'loi']]) {
    const s = spawnGia(0);
    const r = await kichHoatNgoai({ ...coBan, ops: { trangThai: () => tt }, spawnFn: s.fn });
    assert.equal(r.ketQua, kv); assert.equal(s.goi.length, 0, 'không được gọi lại');
  }
  await assert.rejects(kichHoatNgoai({ ...coBan, url: '--flag', ops: song }), /url/);
  await assert.rejects(kichHoatNgoai({ ...coBan, congCau: null, ops: song }), /congCau/, 'cấu hình cầu bắt buộc cổng cầu');
  await assert.rejects(kichHoatNgoai({ ...coBan, coThem: ['--proxy-server=direct://'], ops: song }), /không cho phép/);
  await assert.rejects(kichHoatNgoai({ ...coBan, cauHinhMang: 'doi-chung', coThem: ['--no-proxy-server'], ops: song }), /đối chứng không cho phép/);
  await assert.rejects(kichHoatNgoai({ ...coBan, cauHinhMang: 'la', ops: song }), /cauHinhMang/);
});

test('mã 0 = đã gửi (mang cờ chỉ-cầu); mã khác 0 = không gửi được; còn sống quá hạn / gốc chết trong lúc gọi = không hợp lệ; lỗi chạy = lỗi', async () => {
  let s = spawnGia(0);
  let r = await kichHoatNgoai({ ...coBan, ops: song, spawnFn: s.fn });
  assert.equal(r.ketQua, 'da-gui');
  const a = s.goi[0].args;
  assert.equal(a[0], `--user-data-dir=${HS}`); assert.equal(a.at(-1), coBan.url);
  assert.ok(a.includes('--proxy-server=http://127.0.0.1:41234'), 'lời gọi lại mang cờ chỉ-cầu của phiên');
  s = spawnGia(21);
  assert.equal((await kichHoatNgoai({ ...coBan, ops: song, spawnFn: s.fn })).ketQua, 'khong-gui-duoc');
  s = spawnGia('treo');
  r = await kichHoatNgoai({ ...coBan, ops: song, spawnFn: s.fn, hanMs: 50 });
  assert.equal(r.ketQua, 'khong-hop-le'); assert.equal(s.goi[0].p.daGiet, true);
  let lan = 0;
  s = spawnGia(0);
  r = await kichHoatNgoai({ ...coBan, ops: { trangThai: () => (lan++ === 0 ? 'song' : 'chet') }, spawnFn: s.fn });
  assert.equal(r.ketQua, 'khong-hop-le', 'gốc chết trong lúc gọi');
  s = spawnGia('loi');
  assert.equal((await kichHoatNgoai({ ...coBan, ops: song, spawnFn: s.fn })).ketQua, 'loi');
  s = spawnGia(0);
  r = await kichHoatNgoai({ ...coBan, cauHinhMang: 'doi-chung', congCau: null, coThem: ['--proxy-pac-url=file:///C:/x/p.pac'], ops: song, spawnFn: s.fn });
  assert.equal(r.ketQua, 'da-gui'); assert.ok(!s.goi[0].args.some((x) => x.startsWith('--proxy-server')), 'đối chứng: không cờ cầu');
});
