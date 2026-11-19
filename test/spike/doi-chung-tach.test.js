'use strict';

// Kiểm thử TÁCH mã đối chứng (cố ý không an toàn, spike/doi-chung-trinh-duyet.js) khỏi đường chạy thật (kế hoạch con mục 2.5).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dc = require('../../spike/doi-chung-trinh-duyet');
const { khoiChay } = require('../../spike/cdp-pipe');

const GOC = path.resolve(__dirname, '../..');
// Mã thật = MỌI tệp .js trong spike/ (kể cả tệp thêm sau) TRỪ chính các tệp đối chứng; + mọi tệp sản phẩm trong src/.
// thu-ranh-gioi.js: kịch bản đo B4e — chạy CẢ cấu hình thật và đối chứng (như thu-doi-chung.js), không phải đường sản phẩm.
const TEP_DOI_CHUNG = new Set(['doi-chung-trinh-duyet.js', 'app-doi-chung.js', 'thu-doi-chung.js', 'thu-ranh-gioi.js']);
const MA_THAT = fs.readdirSync(path.join(GOC, 'spike')).filter((t) => t.endsWith('.js') && !TEP_DOI_CHUNG.has(t)).map((t) => `spike/${t}`);
function tepSrc(thu) {
  const ra = [];
  for (const t of fs.readdirSync(thu, { withFileTypes: true })) {
    const p = path.join(thu, t.name);
    if (t.isDirectory()) ra.push(...tepSrc(p)); else if (/\.(js|cjs|mjs|ts|html)$/.test(t.name)) ra.push(p);
  }
  return ra;
}

test('mã thật và src/ KHÔNG tham chiếu mã đối chứng', () => {
  const ds = [...MA_THAT.map((x) => path.join(GOC, x)), ...tepSrc(path.join(GOC, 'src'))];
  assert.ok(MA_THAT.includes('spike/cau-proxy.js') && MA_THAT.includes('spike/phien-mang.js') && MA_THAT.includes('spike/cdp-pipe.js'));
  assert.ok(MA_THAT.includes('spike/app-ranh-gioi.js'), 'app thật của B4e phải được kiểm như mã thật');
  assert.ok(ds.length > MA_THAT.length);
  for (const t of ds) {
    const s = fs.readFileSync(t, 'utf8');
    assert.doesNotMatch(s, /doi-chung-trinh-duyet|app-doi-chung|taoCauHoMo|khoiChayDoiChung/, path.relative(GOC, t));
  }
  // cầu thật: không có đường "mở thẳng"
  const cau = fs.readFileSync(path.join(GOC, 'spike/cau-proxy.js'), 'utf8');
  assert.doesNotMatch(cau, /mo-thang|DIRECT|direct:\/\//);
});

test('mọi hàm đối chứng đòi xác nhận khongAnToan: "DOI-CHUNG"; tham số được kiểm', async () => {
  assert.throws(() => dc.khoiChayDoiChung({ exe: 'x', userDataDir: 'x', kieu: 'khong-proxy', url: 'http://a/' }), /khongAnToan/);
  await assert.rejects(dc.taoMayChuPac({ proxy: '127.0.0.1:1' }), /khongAnToan/);
  await assert.rejects(dc.taoCauHoMo({ upstream: {} }), /khongAnToan/);
  await assert.rejects(dc.taoMayChuPac({ khongAnToan: 'doi-chung', proxy: '127.0.0.1:1' }), /khongAnToan/, 'phải đúng nguyên văn');
  const xn = { khongAnToan: 'DOI-CHUNG' };
  assert.throws(() => dc.khoiChayDoiChung({ ...xn, exe: 'x', userDataDir: 'x', kieu: 'la', url: 'http://a/' }), /kieu/);
  assert.throws(() => dc.khoiChayDoiChung({ ...xn, exe: 'x', userDataDir: 'x', kieu: 'khong-proxy', url: '--flag' }), /url/);
  assert.throws(() => dc.khoiChayDoiChung({ ...xn, exe: 'x', userDataDir: 'x', kieu: 'pac-direct', pacUrl: 'file:///x.pac', url: 'http://a/' }), /pacUrl/);
  await assert.rejects(dc.taoMayChuPac({ ...xn, proxy: '10.0.0.1:1' }), /127\.0\.0\.1/);
  await assert.rejects(dc.dongTheoDanhTinh({ pid: 0, taoUs: '1' }), /danh tính/);
  await assert.rejects(dc.dongTheoDanhTinh({ pid: 5, taoUs: 'x' }), /danh tính/);
  // không còn sống / khác danh tính => không động tới gì
  let goiGiet = 0;
  const ops = { trangThai: () => 'khac', giet: () => { goiGiet += 1; return 'da-giet'; } };
  assert.deepEqual(await dc.dongTheoDanhTinh({ pid: 5, taoUs: '1' }, 100, ops), { daThoat: true, cach: 'da-thoat-truoc' });
  assert.equal(goiGiet, 0);
  // không kiểm được => KHÔNG coi là đã thoát, không động tới gì
  const opsKb = { trangThai: () => 'khong-biet', giet: () => { goiGiet += 1; return 'da-giet'; }, dongLichSu: () => { goiGiet += 1; } };
  assert.deepEqual(await dc.dongTheoDanhTinh({ pid: 5, taoUs: '1' }, 100, opsKb), { daThoat: false, cach: 'khong-kiem-duoc' });
  assert.equal(goiGiet, 0);
  // sống, đóng lịch sự không được, buộc được
  let lan = 0;
  const opsBuoc = { trangThai: () => (lan >= 1 ? 'chet' : 'song'), dongLichSu: () => {}, giet: () => { lan += 1; return 'da-giet'; } };
  assert.deepEqual(await dc.dongTheoDanhTinh({ pid: 5, taoUs: '1' }, 300, opsBuoc), { daThoat: true, cach: 'buoc' });
  // sống mãi, buộc không được
  const opsKhong = { trangThai: () => 'song', dongLichSu: () => {}, giet: () => 'khong-chet' };
  assert.deepEqual(await dc.dongTheoDanhTinh({ pid: 5, taoUs: '1' }, 300, opsKhong), { daThoat: false, cach: 'khong-dong-duoc' });
});

test('đường chạy thật (cdp-pipe) từ chối mọi cờ mạng của đối chứng ở mọi dạng tiền tố', () => {
  const khongChay = () => { throw new Error('không được chạy'); };
  for (const co of ['--no-proxy-server', '--proxy-pac-url=http://127.0.0.1:1/p.pac', '--proxy-server=http://127.0.0.1:1', '-proxy-server=x', '/proxy-pac-url=x',
    '--proxy-auto-detect', '--proxy-bypass-list=*', '--winhttp-proxy-resolver']) {
    assert.throws(() => khoiChay({ exe: process.execPath, userDataDir: 'x', congCau: 41234, coThem: [co], spawnFn: khongChay }), /cờ bị cấm/, co);
  }
});
