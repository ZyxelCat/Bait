; Inno Setup: установщик Байта (x64, per-user в %LOCALAPPDATA%\Bait)
; Сборка: "C:\Users\Bite\AppData\Local\Programs\Inno Setup 6\ISCC.exe" installer\bait.iss

#define AppName "Байт"
#define AppVersion "0.1.0"
#define SourceDir "C:\BaitDev\dist\Bait"

[Setup]
AppId={{8F2C41B7-7A63-4E2B-9A11-BA17A11CE001}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=zyxcat
VersionInfoVersion=0.1.0
DefaultDirName={localappdata}\Bait
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=C:\BaitDev\dist
OutputBaseFilename=Bait-Setup-0.1.0
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
UninstallDisplayIcon={app}\Bait.exe
UninstallDisplayName={#AppName}
CloseApplications=yes
SetupLogging=yes

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "Создать ярлык на рабочем столе"; GroupDescription: "Ярлыки:"; Flags: checkedonce
Name: "autostart"; Description: "Запускать Байта при входе в Windows"; GroupDescription: "Автозапуск:"; Flags: unchecked

[Files]
Source: "{#SourceDir}\Bait.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.dat"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\*.json5"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "{#SourceDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\LICENSES.chromium.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\version"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\locales\*"; DestDir: "{app}\locales"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\resources\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\engine\*"; DestDir: "{app}\engine"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\voice-runtime\*"; DestDir: "{app}\voice-runtime"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "__pycache__\*,*.pyc"
Source: "{#SourceDir}\univer\*"; DestDir: "{app}\univer"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\data\*"; DestDir: "{app}\data"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

[Dirs]
Name: "{app}\models"
Name: "{app}\logs"
Name: "{app}\db"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\Bait.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Bait.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Bait"; ValueData: """{app}\Bait.exe"""; Tasks: autostart; Flags: uninsdeletevalue

[Run]
Filename: "{app}\Bait.exe"; Description: "Запустить {#AppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\db"
Type: filesandordirs; Name: "{app}\voice-runtime"
Type: filesandordirs; Name: "{app}\univer"
Type: filesandordirs; Name: "{app}\data"
Type: files; Name: "{app}\models\*.gguf"
Type: files; Name: "{app}\models\*.part"

[Code]
type
  TMemoryStatusEx = record
    dwLength: DWORD;
    dwMemoryLoad: DWORD;
    ullTotalPhys: Int64;
    ullAvailPhys: Int64;
    ullTotalPageFile: Int64;
    ullAvailPageFile: Int64;
    ullTotalVirtual: Int64;
    ullAvailVirtual: Int64;
    ullAvailExtendedVirtual: Int64;
  end;

function GlobalMemoryStatusEx(var lpBuffer: TMemoryStatusEx): BOOL;
  external 'GlobalMemoryStatusEx@kernel32.dll stdcall';

function InitializeSetup(): Boolean;
var
  gb: Extended;
  m: TMemoryStatusEx;
begin
  Result := True;
  m.dwLength := SizeOf(m);
  if GlobalMemoryStatusEx(m) then
    gb := m.ullTotalPhys / (1024 * 1024 * 1024)
  else
    gb := 0;
  if (gb > 0) and (gb < 6) then
  begin
    if MsgBox('На этом компьютере ' + IntToStr(Round(gb)) + ' ГБ оперативной памяти.' + #13#10 +
              'Байту комфортно от 8 ГБ, при 6 ГБ и меньше ответы будут медленными.' + #13#10#13#10 +
              'Продолжить установку?', mbConfirmation, MB_YESNO) = IDNO then
      Result := False;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  FreeBytes, TotalBytes: Int64;
  need: Int64;
begin
  Result := True;
  if CurPageID = wpSelectDir then
  begin
    need := Int64(6) * 1024 * 1024 * 1024; { 6 ГБ: программа, движок, офис и модель }
    if GetSpaceOnDisk64(WizardDirValue, FreeBytes, TotalBytes) then
    begin
      if FreeBytes < need then
      begin
        MsgBox('На диске недостаточно места.' + #13#10 +
               'Нужно минимум 6 ГБ (программа, движок, офисные инструменты и модель).' + #13#10 +
               'Свободно: ' + IntToStr(FreeBytes div (1024 * 1024)) + ' МБ.', mbError, MB_OK);
        Result := False;
      end;
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    { папки для данных, если их ещё нет }
    ForceDirectories(ExpandConstant('{app}\models'));
    ForceDirectories(ExpandConstant('{app}\logs'));
    ForceDirectories(ExpandConstant('{app}\db'));
  end;
end;
