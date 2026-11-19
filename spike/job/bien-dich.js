'use strict';

// Biên dịch spike/job/no1td-job.cs bằng trình biên dịch C# có sẵn trong Windows (.NET Framework 4, csc.exe) — không thêm gói.
// Đầu ra: .spike-data/bin/no1td-job.exe (không lên git). Biên dịch lại khi mã nguồn mới hơn tệp exe.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const NGUON = path.join(__dirname, 'no1td-job.cs');
const DICH = path.resolve(__dirname, '..', '..', '.spike-data', 'bin', 'no1td-job.exe');
const CSC = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

function bienDich() {
  if (process.platform !== 'win32') throw new Error('no1td-job chỉ dành cho Windows');
  if (fs.existsSync(DICH) && fs.statSync(DICH).mtimeMs >= fs.statSync(NGUON).mtimeMs) return DICH;
  if (!fs.existsSync(CSC)) throw new Error(`không thấy trình biên dịch C# ${CSC}`);
  fs.mkdirSync(path.dirname(DICH), { recursive: true });
  execFileSync(CSC, ['/nologo', '/optimize+', '/platform:x64', '/target:exe', `/out:${DICH}`, NGUON], { stdio: 'pipe', windowsHide: true });
  return DICH;
}

if (require.main === module) console.log(bienDich());

module.exports = { bienDich, DICH };
