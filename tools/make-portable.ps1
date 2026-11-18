# Portable full offline build: folder + zip, no installation.
#   powershell -File tools\make-portable.ps1
$ErrorActionPreference = "Stop"
$src = "C:\BaitDev\dist\Bait"
$dst = "C:\BaitDev\dist\BaitPortable"
$zip = "C:\BaitDev\dist\Bait-Portable-Offline-0.1.0.zip"
$model = "C:\BaitDev\models\qwen3-1.7b-q4km.gguf"

if (-not (Test-Path "$src\Bait.exe")) { throw "run tools\pack.ps1 first" }
if (-not (Test-Path $model)) { throw "no model: $model" }

Write-Host "== copy program =="
if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
robocopy $src $dst /E /NFL /NDL /NJH /NJS /NP /XD __pycache__ /XF *.pyc | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }

Write-Host "== model inside =="
New-Item -ItemType Directory "$dst\models" -Force | Out-Null
$m = "$dst\models\qwen3-1.7b-q4km.gguf"
cmd /c mklink /H "$m" "$model" | Out-Null
if (-not (Test-Path $m)) { Copy-Item $model $m }

Write-Host "== clean dev data =="
Remove-Item "$dst\data\*" -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item "$dst\logs\*" -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item "$dst\db\*" -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$dst\data", "$dst\logs", "$dst\db" -Force | Out-Null

Write-Host "== zip =="
if (Test-Path $zip) { Remove-Item $zip -Force }
$sevenZip = "C:\Program Files\7-Zip\7z.exe"
if (Test-Path $sevenZip) {
  & $sevenZip a -tzip -mx=1 $zip "$dst\*" | Select-Object -Last 2
} else {
  Compress-Archive -Path "$dst\*" -DestinationPath $zip -CompressionLevel Fastest
}

$folderMb = [math]::Round((Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
"folder: $folderMb MB"
"zip: " + [math]::Round((Get-Item $zip).Length / 1MB) + " MB"
