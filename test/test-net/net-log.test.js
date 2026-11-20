'use strict';

// Kiểm thử bộ đọc nhật ký mạng Chromium (tools/test-net/lib/net-log.js) bằng nhật ký DỰNG theo đúng định dạng CfT 158
// (không dùng nhật ký thật: có URL/địa chỉ thật).

const test = require('node:test');
const assert = require('node:assert/strict');
const { docNetLog, tomTat, yeuCauTheoMa } = require('../../tools/test-net/lib/net-log');

const LOAI = { PROXY_CONFIG_CHANGED: 1, URL_REQUEST_START_JOB: 2, HTTP_STREAM_JOB_CONTROLLER_BOUND: 3, PROXY_RESOLUTION_SERVICE_RESOLVED_PROXY_LIST: 4,
  HTTP_STREAM_JOB_CONTROLLER_PROXY_SERVER_RESOLVED: 5, TCP_CONNECT_ATTEMPT: 6, UDP_CONNECT: 7, HOST_RESOLVER_MANAGER_REQUEST: 8,
  HOST_RESOLVER_SYSTEM_TASK: 9, HOST_RESOLVER_DNS_TASK: 10, DNS_TRANSACTION: 11, HOST_RESOLVER_MANAGER_IPV6_REACHABILITY_CHECK: 12, HOST_RESOLVER_MANAGER_JOB: 13 };
const NGUON = { NONE: 0, URL_REQUEST: 1, HTTP_STREAM_JOB_CONTROLLER: 32, SOCKET: 10, UDP_SOCKET: 11, NETWORK_QUALITY_ESTIMATOR: 12 };
const OFFSET = 1795044827104;
const CAU = 41234;

function dung(suKien, { cut = false, cauHinh = { bypass_list: ['<-loopback>'], single_proxy: [`[127.0.0.1:${CAU}]`] } } = {}) {
  const ev = [
    { type: LOAI.PROXY_CONFIG_CHANGED, source: { id: 1, type: NGUON.NONE }, phase: 0, time: '100', params: { new_config: cauHinh } },
    ...suKien,
  ].map((e) => JSON.stringify(e));
  const dau = `${JSON.stringify({ constants: { logEventTypes: LOAI, logSourceType: NGUON, logEventPhase: { PHASE_BEGIN: 1, PHASE_END: 2, PHASE_NONE: 0 }, timeTickOffset: String(OFFSET), clientInfo: { version: '158.0.8127.36' } } }).slice(0, -1)},\n"events": [\n`;
  const than = ev.map((x) => `${x},\n`).join('');
  return cut ? dau + than : `${dau + than.replace(/,\n$/, '\n')}],\n"polledData": {}}\n`;
}

const yeuCauQuaCau = (id, url, dk, t = 200) => [
  { type: LOAI.URL_REQUEST_START_JOB, source: { id, type: NGUON.URL_REQUEST }, phase: 1, time: String(t), params: { url, method: 'GET' } },
  { type: LOAI.HTTP_STREAM_JOB_CONTROLLER_BOUND, source: { id, type: NGUON.URL_REQUEST }, phase: 0, time: String(t + 1), params: { source_dependency: { id: dk, type: 32 } } },
  { type: LOAI.PROXY_RESOLUTION_SERVICE_RESOLVED_PROXY_LIST, source: { id: dk, type: NGUON.HTTP_STREAM_JOB_CONTROLLER }, phase: 0, time: String(t + 1), params: { proxy_info: `PROXY 127.0.0.1:${CAU}` } },
  { type: LOAI.HTTP_STREAM_JOB_CONTROLLER_PROXY_SERVER_RESOLVED, source: { id: dk, type: NGUON.HTTP_STREAM_JOB_CONTROLLER }, phase: 0, time: String(t + 1), params: { proxy_chain: `[127.0.0.1:${CAU}]` } },
  { type: LOAI.TCP_CONNECT_ATTEMPT, source: { id: dk + 100, type: NGUON.SOCKET }, phase: 0, time: String(t + 2), params: { address: `127.0.0.1:${CAU}` } },
];

test('net-log: tệp đầy đủ — cấu hình đúng, yêu cầu gắn với proxy đã dùng, thời điểm Unix, mọi TCP tới cầu', () => {
  const nl = docNetLog(dung([...yeuCauQuaCau(10, 'http://web.thu.test:8080/t/abc-1', 20), ...yeuCauQuaCau(11, 'http://web.thu.test:8080/t/abc-2', 21, 300)]));
  assert.equal(nl.hopLe, true); assert.equal(nl.catCut, false); assert.equal(nl.phienBan, '158.0.8127.36');
  const t = tomTat(nl, { congCau: CAU });
  assert.equal(t.cauHinhDung, true); assert.equal(t.coDirect, false);
  assert.deepEqual(t.tcpNgoaiCau, []);
  const y = yeuCauTheoMa(t, 'abc-1');
  assert.equal(y.length, 1);
  assert.deepEqual([y[0].danhSach, y[0].chuoi, y[0].t], [[`PROXY 127.0.0.1:${CAU}`], [`[127.0.0.1:${CAU}]`], OFFSET + 200]);
});

test('net-log: phát hiện DIRECT, cấu hình sai (PAC/tự dò/proxy khác), TCP ra ngoài cầu, UDP connect, phân giải tên', () => {
  const ev = [
    ...yeuCauQuaCau(10, 'http://web.thu.test/t/x-1', 20),
    { type: LOAI.PROXY_RESOLUTION_SERVICE_RESOLVED_PROXY_LIST, source: { id: 30, type: NGUON.HTTP_STREAM_JOB_CONTROLLER }, phase: 0, time: '400', params: { proxy_info: `PROXY 127.0.0.1:${CAU};DIRECT` } },
    { type: LOAI.TCP_CONNECT_ATTEMPT, source: { id: 40, type: NGUON.SOCKET }, phase: 0, time: '401', params: { address: '93.184.216.34:443' } },
    { type: LOAI.UDP_CONNECT, source: { id: 41, type: NGUON.UDP_SOCKET }, phase: 1, time: '402', params: { address: '[2001:4860:4860::8888]:443' } },
    { type: LOAI.HOST_RESOLVER_MANAGER_REQUEST, source: { id: 42, type: NGUON.NETWORK_QUALITY_ESTIMATOR }, phase: 1, time: '403', params: { host: 'https://www.example.com' } },
    { type: LOAI.HOST_RESOLVER_MANAGER_REQUEST, source: { id: 42, type: NGUON.NETWORK_QUALITY_ESTIMATOR }, phase: 2, time: '404', params: { net_error: -105 } },
  ];
  const t = tomTat(docNetLog(dung(ev)), { congCau: CAU });
  assert.equal(t.coDirect, true);
  assert.deepEqual(t.tcpNgoaiCau.map((x) => x.diaChi), ['93.184.216.34:443']);
  assert.deepEqual(t.udp.map((x) => [x.ip, x.cong]), [['2001:4860:4860::8888', 443]]);
  assert.deepEqual(t.phanGiai.map((x) => [x.host, x.netError, x.ms]), [['https://www.example.com', -105, 1]]);
  for (const cauHinh of [
    { bypass_list: ['<-loopback>'], single_proxy: [`[127.0.0.1:${CAU}]`], pac_url: 'http://x/p.pac' },
    { auto_detect: true },
    { bypass_list: ['<-loopback>'], single_proxy: ['[127.0.0.1:9]'] },
    { bypass_list: [], single_proxy: [`[127.0.0.1:${CAU}]`] },
    { bypass_list: ['<-loopback>'], single_proxy: [`[127.0.0.1:${CAU}]`, '[direct://]'] },
  ]) assert.equal(tomTat(docNetLog(dung([], { cauHinh })), { congCau: CAU }).cauHinhDung, false, JSON.stringify(cauHinh));
  assert.equal(tomTat(docNetLog(dung([])), { congCau: CAU + 1 }).cauHinhDung, false, 'sai cổng cầu');
});

test('net-log: tệp cụt (trình duyệt bị dừng) — đọc từng dòng, đánh dấu cụt, đếm dòng ghi dở; rác => không hợp lệ', () => {
  const day = dung(yeuCauQuaCau(10, 'http://web.thu.test/t/c-1', 20), { cut: true });
  const nl = docNetLog(`${day}{"type":6,"source":{"id":9`); // dòng cuối ghi dở
  assert.equal(nl.hopLe, true); assert.equal(nl.catCut, true); assert.equal(nl.dongHong, 1);
  assert.equal(yeuCauTheoMa(tomTat(nl, { congCau: CAU }), 'c-1').length, 1);
  // Có phần kết "]" nhưng JSON tổng hỏng (VD rác chen giữa) => đánh dấu HỎNG, không coi là tệp đủ
  const hong = dung(yeuCauQuaCau(10, 'http://web.thu.test/t/h-1', 20)).replace('],\n"polledData"', '],\n@@rac@@ "polledData"');
  const nh = docNetLog(hong);
  assert.equal(nh.catCut, false); assert.equal(nh.jsonHong, true);
  assert.equal(tomTat(nh, { congCau: CAU }).jsonHong, true);
  // Sự kiện có thời điểm hỏng: đếm là dòng hỏng (không lặng lẽ bỏ qua)
  const tgHong = docNetLog(dung([{ type: LOAI.TCP_CONNECT_ATTEMPT, source: { id: 5, type: NGUON.SOCKET }, phase: 0, time: 'abc', params: { address: '1.2.3.4:443' } }]));
  assert.equal(tgHong.dongHong, 1);
  for (const t of [true, ' ', '', null]) {
    const x = docNetLog(dung([{ type: LOAI.TCP_CONNECT_ATTEMPT, source: { id: 5, type: NGUON.SOCKET }, phase: 0, time: t, params: { address: '1.2.3.4:443' } }]));
    assert.equal(x.dongHong, 1, `time=${JSON.stringify(t)}`);
  }
  const offHong = dung([]).replace(`"timeTickOffset":"${OFFSET}"`, '"timeTickOffset":null');
  assert.equal(docNetLog(offHong).hopLe, false, 'timeTickOffset null');
  assert.equal(docNetLog('khong phai json').hopLe, false);
  assert.equal(docNetLog('{"constants":{},\n"events": [\n').hopLe, false);
});

test('net-log: đếm tác vụ tra tên NGƯỢC — chỉ bỏ loại vô hại; loại tra tên khác và loại lạ đều tính; thiếu danh mục ⇒ không biết', () => {
  const yc = (t) => ({ type: LOAI.HOST_RESOLVER_MANAGER_REQUEST, source: { id: 50, type: NGUON.NONE }, phase: 1, time: String(t), params: { host: 'https://www.google.com' } });
  const ip6 = { type: LOAI.HOST_RESOLVER_MANAGER_IPV6_REACHABILITY_CHECK, source: { id: 50, type: NGUON.NONE }, phase: 0, time: '301', params: {} };
  assert.equal(tomTat(docNetLog(dung([yc(300), ip6])), { congCau: CAU }).tacVuTraTen, 0);
  const job = { type: LOAI.HOST_RESOLVER_MANAGER_JOB, source: { id: 51, type: NGUON.NONE }, phase: 1, time: '302', params: {} };
  assert.equal(tomTat(docNetLog(dung([yc(300), job])), { congCau: CAU }).tacVuTraTen, 1, 'job tra tên: tính');
  const la = { type: 999, source: { id: 52, type: NGUON.NONE }, phase: 0, time: '303', params: {} };
  assert.equal(tomTat(docNetLog(dung([yc(300), la])), { congCau: CAU }).tacVuTraTen, 1, 'loại sự kiện lạ: tính');
  const thieu = dung([yc(300)]).replace('"HOST_RESOLVER_SYSTEM_TASK":9,', '');
  assert.equal(tomTat(docNetLog(thieu), { congCau: CAU }).tacVuTraTen, undefined, 'danh mục thiếu loại tra tên: không đếm được');
});

test('net-log: bộ đếm tra tên chỉ dùng với phiên bản Chromium đã kiểm danh mục — phiên bản khác ⇒ không đếm (nghiêm)', () => {
  const yc = { type: LOAI.HOST_RESOLVER_MANAGER_REQUEST, source: { id: 50, type: NGUON.NONE }, phase: 1, time: '300', params: { host: 'https://www.google.com' } };
  assert.equal(tomTat(docNetLog(dung([yc])), { congCau: CAU }).tacVuTraTen, 0);
  const khac = dung([yc]).replace('"version":"158.0.8127.36"', '"version":"159.0.1.1"');
  assert.equal(tomTat(docNetLog(khac), { congCau: CAU }).tacVuTraTen, undefined);
});
