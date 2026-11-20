# M2 B4e — CHUỖI BUỔI ĐO: chạy lần lượt nhiều buổi đo ranh giới mạng (mặc định 6: http/https/socks5 × chặng IPv4/IPv6) bằng MỘT lần
# khởi động, để chủ dự án chỉ cần để máy yên một lần (~3 giờ) thay vì 6 lần riêng.
#
# Chạy (PowerShell "Run as administrator"), SAU KHI đã khởi động ở QUYỀN THƯỜNG:  node tools/test-net/chay-kich-ban-ngoai.js --so-buoi=6
#   powershell -ExecutionPolicy Bypass -File tools\test-net\windows\chay-chuoi-b4e.ps1 -IpMayDich <IPv4 Mac> -IpMayDichV6 <IPv6 Mac>
#     [-HangXomV6Mac <MAC Wi-Fi của Mac>] [-Buoi 'http:v4,https:v4,...'] [-KhongDungParsec]
#
# Mỗi buổi:
#   1. Kiểm tra trước (tools/test-net/kiem-truoc-buoi.js). [CHẶN] ⇒ thử lại mỗi 30 giây tới 10 phút (Mac có thể vừa ngủ dậy); vẫn chặn
#      ⇒ DỪNG cả chuỗi (môi trường hỏng, chạy tiếp chỉ phí thời gian).
#   2. Buổi đo (buoi-do-b2b.ps1 — tự khôi phục máy khi xong hoặc lỗi; tự chấm).
#   3. Mã 4 (CHƯA khôi phục được máy) ⇒ DỪNG cả chuỗi ngay — không chồng buổi mới lên máy chưa khôi phục.
#   Mã khác (đạt / không đạt / chưa chứng minh / buổi hỏng nhưng đã khôi phục) ⇒ ghi lại, nghỉ 30 giây, sang buổi kế.
# Parsec: dịch vụ Parsec giữ kết nối thẳng tới Mac (đo 19/11/2026) nên bị DỪNG suốt chuỗi và BẬT LẠI khi kết thúc (kể cả lỗi / Ctrl+C).
# Tổng kết: .spike-data\chuoi-b4e-<thời điểm>.json (cập nhật sau mỗi buổi). Khi kết thúc ghi .spike-data\chuoi-b4e-ket-thuc.json để
# chương trình quyền thường thôi chờ.
param(
  [string]$IpMayDich,
  [string]$IpMayDichV6,
  [string]$HangXomV6Mac,
  [string]$Buoi = 'http:v4,https:v4,socks5:v4,http:v6,https:v6,socks5:v6',
  [switch]$KhongDungParsec
)
$ErrorActionPreference = 'Stop'
$Goc = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
Set-Location -LiteralPath $Goc
$ThuMucSpike = Join-Path $Goc '.spike-data'
$TepKetThuc = Join-Path $ThuMucSpike 'chuoi-b4e-ket-thuc.json'
# Dấu "Parsec cần bật lại": ghi TRƯỚC khi dừng Parsec, xóa khi đã bật lại được. Cửa sổ bị tắt ngang / mất điện ⇒ dấu còn ⇒ lần chạy chuỗi
# sau (và kiem-truoc-buoi.js) bật lại / nhắc bật lại.
$TepParsec = Join-Path $ThuMucSpike 'parsec-can-bat-lai.json'
function BatLaiParsec {
  try { Start-Service -Name Parsec -ErrorAction Stop } catch { Write-Host "Bật lại Parsec lỗi: $_" -ForegroundColor Red }
  for ($i = 0; $i -lt 30; $i++) {
    if ("$((Get-Service -Name Parsec -ErrorAction SilentlyContinue).Status)" -eq 'Running' -and (Get-Process parsecd -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Seconds 1
  }
  $ok = "$((Get-Service -Name Parsec -ErrorAction SilentlyContinue).Status)" -eq 'Running' -and [bool](Get-Process parsecd -ErrorAction SilentlyContinue)
  if ($ok) { Remove-Item -LiteralPath $TepParsec -Force -ErrorAction SilentlyContinue }
  return $ok
}
function GhiKetThuc([string]$ly) {
  try { Set-Content -LiteralPath $TepKetThuc -Value (@{ ly = $ly; t = (Get-Date).ToString('o') } | ConvertTo-Json) -Encoding UTF8 } catch { Write-Host "Không ghi được ${TepKetThuc}: $_" -ForegroundColor Red }
}
# Chỉ chuỗi ĐANG GIỮ KHÓA mới được ghi tín hiệu kết thúc (chuỗi thứ hai chạy nhầm không được làm chuỗi đang chạy mất chương trình nhận việc).
$script:khoaChuoi = $null
function DungSom([string]$ly) { Write-Host $ly -ForegroundColor Red; if ($script:khoaChuoi) { GhiKetThuc $ly }; exit 1 }

function LaAdmin { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
if (-not (LaAdmin)) { DungSom 'Cần chạy PowerShell bằng "Run as administrator".' }
# Khóa ĐỘC QUYỀN cho cả chuỗi (hệ điều hành nhả khi tiến trình thoát, kể cả bị tắt ngang) — lấy TRƯỚC mọi việc khác (dấu Parsec, tín hiệu).
try { $script:khoaChuoi = [IO.File]::Open((Join-Path $ThuMucSpike 'chuoi-b4e.khoa'), 'OpenOrCreate', 'ReadWrite', 'None') }
catch { Write-Host 'Đang có một chuỗi buổi đo khác chạy — không chạy song song.' -ForegroundColor Red; exit 1 }
if (-not ($IpMayDich -as [ipaddress]) -or ($IpMayDich -as [ipaddress]).AddressFamily -ne 'InterNetwork') { DungSom '-IpMayDich phải là IPv4 của Mac' }
if ($IpMayDichV6 -and (($IpMayDichV6 -as [ipaddress]).AddressFamily -ne 'InterNetworkV6')) { DungSom '-IpMayDichV6 phải là IPv6 của Mac' }
if ($HangXomV6Mac -and $HangXomV6Mac -notmatch '^([0-9a-fA-F]{2}[-:]){5}[0-9a-fA-F]{2}$') { DungSom '-HangXomV6Mac phải là địa chỉ MAC' }
$dsBuoi = @()
foreach ($x in ($Buoi -split ',')) {
  $m = [regex]::Match($x.Trim(), '^(http|https|socks5):(v4|v6)$')
  if (-not $m.Success) { DungSom "Buổi không hợp lệ: '$x' (dạng loai:ho, VD http:v4)" }
  if ($m.Groups[2].Value -eq 'v6' -and -not $IpMayDichV6) { DungSom "Buổi $x cần -IpMayDichV6" }
  $dsBuoi += [pscustomobject]@{ loai = $m.Groups[1].Value; ho = $m.Groups[2].Value }
}
if ($dsBuoi.Count -lt 1 -or $dsBuoi.Count -gt 6) { DungSom 'Chuỗi phải có 1–6 buổi' }

$thoiDiem = Get-Date -Format 'yyyyMMdd-HHmmss'
$TepTongKet = Join-Path $ThuMucSpike "chuoi-b4e-$thoiDiem.json"
$tongKet = [ordered]@{ batDau = (Get-Date).ToString('o'); buoi = @(); ketThuc = $null; lyDoDung = $null; parsec = $null }
# Còn thay đổi chưa khôi phục? (tệp trạng thái buổi đo đang chạy, hoặc bản sao trạng thái của một buổi chưa đánh dấu đã khôi phục)
function ConChuaKhoiPhuc {
  if (Test-Path -LiteralPath (Join-Path $ThuMucSpike 'b2b-dang-chay.json')) { return $true }
  foreach ($d in (Get-ChildItem -LiteralPath $ThuMucSpike -Directory -Filter 'b2b-*' -ErrorAction SilentlyContinue)) {
    $t = Join-Path $d.FullName 'trang-thai.json'
    if (Test-Path -LiteralPath $t) {
      try { $o = Get-Content -LiteralPath $t -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $true }
      if (-not $o -or $o.daKhoiPhuc -ne $true) { return $true }
    }
  }
  return $false
}
# Chương trình nhận việc ở quyền thường còn sống?
function CoChuongTrinhNhan {
  @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'tools[\\/]test-net[\\/]chay-kich-ban-ngoai\.js' }).Count -gt 0
}
function GhiTongKet { ($tongKet | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $TepTongKet -Encoding UTF8 }

$parsecDaDung = $false
$maThoat = 0
try {
  if (Test-Path -LiteralPath $TepParsec) {
    Write-Host 'Lần chạy chuỗi trước bị ngắt khi Parsec đang dừng — bật lại Parsec trước.' -ForegroundColor Yellow
    if (-not (BatLaiParsec)) { throw 'không bật lại được Parsec của lần trước — bật tay: Start-Service Parsec' }
  }
  if (ConChuaKhoiPhuc) { throw 'có buổi đo trước CHƯA khôi phục — chạy buoi-do-b2b.ps1 -KhoiPhuc trước' }
  if (-not (CoChuongTrinhNhan)) { throw 'chưa chạy chương trình nhận việc ở quyền thường: node tools/test-net/chay-kich-ban-ngoai.js --so-buoi=N' }
  if (-not $KhongDungParsec) {
    $sv = Get-Service -Name Parsec -ErrorAction SilentlyContinue
    if ((-not $sv -or "$($sv.Status)" -ne 'Running') -and (Get-Process parsecd -ErrorAction SilentlyContinue)) {
      throw 'parsecd đang chạy nhưng không qua dịch vụ Parsec — thoát Parsec bằng tay rồi chạy lại (chuỗi không tự tắt nó vì không bật lại được)'
    }
    if ($sv -and "$($sv.Status)" -eq 'Running') {
      $parsecDaDung = $true # đặt TRƯỚC khi dừng: lỗi/ngắt ở bất kỳ đâu sau đây đều được bật lại ở finally
      Set-Content -LiteralPath $TepParsec -Value (@{ t = (Get-Date).ToString('o') } | ConvertTo-Json) -Encoding UTF8
      Stop-Service -Name Parsec -Force
      for ($i = 0; $i -lt 10 -and (Get-Process parsecd -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
      # Dịch vụ dừng nhưng parsecd trong phiên người dùng còn sống: tắt hẳn (dịch vụ bật lại sẽ mở lại).
      Get-Process parsecd -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
      for ($i = 0; $i -lt 10 -and (Get-Process parsecd -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
      if (Get-Process parsecd -ErrorAction SilentlyContinue) { throw 'parsecd vẫn chạy sau khi dừng dịch vụ' }
      Write-Host 'Đã dừng Parsec (bật lại khi chuỗi kết thúc).' -ForegroundColor Yellow
    }
  }
  $soThu = 0
  foreach ($b in $dsBuoi) {
    $soThu++
    $nhan = "$($b.loai)/$($b.ho)"
    Write-Host ''
    Write-Host "================ BUỔI $soThu/$($dsBuoi.Count): proxy $($b.loai), chặng $($b.ho) ================" -ForegroundColor Cyan
    if (-not (CoChuongTrinhNhan)) { $tongKet.lyDoDung = "chương trình nhận việc quyền thường không còn chạy trước buổi $nhan — dừng chuỗi"; GhiTongKet; break }
    # 1. kiểm tra trước (chặng IPv6 hoặc ca S12 cần Mac IPv6: luôn kiểm IPv6 khi có)
    $thamSoKiem = @('tools/test-net/kiem-truoc-buoi.js', "--mac=$IpMayDich")
    if ($IpMayDichV6) { $thamSoKiem += "--mac-v6=$IpMayDichV6" }
    $duocDo = $false
    for ($han = (Get-Date).AddMinutes(10); (Get-Date) -lt $han; ) {
      & node @thamSoKiem
      if ($LASTEXITCODE -eq 0) { $duocDo = $true; break }
      Write-Host '  Kiểm tra trước chưa đạt — thử lại sau 30 giây (tối đa 10 phút).' -ForegroundColor Yellow
      Start-Sleep -Seconds 30
    }
    if (-not $duocDo) {
      $tongKet.buoi += [ordered]@{ buoi = $nhan; ma = $null; ketLuan = 'khong-do'; ly = 'kiểm tra trước buổi đo chặn quá 10 phút' }
      $tongKet.lyDoDung = "kiểm tra trước buổi $nhan chặn quá 10 phút — dừng chuỗi"
      GhiTongKet
      break
    }
    # 2. buổi đo
    $truoc = @(Get-ChildItem -LiteralPath $ThuMucSpike -Directory -Filter 'b2b-*' | ForEach-Object { $_.Name })
    $thamSo = @('-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'buoi-do-b2b.ps1'), '-IpMayDich', $IpMayDich,
      '-KichBan', 'spike/thu-ranh-gioi.js', '-ThamSoKichBan', "--loai=$($b.loai) --ho=$($b.ho)")
    if ($IpMayDichV6) { $thamSo += @('-IpMayDichV6', $IpMayDichV6) }
    if ($HangXomV6Mac) { $thamSo += @('-HangXomV6Mac', $HangXomV6Mac) }
    & powershell @thamSo
    $ma = $LASTEXITCODE
    $moi = @(Get-ChildItem -LiteralPath $ThuMucSpike -Directory -Filter 'b2b-*' | Where-Object { $truoc -notcontains $_.Name } | Sort-Object Name)
    $thuMucBuoi = if ($moi.Count) { $moi[-1].FullName } else { $null }
    $ketLuan = $null
    if ($thuMucBuoi -and (Test-Path -LiteralPath (Join-Path $thuMucBuoi 'danh-gia-b4.json'))) {
      try { $ketLuan = (Get-Content -LiteralPath (Join-Path $thuMucBuoi 'danh-gia-b4.json') -Raw -Encoding UTF8 | ConvertFrom-Json).ketLuan } catch { $ketLuan = 'khong-doc-duoc' }
    }
    $tongKet.buoi += [ordered]@{ buoi = $nhan; ma = $ma; thuMuc = $thuMucBuoi; ketLuan = $ketLuan; luc = (Get-Date).ToString('o') }
    GhiTongKet
    Write-Host "  Buổi $nhan xong: mã $ma, kết luận chấm: $ketLuan" -ForegroundColor Cyan
    # 3. máy chưa khôi phục (xét TRẠNG THÁI trên đĩa, không chỉ mã 4) hoặc mã thoát bất thường ⇒ dừng ngay
    if ($ma -eq 4 -or (ConChuaKhoiPhuc)) { $tongKet.lyDoDung = "buổi $nhan CHƯA khôi phục được máy (mã $ma) — dừng chuỗi; chạy buoi-do-b2b.ps1 -KhoiPhuc"; GhiTongKet; break }
    if (@(0, 1, 2, 3) -notcontains $ma) { $tongKet.lyDoDung = "buổi $nhan thoát với mã bất thường $ma — dừng chuỗi để kiểm tay"; GhiTongKet; break }
    if ($soThu -lt $dsBuoi.Count) { Start-Sleep -Seconds 30 }
  }
} catch {
  $tongKet.lyDoDung = "lỗi chuỗi: $_"
  Write-Host "LỖI CHUỖI: $_" -ForegroundColor Red
} finally {
  GhiKetThuc "chuỗi kết thúc: $TepTongKet"
  $tongKet.ketThuc = (Get-Date).ToString('o')
  if ($parsecDaDung) {
    $ok = BatLaiParsec
    $tongKet.parsec = if ($ok) { 'Running + parsecd' } else { "$((Get-Service -Name Parsec -ErrorAction SilentlyContinue).Status), parsecd: $([bool](Get-Process parsecd -ErrorAction SilentlyContinue))" }
    if ($ok) { Write-Host 'Đã bật lại Parsec.' -ForegroundColor Green }
    else { Write-Host "PARSEC CHƯA BẬT LẠI ĐƯỢC ($($tongKet.parsec)) — bật tay: Start-Service Parsec" -ForegroundColor Red; $maThoat = 1 }
  }
  try { GhiTongKet } catch { Write-Host "Không ghi được tổng kết: $_" -ForegroundColor Red }
  try { $script:khoaChuoi.Dispose() } catch { }
}
Write-Host ''
Write-Host '================ TỔNG KẾT CHUỖI ================' -ForegroundColor Cyan
foreach ($x in $tongKet.buoi) { Write-Host ("  {0,-12} mã {1,-4} {2}" -f $x.buoi, $x.ma, $x.ketLuan) }
if ($tongKet.lyDoDung) { Write-Host "  DỪNG SỚM: $($tongKet.lyDoDung)" -ForegroundColor Red }
Write-Host "  Chi tiết: $TepTongKet"
if ($tongKet.lyDoDung) { exit 1 }
exit $maThoat
