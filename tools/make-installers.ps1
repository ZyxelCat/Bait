# Build Bait installers: base (model from internet) and full offline (model inside).
#   powershell -File tools\make-installers.ps1
#   powershell -File tools\make-installers.ps1 -BaseOnly
#   powershell -File tools\make-installers.ps1 -FullOnly
param(
  [switch]$BaseOnly,
  [switch]$FullOnly
)
$ErrorActionPreference = "Stop"
$iscc = "C:\Users\Bite\AppData\Local\Programs\Inno Setup 6\ISCC.exe"
$iss = "C:\BaitDev\installer\bait.iss"
$model = "C:\BaitDev\models\qwen3-1.7b-q4km.gguf"
$modelDst = "C:\BaitDev\dist\Bait\models\qwen3-1.7b-q4km.gguf"

if (-not (Test-Path $iscc)) { throw "no Inno Setup: $iscc" }
if (-not (Test-Path "C:\BaitDev\dist\Bait\Bait.exe")) { throw "run tools\pack.ps1 first" }

# иконка установщика — та же, что у Bait.exe
& powershell -ExecutionPolicy Bypass -NoProfile -File "C:\BaitDev\tools\extract-icon.ps1"

if (-not $FullOnly) {
  Write-Host "== base version (model downloaded from internet) =="
  & $iscc /DFlavor=base $iss | Select-Object -Last 2
}

if (-not $BaseOnly) {
  if (-not (Test-Path $model)) { throw "no model: $model" }
  New-Item -ItemType Directory (Split-Path $modelDst) -Force | Out-Null
  if (-not (Test-Path $modelDst)) {
    cmd /c mklink /H "$modelDst" "$model" | Out-Null
    if (-not (Test-Path $modelDst)) { Copy-Item $model $modelDst }
  }
  Write-Host "== full offline version (model inside) =="
  & $iscc /DFlavor=full $iss | Select-Object -Last 2
}

Get-ChildItem C:\BaitDev\dist -Filter "*Setup*.exe" | ForEach-Object {
  "{0} : {1} MB" -f $_.Name, [math]::Round($_.Length / 1MB)
}
