# no1td M2 B2b — buổi đo ĐỘ PHỦ GHI NHẬN trên máy thử Windows (Phụ lục B.3, B.4; quyết định M2-6; mục 6.1).
#
#   (thường)  powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -ChiKiemTra -IpMayDich <IPv4 Mac> [-IpMayDichV6 <IPv6 Mac>]
#             -> không cần quyền quản trị, KHÔNG đổi gì; in địa chỉ máy này (để chạy máy đích trên Mac) và kiểm mọi thứ sẵn sàng.
#   (quản trị) powershell -ExecutionPolicy Bypass -File tools\test-net\windows\buoi-do-b2b.ps1 -IpMayDich <IPv4 Mac> [-IpMayDichV6 <IPv6 Mac>]
#             -> buổi đo thật (~1 phút).
#   (quản trị) ... -KhoiPhuc   -> nếu buổi đo bị ngắt giữa chừng (đóng cửa sổ, mất điện).
#
# TẠM THỜI đổi, mỗi bước được GHI VÀO TỆP TRẠNG THÁI TRƯỚC khi đổi (để -KhoiPhuc biết phải trả lại gì):
#   1. DNS của card mạng đang dùng (IPv4 + IPv6) -> máy đích.  Khôi phục: cấu hình gốc của ĐÚNG card (theo GUID), đọc lại để so.
#   2. Kiểm toán "Filtering Platform Connection" (5156/5157).  Khôi phục: CHỈ mục này về giá trị gốc (không /restore cả chính sách).
#   3. pktmon ghi gói tin trên card mạng.                       Khôi phục: chỉ dừng nếu CHÍNH buổi đo đã khởi động; xác nhận đã dừng.
# Tác dụng phụ đã biết, không cần khôi phục: xóa bộ nhớ đệm DNS (Windows tự nạp lại); chạy bẫy loopback (node) trong lúc đo
# (bị dừng khi kết thúc hoặc khi -KhoiPhuc); thêm sự kiện 5156/5157 vào nhật ký Security; tệp trong .spike-data\b2b-<thời điểm>\.
# Mã thoát: 0 = đo xong, độ phủ ĐẠT; 2 = đo xong, CHƯA CHỨNG MINH; 1 = không chạy/buổi đo lỗi (đã khôi phục); 4 = KHÔI PHỤC CHƯA XONG.

#
# B4 (kế hoạch con docs/plans/M2_B4_RANH_GIOI_MANG.md, quyết định Q1) — thêm, đều TÙY CHỌN (không có thì chạy đúng như B2b):
#   -HangXomV6Mac <aa-bb-cc-dd-ee-ff>  MAC card Wi-Fi của Mac: tạm thêm bản ghi hàng xóm IPv6 tĩnh cho -IpMayDichV6 (router chặn dò
#        tìm IPv6 giữa hai máy Wi-Fi). Bước 4 của danh sách đổi tạm; đã có bản ghi tĩnh khác cho địa chỉ đó => dừng, không đè.
#        Khôi phục: gỡ đúng bản ghi buổi đo đã thêm, đọc lại xác nhận. (Phía Mac: Claude trên Mac thêm/gỡ bằng sudo ndp.)
#   -KichBan <tệp .js trong tools\ hoặc spike\>  kịch bản đo trình duyệt chạy SAU lưu lượng đối chứng (độ phủ được kiểm lại ngay
#        trong buổi), nhận: --thu-muc=<thư mục buổi đo> --may-dich=<IPv4> [--may-dich-v6=<IPv6>]. Mã thoát khác 0 => buổi đo lỗi.
#   -ThamSoKichBan '--loai=http --ho=v4 --ca=S1,S2'  tham số thêm cho kịch bản (mỗi mục dạng --khoa=giá-trị, chỉ chữ/số/,._-).
#   Kịch bản là spike/thu-ranh-gioi.js (B4e) => sau khi dừng ghi, chấm bằng tools/test-net/danh-gia-b4.js (máy đích: tools/test-net/
#   mac-b4.js trên Mac). Mã thoát buổi đo khi có chấm B4e: 0 = mọi ca đạt; 2 = chưa chứng minh; 3 = có rò (KHÔNG ĐẠT).

[CmdletBinding()]
param(
  [string]$IpMayDich,
  [string]$IpMayDichV6,
  [string]$HangXomV6Mac,
  [string]$KichBan,
  [string]$ThamSoKichBan,
  [string]$VungDns = 'thu.no1td',
  [int]$CongHttp = 8080, [int]$CongHttps = 8443, [int]$CongStun = 3478, [int]$CongDns = 53, [int]$CongQuic = 443,
  [int]$CongBay = 47999,
  [switch]$ChiKiemTra,
  [switch]$KhoiPhuc
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Goc = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
Set-Location -LiteralPath $Goc
$ThuMucSpike = Join-Path $Goc '.spike-data'
$TepTrangThai = Join-Path $ThuMucSpike 'b2b-dang-chay.json'   # có tệp này = có thay đổi CHƯA được xác nhận khôi phục
$GuidKiemToan = '{0CCE9226-69AE-11D9-BED3-505054503030}'     # Filtering Platform Connection (không phụ thuộc ngôn ngữ)
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Muc([string]$m) { Write-Host ''; Write-Host "== $m ==" -ForegroundColor Cyan }
function Dat([string]$m) { Write-Host "  [ĐẠT]  $m" -ForegroundColor Green }
function Loi([string]$m) { Write-Host "  [LỖI]  $m" -ForegroundColor Red }
function ChuY([string]$m) { Write-Host "  [CHÚ Ý] $m" -ForegroundColor Yellow }
function LaAdmin { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
function ChayNgoai([string]$exe, [string[]]$a) {
  $ErrorActionPreference = 'Continue'
  $out = & $exe @a 2>&1 | ForEach-Object { "$_" }
  return @{ Ok = ($LASTEXITCODE -eq 0); Out = ($out -join "`n").Trim(); Ma = $LASTEXITCODE }
}
# Ghi nguyên tử: ghi tệp tạm rồi đổi tên (mất điện giữa chừng không để lại JSON dở).
function GhiNguyenTu([string]$tep, $obj) {
  $tam = "$tep.tam"
  [IO.File]::WriteAllText($tam, ($obj | ConvertTo-Json -Depth 6), $Utf8)
  Move-Item -LiteralPath $tam -Destination $tep -Force
}
function DocJsonAnToan([string]$tep) {
  try { if (Test-Path -LiteralPath $tep) { return (Get-Content -LiteralPath $tep -Raw -Encoding UTF8 | ConvertFrom-Json) } } catch { }
  return $null
}
# Tệp trạng thái dùng được khi có đủ trường cần cho khôi phục (JSON hợp lệ nhưng thiếu trường = KHÔNG dùng được).
# Có khóa $k không — đúng cho CẢ trạng thái trong bộ nhớ (bảng [ordered], IDictionary) LẪN trạng thái đọc từ JSON (PSCustomObject).
# (Lỗi 19/11/2026, buổi đo B4e đầu tiên: chỉ kiểm PSObject.Properties nên với bảng trong bộ nhớ luôn "không có" => bước gỡ bản ghi
#  hàng xóm IPv6 bị BỎ QUA lặng lẽ mà vẫn báo đã khôi phục.)
function CoKhoa($o, [string]$k) {
  if ($null -eq $o) { return $false }
  if ($o -is [System.Collections.IDictionary]) { return $o.Contains($k) }
  return ($o.PSObject.Properties.Name -contains $k)
}
function CoTruong($o, [string[]]$ten) { foreach ($t in $ten) { if (-not (CoKhoa $o $t)) { return $false } }; return $true }
function TrangThaiHopLe($tt) {
  if (-not $tt -or -not $tt.thuMuc -or -not $tt.buoc -or -not $tt.dnsGoc -or -not $tt.dnsGoc.guid) { return $false }
  foreach ($k in 'dns', 'kiemToan', 'pktmon') { if ($tt.buoc.$k -isnot [bool]) { return $false } }
  # Bước hàng xóm IPv6 (B4) là tùy chọn: tệp của B2b không có trường này. CÓ thì phải đủ thông tin để gỡ.
  if (CoKhoa $tt.buoc 'hangXom') {
    if ($tt.buoc.hangXom -isnot [bool]) { return $false }
    if ($tt.buoc.hangXom -and (-not $tt.hangXom -or -not $tt.hangXom.ip -or -not $tt.hangXom.mac -or -not $tt.hangXom.guid)) { return $false }
  }
  if ($null -eq $tt.kiemToanGoc -or "$($tt.kiemToanGoc)" -notmatch '^[0-3]$') { return $false }
  # Cấu hình DNS gốc phải đủ cả IPv4 và IPv6 (đặt tay + đang dùng); thiếu => không biết trả về gì => không dùng.
  foreach ($k in 'v4', 'v6') {
    $h = $tt.dnsGoc.$k
    if (-not $h -or -not (CoTruong $h @('tinh', 'dangDung')) -or ($null -ne $h.tinh -and $h.tinh -isnot [string])) { return $false }
  }
  return $true
}

# ---------------------------------------------------------------- pktmon
# Phiên ETW tên "PktMon" (tên không bị dịch). Trả $true / $false, hoặc $null khi KHÔNG BIẾT (logman lỗi) — không bao giờ đoán.
function PhienPktmonDangChay {
  $r = ChayNgoai 'logman' @('query', '-ets')
  if (-not $r.Ok) { return $null }
  return [bool]($r.Out -split "`n" | Where-Object { $_ -match '^\s*PktMon\b' })
}
# Phiên pktmon đang chạy có phải CỦA buổi đo này không: `pktmon status` liệt kê tệp ghi, đường dẫn tệp là duy nhất.
# Trả $true / $false, hoặc $null khi KHÔNG BIẾT (lệnh không in gì).
function PktmonCuaToi([string]$etl) {
  $r = ChayNgoai 'pktmon' @('status')
  if (-not $r.Out) { return $null }
  if ($r.Out -like "*$etl*") { return $true }
  if (-not $r.Ok) { return $null } # lệnh lỗi và không nêu tệp ghi: KHÔNG BIẾT (không coi là "không phải của tôi"/"đã dừng")
  return $false
}

# ---------------------------------------------------------------- bẫy loopback: tìm theo dòng lệnh chứa thư mục buổi đo
# Trả mảng tiến trình, hoặc $null khi KHÔNG BIẾT (truy vấn lỗi) — rỗng chỉ khi truy vấn thành công và không thấy.
function BayCuaBuoiDo([string]$thuMuc) {
  try { $ds = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop) } catch { return $null }
  # ",@(...)": giữ mảng RỖNG khi trả về (không có dấu phẩy, PowerShell biến mảng rỗng thành $null = "không biết").
  return ,@($ds | Where-Object { "$($_.CommandLine)" -like '*bay-loopback.js*' -and "$($_.CommandLine)" -like "*$thuMuc*" })
}

# ---------------------------------------------------------------- DNS
function CardTheoGuid([string]$guid) { Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { "$($_.InterfaceGuid)" -eq $guid } | Select-Object -First 1 }
function CardDangDung {
  $card = @(Get-NetAdapter | Where-Object Status -eq 'Up' | Where-Object { (Get-NetIPAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue) })
  if ($card.Count -ne 1) { throw "Cần đúng 1 card mạng đang kết nối có IPv4, thấy $($card.Count): $(($card | ForEach-Object Name) -join ', ')" }
  return $card[0]
}
function DocDns($card) {
  $kq = [ordered]@{ guid = "$($card.InterfaceGuid)"; ten = $card.Name }
  foreach ($ho in @(@{ k = 'v4'; reg = 'Tcpip'; af = 'IPv4' }, @{ k = 'v6'; reg = 'Tcpip6'; af = 'IPv6' })) {
    $p = "HKLM:\SYSTEM\CurrentControlSet\Services\$($ho.reg)\Parameters\Interfaces\$($card.InterfaceGuid)"
    $tinh = "$((Get-ItemProperty -Path $p -ErrorAction SilentlyContinue).NameServer)".Trim()
    $dangDung = @((Get-DnsClientServerAddress -InterfaceIndex $card.ifIndex -AddressFamily $ho.af -ErrorAction SilentlyContinue).ServerAddresses)
    $kq[$ho.k] = [ordered]@{ tinh = $tinh; dangDung = @($dangDung) }
  }
  return $kq
}
function KhoiPhucDns($dnsGoc) {
  $card = CardTheoGuid $dnsGoc.guid
  if (-not $card) { return @("không thấy card có GUID $($dnsGoc.guid) (đã rút/đổi card?) — khôi phục tay theo hướng dẫn") }
  Set-DnsClientServerAddress -InterfaceIndex $card.ifIndex -ResetServerAddresses
  $tinh = @()
  foreach ($k in 'v4', 'v6') { if ($dnsGoc.$k.tinh) { $tinh += @("$($dnsGoc.$k.tinh)" -split '[,\s]+' | Where-Object { $_ }) } }
  if ($tinh.Count -gt 0) { Set-DnsClientServerAddress -InterfaceIndex $card.ifIndex -ServerAddresses $tinh }
  Clear-DnsClientCache
  # Đọc lại: cấu hình đặt tay phải trùng chuỗi gốc; máy chủ đang dùng phải trùng danh sách gốc (DHCP/RA cấp lại có thể mất vài giây).
  $sai = @()
  for ($lan = 0; $lan -lt 10; $lan++) {
    Start-Sleep -Seconds 1
    $nay = DocDns $card
    $sai = @()
    foreach ($k in 'v4', 'v6') {
      if ("$($nay.$k.tinh)" -ne "$($dnsGoc.$k.tinh)") { $sai += "$k đặt tay: gốc '$($dnsGoc.$k.tinh)', nay '$($nay.$k.tinh)'" }
      $g = @($dnsGoc.$k.dangDung | Sort-Object) -join ','
      $n = @($nay.$k.dangDung | Sort-Object) -join ','
      if ($g -ne $n) { $sai += "$k đang dùng: gốc [$g], nay [$n]" }
    }
    if ($sai.Count -eq 0) { break }
  }
  return $sai
}

# ---------------------------------------------------------------- hàng xóm IPv6 tĩnh (B4, Q1)
function ChuanMac([string]$m) { return ($m.Trim().ToUpper() -replace ':', '-') }
# Bản ghi hàng xóm cho $ip trên card: $null nếu không có; @{ mac; state } nếu có. Lỗi truy vấn => ném (không đoán).
function DocHangXom($card, [string]$ip) {
  $n = @(Get-NetNeighbor -InterfaceIndex $card.ifIndex -AddressFamily IPv6 -ErrorAction Stop | Where-Object { $_.IPAddress -eq $ip })
  if ($n.Count -eq 0) { return $null }
  return @{ mac = (ChuanMac "$($n[0].LinkLayerAddress)"); state = "$($n[0].State)" }
}
# Gỡ bản ghi buổi đo đã thêm. Trạng thái trước buổi đo: KHÔNG có bản ghi tĩnh nào cho địa chỉ này (buổi đo dừng trước khi thêm
# nếu có) — bản ghi ĐỘNG có sẵn là bộ nhớ đệm do Windows tự học lại, không cần khôi phục. Vì vậy trạng thái đúng sau khôi phục
# là: KHÔNG còn bản ghi TĨNH nào cho địa chỉ đó. Còn bản ghi tĩnh (của buổi đo không gỡ được, hay một bản ghi tĩnh lạ) => LỖI,
# không bao giờ báo đã khôi phục. Chỉ tự gỡ bản ghi tĩnh đúng MAC buổi đo; bản ghi tĩnh khác MAC: báo, để người dùng xem.
# (Bản ghi tĩnh trùng cả IP lẫn MAC do một tác nhân khác tạo đúng lúc buổi đo bị ngắt quanh lệnh thêm: không phân biệt được —
#  giới hạn đã chấp nhận; thực tế chỉ buổi đo tạo bản ghi này.)
function GoHangXom($hx) {
  $card = CardTheoGuid $hx.guid
  if (-not $card) { return @("không thấy card có GUID $($hx.guid) — gỡ tay: netsh interface ipv6 delete neighbors `"<tên card>`" $($hx.ip)") }
  $nay = DocHangXom $card $hx.ip
  if ($nay -and $nay.state -eq 'Permanent' -and $nay.mac -eq $hx.mac) {
    $r = ChayNgoai 'netsh' @('interface', 'ipv6', 'delete', 'neighbors', $card.Name, $hx.ip)
    if (-not $r.Ok) { return @("netsh delete neighbors: $($r.Out)") }
  }
  Start-Sleep -Milliseconds 300
  $sau = DocHangXom $card $hx.ip
  if ($sau -and $sau.state -eq 'Permanent') {
    if ($sau.mac -eq $hx.mac) { return @("bản ghi hàng xóm tĩnh $($hx.ip) vẫn còn") }
    return @("có bản ghi hàng xóm TĨNH lạ cho $($hx.ip) (MAC $($sau.mac)) — không phải trạng thái trước buổi đo; xem tay: netsh interface ipv6 show neighbors")
  }
  return @()
}

# ---------------------------------------------------------------- kiểm toán: giá trị mục Filtering Platform Connection
# Đọc qua auditpol /backup (cột cuối Setting Value: 0 không, 1 thành công, 2 thất bại, 3 cả hai).
# Không thấy dòng của mục này, hoặc giá trị lạ => KHÔNG BIẾT => ném lỗi (không đoán là 0). Lúc bắt đầu, lỗi này dừng buổi đo
# TRƯỚC mọi thay đổi.
function DocKiemToan([string]$thuMuc, [string]$ten) {
  $tep = Join-Path $thuMuc $ten
  $r = ChayNgoai 'auditpol' @('/backup', "/file:$tep")
  if (-not $r.Ok -or -not (Test-Path -LiteralPath $tep)) { throw "auditpol /backup lỗi: $($r.Out)" }
  $d = @(Get-Content -LiteralPath $tep | Where-Object { $_ -match [regex]::Escape($GuidKiemToan) })
  if ($d.Count -ne 1) { throw "bản sao lưu kiểm toán có $($d.Count) dòng cho mục Filtering Platform Connection (cần đúng 1) — không xác định được giá trị" }
  $v = ($d[0] -split ',')[-1].Trim()
  if ($v -notmatch '^[0-3]$') { throw "giá trị kiểm toán lạ: '$v'" }
  return [int]$v
}
function DatKiemToan([int]$v) {
  $r = ChayNgoai 'auditpol' @('/set', "/subcategory:$GuidKiemToan", "/success:$(if ($v -band 1) { 'enable' } else { 'disable' })", "/failure:$(if ($v -band 2) { 'enable' } else { 'disable' })")
  if (-not $r.Ok) { throw "auditpol /set lỗi: $($r.Out)" }
}

# ---------------------------------------------------------------- khôi phục theo tệp trạng thái
# Chỉ trả lại những gì tệp trạng thái ghi là ĐÃ (hoặc SẮP) đổi. Mỗi bước phải được XÁC NHẬN; bước nào không xác nhận được là
# LỖI (không phải "chắc là xong") => giữ tệp trạng thái, thoát mã 4.
# $tatCa: dùng khi phải lấy bản sao (có thể chậm một bước) => khôi phục cả 3 bước (an toàn: bước chưa đổi thì đặt lại như cũ).
function KhoiPhucTatCa($tt, [switch]$tatCa) {
  Muc 'KHÔI PHỤC'
  $loi = @()
  $etl = Join-Path $tt.thuMuc 'goi-tin.etl'
  # Bẫy loopback: tìm theo dòng lệnh chứa thư mục buổi đo (không phụ thuộc PID đã kịp lưu hay chưa), chờ và xác nhận đã thoát.
  $bayCon = BayCuaBuoiDo $tt.thuMuc
  if ($null -ne $bayCon) { foreach ($p in $bayCon) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
  Start-Sleep -Milliseconds 500
  $bayCon = BayCuaBuoiDo $tt.thuMuc
  if ($null -eq $bayCon) { $loi += 'không kiểm được bẫy loopback đã dừng (truy vấn tiến trình lỗi)' }
  elseif ($bayCon.Count) { $loi += 'bẫy loopback (node) của buổi đo vẫn chạy' }
  else { Dat 'Bẫy loopback của buổi đo không còn chạy' }
  if ($tt.buoc.pktmon -or $tt.pktmonSapBat -or $tatCa) {
    # Quyền sở hữu PHIÊN HIỆN TẠI: buoc.pktmon = buổi đo đã start thành công và CHƯA tự dừng (pktmon chỉ một phiên, phiên không tự
    # mất) => phiên đang chạy là của buổi đo. Sau khi buổi đo tự dừng, cờ được xóa => không bao giờ dừng phiên bật sau đó.
    # Chỉ "sắp bật" (bị ngắt) hoặc dùng bản sao => chỉ dừng khi pktmon status nêu đúng tệp ghi của buổi đo.
    # Đã ra lệnh dừng (pktmonDangDung) mà chưa kịp xác nhận => phiên đang chạy lúc này có thể đã là của việc khác: chỉ dừng khi
    # pktmon status nêu đúng tệp ghi của buổi đo.
    # Dùng bản sao ($tatCa: có thể chậm một bước) => cũng KHÔNG mặc định nhận sở hữu, chỉ tin bằng chứng tệp ghi.
    # Bằng chứng từ pktmon status CHỈ dùng khi lúc bật đã hiệu chỉnh được rằng status có nêu tệp ghi (pktmonStatusCoTep). Trên máy
    # mà status không nêu tệp ghi, "không thấy tệp" không chứng minh gì => coi là không biết ($null), không phải "không phải của tôi".
    $bangChung = if ($tt.pktmonStatusCoTep -eq $true) { PktmonCuaToi $etl } else { $null }   # $true / $false / $null
    # pktmon status nói rõ KHÔNG phải của buổi đo ($false) => không bao giờ dừng, kể cả khi cờ nói đã bật (phiên của buổi đo có thể
    # đã bị dừng từ bên ngoài và việc khác đã bật phiên mới).
    $cuaToi = ([bool]$tt.buoc.pktmon -and -not $tt.pktmonDangDung -and -not $tatCa -and $bangChung -ne $false) -or ($bangChung -eq $true)
    if ($cuaToi) { [void](ChayNgoai 'pktmon' @('stop')); [void](ChayNgoai 'pktmon' @('unload')); Start-Sleep -Milliseconds 500 }
    # Xác nhận đã dừng bằng đúng cách đã hiệu chỉnh khi bật; không biết => LỖI (không đoán là đã dừng).
    if ($tt.pktmonNhanDienDuoc -eq $true) {
      $chay = PhienPktmonDangChay
      if ($null -eq $chay) { $loi += 'không xác nhận được pktmon đã dừng (logman query lỗi) — kiểm tay: pktmon status' }
      elseif ($chay -and $cuaToi) { $loi += 'pktmon của buổi đo vẫn đang ghi' }
      elseif ($chay -and $bangChung -eq $false) { ChuY 'Có phiên pktmon đang chạy, pktmon status cho thấy KHÔNG phải của buổi đo — không động tới' }
      elseif ($chay) { $loi += 'có phiên pktmon đang chạy và không xác định được có phải của buổi đo không — kiểm tay: pktmon status (tệp ghi của buổi đo nằm trong thư mục buổi đo)' }
      else { Dat 'pktmon đã dừng (logman: phiên PktMon không còn)' }
    } elseif ($tt.pktmonStatusCoTep -eq $true) {
      $con = PktmonCuaToi $etl
      if ($null -eq $con) { $loi += 'không xác nhận được pktmon đã dừng (pktmon status không trả lời) — kiểm tay: pktmon status' }
      elseif ($con) { $loi += 'pktmon của buổi đo vẫn đang ghi (pktmon status còn nêu tệp ghi)' }
      else { Dat 'pktmon đã dừng (pktmon status không còn nêu tệp ghi của buổi đo)' }
    } elseif ($tt.pktmonDaDung -eq $true -and -not $tt.buoc.pktmon -and -not $tatCa) {
      # Chỉ tin xác nhận "đã dừng" lưu từ trước khi đó là tệp trạng thái CHÍNH (bản sao có thể cũ).
      Dat 'pktmon đã được buổi đo dừng và xác nhận trước đó'
    } else {
      $loi += 'không xác nhận được pktmon đã dừng (chưa hiệu chỉnh được cách kiểm trên máy này) — kiểm tay: pktmon status; nếu đang chạy: pktmon stop'
    }
  }
  if ($tt.buoc.kiemToan -or $tatCa) {
    try {
      DatKiemToan ([int]$tt.kiemToanGoc)
      $nay = DocKiemToan $tt.thuMuc 'kiem-toan-sau.csv'
      if ($nay -ne [int]$tt.kiemToanGoc) { $loi += "kiểm toán WFP: gốc $($tt.kiemToanGoc), nay $nay" }
      else { Dat "Kiểm toán Filtering Platform Connection về giá trị gốc ($($tt.kiemToanGoc))" }
    } catch { $loi += "kiểm toán WFP: $_" }
  }
  # Hàng xóm IPv6: gỡ khi buổi đo đã (hoặc sắp) thêm; dùng bản sao thì gỡ nếu có thông tin (GoHangXom chỉ gỡ đúng bản ghi tĩnh
  # cùng MAC, và không bao giờ gỡ bản ghi có từ trước buổi đo — trường hợp đó buổi đo đã dừng trước khi thêm).
  if ((CoKhoa $tt.buoc 'hangXom') -and ($tt.buoc.hangXom -or ($tatCa -and $tt.hangXom))) {
    try {
      $sai = GoHangXom $tt.hangXom
      if ($sai.Count) { $loi += "hàng xóm IPv6: $($sai -join '; ')" }
      else { Dat "Bản ghi hàng xóm IPv6 tĩnh $($tt.hangXom.ip) đã gỡ (đọc lại xác nhận)" }
    } catch { $loi += "hàng xóm IPv6: $_" }
  }
  if ($tt.buoc.dns -or $tatCa) {
    try {
      $sai = KhoiPhucDns $tt.dnsGoc
      if ($sai.Count) { $loi += "DNS: $($sai -join '; ')" }
      else { Dat "DNS card $($tt.dnsGoc.ten) về đúng cấu hình gốc ($(if ($tt.dnsGoc.v4.tinh -or $tt.dnsGoc.v6.tinh) { 'có đặt tay' } else { 'tự động' }), máy chủ đang dùng trùng danh sách gốc)" }
    } catch { $loi += "DNS: $_" }
  }
  if ($loi.Count) {
    foreach ($l in $loi) { Loi $l }
    Write-Host ''
    Write-Host 'KHÔI PHỤC CHƯA XONG — máy có thể vẫn ở trạng thái đo. Làm theo docs\runbooks\MAY_WINDOWS_PHU.md mục 4.4,' -ForegroundColor Red
    Write-Host "rồi chạy lại với -KhoiPhuc để kiểm. Cấu hình gốc ghi trong: $TepTrangThai" -ForegroundColor Red
    return $false
  }
  # Đánh dấu bản sao trong thư mục buổi đo là đã khôi phục (để -KhoiPhuc sau này không nhặt lại bản cũ), rồi mới xóa tệp
  # trạng thái chính. Hai việc này cũng phải XÁC NHẬN được; lỗi => báo lỗi (thiết lập đã đúng, nhưng sổ sách chưa).
  try {
    $banSao = Join-Path $tt.thuMuc 'trang-thai.json'
    $o = DocJsonAnToan $banSao
    if (-not $o) { throw "không đọc được $banSao" }
    $o | Add-Member -NotePropertyName daKhoiPhuc -NotePropertyValue $true -Force
    GhiNguyenTu $banSao $o
    if ((DocJsonAnToan $banSao).daKhoiPhuc -ne $true) { throw "không đánh dấu được $banSao" }
    if (Test-Path -LiteralPath $TepTrangThai) { Remove-Item -LiteralPath $TepTrangThai -ErrorAction Stop }
    if (Test-Path -LiteralPath $TepTrangThai) { throw "không xóa được $TepTrangThai" }
  } catch {
    Loi "Thiết lập đã khôi phục và xác nhận, nhưng chưa dọn được tệp trạng thái: $_ — chạy lại -KhoiPhuc"
    return $false
  }
  Dat 'Mọi thiết lập đã về như trước buổi đo.'
  return $true
}

# ---------------------------------------------------------------- chế độ -KhoiPhuc
# ---------------------------------------------------------------- dừng kịch bản B4e + trình duyệt thử TRƯỚC khi khôi phục
# Khôi phục DNS/pktmon/kiểm toán trong khi kịch bản hay trình duyệt thử còn chạy = lưu lượng sau đó không còn được ghi (và đối chứng
# có đường đi thẳng). Vì vậy MỌI đường khôi phục (xong, lỗi, Ctrl+C, -KhoiPhuc) gọi hàm này trước. Nhận diện CHỈ theo đường dẫn
# chương trình/tệp kịch bản NẰM TRONG thư mục dự án (Chrome for Testing ở .spike-data\cft, trợ giúp Job ở .spike-data\bin, các tệp
# kịch bản B4e) — không đụng Chrome thật hay node khác của người dùng. -> $true nếu xác nhận không còn gì.
# Khóa ĐỘC QUYỀN dùng chung cho buổi đo và -KhoiPhuc (hệ điều hành nhả khi tiến trình thoát, kể cả bị dừng đột ngột).
function LayKhoaBuoiDo {
  if (-not (Test-Path -LiteralPath $ThuMucSpike)) { New-Item -ItemType Directory -Force -Path $ThuMucSpike | Out-Null }
  try { $script:khoaBuoiDo = [IO.File]::Open((Join-Path $ThuMucSpike 'b2b-khoi-phuc.khoa'), 'OpenOrCreate', 'ReadWrite', 'None'); return $null }
  catch [System.IO.IOException] {
    # Chỉ lỗi CHIA SẺ / KHÓA (0x80070020, 0x80070021) mới là "đang có tiến trình khác giữ khóa"; lỗi I/O khác báo nguyên văn.
    if ($_.Exception.HResult -in @(-2147024864, -2147024863)) { return 'đang có một buổi đo hoặc một lần -KhoiPhuc khác chạy — chờ nó xong rồi chạy lại' }
    return "không mở được tệp khóa: $($_.Exception.Message)"
  }
  catch { return "không mở được tệp khóa: $($_.Exception.Message)" }
}
$script:daPhaiDung = $false
function DungKichBanVaTrinhDuyetThu {
  $cft = [IO.Path]::GetFullPath((Join-Path $ThuMucSpike 'cft')) + '\'
  $bin = [IO.Path]::GetFullPath((Join-Path $ThuMucSpike 'bin')) + '\'
  # Tệp kịch bản B4e trong đối số của node, viết tuyệt đối HAY tương đối (đầu chuỗi, sau dấu cách / nháy / phân cách thư mục).
  $reKb = '(^|[\s"\\/])(spike[\\/](thu-ranh-gioi|app-ranh-gioi|app-doi-chung)|tools[\\/]test-net[\\/]chay-kich-ban-ngoai)\.js'
  # Chương trình nhận việc ĐÃ trả kết quả cho buổi này (có kich-ban-xong.json): nó không còn làm gì cho buổi này nữa và có thể đang
  # CHỜ buổi kế tiếp của chuỗi (chay-chuoi-b4e.ps1, --so-buoi) ⇒ không dừng nó. Chưa có kết quả ⇒ dừng như trước (đóng khoảng hở).
  $pidChua = $null
  if ($script:thuMuc -and (Test-Path -LiteralPath (Join-Path $script:thuMuc 'kich-ban-xong.json'))) {
    try { $pidChua = [int](Get-Content -LiteralPath (Join-Path $script:thuMuc 'kich-ban-nhan.json') -Raw -Encoding UTF8 | ConvertFrom-Json).pid } catch { $pidChua = $null }
  }
  $reNhan = '(^|[\s"\\/])tools[\\/]test-net[\\/]chay-kich-ban-ngoai\.js'
  $timKb = { @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -match $reKb -and -not ($pidChua -and $_.ProcessId -eq $pidChua -and $_.CommandLine -match $reNhan) }) }
  $timTd = { @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath.StartsWith($cft, [StringComparison]::OrdinalIgnoreCase) -or $_.ExecutablePath.StartsWith($bin, [StringComparison]::OrdinalIgnoreCase)) }) }
  try {
    # Kịch bản trước (để nó không mở thêm trình duyệt), rồi trình duyệt + trợ giúp. Lặp tối đa 5 lượt tới khi không còn gì.
    for ($lan = 0; $lan -lt 5; $lan++) {
      $kb = & $timKb; $td = & $timTd
      if ($kb.Count -eq 0 -and $td.Count -eq 0) { if ($lan -gt 0) { Dat 'Đã dừng kịch bản B4e / trình duyệt thử còn chạy' }; return $true }
      $script:daPhaiDung = $true
      # Dừng cả chương trình NHẬN VIỆC (chay-kich-ban-ngoai.js): nó bị dừng trước khi kịp tạo tiến trình kịch bản thì không bao giờ tạo
      # được nữa — đóng khoảng hở giữa "kiểm hủy" và "tạo tiến trình" phía quyền thường.
      foreach ($p in $kb) { ChuY "Dừng tiến trình kịch bản B4e còn chạy: PID $($p.ProcessId)"; Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
      foreach ($p in $td) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
      if ($td.Count) { ChuY "Dừng $($td.Count) tiến trình Chrome thử / trợ giúp Job còn chạy" }
      Start-Sleep -Seconds 2
    }
    $con = (& $timKb).Count + (& $timTd).Count
    if ($con) { Loi "Vẫn còn $con tiến trình kịch bản / Chrome thử sau 5 lượt dừng"; return $false }
    return $true
  } catch { Loi "Không kiểm được tiến trình kịch bản / Chrome thử: $_"; return $false }
}

if ($KhoiPhuc) {
  if (-not (LaAdmin)) { Loi 'Cần chạy PowerShell bằng "Run as administrator".'; exit 1 }
  # Khóa ĐỘC QUYỀN cho cả thao tác khôi phục (đọc trạng thái → dừng → khôi phục → dọn): hai lần -KhoiPhuc không chạy song song.
  # Hệ điều hành nhả khóa khi tiến trình thoát (kể cả bị dừng đột ngột).
  $loiKhoa = LayKhoaBuoiDo
  if ($loiKhoa) { Loi "Chưa khôi phục: $loiKhoa."; exit 4 }
  $tt = DocJsonAnToan $TepTrangThai
  $dungBanSao = $false
  if (-not (TrangThaiHopLe $tt)) {
    # Tệp chính thiếu/hỏng/thiếu trường: tìm bản sao của buổi đo mới nhất CHƯA được đánh dấu đã khôi phục.
    $tt = $null
    $banSaoHong = @() # bản sao CHƯA đánh dấu đã khôi phục nhưng hỏng/thiếu trường: không được coi là "không có gì"
    foreach ($dir in (Get-ChildItem -LiteralPath $ThuMucSpike -Directory -Filter 'b2b-*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending)) {
      $tepSao = Join-Path $dir.FullName 'trang-thai.json'
      if (-not (Test-Path -LiteralPath $tepSao)) { continue }
      $o = DocJsonAnToan $tepSao
      if ($o -and $o.daKhoiPhuc -eq $true) { continue }
      # Bản sao CHƯA khôi phục mới nhất quyết định: hợp lệ thì dùng; hỏng thì dừng ở đây (không lùi về bản cũ hơn — cấu hình cũ).
      if ($o -and (TrangThaiHopLe $o)) { $tt = $o; $dungBanSao = $true } else { $banSaoHong += $tepSao }
      break
    }
  }
  if (-not $tt) {
    if (-not (Test-Path -LiteralPath $TepTrangThai) -and $banSaoHong.Count -eq 0) { Dat 'Không có buổi đo nào chưa khôi phục.'; exit 0 }
    Loi "Có buổi đo chưa khôi phục nhưng tệp trạng thái hỏng/thiếu trường ($(@($TepTrangThai) + $banSaoHong -join ', ')). Khôi phục tay theo docs\runbooks\MAY_WINDOWS_PHU.md mục 4.4."
    exit 4
  }
  if ($dungBanSao) { ChuY "Dùng bản sao $($tt.thuMuc)\trang-thai.json — khôi phục cả 3 thiết lập cho chắc" }
  if ((CoKhoa $tt 'pidBuoiDo') -and $tt.pidBuoiDo) {
    $tienTrinhGoc = Get-Process -Id ([int]$tt.pidBuoiDo) -ErrorAction SilentlyContinue
    if ($tienTrinhGoc -and "$($tienTrinhGoc.StartTime.ToFileTimeUtc())" -eq "$($tt.taoBuoiDo)") { Loi "Buổi đo (PID $($tt.pidBuoiDo)) VẪN ĐANG CHẠY — dùng Ctrl+C ở cửa sổ đó (nó tự khôi phục); không khôi phục song song."; exit 4 }
  }
  # Buổi đo B4e bị ngắt: yêu cầu kịch bản hủy (nếu còn), rồi dừng hẳn mọi kịch bản / Chrome thử TRƯỚC khi khôi phục.
  if ($tt.thuMuc -and (Test-Path -LiteralPath (Join-Path $tt.thuMuc 'cho-kich-ban.json'))) {
    try { [IO.File]::WriteAllText((Join-Path $tt.thuMuc 'huy-kich-ban.json'), '{"khoiPhuc":true}', $Utf8) }
    catch { Loi "Chưa khôi phục: không ghi được yêu cầu hủy kịch bản ($_)"; exit 4 }
    if (-not (DungKichBanVaTrinhDuyetThu)) { Loi 'Chưa khôi phục: còn kịch bản / Chrome thử chưa dừng được — đóng chúng rồi chạy lại -KhoiPhuc'; exit 4 }
  }
  if (KhoiPhucTatCa $tt -tatCa:$dungBanSao) { exit 0 } else { exit 4 }
}

# ---------------------------------------------------------------- kiểm tra trước (không đổi gì)
Muc 'Kiểm tra trước (không đổi gì)'
$sanSang = $true
if (-not $IpMayDich -or -not ($IpMayDich -as [ipaddress]) -or ($IpMayDich -as [ipaddress]).AddressFamily -ne 'InterNetwork') { Loi '-IpMayDich phải là IPv4 của Mac'; exit 1 }
if ($IpMayDichV6 -and (($IpMayDichV6 -as [ipaddress]).AddressFamily -ne 'InterNetworkV6')) { Loi '-IpMayDichV6 phải là IPv6 của Mac'; exit 1 }
if ($CongDns -ne 53) { Loi 'DNS bẫy phải ở cổng 53: bộ phân giải của Windows chỉ hỏi cổng 53, cổng khác thì truy vấn hệ thống không bao giờ tới bẫy'; exit 1 }
# Có buổi đo trước CHƯA khôi phục (tệp chính, hoặc BẢN SAO khi tệp chính đã mất)? Gọi trước kiểm tra VÀ lại SAU khi lấy khóa.
function KiemConBuoiChuaKhoiPhuc {
  if (Test-Path -LiteralPath $TepTrangThai) { Loi "Có buổi đo trước CHƯA khôi phục ($TepTrangThai). Chạy với -KhoiPhuc trước."; exit 1 }
  foreach ($dir in (Get-ChildItem -LiteralPath $ThuMucSpike -Directory -Filter 'b2b-*' -ErrorAction SilentlyContinue)) {
    $tepSao = Join-Path $dir.FullName 'trang-thai.json'
    if (-not (Test-Path -LiteralPath $tepSao)) { continue }
    $o = DocJsonAnToan $tepSao
    if (-not $o -or $o.daKhoiPhuc -ne $true) { Loi "Có buổi đo trước CHƯA khôi phục ($tepSao). Chạy với -KhoiPhuc trước."; exit 1 }
  }
}
KiemConBuoiChuaKhoiPhuc
$admin = LaAdmin
if ($admin) { Dat 'Đang chạy với quyền quản trị' } elseif (-not $ChiKiemTra) { Loi 'Buổi đo cần "Run as administrator" (hoặc dùng -ChiKiemTra để chỉ kiểm tra).'; exit 1 } else { ChuY 'Chưa có quyền quản trị (đủ cho -ChiKiemTra; buổi đo thật cần)' }
foreach ($c in 'node', 'pktmon', 'auditpol', 'logman') { if (Get-Command $c -ErrorAction SilentlyContinue) { Dat "Có $c" } else { Loi "Thiếu $c"; $sanSang = $false } }
$card = $null
try { $card = CardDangDung; Dat "Card mạng: $($card.Name) ($($card.InterfaceDescription))" } catch { Loi "$_"; $sanSang = $false }
$ipMayThu = @()
if ($card) {
  $ipMayThu = @(Get-NetIPAddress -InterfaceIndex $card.ifIndex | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notmatch '^(fe80|169\.254)' } | ForEach-Object IPAddress)
  $v4 = @($ipMayThu | Where-Object { $_ -notmatch ':' }); $v6 = @($ipMayThu | Where-Object { $_ -match ':' })
  Dat "Địa chỉ máy này (dùng cho --ip-may-thu và --cho-tai-nhat-ky-tu khi chạy máy đích trên Mac): IPv4 $($v4 -join ', ') · IPv6 $($v6 -join ', ')"
  $dns = DocDns $card
  Dat "DNS hiện tại: IPv4 $(if ($dns.v4.tinh) { 'đặt tay' } else { 'tự động' }) ($($dns.v4.dangDung.Count) máy chủ), IPv6 $(if ($dns.v6.tinh) { 'đặt tay' } else { 'tự động' }) ($($dns.v6.dangDung.Count) máy chủ)"
  if ($v6.Count -gt 0 -and -not $IpMayDichV6) { Loi 'Máy này có IPv6 nhưng thiếu -IpMayDichV6: kế hoạch B.4 bắt buộc đo IPv6, và truy vấn DNS qua IPv6 sẽ không tới bẫy'; $sanSang = $false }
}
$hMayDich = "http://${IpMayDich}:$CongHttp"
try {
  $ch = Invoke-RestMethod -Uri "$hMayDich/cau-hinh.json" -TimeoutSec 5
  Dat "Máy đích trả lời ($hMayDich), vùng DNS '$($ch.vungDns)'"
  if ($ch.vungDns -ne $VungDns) { Loi "Máy đích chạy với --vung-dns='$($ch.vungDns)', cần '$VungDns'"; $sanSang = $false }
} catch { Loi "Không tới được máy đích $hMayDich ($($_.Exception.Message)). Mac đã chạy npm run spike:dich chưa? Tường lửa Mac đã cho phép node chưa?"; $sanSang = $false }
try { $null = Invoke-WebRequest -Uri "$hMayDich/nhat-ky.jsonl?tu=$([uri]::EscapeDataString((Get-Date).ToUniversalTime().ToString('o')))" -TimeoutSec 5 -UseBasicParsing; Dat 'Máy đích cho máy này tải nhật ký' }
catch { Loi 'Máy đích chưa cho tải nhật ký: chạy máy đích với --cho-tai-nhat-ky-tu=<IPv4 máy này>'; $sanSang = $false }
if (Get-NetTCPConnection -LocalPort $CongBay -State Listen -ErrorAction SilentlyContinue) { Loi "Cổng bẫy $CongBay đang bị dùng"; $sanSang = $false } else { Dat "Cổng bẫy $CongBay trống" }
$hangXomCu = $null
if ($HangXomV6Mac) {
  if (-not $IpMayDichV6) { Loi '-HangXomV6Mac cần -IpMayDichV6'; $sanSang = $false }
  elseif ((ChuanMac $HangXomV6Mac) -notmatch '^([0-9A-F]{2}-){5}[0-9A-F]{2}$') { Loi '-HangXomV6Mac phải có dạng aa-bb-cc-dd-ee-ff'; $sanSang = $false }
  elseif ($card) {
    try {
      $hangXomCu = DocHangXom $card $IpMayDichV6
      if ($hangXomCu -and $hangXomCu.state -eq 'Permanent') { Loi "Đã có bản ghi hàng xóm TĨNH cho $IpMayDichV6 ($($hangXomCu.mac)) từ trước — không ghi đè, không gỡ. Gỡ tay rồi chạy lại."; $sanSang = $false }
      else { Dat "Hàng xóm IPv6: chưa có bản ghi tĩnh cho Mac (hiện: $(if ($hangXomCu) { $hangXomCu.state } else { 'không có' }))" }
    } catch { Loi "Không đọc được bảng hàng xóm IPv6: $_"; $sanSang = $false }
  }
}
if ($KichBan) {
  $kb = Join-Path $Goc $KichBan
  # Chỉ có MỘT kịch bản được phép: spike/thu-ranh-gioi.js — và nó LUÔN chạy ở quyền thường (không có đường chạy kịch bản bằng quyền
  # quản trị). Không phải điểm nối lại (junction/liên kết).
  if (-not ($KichBan -match '^spike[\\/]thu-ranh-gioi\.js$') -or -not (Test-Path -LiteralPath $kb) -or ((Get-Item -LiteralPath $kb).Attributes -band [IO.FileAttributes]::ReparsePoint)) { Loi "-KichBan chỉ nhận spike/thu-ranh-gioi.js: $KichBan"; $sanSang = $false }
  else { Dat "Kịch bản đo trình duyệt: $KichBan" }
}
$dsThamSoKb = @()
if ($ThamSoKichBan) {
  if (-not $KichBan) { Loi '-ThamSoKichBan cần -KichBan'; $sanSang = $false }
  $dsThamSoKb = @($ThamSoKichBan -split '\s+' | Where-Object { $_ })
  $saiTs = @($dsThamSoKb | Where-Object { $_ -notmatch '^--[a-z0-9-]+=[A-Za-z0-9,._-]+$' })
  if ($saiTs.Count) { Loi "-ThamSoKichBan có mục không hợp lệ: $($saiTs -join ' ')"; $sanSang = $false } else { Dat "Tham số kịch bản: $($dsThamSoKb -join ' ')" }
}
# B4e nhận theo ĐƯỜNG DẪN THẬT đã chuẩn hóa (không theo chuỗi: "spike//thu-ranh-gioi.js" vẫn là cùng tệp).
$laB4e = [bool]$KichBan   # -KichBan chỉ nhận spike/thu-ranh-gioi.js (kiểm ở trên)
if ($admin) {
  $pkChay = PhienPktmonDangChay
  if ($pkChay -eq $true) { Loi 'pktmon đang ghi cho việc khác (phiên PktMon đang chạy) — không can thiệp'; $sanSang = $false }
  elseif ($null -eq $pkChay) { Loi 'Không kiểm được pktmon có bận không (logman query lỗi)'; $sanSang = $false }
  else { Dat 'pktmon không bận' }
  $pf = ChayNgoai 'pktmon' @('filter', 'list')
  if ($pf.Out -match '(?m)^\s*\d+\s') { Loi "pktmon đang có bộ lọc (bản ghi sẽ không đủ) — không can thiệp:`n$($pf.Out)"; $sanSang = $false } else { Dat 'pktmon không có bộ lọc' }
} else { ChuY 'Chưa kiểm được pktmon có bận không (cần quyền quản trị) — buổi đo thật sẽ kiểm lại' }

Muc 'Buổi đo sẽ TẠM THỜI đổi (và khôi phục, đọc lại để xác nhận)'
Write-Host "  1. DNS card '$(if ($card) { $card.Name })' -> $IpMayDich$(if ($IpMayDichV6) { ", $IpMayDichV6" }) (~1 phút; lúc đó không duyệt web được)"
Write-Host '  2. Bật kiểm toán Filtering Platform Connection (5156/5157); sau đó đặt CHỈ mục này về giá trị gốc'
Write-Host '  3. pktmon ghi gói tin trên card mạng (tệp trong .spike-data, không lên git)'
if ($HangXomV6Mac) { Write-Host "  4. Bản ghi hàng xóm IPv6 tĩnh $IpMayDichV6 -> $(ChuanMac $HangXomV6Mac) trên card '$(if ($card) { $card.Name })' (mất khi khởi động lại; buổi đo tự gỡ)" }
if ($KichBan) { Write-Host "  Sau lưu lượng đối chứng: chạy kịch bản $KichBan (cửa sổ trình duyệt có thể hiện lên)" }
Write-Host '  Tác dụng phụ: xóa bộ nhớ đệm DNS; chạy bẫy loopback (node) trong lúc đo; thêm sự kiện vào nhật ký Security'
if ($ChiKiemTra) {
  Write-Host ''
  if ($sanSang -and $admin) { Write-Host 'KẾT QUẢ: SẴN SÀNG.' -ForegroundColor Green; exit 0 }
  if ($sanSang) { Write-Host 'KẾT QUẢ: SẴN SÀNG PHẦN KHÔNG CẦN QUYỀN QUẢN TRỊ — pktmon và kiểm toán chỉ kiểm được khi chạy thật bằng quyền quản trị.' -ForegroundColor Green; exit 0 }
  Write-Host 'KẾT QUẢ: CHƯA SẴN SÀNG — sửa các dòng [LỖI].' -ForegroundColor Red; exit 1
}
if (-not $sanSang) { Write-Host 'KẾT QUẢ: CHƯA SẴN SÀNG — sửa các dòng [LỖI], không đổi gì.' -ForegroundColor Red; exit 1 }
$loiKhoa = LayKhoaBuoiDo
if ($loiKhoa) { Loi "Không bắt đầu: $loiKhoa."; exit 1 }
KiemConBuoiChuaKhoiPhuc   # lại, SAU khi giữ khóa (buổi khác có thể vừa thay đổi máy rồi bị ngắt)

# ---------------------------------------------------------------- tệp trạng thái (TRƯỚC mọi thay đổi)
$thoiDiem = (Get-Date).ToString('yyyyMMdd-HHmmss')
$thuMuc = Join-Path $ThuMucSpike "b2b-$thoiDiem"
New-Item -ItemType Directory -Force -Path $thuMuc | Out-Null
$tt = [ordered]@{
  thuMuc = $thuMuc; thoiDiem = $thoiDiem
  buoc = [ordered]@{ dns = $false; kiemToan = $false; pktmon = $false }
  dnsGoc = (DocDns $card); kiemToanGoc = (DocKiemToan $thuMuc 'kiem-toan-goc.csv')
  pktmonSapBat = $false; pktmonNhanDienDuoc = $null; pktmonStatusCoTep = $null; pktmonDangDung = $false; pktmonDaDung = $false; bayPid = $null
  # Danh tính tiến trình buổi đo: -KhoiPhuc từ chối khi tiến trình này còn sống (không khôi phục song song với buổi đang chạy).
  pidBuoiDo = $PID; taoBuoiDo = "$((Get-Process -Id $PID).StartTime.ToFileTimeUtc())"
}
if ($HangXomV6Mac) {
  $tt.buoc.hangXom = $false
  $tt.hangXom = [ordered]@{ guid = "$($card.InterfaceGuid)"; ip = $IpMayDichV6; mac = (ChuanMac $HangXomV6Mac); truoc = $(if ($hangXomCu) { $hangXomCu.state } else { $null }) }
}
function LuuTrangThai { GhiNguyenTu $TepTrangThai $tt; GhiNguyenTu (Join-Path $tt.thuMuc 'trang-thai.json') $tt }
LuuTrangThai
Dat "Đã lưu trạng thái gốc (kiểm toán WFP gốc = $($tt.kiemToanGoc)): $thuMuc"

$bay = $null
$choKichBan = $null   # B4e: giao ước đang mở với chương trình quyền thường (để hủy + chờ khi lỗi)
$doXong = $false
$tBatDau = $null
try {
  Muc 'Đổi tạm thiết lập'
  $tt.buoc.kiemToan = $true; LuuTrangThai   # ghi "sắp đổi" TRƯỚC khi đổi
  DatKiemToan 3
  Dat 'Bật kiểm toán 5156/5157'
  $tt.buoc.dns = $true; LuuTrangThai
  $dnsMoi = @($IpMayDich) + @($(if ($IpMayDichV6) { $IpMayDichV6 }))
  Set-DnsClientServerAddress -InterfaceIndex $card.ifIndex -ServerAddresses $dnsMoi
  Clear-DnsClientCache
  Dat "DNS -> $($dnsMoi -join ', ')"
  if ($HangXomV6Mac) {
    # Kiểm lại NGAY trước khi thêm (bản ghi tĩnh có thể vừa xuất hiện sau bước kiểm tra trước): có => dừng, không đè.
    $truocThem = DocHangXom $card $IpMayDichV6
    if ($truocThem -and $truocThem.state -eq 'Permanent') { throw "bản ghi hàng xóm tĩnh cho $IpMayDichV6 vừa xuất hiện ($($truocThem.mac)) — không ghi đè" }
    $tt.buoc.hangXom = $true; LuuTrangThai   # ghi "sắp thêm" TRƯỚC khi thêm
    $r = ChayNgoai 'netsh' @('interface', 'ipv6', 'add', 'neighbors', $card.Name, $IpMayDichV6, $tt.hangXom.mac, 'store=active')
    if (-not $r.Ok) { throw "netsh add neighbors: $($r.Out)" }
    $nay = DocHangXom $card $IpMayDichV6
    if (-not $nay -or $nay.state -ne 'Permanent' -or $nay.mac -ne $tt.hangXom.mac) { throw 'thêm bản ghi hàng xóm IPv6 nhưng đọc lại không thấy đúng' }
    Dat "Hàng xóm IPv6 tĩnh $IpMayDichV6 -> $($tt.hangXom.mac)"
  }
  # Một chuỗi đối số có nháy kép: đường dẫn có dấu cách không bị tách, và dòng lệnh chứa nguyên thư mục buổi đo (để tìm lại).
  $bay = Start-Process -FilePath 'node' -ArgumentList "tools/test-net/bay-loopback.js --cong=$CongBay `"--nhat-ky=$(Join-Path $thuMuc 'bay-loopback.jsonl')`"" -PassThru -WindowStyle Hidden
  $tt.bayPid = $bay.Id; LuuTrangThai
  Start-Sleep -Seconds 2
  if ($bay.HasExited) { throw 'Bẫy loopback không chạy được' }
  Dat "Bẫy loopback chạy (cổng $CongBay)"
  if ((PhienPktmonDangChay) -ne $false) { throw 'pktmon đang chạy cho việc khác (hoặc không kiểm được) — dừng, không can thiệp' }
  # pktmon chỉ cho MỘT phiên: start thành công => phiên này chắc chắn là của buổi đo. Ghi "sắp bật" trước, "đã bật" sau.
  $etl = Join-Path $thuMuc 'goi-tin.etl'
  $tt.pktmonSapBat = $true; LuuTrangThai
  $r = ChayNgoai 'pktmon' @('start', '--capture', '--comp', 'nics', '--pkt-size', '0', '--file-name', $etl, '--file-size', '1024')
  if (-not $r.Ok) { $tt.pktmonSapBat = $false; LuuTrangThai; throw "pktmon start (không bật được, không động tới pktmon): $($r.Out)" }
  $tt.buoc.pktmon = $true
  # Hiệu chỉnh cách XÁC NHẬN dừng trên đúng máy này: logman thấy phiên PktMon? pktmon status nêu tệp ghi của buổi đo?
  $tt.pktmonNhanDienDuoc = ((PhienPktmonDangChay) -eq $true)
  $tt.pktmonStatusCoTep = (PktmonCuaToi $etl)
  LuuTrangThai
  if (-not $tt.pktmonNhanDienDuoc -and -not $tt.pktmonStatusCoTep) {
    throw 'pktmon đã bật nhưng máy này không có cách nào xác nhận được lúc dừng (logman không thấy phiên PktMon, pktmon status không nêu tệp ghi) — dừng buổi đo trước khi phát lưu lượng; báo Claude để sửa cách nhận diện'
  }
  Dat "pktmon bắt đầu ghi (xác nhận dừng bằng: $(if ($tt.pktmonNhanDienDuoc) { 'logman' } else { 'pktmon status' }))"
  Start-Sleep -Seconds 2

  Muc 'Lưu lượng đối chứng'
  $tBatDau = Get-Date
  $a = @('tools/test-net/doi-chung.js', "--may-dich=$IpMayDich", "--vung-dns=$VungDns", "--cong-bay=$CongBay",
         "--cong-http=$CongHttp", "--cong-https=$CongHttps", "--cong-stun=$CongStun", "--cong-dns=$CongDns", "--cong-quic=$CongQuic",
         "--ke-khai=$(Join-Path $thuMuc 'doi-chung.json')")
  if ($IpMayDichV6) { $a += "--may-dich-v6=$IpMayDichV6" }
  # Chạy qua Start-Process để biết PID: bộ chấm B4e nhận ra lưu lượng (cố ý đi thẳng) của tiến trình này là NGOÀI PHIÊN.
  $pDc = Start-Process -FilePath 'node' -ArgumentList ($a | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -NoNewWindow -PassThru -Wait
  $script:pidDoiChung = $pDc.Id
  $script:doiDoiChung = @([long]([DateTimeOffset]$pDc.StartTime).ToUnixTimeMilliseconds(), [long]([DateTimeOffset]$pDc.ExitTime).ToUnixTimeMilliseconds())
  if ($pDc.ExitCode -ne 0) { throw 'doi-chung.js lỗi' }
  if ($KichBan) {
    Muc "Kịch bản đo trình duyệt ($KichBan)"
    $a = @($KichBan, "--thu-muc=$thuMuc", "--may-dich=$IpMayDich")
    if ($IpMayDichV6) { $a += "--may-dich-v6=$IpMayDichV6" }
    $a += $dsThamSoKb
    if ($laB4e) {
      # B4e: trình duyệt PHẢI chạy ở quyền thường (Chrome chạy bằng quyền quản trị tự mở lại ở quyền thường rồi thoát — ra ngoài
      # Job và kênh CDP; gặp 19/11/2026). Giao ước tệp với tools/test-net/chay-kich-ban-ngoai.js (quyền thường), gắn MÃ PHIÊN ngẫu
      # nhiên: cho-kich-ban.json (buổi đo ghi) → kich-ban-nhan.json (chương trình nhận việc, độc quyền) → kich-ban-song.json (báo
      # sống mỗi 5 giây) → kich-ban-xong.json (mã phiên + mã thoát). Lỗi/Ctrl+C/quá giờ: ghi huy-kich-ban.json, chờ kịch bản dừng
      # có dọn dẹp (tối đa 3 phút) rồi mới khôi phục.
      $tepCho = Join-Path $thuMuc 'cho-kich-ban.json'; $tepXong = Join-Path $thuMuc 'kich-ban-xong.json'
      $tepNhan = Join-Path $thuMuc 'kich-ban-nhan.json'; $tepSong = Join-Path $thuMuc 'kich-ban-song.json'
      foreach ($t in $tepXong, $tepNhan, $tepSong, (Join-Path $thuMuc 'huy-kich-ban.json')) { if (Test-Path -LiteralPath $t) { throw "thư mục buổi đo đã có tệp giao ước cũ: $t" } }
      $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $byte = New-Object byte[] 32; $rng.GetBytes($byte); $phien = -join ($byte | ForEach-Object { '{0:x2}' -f $_ })
      $choKichBan = @{ phien = $phien; thuMuc = $thuMuc }
      GhiNguyenTu $tepCho ([ordered]@{ phien = $phien; mayDich = $IpMayDich; mayDichV6 = $(if ($IpMayDichV6) { $IpMayDichV6 } else { $null }); thamSo = @($dsThamSoKb) })
      ChuY 'Chờ kịch bản trình duyệt chạy ở QUYỀN THƯỜNG: node tools/test-net/chay-kich-ban-ngoai.js (Claude chạy) — nhận việc trong 10 phút, tối đa 3 giờ'
      $tCho = Get-Date; $han = $tCho.AddHours(3); $tNhan = $null
      while (-not (Test-Path -LiteralPath $tepXong)) {
        $now = Get-Date
        if ($now -gt $han) { throw 'hết 3 giờ chờ kịch bản quyền thường' }
        if (-not $tNhan -and (Test-Path -LiteralPath $tepNhan)) {
          $nh = DocJsonAnToan $tepNhan
          if (-not $nh -or $nh.phien -ne $phien) { throw 'kich-ban-nhan.json không khớp mã phiên' }
          $tNhan = $now; Dat "Chương trình quyền thường đã nhận kịch bản (PID $($nh.pid))"
        }
        if (-not $tNhan -and $now -gt $tCho.AddMinutes(10)) { throw 'không có chương trình quyền thường nào nhận kịch bản trong 10 phút' }
        if ($tNhan -and $now -gt $tNhan.AddSeconds(60)) {
          $song = Get-Item -LiteralPath $tepSong -ErrorAction SilentlyContinue
          if (-not $song -or $song.LastWriteTime -lt $now.AddSeconds(-60)) { throw 'chương trình quyền thường ngừng báo sống quá 60 giây' }
        }
        Start-Sleep -Seconds 2
      }
      $nh = DocJsonAnToan $tepNhan
      if (-not $nh -or $nh.phien -ne $phien) { throw 'kich-ban-nhan.json thiếu hoặc sai mã phiên' }
      $kq = DocJsonAnToan $tepXong
      if (-not $kq -or $kq.phien -ne $phien -or -not (($kq.maThoat -is [int]) -or ($kq.maThoat -is [long]))) { throw 'kich-ban-xong.json không hợp lệ hoặc sai mã phiên' }
      $choKichBan = $null
      if ($kq.maThoat -ne 0) { throw "kịch bản $KichBan lỗi (mã $($kq.maThoat))" }
      # Bằng chứng gắn với buổi này: kê khai mang đúng mã phiên, đã xong, đúng loại proxy và họ địa chỉ đã yêu cầu.
      $kk = DocJsonAnToan (Join-Path $thuMuc 'ke-khai-b4.json')
      $muon = @{}; foreach ($x in $dsThamSoKb) { if ($x -match '^--([a-z0-9-]+)=(.*)$') { $muon[$Matches[1]] = $Matches[2] } }
      if (-not $kk -or $kk.phien -ne $phien -or -not $kk.xong -or $kk.loai -ne $muon['loai'] -or $kk.ho -ne $(if ($muon['ho']) { $muon['ho'] } else { 'v4' })) { throw 'kê khai B4e không khớp buổi đo (mã phiên / loại proxy / họ địa chỉ)' }
      Dat 'Kịch bản trình duyệt (quyền thường) xong — kê khai khớp mã phiên'
      # TRƯỚC khi ngừng ghi gói tin: đóng giao ước và xác nhận không còn kịch bản / Chrome thử nào. Còn sót (phải dừng) = có thể có
      # lưu lượng sau lúc chốt khoảng đo ⇒ buổi đo không tính.
      [IO.File]::WriteAllText((Join-Path $thuMuc 'huy-kich-ban.json'), '{"ketThuc":true}', $Utf8)
      if (-not (DungKichBanVaTrinhDuyetThu)) { throw 'không dừng được kịch bản / Chrome thử còn chạy sau khi kịch bản báo xong' }
      if ($script:daPhaiDung) { throw 'còn kịch bản / Chrome thử chạy SAU khi kịch bản báo xong (đã dừng) — buổi đo không tính' }
    } else { throw 'kịch bản chỉ chạy được qua giao ước quyền thường' }
  }
  Start-Sleep -Seconds 3
  $tKetThuc = Get-Date
  $tt.pktmonDangDung = $true; LuuTrangThai   # ghi "đang dừng" TRƯỚC: bị ngắt sau đây thì khôi phục không mặc định dừng phiên khác
  $r = ChayNgoai 'pktmon' @('stop')
  if (-not $r.Ok) { throw "pktmon stop: $($r.Out)" }
  [void](ChayNgoai 'pktmon' @('unload'))
  Start-Sleep -Milliseconds 500
  # Xác nhận đã dừng NGAY (bằng cách đã hiệu chỉnh), rồi xóa cờ sở hữu: từ đây khôi phục không bao giờ dừng một phiên pktmon
  # bật sau (của việc khác).
  $daDung = if ($tt.pktmonNhanDienDuoc) { (PhienPktmonDangChay) -eq $false } else { (PktmonCuaToi $etl) -eq $false }
  if (-not $daDung) { throw 'pktmon stop báo xong nhưng chưa xác nhận được đã dừng' }
  $tt.buoc.pktmon = $false; $tt.pktmonSapBat = $false; $tt.pktmonDaDung = $true; LuuTrangThai
  Dat 'pktmon dừng ghi (đã xác nhận)'

  Muc 'Lấy sự kiện WFP 5156/5157 (chỉ trong khoảng buổi đo, chỉ chiều ra)'
  $ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 5156, 5157; StartTime = $tBatDau.AddSeconds(-5); EndTime = $tKetThuc.AddSeconds(5) } -ErrorAction Stop)
  $wfp = foreach ($e in $ev) {
    $d = @{}; foreach ($x in ([xml]$e.ToXml()).Event.EventData.Data) { $d[$x.Name] = $x.'#text' }
    if ($d.Direction -ne '%%14593') { continue } # chỉ kết nối ra
    [ordered]@{ id = $e.Id; t = [long]([DateTimeOffset]$e.TimeCreated).ToUnixTimeMilliseconds(); ung = $d.Application
      src = $d.SourceAddress; congNguon = [int]$d.SourcePort; dich = $d.DestAddress; congDich = [int]$d.DestPort; giaoThuc = [int]$d.Protocol
      pid = [int]$d.ProcessID }   # PID tiến trình (B4: quy kết nối cho vai trò theo PID của phiên, không chỉ theo đường dẫn)
  }
  [IO.File]::WriteAllText((Join-Path $thuMuc 'wfp.json'), (ConvertTo-Json @($wfp) -Depth 3), $Utf8)
  Dat "$(@($wfp).Count) sự kiện WFP chiều ra (trên $($ev.Count) sự kiện)"
  # Nhật ký Security có giới hạn dung lượng và tự ghi đè sự kiện cũ: sự kiện cũ nhất còn lại phải trước lúc bắt đầu đo, nếu không
  # là đã mất sự kiện WFP của đầu buổi (bộ chấm B4e coi là CHƯA CHỨNG MINH).
  $cuNhat = Get-WinEvent -LogName Security -MaxEvents 1 -Oldest -ErrorAction SilentlyContinue
  $msCuNhat = if ($cuNhat) { [long]([DateTimeOffset]$cuNhat.TimeCreated).ToUnixTimeMilliseconds() } else { $null }
  [IO.File]::WriteAllText((Join-Path $thuMuc 'wfp-meta.json'), (ConvertTo-Json ([ordered]@{ suKienCuNhat = $msCuNhat; batDau = [long]([DateTimeOffset]$tBatDau).ToUnixTimeMilliseconds(); ketThuc = [long]([DateTimeOffset]$tKetThuc).ToUnixTimeMilliseconds(); pidDoiChung = $script:pidDoiChung; doiDoiChung = $script:doiDoiChung })), $Utf8)
  if ($null -eq $msCuNhat -or $cuNhat.TimeCreated -gt $tBatDau.AddSeconds(-5)) { ChuY 'Nhật ký Security đã ghi đè sự kiện của đầu buổi đo — thiếu WFP (buổi đo nên ngắn hơn)' }
  $doXong = $true
} catch {
  Loi "Buổi đo dừng: $_"
} finally {
  if ($choKichBan) {
    # Buổi đo dừng khi kịch bản quyền thường có thể đang chạy: yêu cầu nó dừng CÓ DỌN DẸP, chờ tối đa 3 phút, rồi mới khôi phục.
    try {
      $tepHuy = Join-Path $choKichBan.thuMuc 'huy-kich-ban.json'; $tepXong = Join-Path $choKichBan.thuMuc 'kich-ban-xong.json'
      GhiNguyenTu $tepHuy ([ordered]@{ phien = $choKichBan.phien })
      $hanHuy = (Get-Date).AddMinutes(3)
      while (-not (Test-Path -LiteralPath $tepXong) -and (Test-Path -LiteralPath (Join-Path $choKichBan.thuMuc 'kich-ban-nhan.json')) -and (Get-Date) -lt $hanHuy) { Start-Sleep -Seconds 2 }
      if ((Test-Path -LiteralPath (Join-Path $choKichBan.thuMuc 'kich-ban-nhan.json')) -and -not (Test-Path -LiteralPath $tepXong)) { Loi 'Kịch bản quyền thường chưa xác nhận đã dừng — kiểm tay cửa sổ Chrome thử còn mở' }
      else { Dat 'Kịch bản quyền thường đã dừng (hoặc chưa từng nhận việc)' }
    } catch { Loi "hủy kịch bản quyền thường: $_" }
  }
  $dungDuoc = $true
  if ($laB4e) {
    # Cả khi kịch bản báo xong: không được khôi phục khi còn kịch bản / Chrome thử chạy (đối chứng có đường đi thẳng).
    # Đóng giao ước (tệp hủy) để không chương trình nào nhận việc muộn; ghi không được ⇒ KHÔNG khôi phục.
    $huyOk = $true
    if (Test-Path -LiteralPath (Join-Path $thuMuc 'cho-kich-ban.json')) {
      try { if (-not (Test-Path -LiteralPath (Join-Path $thuMuc 'huy-kich-ban.json'))) { [IO.File]::WriteAllText((Join-Path $thuMuc 'huy-kich-ban.json'), '{"ketThuc":true}', $Utf8) } }
      catch { Loi "không ghi được yêu cầu hủy kịch bản: $_"; $huyOk = $false }
    }
    $dungDuoc = $huyOk -and (DungKichBanVaTrinhDuyetThu)
  }
  if ($bay -and -not $bay.HasExited) { Stop-Process -Id $bay.Id -Force -ErrorAction SilentlyContinue }
  if ($dungDuoc) { $khoiPhucOk = KhoiPhucTatCa $tt } else { Loi 'CHƯA khôi phục vì còn kịch bản / Chrome thử chưa dừng được — đóng chúng rồi chạy -KhoiPhuc'; $khoiPhucOk = $false }
}
if (-not $khoiPhucOk) { exit 4 }
if (-not $doXong) { Write-Host 'Buổi đo KHÔNG hoàn tất (thiết lập đã khôi phục). Xem dòng [LỖI] ở trên.' -ForegroundColor Red; exit 1 }

Muc 'Phân tích độ phủ'
$pcap = Join-Path $thuMuc 'goi-tin.pcapng'
$r = ChayNgoai 'pktmon' @('etl2pcap', (Join-Path $thuMuc 'goi-tin.etl'), '--out', $pcap)
if (-not $r.Ok) { ChuY "Không chuyển được bản ghi gói tin (nguồn gói tin sẽ thiếu => CHƯA CHỨNG MINH): $($r.Out)" }
$tu = [uri]::EscapeDataString($tBatDau.AddSeconds(-10).ToUniversalTime().ToString('o'))
$a = @('tools/test-net/do-phu.js', "--ke-khai=$(Join-Path $thuMuc 'doi-chung.json')", "--may-dich=$hMayDich/nhat-ky.jsonl?tu=$tu",
       "--bay=$(Join-Path $thuMuc 'bay-loopback.jsonl')", "--wfp=$(Join-Path $thuMuc 'wfp.json')", "--ip-may-thu=$($ipMayThu -join ',')")
if (Test-Path -LiteralPath $pcap) { $a += "--pcap=$pcap" }
& node @a
$ma = $LASTEXITCODE
if ($laB4e) {
  Muc 'Chấm ranh giới mạng B4e (S1–S14)'
  $msTu = [long]([DateTimeOffset]$tBatDau).ToUnixTimeMilliseconds(); $msDen = [long]([DateTimeOffset]$tKetThuc).ToUnixTimeMilliseconds()
  & node 'tools/test-net/danh-gia-b4.js' "--thu-muc=$thuMuc" "--mac=$IpMayDich" "--ip-may-thu=$($ipMayThu -join ',')" "--ghi-tu=$msTu" "--ghi-den=$msDen"
  $maB4 = $LASTEXITCODE
  if ($ma -ne 0) { ChuY 'Độ phủ công cụ đo trong buổi này CHƯA ĐẠT — kết quả B4e không dùng được (chưa chứng minh)'; if ($maB4 -eq 0) { $maB4 = 2 } }
  $ma = $maB4
}
Write-Host ''
Write-Host "Mọi tệp của buổi đo: $thuMuc (không lên git)."
exit $ma
