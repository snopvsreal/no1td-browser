# no1td Browser — chuẩn bị và kiểm tra máy Windows (M2 bước B1).
#
# Cách chạy (từ thư mục dự án, PowerShell thường, KHÔNG cần quyền quản trị):
#   powershell -ExecutionPolicy Bypass -File scripts\cai-dat-windows.ps1 -KiemThu     # đầy đủ cho B1 (khuyên dùng)
#   powershell -ExecutionPolicy Bypass -File scripts\cai-dat-windows.ps1              # kiểm tra + cài, chưa kiểm thử
#   powershell -ExecutionPolicy Bypass -File scripts\cai-dat-windows.ps1 -ChiKiemTra  # không cài gì
# (-ExecutionPolicy Bypass chỉ áp cho tiến trình PowerShell của lần chạy này, không đổi thiết lập Windows.)
#
# KHÔNG làm: cài phần mềm hệ thống, đổi thiết lập Windows / tường lửa / mạng / biến môi trường của Windows,
# cần mật khẩu hay quyền quản trị.
# CÓ ghi (đều là dữ liệu của dự án hoặc bộ nhớ đệm, xóa được):
#   - thư mục dự án: node_modules\ (npm ci xóa và tạo lại), .spike-data\may-windows.json (mọi chế độ, kể cả
#     -ChiKiemTra), .test-data\ (khi -KiemThu);
#   - bộ nhớ đệm npm và Electron trong thư mục người dùng (%LOCALAPPDATA%), thư mục tạm của Windows (kiểm thử).
# Các bước:
#   1. đọc cấu hình máy, kiểm tra công cụ (Node, Git, GitHub CLI, Codex), độ dài đường dẫn dự án;
#   2. cài gói dự án (npm ci theo package-lock.json), tải Electron đúng phiên bản ghim — trình cài của Electron
#      kiểm SHA-256 theo checksums.json nằm trong gói npm đã ghim (không phải xác minh chữ ký độc lập);
#   3. (-KiemThu) chạy npm test, test:electron --require-process-check, check:electron-sqlite;
#   4. ghi báo cáo vào .spike-data\may-windows.json (không lên git: có tên máy, tài khoản, địa chỉ mạng) và in
#      dòng cấu hình không có tên máy/tài khoản/địa chỉ mạng để chép vào kế hoạch M2 mục 4.2.
#
# Kết luận và mã thoát:
#   0 + "ĐẠT B1"            : đủ điều kiện và ĐÃ chạy kiểm thử, tất cả đạt (chỉ có với -KiemThu);
#   3 + "SẴN SÀNG, CHƯA KIỂM THỬ": đủ điều kiện nhưng không chạy kiểm thử (thiếu -KiemThu) — CHƯA phải B1 đạt;
#   1 = thiếu công cụ / Electron / đường dẫn quá dài / cài gói lỗi;  2 = kiểm thử không đạt.
# Các mục chưa xác định được (nguồn điện, loại mạng, RAM lắp đặt) in [CHÚ Ý] để chủ dự án tự xác nhận, không đoán.

[CmdletBinding()]
param(
  [switch]$KiemThu,
  [switch]$ChiKiemTra
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$NodeToiThieu = [version]'22.13.0'
$ElectronGhim = '45.3.3'
$Goc = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Goc

$thieu = New-Object System.Collections.Generic.List[string]
$canhBao = New-Object System.Collections.Generic.List[string]
function Dat([string]$m) { Write-Host "  [ĐẠT]  $m" -ForegroundColor Green }
function Thieu([string]$m) { Write-Host "  [THIẾU] $m" -ForegroundColor Red; $thieu.Add($m) }
function CanhBao([string]$m) { Write-Host "  [CHÚ Ý] $m" -ForegroundColor Yellow; $canhBao.Add($m) }
function Muc([string]$m) { Write-Host ''; Write-Host "== $m ==" -ForegroundColor Cyan }

# Chạy một lệnh ngoài, trả về @{ Ok; Out } — không ném lỗi khi lệnh không có hoặc thoát mã khác 0.
function Chay([string]$exe, [string[]]$args2) {
  # PowerShell 5.1: với 'Stop', dòng stderr của chương trình ngoài (vd. gh auth status) thành lỗi dừng.
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $exe @args2 2>&1 | ForEach-Object { "$_" }
    return @{ Ok = ($LASTEXITCODE -eq 0); Out = ($out -join "`n").Trim() }
  } catch {
    return @{ Ok = $false; Out = "$_" }
  }
}

# ---------------------------------------------------------------- 1. Máy
Muc 'Cấu hình máy'
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
# N theo RAM LẮP ĐẶT (tổng dung lượng thanh RAM, đúng như "16 GB" ghi trên máy), so bằng byte, không làm tròn.
# TotalPhysicalMemory là RAM Windows dùng được (thấp hơn do card đồ họa/phần cứng giữ), chỉ để hiển thị.
# Không đọc được thanh RAM => N CHƯA XÁC ĐỊNH (không đoán từ RAM dùng được: máy 16 GB chỉ "dùng được" ~15,8 GB).
$thanhRam = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue)
$ramLapByte = ($thanhRam | Measure-Object -Property Capacity -Sum).Sum
$ramDungDuocGB = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
if ($ramLapByte) {
  $ramGB = [math]::Round($ramLapByte / 1GB, 1)
  $ramMoTa = "$ramGB GB lắp đặt ($($thanhRam.Count) thanh)"
  $N = if ($ramLapByte -ge 16GB) { 30 } else { 15 }
} else {
  $ramGB = $null
  $ramMoTa = "chưa xác định RAM lắp đặt (Windows dùng được $ramDungDuocGB GB)"
  $N = $null
}
$oDiaDuAn = (Get-Item -LiteralPath $Goc).PSDrive
$trongGB = [math]::Round($oDiaDuAn.Free / 1GB, 1)
$dia = @(Get-PhysicalDisk | ForEach-Object { '{0} {1} {2:N0} GB' -f $_.FriendlyName, $_.MediaType, ($_.Size / 1GB) })
Write-Host "  Máy:      $($cs.Manufacturer) $($cs.Model)"
Write-Host "  CPU:      $($cpu.Name.Trim()) — $($cpu.NumberOfCores) nhân / $($cpu.NumberOfLogicalProcessors) luồng"
$nMoTa = if ($null -ne $N) { "N = $N" } else { 'N chưa xác định' }
Write-Host "  RAM:      $ramMoTa, Windows dùng được $ramDungDuocGB GB  =>  $nMoTa hồ sơ đồng thời (kế hoạch M2 mục 4.2: N = 30 nếu ≥ 16 GB lắp đặt, N = 15 nếu < 16 GB)"
if ($null -eq $N) { CanhBao 'Không đọc được thanh RAM — xem "Installed RAM" ở Settings → System → About và báo Claude để chọn N' }
Write-Host "  Windows:  $($os.Caption) $($os.Version) (build $($os.BuildNumber)), $($os.OSArchitecture)"
Write-Host "  Ổ đĩa:    $($dia -join '; ')"
Write-Host "  Ổ dự án:  $($oDiaDuAn.Name): còn trống $trongGB GB"
if ($os.OSArchitecture -notmatch '64') { Thieu 'Cần Windows 64-bit' }
if ($trongGB -lt 10) { CanhBao "Ổ $($oDiaDuAn.Name): chỉ còn $trongGB GB (nên ≥ 10 GB cho Chromium thử và dữ liệu hồ sơ)" }

# Nguồn điện (điều kiện đo: cắm sạc)
$pin = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)
if ($pin.Count -eq 0) {
  $nguon = 'chưa xác định (Windows không thấy pin)'
  CanhBao 'Nguồn điện: Windows không thấy pin nên không biết máy đang cắm điện hay không — bạn tự kiểm máy đang cắm điện khi đo'
}
else {
  # Win32_Battery.BatteryStatus: 2 = có điện lưới (AC), 6–9 = đang sạc; 1 = đang xả, 4/5 = pin yếu/rất yếu.
  # Mã khác (3 đầy, 10 không xác định, 11 sạc một phần…) không nói rõ có điện lưới hay không => chưa xác định.
  $ma = @($pin | ForEach-Object { [int]$_.BatteryStatus })
  if ($ma | Where-Object { $_ -eq 2 -or ($_ -ge 6 -and $_ -le 9) }) { $nguon = 'đang cắm điện'; Dat "Nguồn: đang cắm điện (mã pin $($ma -join ','))" }
  elseif ($ma | Where-Object { $_ -in 1, 4, 5 }) { $nguon = 'đang chạy pin'; CanhBao "Đang chạy bằng pin (mã $($ma -join ',')) — khi đo hiệu năng (B5) phải cắm điện" }
  else { $nguon = "chưa xác định (mã pin $($ma -join ','))"; CanhBao "Nguồn điện chưa xác định (mã pin $($ma -join ',')) — bạn tự kiểm máy đang cắm điện khi đo" }
}

# Mạng (điều kiện đo: mạng dây nếu có; ghi lại)
$card = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up')
$coDay = @($card | Where-Object { $_.PhysicalMediaType -match '802\.3' -or ($_.InterfaceDescription -match 'Ethernet|GbE|Realtek PCIe' -and $_.InterfaceDescription -notmatch 'Wi-?Fi|Wireless') })
$mang = @($card | ForEach-Object { "$($_.Name): $($_.InterfaceDescription) ($($_.LinkSpeed))" })
foreach ($m in $mang) { Write-Host "  Mạng:     $m" }
$coWifi = @($card | Where-Object { $_.PhysicalMediaType -match '802\.11|Native 802\.11|Wireless' -or $_.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|802\.11' })
# Chỉ gọi tên loại kết nối khi nhận ra được; còn lại "chưa xác định" (VD chỉ có card ảo/VPN) để bạn tự xác nhận.
$kieuMang = if ($coDay.Count -gt 0) { 'có mạng dây' } elseif ($coWifi.Count -gt 0) { 'Wi-Fi, không có mạng dây' } else { 'chưa xác định loại kết nối' }
if ($card.Count -eq 0) { Thieu 'Không có card mạng nào đang kết nối' }
elseif ($coDay.Count -eq 0 -and $coWifi.Count -gt 0) { CanhBao 'Đang dùng Wi-Fi, không nhận ra mạng dây — được phép, nhưng ghi vào kết quả đo' }
elseif ($coDay.Count -eq 0) { CanhBao 'Không nhận ra loại kết nối mạng (xem các dòng "Mạng" ở trên) — bạn tự xác nhận máy đang dùng mạng dây hay Wi-Fi' }
$diaChi = @(Get-NetIPAddress -ErrorAction SilentlyContinue |
  Where-Object { $_.InterfaceIndex -in $card.ifIndex -and $_.PrefixOrigin -ne 'WellKnown' -and $_.IPAddress -notmatch '^(fe80|169\.254)' } |
  ForEach-Object { "$($_.IPAddress) ($($_.InterfaceAlias))" })

# Quyền quản trị (cần ở B2+ cho ghi nhận gói tin; bước này không dùng)
$tenToi = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$nhomAdmin = @(Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction SilentlyContinue | ForEach-Object Name)
if ($nhomAdmin -contains $tenToi) { Dat "Tài khoản $tenToi thuộc nhóm Administrators (dùng ở B2+, bạn tự nhập/chấp nhận UAC)" }
else { CanhBao "Tài khoản $tenToi không thuộc nhóm Administrators — từ B2 cần quyền quản trị để ghi nhận gói tin" }

# ---------------------------------------------------------------- 2. Công cụ
Muc 'Công cụ'
$node = Chay 'node' @('--version')
$nodeVer = $null
if ($node.Ok -and $node.Out -match '^v(\d+\.\d+\.\d+)') {
  $nodeVer = [version]$Matches[1]
  if ($nodeVer -ge $NodeToiThieu) { Dat "Node.js $($node.Out)" } else { Thieu "Node.js $($node.Out) — cần ≥ $NodeToiThieu (tải bản LTS ở nodejs.org)" }
} else { Thieu 'Không có Node.js — tải bản LTS ở https://nodejs.org (≥ 22.13)' }
$npm = Chay 'npm' @('--version')
if ($npm.Ok) { Dat "npm $($npm.Out)" } else { Thieu 'Không chạy được npm (đi kèm Node.js)' }
$git = Chay 'git' @('--version')
if ($git.Ok) { Dat $git.Out } else { Thieu 'Không có Git — https://git-scm.com/download/win' }
$gh = Chay 'gh' @('auth', 'status')
if ($gh.Ok) {
  $acc = if ($gh.Out -match 'account (\S+)') { $Matches[1] } else { '?' }
  Dat "GitHub CLI đã đăng nhập (tài khoản $acc)"
} elseif ((Chay 'gh' @('--version')).Ok) { CanhBao 'GitHub CLI chưa đăng nhập — chạy: gh auth login' }
else { CanhBao 'Không có GitHub CLI — https://cli.github.com (cần để đẩy nhánh)' }
$codex = Chay 'codex' @('--version')
if ($codex.Ok) { Dat "Codex CLI $($codex.Out) — nhớ thêm -c 'windows.sandbox=""unelevated""' khi chạy chế độ chỉ đọc" }
else { CanhBao 'Không có Codex CLI — cần cho bước kiểm tra độc lập (npm install -g @openai/codex, rồi codex login)' }
# Chromium trên Windows không ghi được tệp có đường dẫn ~250 ký tự (MAX_PATH). Kiểm thử tạo thêm ~150 ký tự
# thư mục con dưới dự án (đo 19/11/2026: thư mục dự án 101 ký tự => IndexedDB lỗi; 26 và 35 ký tự => chạy được; 80 là ngưỡng thận trọng).
if ($Goc.Length -gt 80) {
  Thieu "Đường dẫn thư mục dự án dài $($Goc.Length) ký tự (tối đa 80): $Goc — chuyển dự án lên chỗ ngắn hơn, VD C:\no1td-browser hoặc Desktop"
} else { Dat "Đường dẫn dự án $($Goc.Length) ký tự (≤ 80)" }
$duongDanLa = $Goc -match '[^\x00-\x7F]'
if ($duongDanLa) { CanhBao "Đường dẫn dự án có ký tự ngoài ASCII: $Goc (được hỗ trợ, nhưng ghi lại)" }

# ---------------------------------------------------------------- 3. Gói dự án
Muc 'Gói của dự án'
$electronExe = Join-Path $Goc 'node_modules\electron\dist\electron.exe'
if ($ChiKiemTra) {
  Write-Host '  (-ChiKiemTra: không cài gì)'
} elseif ($thieu.Count -eq 0) {
  Write-Host '  npm ci (cài đúng phiên bản theo package-lock.json)...'
  & npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { Thieu 'npm ci thất bại' }
  # Electron 45 không tự tải chương trình khi npm ci (gói không có lệnh cài); tải ở đây.
  # install.js của Electron đối chiếu mã băm với checksums.json trong gói đã ghim.
  if ($thieu.Count -eq 0 -and -not (Test-Path -LiteralPath $electronExe)) {
    # Buộc dùng checksums.json trong gói đã ghim: các biến này (nếu có) làm trình cài lấy mã băm từ mạng
    # hoặc bỏ kiểm. Chỉ xóa trong tiến trình này, không đổi biến môi trường của Windows.
    foreach ($bien in 'electron_use_remote_checksums', 'npm_config_electron_use_remote_checksums',
                      'ELECTRON_SKIP_BINARY_DOWNLOAD', 'npm_config_electron_skip_binary_download') {
      Remove-Item -LiteralPath "Env:$bien" -ErrorAction SilentlyContinue
    }
    Write-Host "  Tải Electron $ElectronGhim (kiểm mã băm theo checksums.json)..."
    & node (Join-Path $Goc 'node_modules\electron\install.js')
    if ($LASTEXITCODE -ne 0) { Thieu 'Tải Electron thất bại' }
  }
} else {
  Write-Host '  Bỏ qua cài gói vì còn mục [THIẾU] ở trên.'
}
$electronVer = $null
if (Test-Path -LiteralPath $electronExe) {
  $electronVer = (Get-Item -LiteralPath $electronExe).VersionInfo.ProductVersion
  if ($electronVer -eq $ElectronGhim) { Dat "Electron $electronVer ($electronExe)" }
  else { Thieu "Electron $electronVer khác phiên bản ghim $ElectronGhim" }
} elseif (-not $ChiKiemTra) { Thieu 'Chưa có node_modules\electron\dist\electron.exe' }
else { Thieu 'Chưa có Electron — chạy lại không có -ChiKiemTra để cài' }

# ---------------------------------------------------------------- 4. Kiểm thử
$ketQuaKiemThu = $null
if ($KiemThu) {
  Muc 'Kiểm thử'
  if ($thieu.Count -gt 0) {
    Write-Host '  Bỏ qua vì còn mục THIẾU.'
  } else {
    $ketQuaKiemThu = [ordered]@{}
    foreach ($lenh in @(@('test'), @('run', 'test:electron', '--', '--require-process-check'), @('run', 'check:electron-sqlite'))) {
      $ten = $lenh -join ' '
      Write-Host "  npm $ten ..."
      & npm @lenh
      $ketQuaKiemThu[$ten] = ($LASTEXITCODE -eq 0)
      if ($LASTEXITCODE -eq 0) { Dat "npm $ten" } else { Write-Host "  [KHÔNG ĐẠT] npm $ten (mã $LASTEXITCODE)" -ForegroundColor Red }
    }
  }
}

# ---------------------------------------------------------------- 5. Báo cáo
Muc 'Tóm tắt'
$baoCao = [ordered]@{
  thoiDiem = (Get-Date).ToString('o')
  may = "$($cs.Manufacturer) $($cs.Model)"; tenMay = $env:COMPUTERNAME
  cpu = $cpu.Name.Trim(); nhan = $cpu.NumberOfCores; luong = $cpu.NumberOfLogicalProcessors
  ramLapDatGB = $ramGB; soThanhRam = $thanhRam.Count; ramDungDuocGB = $ramDungDuocGB; N = $N
  windows = "$($os.Caption) $($os.Version) build $($os.BuildNumber)"; kienTruc = $os.OSArchitecture
  oDia = $dia; oDuAnTrongGB = $trongGB; nguon = $nguon
  mang = $mang; kieuMang = $kieuMang; diaChiMang = $diaChi
  taiKhoan = $tenToi; laAdmin = ($nhomAdmin -contains $tenToi)
  node = $node.Out; npm = $npm.Out; electron = $electronVer
  thieu = @($thieu); canhBao = @($canhBao); kiemThu = $ketQuaKiemThu
}
$thuMucBaoCao = Join-Path $Goc '.spike-data'
New-Item -ItemType Directory -Force -Path $thuMucBaoCao | Out-Null
$tepBaoCao = Join-Path $thuMucBaoCao 'may-windows.json'
[IO.File]::WriteAllText($tepBaoCao, ($baoCao | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "  Báo cáo đầy đủ: $tepBaoCao (không đưa lên git)"
Write-Host ''
Write-Host '  Dòng cấu hình cho kế hoạch M2 mục 4.2 (không có tên máy, tài khoản, địa chỉ mạng — vẫn xem lại trước khi chép):' -ForegroundColor Cyan
Write-Host ("  {0} {1}; {2} ({3} nhân / {4} luồng); {5}; {6} (build {7}); {8}; {9}; Node {10}, Electron {11}. {12}" -f `
  $cs.Manufacturer, $cs.Model, $cpu.Name.Trim(), $cpu.NumberOfCores, $cpu.NumberOfLogicalProcessors, $ramMoTa,
  $os.Caption, $os.BuildNumber, ($dia -join ' + '), $kieuMang, $node.Out, $electronVer, $nMoTa)
Write-Host ''
$them = if ($canhBao.Count) { " ($($canhBao.Count) mục CHÚ Ý, không chặn)" } else { '' }
if ($thieu.Count -gt 0) {
  Write-Host "KẾT QUẢ: THIẾU $($thieu.Count) mục — sửa các dòng [THIẾU] rồi chạy lại." -ForegroundColor Red
  exit 1
}
if ($null -eq $ketQuaKiemThu) {
  Write-Host "KẾT QUẢ: SẴN SÀNG, CHƯA KIỂM THỬ$them — đây CHƯA phải B1 đạt; chạy lại với -KiemThu." -ForegroundColor Yellow
  exit 3
}
if ($ketQuaKiemThu.Values -contains $false) {
  Write-Host 'KẾT QUẢ: máy đủ điều kiện nhưng KIỂM THỬ KHÔNG ĐẠT — xem thông báo ở trên.' -ForegroundColor Red
  exit 2
}
Write-Host "KẾT QUẢ: ĐẠT B1 — đủ điều kiện và mọi kiểm thử đạt$them." -ForegroundColor Green
exit 0
