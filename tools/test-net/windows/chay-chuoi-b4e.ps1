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

function LaAdmin { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
if (-not (LaAdmin)) { Write-Host 'Cần chạy PowerShell bằng "Run as administrator".' -ForegroundColor Red; exit 1 }
if (-not ($IpMayDich -as [ipaddress]) -or ($IpMayDich -as [ipaddress]).AddressFamily -ne 'InterNetwork') { Write-Host '-IpMayDich phải là IPv4 của Mac' -ForegroundColor Red; exit 1 }
if ($IpMayDichV6 -and (($IpMayDichV6 -as [ipaddress]).AddressFamily -ne 'InterNetworkV6')) { Write-Host '-IpMayDichV6 phải là IPv6 của Mac' -ForegroundColor Red; exit 1 }
if ($HangXomV6Mac -and $HangXomV6Mac -notmatch '^([0-9a-fA-F]{2}[-:]){5}[0-9a-fA-F]{2}$') { Write-Host '-HangXomV6Mac phải là địa chỉ MAC' -ForegroundColor Red; exit 1 }
$dsBuoi = @()
foreach ($x in ($Buoi -split ',')) {
  $m = [regex]::Match($x.Trim(), '^(http|https|socks5):(v4|v6)$')
  if (-not $m.Success) { Write-Host "Buổi không hợp lệ: '$x' (dạng loai:ho, VD http:v4)" -ForegroundColor Red; exit 1 }
  if ($m.Groups[2].Value -eq 'v6' -and -not $IpMayDichV6) { Write-Host "Buổi $x cần -IpMayDichV6" -ForegroundColor Red; exit 1 }
  $dsBuoi += [pscustomobject]@{ loai = $m.Groups[1].Value; ho = $m.Groups[2].Value }
}
if ($dsBuoi.Count -lt 1 -or $dsBuoi.Count -gt 6) { Write-Host 'Chuỗi phải có 1–6 buổi' -ForegroundColor Red; exit 1 }

$thoiDiem = Get-Date -Format 'yyyyMMdd-HHmmss'
$TepTongKet = Join-Path $ThuMucSpike "chuoi-b4e-$thoiDiem.json"
$TepKetThuc = Join-Path $ThuMucSpike 'chuoi-b4e-ket-thuc.json'
$tongKet = [ordered]@{ batDau = (Get-Date).ToString('o'); buoi = @(); ketThuc = $null; lyDoDung = $null; parsec = $null }
function GhiTongKet { ($tongKet | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $TepTongKet -Encoding UTF8 }

$parsecDaDung = $false
try {
  if (-not $KhongDungParsec) {
    $sv = Get-Service -Name Parsec -ErrorAction SilentlyContinue
    if ($sv -and "$($sv.Status)" -eq 'Running') {
      Stop-Service -Name Parsec -Force
      $parsecDaDung = $true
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
    # 3. máy chưa khôi phục ⇒ dừng ngay
    if ($ma -eq 4) { $tongKet.lyDoDung = "buổi $nhan CHƯA khôi phục được máy (mã 4) — dừng chuỗi; chạy buoi-do-b2b.ps1 -KhoiPhuc"; GhiTongKet; break }
    if ($soThu -lt $dsBuoi.Count) { Start-Sleep -Seconds 30 }
  }
} catch {
  $tongKet.lyDoDung = "lỗi chuỗi: $_"
  Write-Host "LỖI CHUỖI: $_" -ForegroundColor Red
} finally {
  $tongKet.ketThuc = (Get-Date).ToString('o')
  if ($parsecDaDung) {
    Start-Service -Name Parsec -ErrorAction SilentlyContinue
    $tongKet.parsec = "$((Get-Service -Name Parsec).Status)"
    Write-Host "Đã bật lại Parsec: $($tongKet.parsec)"
  }
  GhiTongKet
  Set-Content -LiteralPath $TepKetThuc -Value (@{ chuoi = $TepTongKet; t = (Get-Date).ToString('o') } | ConvertTo-Json) -Encoding UTF8
}
Write-Host ''
Write-Host '================ TỔNG KẾT CHUỖI ================' -ForegroundColor Cyan
foreach ($x in $tongKet.buoi) { Write-Host ("  {0,-12} mã {1,-4} {2}" -f $x.buoi, $x.ma, $x.ketLuan) }
if ($tongKet.lyDoDung) { Write-Host "  DỪNG SỚM: $($tongKet.lyDoDung)" -ForegroundColor Red }
Write-Host "  Chi tiết: $TepTongKet"
if ($tongKet.lyDoDung) { exit 1 }
exit 0
