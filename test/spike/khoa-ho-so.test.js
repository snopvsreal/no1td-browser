'use strict';

// Kiểm thử thuần Node cho spike/khoa-ho-so.js — mọi ca ở Phụ lục C kế hoạch M2 bằng thao tác tiến trình GIẢ (tiêm `ops`),
// gồm các ca khó dựng thật: tiến trình không chịu thoát, không xác định được trạng thái, PID bị dùng lại, hai lệnh mở cùng lúc.
// Đích kiểm: 0 lần mở khi chưa chắc, 0 lần đóng nhầm tiến trình không thuộc hồ sơ, đúng một lần mở khi tranh chấp.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { moHoSo, xuLyKhoaCu, tepKhoa, timHauDue } = require('../../spike/khoa-ho-so');

const SPIKE = path.join(__dirname, '..', '..', '.spike-data');

function thuMucMoi(t) {
  fs.mkdirSync(SPIKE, { recursive: true });
  const d = fs.mkdtempSync(path.join(SPIKE, 'khoa-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return path.join(d, 'ho-so');
}

// Thế giới tiến trình giả: pid -> taoLuc đang chạy (để mô phỏng PID bị dùng lại). giet() mô phỏng trợ giúp: kiểm danh tính
// trên "handle" rồi mới dừng; tiến trình trong khongChet không dừng được.
function theGioiGia({ song = [], khongChet = [], khongBiet = [], thuMucBiGiu = false, hauDue = {} } = {}) {
  const dangChay = new Map(song.map((p) => [p.pid, p.taoUs]));
  const daGiet = [];
  let gio = 0;
  const trangThai = ({ pid, taoUs }) => {
    if (khongBiet.some((p) => p.pid === pid)) return 'khong-biet';
    if (!dangChay.has(pid)) return 'chet';
    return dangChay.get(pid) === taoUs ? 'song' : 'khac';
  };
  return {
    daGiet,
    dangChay,
    ops: {
      trangThai,
      giet(id) {
        const t = trangThai(id);
        if (t !== 'song') return t;
        if (khongChet.some((p) => p.pid === id.pid)) return 'khong-chet';
        daGiet.push(id.pid);
        dangChay.delete(id.pid);
        return 'da-giet';
      },
      chromiumGiuThuMuc: () => thuMucBiGiu,
      // hauDue: { pid: mảng tiến trình con còn sống | null (không liệt kê được) }
      hauDue: (id) => (id.pid in hauDue ? hauDue[id.pid] : []),
      ngu: async (ms) => { gio += ms; },
      bayGio: () => gio,
    },
  };
}

const viet = (udd, k) => fs.writeFileSync(tepKhoa(udd), JSON.stringify({ phien: 'cu', buoc: 'san-sang', ...k }));
const APP = { pid: 100, taoUs: '1000' };
const TRO_GIUP = { pid: 200, taoUs: '2000' };
const CHROMIUM = { pid: 300, taoUs: '3000' };
// Tệp xác nhận Job rỗng mà trợ giúp ghi khi dọn xong (bằng chứng cho người dọn khóa sau).
const xacNhan = (udd, id = TRO_GIUP) => fs.writeFileSync(`${tepKhoa(udd)}.job-rong`, `${id.pid}-${id.taoUs}`);

test('khóa cũ: app giữ khóa còn sống => đang mở, không đụng tiến trình nào', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  const g = theGioiGia({ song: [APP, TRO_GIUP, CHROMIUM] });
  assert.equal((await xuLyKhoaCu(udd, g.ops)).hanhDong, 'dang-mo');
  assert.deepEqual(g.daGiet, []);
});

test('khóa cũ: app đã chết, trợ giúp đã tự dọn Job và ghi xác nhận => đã dọn, KHÔNG giết gì', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  xacNhan(udd);
  const g = theGioiGia();
  assert.equal((await xuLyKhoaCu(udd, g.ops)).hanhDong, 'da-don');
  assert.deepEqual(g.daGiet, []);
  assert.ok(!fs.existsSync(tepKhoa(udd)));
  assert.ok(!fs.existsSync(`${tepKhoa(udd)}.job-rong`), 'xác nhận đã dùng thì gỡ');
});

test('khóa cũ: trợ giúp đã thoát nhưng KHÔNG có xác nhận Job rỗng (hoặc xác nhận của trợ giúp khác) => giữ khóa; máy đã khởi động lại => dọn', async (t) => {
  for (const [xn, khoiDong, choDoi] of [[null, null, 'giu-khoa'], [{ pid: 200, taoUs: '1999' }, null, 'giu-khoa'], [{ pid: 201, taoUs: '2000' }, null, 'giu-khoa'], [null, '1999', 'giu-khoa'], [null, '2001', 'da-don']]) {
    const udd = thuMucMoi(t);
    viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
    if (xn) xacNhan(udd, xn);
    const g = theGioiGia();
    g.ops.khoiDongLuc = () => khoiDong;
    const r = await xuLyKhoaCu(udd, g.ops);
    assert.equal(r.hanhDong, choDoi, JSON.stringify({ xn, khoiDong }));
    if (choDoi === 'giu-khoa') assert.ok(r.huongDan);
  }
});

test('trợ giúp cũ còn sống: chờ nó tự dọn; không tự thoát trong thời hạn => giữ khóa, KHÔNG giết (giết thì mất bằng chứng)', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  const g = theGioiGia({ song: [TRO_GIUP, CHROMIUM] });
  const r = await xuLyKhoaCu(udd, g.ops);
  assert.equal(r.hanhDong, 'giu-khoa');
  assert.match(r.lyDo, /không tự kết thúc/);
  assert.deepEqual(g.daGiet, []);
  // ... nếu trợ giúp tự thoát (sau khi dọn và ghi xác nhận) trong lúc chờ => dọn được
  const udd2 = thuMucMoi(t);
  viet(udd2, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  const g2 = theGioiGia({ song: [TRO_GIUP] });
  const ngu = g2.ops.ngu;
  let lan = 0;
  g2.ops.ngu = async (ms) => { if (++lan === 3) { g2.dangChay.delete(200); xacNhan(udd2); } return ngu(ms); };
  assert.equal((await xuLyKhoaCu(udd2, g2.ops)).hanhDong, 'da-don');
});

test('PID bị dùng lại (thời điểm tạo lệch dù chỉ 1 micro giây): không giết tiến trình đó', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  xacNhan(udd);
  const g = theGioiGia({ song: [{ pid: 300, taoUs: '3001' }, { pid: 200, taoUs: '1999' }, { pid: 100, taoUs: '7777' }] });
  assert.equal((await xuLyKhoaCu(udd, g.ops)).hanhDong, 'da-don');
  assert.deepEqual(g.daGiet, [], '0 lần đóng nhầm tiến trình không thuộc hồ sơ');
  assert.equal(g.dangChay.size, 3);
});

test('app chết ở bước lấy khóa (chưa cho phép trợ giúp tạo Chromium) => chưa có Chromium nào: kiểm thư mục rồi dọn', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { buoc: 'lay-khoa', app: APP });
  const g = theGioiGia();
  const r = await xuLyKhoaCu(udd, g.ops);
  assert.equal(r.hanhDong, 'da-don');
  assert.deepEqual(g.daGiet, []);
  // ... nhưng thư mục vẫn bị giữ => giữ khóa
  const udd2 = thuMucMoi(t);
  viet(udd2, { buoc: 'lay-khoa', app: APP });
  assert.equal((await xuLyKhoaCu(udd2, theGioiGia({ thuMucBiGiu: true }).ops)).hanhDong, 'giu-khoa');
});

test('mất thông tin nhận diện: đã qua bước lấy khóa (hoặc có cho phép / Chromium) mà thiếu danh tính trợ giúp => giữ khóa', async (t) => {
  for (const k of [{ buoc: 'cho-tao' }, { buoc: 'san-sang', chromium: CHROMIUM }, { buoc: 'lay-khoa', choPhep: '200-2000' }, { buoc: 'lay-khoa', chromium: CHROMIUM }]) {
    const udd = thuMucMoi(t);
    viet(udd, { app: APP, ...k });
    const r = await xuLyKhoaCu(udd, theGioiGia().ops);
    assert.equal(r.hanhDong, 'giu-khoa', JSON.stringify(k));
    assert.match(r.lyDo, /thiếu danh tính/);
    assert.ok(r.huongDan);
  }
});

test('có xác nhận Job rỗng nhưng Chromium cũ vẫn thấy sống (không thoát trong 10 giây) => giữ khóa', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
  xacNhan(udd);
  const g = theGioiGia({ song: [CHROMIUM] });
  const r = await xuLyKhoaCu(udd, g.ops);
  assert.equal(r.hanhDong, 'giu-khoa');
  assert.match(r.lyDo, /không thoát sau 10 giây/);
  assert.deepEqual(g.daGiet, []);
});

test('không xác định được (thiếu quyền / truy vấn lỗi) ở app, trợ giúp hay Chromium => giữ khóa, không giết gì', async (t) => {
  for (const ca of [{ khongBiet: [APP] }, { khongBiet: [TRO_GIUP] }, { khongBiet: [CHROMIUM] }]) {
    const udd = thuMucMoi(t);
    viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
    const g = theGioiGia({ song: [TRO_GIUP, CHROMIUM], ...ca });
    const r = await xuLyKhoaCu(udd, g.ops);
    assert.equal(r.hanhDong, 'giu-khoa', JSON.stringify(ca));
    assert.ok(r.huongDan);
  }
});

test('tệp khóa hỏng / ghi dở / thiếu trường nhận diện => giữ khóa, hướng dẫn', async (t) => {
  for (const noiDung of ['{"phien":"x","app":{"pid":1', '{}', '{"phien":"x","app":{"pid":"1","taoLuc":2}}', '']) {
    const udd = thuMucMoi(t);
    fs.writeFileSync(tepKhoa(udd), noiDung);
    const r = await xuLyKhoaCu(udd, theGioiGia().ops);
    assert.equal(r.hanhDong, 'giu-khoa', noiDung);
    assert.ok(r.huongDan);
  }
});

test('thư mục vẫn bị một Chromium giữ (hoặc không kiểm được) => giữ khóa, dù tiến trình ghi trong khóa đã chết', async (t) => {
  for (const giu of [true, null]) {
    const udd = thuMucMoi(t);
    viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
    const r = await xuLyKhoaCu(udd, theGioiGia({ thuMucBiGiu: giu }).ops);
    assert.equal(r.hanhDong, 'giu-khoa', String(giu));
    assert.ok(r.huongDan);
  }
});

// ---------------------------------------------------------------- moHoSo
// Trình khởi chạy giả theo đúng giao thức trợ giúp: báo bat-dau, CHỈ báo da-tao sau khi tệp khóa có "choPhep" của nó.
//   loiKhiSanSang: Browser.getVersion lỗi (VD Chromium thoát ngay); dongDuoc: đóng sau lỗi có xác nhận Job rỗng hay không.
function khoiChayGia({ treoKhiDong = false, loiKhiSanSang = false, dongDuoc = true, ghiNhan = null, xacNhanMuon = [] } = {}) {
  return ({ tepKhoa: tep, app } = {}) => {
    assert.ok(tep && app, 'moHoSo phải truyền tệp khóa và danh tính app cho trợ giúp');
    const choPhep = '"choPhep":"222-2222"';
    const daTao = (async () => {
      for (let i = 0; i < 200; i += 1) {
        let nd = '';
        try { nd = fs.readFileSync(tep, 'utf8'); } catch { /* đang thay */ }
        if (nd.includes(choPhep)) { if (ghiNhan) ghiNhan.push('tao'); return { pid: 333, taoUs: '3333', taoUsTroGiup: '2222' }; }
        await new Promise((r) => setImmediate(r));
      }
      throw new Error('không có cho phép');
    })();
    daTao.catch(() => {}); // không được cho phép (khởi chạy hỏng sớm) => từ chối, không thành lỗi chưa bắt
    let daKill = false;
    return {
      pid: 222,
      batDau: Promise.resolve({ pidTroGiup: 222, taoUsTroGiup: '2222' }),
      daTao,
      gui: async () => { if (loiKhiSanSang) throw new Error('Chromium đã thoát'); return { product: 'Gia/1' }; },
      dong: async () => (treoKhiDong || (loiKhiSanSang && !dongDuoc) ? null : { code: 0 }),
      // treoKhiDong: lần lượt trả các giá trị trong xacNhanMuon (hết thì false) — mô phỏng xác nhận đến muộn hoặc không bao giờ.
      choXacNhan: async () => (treoKhiDong ? Boolean(xacNhanMuon.shift()) : dongDuoc),
      daThoat: Promise.resolve({ code: 1 }),
      proc: { kill() { daKill = true; } },
      get daKill() { return daKill; },
    };
  };
}

test('không có khóa no1td nhưng thư mục đang bị một Chromium khác giữ => không mở', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 1, taoUs: '1' }], thuMucBiGiu: true });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 1, taoUs: '1' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  assert.equal(r.tuChoi.hanhDong, 'giu-khoa');
  assert.ok(!fs.existsSync(tepKhoa(udd)), 'không tạo khóa');
});

test('hai lệnh mở cùng lúc, chen ở từng khoảng (lấy khóa / đã tạo / đã ghi danh tính / sẵn sàng) => đúng một mở được', async (t) => {
  for (const buocChen of ['lay-khoa', 'da-tao', 'da-ghi-danh-tinh', 'san-sang']) {
    const udd = thuMucMoi(t);
    const appA = { pid: 501, taoUs: '5010' };
    const g = theGioiGia({ song: [appA, { pid: 502, taoUs: '5020' }, { pid: 503, taoUs: '5030' }] });
    let ketQuaB;
    const a = await moHoSo({
      userDataDir: udd, app: appA, ops: g.ops, khoiChayFn: khoiChayGia(),
      hook: async (ten) => {
        if (ten === buocChen) ketQuaB = await moHoSo({ userDataDir: udd, app: { pid: 502, taoUs: '5020' }, ops: g.ops, khoiChayFn: khoiChayGia() });
      },
    });
    assert.ok(a.mo, `${buocChen}: A mở được`);
    assert.equal(ketQuaB.tuChoi && ketQuaB.tuChoi.hanhDong, 'dang-mo', `${buocChen}: ${JSON.stringify(ketQuaB)}`);
    assert.deepEqual(await a.mo.dong(), { daDong: true, khoaDaGo: true, cachDong: 'lich-su' });
    assert.ok(!fs.existsSync(tepKhoa(udd)));
    const c = await moHoSo({ userDataDir: udd, app: { pid: 503, taoUs: '5030' }, ops: g.ops, khoiChayFn: khoiChayGia() });
    assert.ok(c.mo, `${buocChen}: sau khi A đóng, mở lại được`);
    await c.mo.dong();
  }
});

test('mười lệnh mở cùng lúc (khóa mới) => đúng một mở được', async (t) => {
  const udd = thuMucMoi(t);
  const apps = Array.from({ length: 10 }, (_, i) => ({ pid: 600 + i, taoUs: '6000' + i }));
  const g = theGioiGia({ song: apps });
  const kq = await Promise.all(apps.map((app) => moHoSo({ userDataDir: udd, app, ops: g.ops, khoiChayFn: khoiChayGia() })));
  assert.equal(kq.filter((k) => k.mo).length, 1);
  assert.ok(kq.filter((k) => !k.mo).every((k) => k.tuChoi.hanhDong === 'dang-mo'));
});

test('mười lệnh mở cùng lúc gặp CÙNG một khóa cũ của phiên đã chết => đúng một dọn và mở được (không mở trùng)', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM }); // phiên cũ đã chết hết
  xacNhan(udd);
  const apps = Array.from({ length: 10 }, (_, i) => ({ pid: 700 + i, taoUs: '7000' + i }));
  const g = theGioiGia({ song: apps });
  const kq = await Promise.all(apps.map((app) => moHoSo({ userDataDir: udd, app, ops: g.ops, khoiChayFn: khoiChayGia() })));
  assert.equal(kq.filter((k) => k.mo).length, 1, JSON.stringify(kq.map((k) => (k.mo ? 'mo' : k.tuChoi.hanhDong))));
});

test('khóa dọn sót lại của tiến trình đã chết => được gỡ, mở bình thường; khóa dọn của tiến trình sống => "đang mở"', async (t) => {
  const udd = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd)}.don`, JSON.stringify({ app: { pid: 900, taoUs: '9000' }, the: 'sot' })); // chủ đã chết
  const g = theGioiGia({ song: [{ pid: 901, taoUs: '9010' }] });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 901, taoUs: '9010' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  assert.ok(r.mo);
  await r.mo.dong();
  const udd2 = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd2)}.don`, JSON.stringify({ app: { pid: 902, taoUs: '9020' }, the: 'dang-giu' }));
  const g2 = theGioiGia({ song: [{ pid: 902, taoUs: '9020' }, { pid: 903, taoUs: '9030' }] });
  const r2 = await moHoSo({ userDataDir: udd2, app: { pid: 903, taoUs: '9030' }, ops: g2.ops, khoiChayFn: khoiChayGia() });
  assert.equal(r2.tuChoi.hanhDong, 'dang-mo');
});

test('đóng: xác nhận Job rỗng đến muộn => vẫn gỡ khóa; phải dừng Chromium mới xác nhận => gỡ; không bao giờ xác nhận => KHÔNG gỡ', async (t) => {
  for (const [xacNhanMuon, choDoi, cach, phaiDung] of [[[true], true, 'cham', false], [[false, true], true, 'dung-chromium', true], [[], false, undefined, true]]) {
    const udd = thuMucMoi(t);
    const g = theGioiGia({ song: [{ pid: 801, taoUs: '8010' }, { pid: 333, taoUs: '3333' }] });
    const a = await moHoSo({ userDataDir: udd, app: { pid: 801, taoUs: '8010' }, ops: g.ops, khoiChayFn: khoiChayGia({ treoKhiDong: true, xacNhanMuon: [...xacNhanMuon] }) });
    const d = await a.mo.dong();
    assert.equal(d.daDong, choDoi, JSON.stringify(xacNhanMuon));
    assert.equal(d.cachDong, cach);
    assert.equal(fs.existsSync(tepKhoa(udd)), !choDoi, 'khóa chỉ gỡ khi đã xác nhận');
    assert.deepEqual(g.daGiet, phaiDung ? [333] : [], 'chỉ dừng đúng Chromium của phiên (theo danh tính), không gì khác');
  }
});

test('đóng chỉ gỡ khóa của chính phiên mình', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 701, taoUs: '7010' }] });
  const a = await moHoSo({ userDataDir: udd, app: { pid: 701, taoUs: '7010' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  fs.writeFileSync(tepKhoa(udd), JSON.stringify({ phien: 'phien-khac', app: { pid: 702, taoUs: '7020' } }));
  await a.mo.dong();
  assert.equal(JSON.parse(fs.readFileSync(tepKhoa(udd), 'utf8')).phien, 'phien-khac');
});

test('mười lệnh mở cùng lúc gặp CÙNG một khóa dọn sót => đúng một mở được, khóa dọn không bị gỡ nhầm', async (t) => {
  const udd = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd)}.don`, JSON.stringify({ app: { pid: 990, taoUs: '9900' }, the: 'sot' })); // chủ đã chết
  const apps = Array.from({ length: 10 }, (_, i) => ({ pid: 1000 + i, taoUs: `1000${i}` }));
  const g = theGioiGia({ song: apps });
  const kq = await Promise.all(apps.map((app) => moHoSo({ userDataDir: udd, app, ops: g.ops, khoiChayFn: khoiChayGia() })));
  assert.equal(kq.filter((k) => k.mo).length, 1, JSON.stringify(kq.map((k) => (k.mo ? 'mo' : k.tuChoi.hanhDong))));
  assert.ok(!fs.existsSync(`${tepKhoa(udd)}.don`), 'không còn khóa dọn sau khi xong');
  assert.ok(!fs.existsSync(`${tepKhoa(udd)}.don.cuop`), 'không còn khóa cướp');
});

test('khóa cướp: chủ còn sống => chờ rồi "đang mở"; chủ đã chết => giữ khóa + hướng dẫn xóa tay', async (t) => {
  for (const [chuSong, choDoi] of [[true, 'dang-mo'], [false, 'giu-khoa']]) {
    const udd = thuMucMoi(t);
    fs.writeFileSync(`${tepKhoa(udd)}.don`, JSON.stringify({ app: { pid: 990, taoUs: '9900' }, the: 'sot' }));
    fs.writeFileSync(`${tepKhoa(udd)}.don.cuop`, JSON.stringify({ app: { pid: 991, taoUs: '9910' } }));
    const g = theGioiGia({ song: [{ pid: 992, taoUs: '9920' }, ...(chuSong ? [{ pid: 991, taoUs: '9910' }] : [])] });
    const r = await moHoSo({ userDataDir: udd, app: { pid: 992, taoUs: '9920' }, ops: g.ops, khoiChayFn: khoiChayGia() });
    assert.equal(r.tuChoi && r.tuChoi.hanhDong, choDoi, JSON.stringify(r));
    if (!chuSong) assert.ok(/.cuop/.test(r.tuChoi.huongDan));
    assert.ok(fs.existsSync(`${tepKhoa(udd)}.don`), 'không tự gỡ khóa dọn khi chưa giữ được khóa cướp');
  }
});

test('kết thúc đoạn giữ khóa dọn: chỉ gỡ khóa dọn mang đúng thẻ của mình', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 1101, taoUs: '11010' }] });
  // Ngay TRONG đoạn giữ khóa dọn (lúc kiểm lockfile của Chromium), khóa dọn bị thay bằng khóa của lệnh khác (mô phỏng):
  // lúc kết thúc, lệnh này KHÔNG được gỡ khóa dọn không phải của mình.
  const ops = { ...g.ops, chromiumGiuThuMuc(udd2) {
    fs.writeFileSync(`${tepKhoa(udd)}.don`, JSON.stringify({ app: { pid: 1102, taoUs: '11020' }, the: 'cua-lenh-khac' }));
    return g.ops.chromiumGiuThuMuc(udd2);
  } };
  const a = await moHoSo({ userDataDir: udd, app: { pid: 1101, taoUs: '11010' }, ops, khoiChayFn: khoiChayGia() });
  assert.ok(a.mo);
  assert.equal(JSON.parse(fs.readFileSync(`${tepKhoa(udd)}.don`, 'utf8')).the, 'cua-lenh-khac');
  await a.mo.dong();
});

test('danh tính sai định dạng (taoUs là số, không phải chuỗi chữ số) => giữ khóa, không kiểm tiến trình', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { app: { pid: 100, taoUs: 1000 }, troGiup: TRO_GIUP, chromium: CHROMIUM });
  const g = theGioiGia({ song: [] });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 5, taoUs: '5' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  assert.equal(r.tuChoi && r.tuChoi.hanhDong, 'giu-khoa');
});

test('trợ giúp chỉ tạo Chromium SAU khi khóa có cho phép mang danh tính của nó', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 1201, taoUs: '12010' }] });
  const ghiNhan = [];
  const a = await moHoSo({ userDataDir: udd, app: { pid: 1201, taoUs: '12010' }, ops: g.ops, khoiChayFn: khoiChayGia({ ghiNhan }),
    hook: async (ten) => {
      ghiNhan.push(ten);
      if (ten === 'bat-dau') {
        const k = JSON.parse(fs.readFileSync(tepKhoa(udd), 'utf8'));
        assert.equal(k.buoc, 'lay-khoa');
        assert.ok(!('choPhep' in k) && !('troGiup' in k));
      }
    } });
  assert.ok(a.mo);
  assert.ok(ghiNhan.indexOf('tao') > ghiNhan.indexOf('bat-dau'), ghiNhan.join(','));
  await a.mo.dong();
});

test('khởi chạy hỏng (VD Chromium ngoài app chiếm thư mục đúng lúc đó) => KHÔNG mở; xác nhận dọn được => gỡ khóa, không => giữ khóa', async (t) => {
  for (const [dongDuoc, choDoi, conKhoa] of [[true, 'loi-khoi-chay', false], [false, 'giu-khoa', true]]) {
    const udd = thuMucMoi(t);
    // dongDuoc = false: trợ giúp bị dừng nhưng Chromium (danh tính đã biết) vẫn "sống" => không xác nhận được
    const g = theGioiGia({ song: [{ pid: 1301, taoUs: '13010' }, ...(dongDuoc ? [] : [{ pid: 333, taoUs: '3333' }])] });
    const r = await moHoSo({ userDataDir: udd, app: { pid: 1301, taoUs: '13010' }, ops: g.ops, khoiChayFn: khoiChayGia({ loiKhiSanSang: true, dongDuoc }) });
    assert.ok(!r.mo);
    assert.equal(r.tuChoi.hanhDong, choDoi, JSON.stringify(r.tuChoi));
    assert.equal(fs.existsSync(tepKhoa(udd)), conKhoa);
    if (conKhoa) assert.ok(r.tuChoi.huongDan);
  }
});

test('không chạy được trình khởi chạy (ném ngay) => không mở, gỡ khóa của chính mình', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 1401, taoUs: '14010' }] });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 1401, taoUs: '14010' }, ops: g.ops, khoiChayFn: () => { throw new Error('ENOENT'); } });
  assert.equal(r.tuChoi.hanhDong, 'loi-khoi-chay');
  assert.ok(!fs.existsSync(tepKhoa(udd)));
});

test('trợ giúp + Chromium cũ đã thoát nhưng còn tiến trình con (VD tiến trình mạng) không thoát => giữ khóa; không liệt kê được => giữ khóa', async (t) => {
  for (const hd of [{ 300: [{ pid: 301, taoUs: '3010' }] }, { 200: [{ pid: 302, taoUs: '3020' }] }, { 300: null }]) {
    const udd = thuMucMoi(t);
    viet(udd, { app: APP, troGiup: TRO_GIUP, chromium: CHROMIUM });
    xacNhan(udd);
    const r = await xuLyKhoaCu(udd, theGioiGia({ hauDue: hd }).ops);
    assert.equal(r.hanhDong, 'giu-khoa', JSON.stringify(hd));
    assert.ok(fs.existsSync(tepKhoa(udd)));
  }
});

test('khóa đọc lần đầu đã cũ (app ghi cho phép rồi chết ngay sau đó) => dùng bản đọc lại, xử lý trợ giúp cũ', async (t) => {
  const udd = thuMucMoi(t);
  viet(udd, { buoc: 'lay-khoa', app: APP });
  const g = theGioiGia({ song: [TRO_GIUP] });
  const goc = g.ops.trangThai;
  let lan = 0;
  // Lần kiểm app đầu tiên: ngay lúc đó app ghi cho phép (kèm danh tính trợ giúp) rồi chết.
  g.ops.trangThai = (id) => {
    if (id.pid === APP.pid && lan++ === 0) viet(udd, { buoc: 'cho-tao', app: APP, troGiup: TRO_GIUP, choPhep: '200-2000' });
    return goc(id);
  };
  const r = await xuLyKhoaCu(udd, g.ops);
  assert.equal(r.hanhDong, 'giu-khoa', 'trợ giúp cũ (đã được cho phép) còn sống => không được dọn dựa vào bản đọc cũ');
  assert.match(r.lyDo, /trợ giúp cũ/);
});

test('trong lúc khởi chạy, tệp khóa bị thay bằng khóa của phiên khác => không ghi đè, không mở', async (t) => {
  const udd = thuMucMoi(t);
  const g = theGioiGia({ song: [{ pid: 1501, taoUs: '15010' }] });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 1501, taoUs: '15010' }, ops: g.ops, khoiChayFn: khoiChayGia(),
    hook: async (ten) => { if (ten === 'bat-dau') viet(udd, { phien: 'phien-khac', buoc: 'lay-khoa', app: { pid: 1502, taoUs: '15020' } }); } });
  assert.ok(!r.mo);
  assert.equal(JSON.parse(fs.readFileSync(tepKhoa(udd), 'utf8')).phien, 'phien-khac');
});

test('khóa dọn / khóa cướp bị hỏng (rỗng, không phải JSON) => giữ khóa + hướng dẫn, không báo "đang mở" mãi', async (t) => {
  const udd = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd)}.don`, '');
  const g = theGioiGia({ song: [{ pid: 1601, taoUs: '16010' }] });
  const r = await moHoSo({ userDataDir: udd, app: { pid: 1601, taoUs: '16010' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  assert.equal(r.tuChoi && r.tuChoi.hanhDong, 'giu-khoa');
  assert.match(r.tuChoi.huongDan, /.don/);
  const udd2 = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd2)}.don`, JSON.stringify({ app: { pid: 1690, taoUs: '16900' }, the: 'sot' })); // chủ đã chết
  fs.writeFileSync(`${tepKhoa(udd2)}.don.cuop`, '{"app":');
  const r2 = await moHoSo({ userDataDir: udd2, app: { pid: 1601, taoUs: '16010' }, ops: g.ops, khoiChayFn: khoiChayGia() });
  assert.equal(r2.tuChoi && r2.tuChoi.hanhDong, 'giu-khoa');
});

test('mở/đóng không để lại tệp tạm; xác nhận Job rỗng cũ bị gỡ khi lấy khóa', async (t) => {
  const udd = thuMucMoi(t);
  fs.writeFileSync(`${tepKhoa(udd)}.job-rong`, '222-2222'); // xác nhận sót (kể cả trùng danh tính) không được dùng cho phiên mới
  const g = theGioiGia({ song: [{ pid: 1701, taoUs: '17010' }] });
  const a = await moHoSo({ userDataDir: udd, app: { pid: 1701, taoUs: '17010' }, ops: g.ops, khoiChayFn: khoiChayGia(),
    hook: async (ten) => { if (ten === 'lay-khoa') assert.ok(!fs.existsSync(`${tepKhoa(udd)}.job-rong`)); } });
  assert.ok(a.mo);
  await a.mo.dong();
  const thuMuc = require('node:path').dirname(udd);
  assert.deepEqual(fs.readdirSync(thuMuc).filter((x) => x.endsWith('.tam')), []);
});

test('timHauDue: theo PID cha + thời điểm tạo; PID cha bị dùng lại; thời điểm tạo không đọc được => không biết', () => {
  const ds = [
    { pid: 10, ppid: 1, taoUs: '100' },  // gốc (còn sống)
    { pid: 11, ppid: 10, taoUs: '110' }, // con
    { pid: 12, ppid: 11, taoUs: '120' }, // cháu
    { pid: 13, ppid: 10, taoUs: '90' },  // "con" tạo TRƯỚC gốc => không phải con (PID cha trùng tình cờ)
  ];
  assert.deepEqual(timHauDue(ds, { pid: 10, taoUs: '100' }).map((p) => p.pid).sort(), [11, 12]);
  // Gốc đã chết, PID 10 bị tiến trình MỚI (tạo lúc 200) dùng lại: con tạo trước 200 là sót của gốc cũ, sau 200 là của chủ mới.
  const ds2 = [{ pid: 10, ppid: 1, taoUs: '200' }, { pid: 21, ppid: 10, taoUs: '150' }, { pid: 22, ppid: 10, taoUs: '250' }];
  assert.deepEqual(timHauDue(ds2, { pid: 10, taoUs: '100' }).map((p) => p.pid), [21]);
  assert.equal(timHauDue([{ pid: 31, ppid: 10, taoUs: '0' }], { pid: 10, taoUs: '100' }), null);
  assert.equal(timHauDue([{ pid: 10, ppid: 1, taoUs: '0' }], { pid: 10, taoUs: '100' }), null);
  assert.equal(timHauDue(ds, { pid: 10, taoUs: 100 }), null, 'danh tính sai định dạng => không biết');
});
