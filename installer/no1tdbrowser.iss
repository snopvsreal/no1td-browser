; Bộ cài no1tdBrowser: mang sẵn Python + thư viện, không cần mạng lúc cài. Nhân trình duyệt KHÔNG đóng gói (giấy phép của
; ShardX không cho phát hành lại): app tự tải ở Cài đặt > Trình duyệt. Chạy qua installer\build.py.
#ifndef AppVer
  #define AppVer "0.0.0"
#endif
[Setup]
AppId={{95CD9996-ACD0-43D8-BD9E-03B618F5751D}
AppName=no1tdBrowser
AppVersion={#AppVer}
AppVerName=no1tdBrowser {#AppVer}
AppPublisher=no1td
SourceDir=..
OutputDir=installer\out
OutputBaseFilename=no1tdBrowser-Setup-{#AppVer}
SetupIconFile=n1b\web\static\icon.ico
UninstallDisplayIcon={app}\no1tdBrowser.exe
UninstallDisplayName=no1tdBrowser
; Không dùng Program Files (cần admin, không ghi được data) hay AppData (có máy chặn chạy exe trong đó)
DefaultDirName={sd}\no1tdBrowser
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern dynamic windows11 includetitlebar
WizardImageFile=build\side.png
WizardSmallImageFile=build\small.png
DisableWelcomePage=no
AppMutex=Local\no1tdBrowser-app
CloseApplications=no
RedirectionGuard=no

[Languages]
Name: "vi"; MessagesFile: "installer\Vietnamese.isl"

[Tasks]
Name: "desktop"; Description: "Tạo biểu tượng no1tdBrowser trên Desktop"

[InstallDelete]
; bản mới không lẫn file của bản cũ. data\ không đụng tới
Type: filesandordirs; Name: "{app}\n1b"
Type: filesandordirs; Name: "{app}\python"

[Files]
Source: "build\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\no1tdBrowser"; Filename: "{app}\no1tdBrowser.exe"; WorkingDir: "{app}"; AppUserModelID: "no1td.browser"
Name: "{autodesktop}\no1tdBrowser"; Filename: "{app}\no1tdBrowser.exe"; WorkingDir: "{app}"; AppUserModelID: "no1td.browser"; Tasks: desktop

[Run]
Filename: "{app}\no1tdBrowser.exe"; Description: "Mở no1tdBrowser"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\n1b"
Type: filesandordirs; Name: "{app}\python"

[Code]
// Hồ sơ mở bằng lối tắt riêng chạy ngoài app: Python đi kèm còn bị giữ thì không chép đè được
procedure StopPython;
var RC: Integer;
begin
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
       '-NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like ''' +
       ExpandConstant('{app}') + '\python\*'' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }; Start-Sleep 1"',
       '', SW_HIDE, ewWaitUntilTerminated, RC);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if DirExists(ExpandConstant('{app}\python')) then StopPython;
end;

function HasWebView2: Boolean;
var V: String;
begin
  Result :=
    (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) and (V <> '') and (V <> '0.0.0.0')) or
    (RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) and (V <> '') and (V <> '0.0.0.0'));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var RC: Integer;
begin
  if (CurStep <> ssPostInstall) or HasWebView2 then Exit;
  WizardForm.StatusLabel.Caption := 'Đang cài Microsoft Edge WebView2 (cần mạng)…';
  try
    DownloadTemporaryFile('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'MicrosoftEdgeWebview2Setup.exe', '', nil);
    Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, RC);
  except
    Log(GetExceptionMessage);
  end;
  if (not HasWebView2) and (not WizardSilent) then
    MsgBox('Chưa cài được Microsoft Edge WebView2, no1tdBrowser cần nó để hiện cửa sổ.' + #13#10 + 'Tải ở https://developer.microsoft.com/microsoft-edge/webview2/ rồi mở lại app.', mbInformation, MB_OK);
end;
