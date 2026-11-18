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

function defaultRun(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 });
}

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
  run = defaultRun,
} = {}) {
  if (!distDir) throw new Error('probeElectronProcesses: thiếu distDir');

  const win = platform === 'win32';
  const cmd = win ? 'powershell.exe' : 'ps';
  const args = win
    ? ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ExecutablePath)`t$($_.CommandLine)" }']
    : ['-axww', '-o', 'pid=,command='];
  const tool = `${cmd} ${args[0]}`;

  let out;
  try {
    out = run(cmd, args);
  } catch (err) {
    return { state: 'unobservable', processes: [], tool, reason: `không chạy được ${cmd}: ${describeError(err)}` };
  }

  const lines = String(out).split(/\r?\n/).filter((l) => l.trim() !== '');
  // Danh sách phải chứa chính tiến trình kiểm thử, nếu không thì quyền xem đã bị giới hạn
  // và "không thấy Electron" không có nghĩa là Electron đã thoát.
  if (!lines.some((l) => lineHasPid(l, selfPid))) {
    return {
      state: 'unobservable', processes: [], tool,
      reason: `${cmd} chạy được nhưng danh sách không chứa tiến trình hiện tại (pid ${selfPid}); quyền xem tiến trình bị giới hạn`,
    };
  }

  const needle = win ? distDir.toLowerCase() : distDir;
  const processes = lines.filter((l) => (win ? l.toLowerCase() : l).includes(needle));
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
