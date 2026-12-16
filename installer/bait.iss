; Inno Setup: установщик Байта (x64, per-user в %LOCALAPPDATA%\Bait)
; Две версии из одного скрипта:
;   базовая (модель качается из интернета):
;     ISCC.exe /DFlavor=base installer\bait.iss
;   полная офлайн (модель внутри):
;     ISCC.exe /DFlavor=full installer\bait.iss

#ifndef Flavor
#define Flavor "base"
#endif

#define AppName "Байт"
#define AppVersion "0.1.16"
#define SourceDir "C:\BaitDev\dist\Bait"

#if Flavor == "full"
#define OutName "Bait-Full-Offline-Setup-0.1.16"
#define FlavorTitle "полная офлайн-версия"
#define ModelIncluded 1
#define NeedDiskMb 6
#else
#define OutName "Bait-Base-Internet-Setup-0.1.16"
#define FlavorTitle "базовая версия, остальное скачивается из интернета"
#define ModelIncluded 0
#define NeedDiskMb 5
#endif

[Setup]
AppId={{8F2C41B7-7A63-4E2B-9A11-BA17A11CE001}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion} — {#FlavorTitle}
AppPublisher=zyxcat
VersionInfoVersion=0.1.16
VersionInfoDescription={#AppName} {#AppVersion} — {#FlavorTitle}
SetupIconFile=C:\BaitDev\installer\bait.ico
DefaultDirName={localappdata}\Bait
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=C:\BaitDev\dist
OutputBaseFilename={#OutName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
UninstallDisplayIcon={app}\Bait.exe
UninstallDisplayName={#AppName} {#AppVersion} ({#FlavorTitle})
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
Source: "{#SourceDir}\voice\*"; DestDir: "{app}\voice"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
#if Flavor == "full"
Source: "{#SourceDir}\engine\*"; DestDir: "{app}\engine"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\voice-runtime\*"; DestDir: "{app}\voice-runtime"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "__pycache__\*,*.pyc"
Source: "{#SourceDir}\univer\*"; DestDir: "{app}\univer"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif
#if ModelIncluded
Source: "{#SourceDir}\models\*.gguf"; DestDir: "{app}\models"; Flags: ignoreversion
#endif

[Dirs]
Name: "{app}\models"
Name: "{app}\logs"
Name: "{app}\db"
Name: "{app}\data"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\Bait.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Bait.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Bait"; ValueData: """{app}\Bait.exe"""; Tasks: autostart; Flags: uninsdeletevalue

[Run]
Filename: "{app}\Bait.exe"; Description: "Запустить {#AppName}"; Flags: nowait postinstall

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\db"
Type: filesandordirs; Name: "{app}\engine"
Type: filesandordirs; Name: "{app}\voice-runtime"
Type: filesandordirs; Name: "{app}\univer"
Type: filesandordirs; Name: "{app}\data"
Type: files; Name: "{app}\models\*.gguf"
Type: files; Name: "{app}\models\*.part"
Type: files; Name: "{app}\.bait-*"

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
    need := Int64({#NeedDiskMb}) * 1024 * 1024 * 1024;
    if GetSpaceOnDisk64(WizardDirValue, FreeBytes, TotalBytes) then
    begin
      if FreeBytes < need then
      begin
        MsgBox('На диске недостаточно места.' + #13#10 +
               'Нужно минимум {#NeedDiskMb} ГБ.' + #13#10 +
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
    ForceDirectories(ExpandConstant('{app}\data'));
  end;
end;
