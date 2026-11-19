'use strict';

// Quan sát tiến trình Electron của bản cài này (kể cả helper/GPU/renderer).
//
// Kết quả có BA trạng thái, không gộp lỗi vào "đang chạy":
//   'clear'        : quan sát được danh sách tiến trình, không có tiến trình nào chạy từ distDir.
//   'running'      : quan sát được, có ít nhất một tiến trình chạy từ distDir.
//   'unobservable' : môi trường không cho xem danh sách tiến trình (vd. `ps` bị EPERM
//                    trong sandbox), hoặc danh sách bị giới hạn (không thấy chính tiến
//                    trình đang chạy kiểm thử). KHÔNG kết luận được gì về helper.
//
// `run(cmd, args)` được tiêm vào để kiểm thử thuần Node; mặc định là execFileSync.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

function defaultRun(cmd, args, env) {
  return execFileSync(cmd, args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, env: env ? { ...process.env, ...env } : process.env,
  });
}

// Windows: so khớp đường dẫn NGAY TRONG PowerShell. distDir và tên tệp chạy đi vào qua biến môi trường
// (Unicode, không qua bảng mã console); kết luận chỉ dựa vào các cột số => lỗi mã hóa không làm sai kết luận.
// Dòng đầu "DIST\t<mã ký tự UTF-16, cách nhau dấu phẩy>": distDir PowerShell nhận được, phải trùng từng ký tự.
// Mỗi tiến trình: "<pid>\t<cờ>\t<đường dẫn, chỉ để hiển thị>", cờ:
//   1 = tệp chạy nằm trong distDir (đúng ranh giới thư mục: "<distDir>\…", không khớp "dist-old");
//   ? = trùng tên tệp chạy của Electron nhưng không đọc được đường dẫn => không kết luận được;
//   0 = không phải.
const WIN_PROBE_ENV = 'NO1TD_PROBE_DIST';
const WIN_PROBE_EXE_ENV = 'NO1TD_PROBE_EXE';
const WIN_PROBE_SCRIPT = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  `$d = $env:${WIN_PROBE_ENV}`,
  `$exe = $env:${WIN_PROBE_EXE_ENV}`,
  '"DIST`t$(($d.ToCharArray() | ForEach-Object { [int]$_ }) -join \',\')"',
  '$prefix = $d + [IO.Path]::DirectorySeparatorChar',
  'Get-CimInstance Win32_Process | ForEach-Object {',
  '  $p = $_.ExecutablePath',
  '  $flag = if ($p) { if ($p.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { 1 } else { 0 } }',
  '          elseif ($_.Name -and $_.Name.Equals($exe, [StringComparison]::OrdinalIgnoreCase)) { \'?\' } else { 0 }',
  '  "$($_.ProcessId)`t$flag`t$p"',
  '}',
].join('\n');

const charCodes = (s) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)).join(',');

function describeError(err) {
  const parts = [];
  if (err && err.code) parts.push(String(err.code));
  if (err && typeof err.status === 'number') parts.push(`exit ${err.status}`);
  if (err && err.signal) parts.push(String(err.signal));
  const stderr = err && err.stderr ? String(err.stderr).trim().split('\n')[0] : '';
  const msg = stderr || (err && err.message ? String(err.message).split('\n')[0] : String(err));
  return parts.length ? `${parts.join(', ')}: ${msg}` : msg;
}

// Dòng có dạng "<pid> <phần còn lại>" (ps) hoặc "<pid>\t<đường dẫn>" (PowerShell).
function lineHasPid(line, pid) {
  const m = /^\s*(\d+)\s/.exec(line);
  return m !== null && Number(m[1]) === pid;
}

function probeElectronProcesses({
  distDir,
  platform = process.platform,
  selfPid = process.pid,
  exeName = 'electron.exe', // Windows: tên tệp chạy của Electron và mọi helper
  run = defaultRun,
  realpath = platform === process.platform ? fs.realpathSync.native : null, // tiêm được khi kiểm thử
} = {}) {
  if (!distDir) throw new Error('probeElectronProcesses: thiếu distDir');

  const win = platform === 'win32';
  const cmd = win ? 'powershell.exe' : 'ps';
  const args = win ? ['-NoProfile', '-Command', WIN_PROBE_SCRIPT] : ['-axww', '-o', 'pid=,command='];
  const tool = `${cmd} ${args[0]}`;
  // Windows: đường dẫn thật (giải junction/symlink, tên 8.3 -> tên dài, như ExecutablePath Windows trả về),
  // không có "\" ở cuối (ranh giới thư mục do script thêm vào). Không giải được thì dùng nguyên dạng.
  let winDist = null;
  if (win) {
    winDist = distDir.replace(/\//g, '\\');
    if (realpath) { try { winDist = realpath(winDist); } catch { /* giữ nguyên */ } }
    winDist = winDist.replace(/\\+$/, '');
  }

  let out;
  try {
    out = run(cmd, args, win ? { [WIN_PROBE_ENV]: winDist, [WIN_PROBE_EXE_ENV]: exeName } : undefined);
  } catch (err) {
    return { state: 'unobservable', processes: [], tool, reason: `không chạy được ${cmd}: ${describeError(err)}` };
  }

  let lines = String(out).split(/\r?\n/).filter((l) => l.trim() !== '');
  if (win) {
    // PowerShell phải nhận đúng từng ký tự của distDir; sai thì mọi dòng "không khớp" đều vô nghĩa.
    const got = /^DIST\t([\d,]*)$/.exec(lines[0] || '');
    if (!got || got[1] !== charCodes(winDist)) {
      return { state: 'unobservable', processes: [], tool,
        reason: 'PowerShell không nhận đúng thư mục cần tìm (nội dung biến môi trường khác distDir)' };
    }
    lines = lines.slice(1);
  }
  // Danh sách phải chứa chính tiến trình kiểm thử, nếu không thì quyền xem đã bị giới hạn
  // và "không thấy Electron" không có nghĩa là Electron đã thoát.
  if (!lines.some((l) => lineHasPid(l, selfPid))) {
    return {
      state: 'unobservable', processes: [], tool,
      reason: `${cmd} chạy được nhưng danh sách không chứa tiến trình hiện tại (pid ${selfPid}); quyền xem tiến trình bị giới hạn`,
    };
  }

  // Windows: dùng cờ do PowerShell tính (cột 2), không so chuỗi đường dẫn ở phía Node.
  if (win) {
    const unknown = lines.filter((l) => l.split('\t')[1] === '?');
    if (unknown.length) {
      return { state: 'unobservable', processes: unknown, tool,
        reason: `có ${unknown.length} tiến trình ${exeName} không đọc được đường dẫn; không xác định được có thuộc bản cài này không` };
    }
  }
  const processes = win
    ? lines.filter((l) => l.split('\t')[1] === '1')
    : lines.filter((l) => l.includes(distDir));
  return { state: processes.length ? 'running' : 'clear', processes, tool, reason: null };
}

// Chờ tới khi không còn tiến trình nào. Trả về ngay nếu không quan sát được
// (chờ thêm cũng không đổi được gì).
async function waitForElectronExit(opts, { timeoutMs = 10_000, intervalMs = 250 } = {}) {
  const end = Date.now() + timeoutMs;
  let probe = probeElectronProcesses(opts);
  while (probe.state === 'running' && Date.now() < end) {
    await new Promise((r) => setTimeout(r, intervalMs));
    probe = probeElectronProcesses(opts);
  }
  return probe;
}

module.exports = { probeElectronProcesses, waitForElectronExit };
