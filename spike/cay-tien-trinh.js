'use strict';

// M2 B3 — MÃ THỬ NGHIỆM: cây tiến trình và socket đang nghe của cây đó (Windows, qua PowerShell/CIM; chỉ đọc).
// Dùng để kiểm (1) không có cổng TCP debug nào được mở, (2) sau khi đóng không còn tiến trình sót.

const { execFileSync } = require('node:child_process');

function chayPs(script) {
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`],
    { encoding: 'utf8', timeout: 30_000, windowsHide: true });
}

// -> [{ pid, ppid, ten, taoLuc (ms epoch), taoUs (chuỗi: micro giây từ 1601, cùng đơn vị trợ giúp Job dùng làm danh tính) }]
function danhSachTienTrinh() {
  const out = chayPs('Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 })" }');
  return out.split(/\r?\n/).filter(Boolean).map((l) => {
    const [pid, ppid, ten, ft] = l.split('\t');
    const ftB = /^[0-9]+$/.test(ft) ? BigInt(ft) : 0n;
    // FILETIME (100 ns từ 1601) -> ms Unix: (ft - 116444736000000000) / 10000
    const taoLuc = ftB ? Number((ftB - 116444736000000000n) / 10000n) : 0;
    return { pid: Number(pid), ppid: Number(ppid), ten, taoLuc, taoUs: ftB ? (ftB / 10n).toString() : '0' };
  });
}

// Cây con của gốc (kể cả gốc). Ràng buộc thời điểm tạo: con phải tạo SAU cha (chống PID bị dùng lại).
function cayCon(goc, ds = danhSachTienTrinh()) {
  const theoPid = new Map(ds.map((p) => [p.pid, p]));
  const g = theoPid.get(goc);
  if (!g) return [];
  const kq = [g];
  for (let i = 0; i < kq.length; i += 1) {
    const cha = kq[i];
    for (const p of ds) if (p.ppid === cha.pid && p.pid !== cha.pid && p.taoLuc >= cha.taoLuc) kq.push(p);
  }
  return kq;
}

// Socket TCP đang nghe (mọi địa chỉ) và cổng UDP mở của các PID cho trước.
function socketCuaPid(pids) {
  if (!pids.length) return { tcpNghe: [], udp: [] };
  const ds = pids.join(',');
  // -ErrorAction Stop: truy vấn lỗi phải thành LỖI (ném), không được trông giống "không có socket nào" (đạt giả).
  // Get-NetTCPConnection không có kết nối nào khớp => lỗi "No matching..." => coi là danh sách rỗng hợp lệ.
  const out = chayPs(`$ErrorActionPreference='Stop'; $p = @(${ds}); `
    + 'try { $t = @(Get-NetTCPConnection -State Listen) } catch { if ($_.CategoryInfo.Category -eq "ObjectNotFound") { $t = @() } else { throw } }; '
    + '$t | Where-Object { $p -contains $_.OwningProcess } | ForEach-Object { "T`t$($_.OwningProcess)`t$($_.LocalAddress)`t$($_.LocalPort)" }; '
    + 'try { $u = @(Get-NetUDPEndpoint) } catch { if ($_.CategoryInfo.Category -eq "ObjectNotFound") { $u = @() } else { throw } }; '
    + '$u | Where-Object { $p -contains $_.OwningProcess } | ForEach-Object { "U`t$($_.OwningProcess)`t$($_.LocalAddress)`t$($_.LocalPort)" }; '
    + '"OK"');
  if (!/(^|\n)OK\s*$/.test(out)) throw new Error('cay-tien-trinh: truy vấn socket không hoàn tất');
  const tcpNghe = [];
  const udp = [];
  for (const l of out.split(/\r?\n/).filter(Boolean)) {
    const [k, pid, diaChi, cong] = l.split('\t');
    if (k === 'T') tcpNghe.push({ pid: Number(pid), diaChi, cong: Number(cong) });
    else if (k === 'U') udp.push({ pid: Number(pid), diaChi, cong: Number(cong) });
  }
  return { tcpNghe, udp };
}

// Danh tính của chính tiến trình này: { pid, taoUs } (dùng để trợ giúp Job kiểm app gọi nó).
function danhTinhToi() {
  const p = danhSachTienTrinh().find((x) => x.pid === process.pid);
  if (!p || p.taoUs === '0') throw new Error('cay-tien-trinh: không đọc được danh tính của chính mình');
  return { pid: p.pid, taoUs: p.taoUs };
}

module.exports = { danhSachTienTrinh, cayCon, socketCuaPid, danhTinhToi };
