# pack.ps1 - build the portable Bait distribution (ASCII only: PS 5.1 reads it fine)
$ErrorActionPreference = "Stop"
$root = "C:\BaitDev"
$dist = Join-Path $root "dist\Bait"
$src  = Join-Path $root "node_modules\electron\dist"

if (-not (Test-Path (Join-Path $src "electron.exe"))) { throw "electron dist not found: $src" }

Write-Host "1/7 clean $dist"
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory $dist -Force | Out-Null

Write-Host "2/7 copy electron runtime"
robocopy $src $dist /E /NFL /NDL /NJH /NJS /NP | Out-Null
if (Test-Path (Join-Path $dist "electron.exe")) {
  Rename-Item (Join-Path $dist "electron.exe") "Bait.exe"
}
$defApp = Join-Path $dist "resources\default_app.asar"
if (Test-Path $defApp) { Remove-Item $defApp -Force }

Write-Host "3/7 copy app code -> resources\app"
$app = Join-Path $dist "resources\app"
New-Item -ItemType Directory $app -Force | Out-Null
Copy-Item (Join-Path $root "package.json") $app -Force
Copy-Item (Join-Path $root "launcher") (Join-Path $app "launcher") -Recurse -Force
New-Item -ItemType Directory (Join-Path $dist "app") -Force | Out-Null
Copy-Item (Join-Path $root "app\proxy.mjs") (Join-Path $dist "app\proxy.mjs") -Force
# selftests are dev-only
Remove-Item (Join-Path $app "launcher\selftest.js") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $app "launcher\agent-selftest.js") -Force -ErrorAction SilentlyContinue

Write-Host "4/7 copy engine (only what llama-server needs)"
$engineDst = Join-Path $dist "engine"
New-Item -ItemType Directory $engineDst -Force | Out-Null
$keep = @(
  "llama-server.exe", "llama-server-impl.dll", "llama-common.dll", "llama.dll",
  "ggml.dll", "ggml-base.dll", "ggml-cuda.dll", "ggml-rpc.dll", "mtmd.dll",
  "cublas64_12.dll", "cublasLt64_12.dll", "cudart64_12.dll", "libomp.dll",
  "LICENSE-LLVM-OpenMP"
)
Get-ChildItem (Join-Path $root "engine") -Filter "ggml-cpu-*.dll" | ForEach-Object { $keep += $_.Name }
foreach ($f in $keep) {
  $p = Join-Path $root "engine\$f"
  if (Test-Path $p) { Copy-Item $p $engineDst -Force } else { Write-Host "   WARN missing engine file $f" }
}

Write-Host "5/7 models folder (model is downloaded on first run)"
New-Item -ItemType Directory (Join-Path $dist "models") -Force | Out-Null
New-Item -ItemType Directory (Join-Path $dist "logs") -Force | Out-Null

Write-Host "6/7 copy memory data for bite_search"
$dataDst = Join-Path $dist "data"
New-Item -ItemType Directory $dataDst -Force | Out-Null
$memSrc = Join-Path $env:USERPROFILE ".config\opencode"
Copy-Item (Join-Path $memSrc "MEMORY.md") $dataDst -Force -ErrorAction SilentlyContinue
if (Test-Path (Join-Path $memSrc "memory")) {
  Copy-Item (Join-Path $memSrc "memory") (Join-Path $dataDst "memory") -Recurse -Force
}

Write-Host "6b/7 copy voice runtime (python + vosk + model)"
$voiceSrc = Join-Path $root "voice-runtime"
if (Test-Path $voiceSrc) {
  $voiceDst = Join-Path $dist "voice-runtime"
  robocopy $voiceSrc $voiceDst /E /NFL /NDL /NJH /NJS /NP /XD __pycache__ /XF *.pyc | Out-Null
} else {
  Write-Host "   WARN voice-runtime not found - voice will need system python"
}

Write-Host "6c/7 copy office (univer-cli)"
$univerSrc = Join-Path $env:USERPROFILE "Programs\node\node_modules\univer-cli"
if (Test-Path (Join-Path $univerSrc "dist\bin.js")) {
  $univerDst = Join-Path $dist "univer\univer-cli"
  robocopy $univerSrc $univerDst /E /NFL /NDL /NJH /NJS /NP | Out-Null
} else {
  Write-Host "   WARN univer-cli not found - office tools will not work"
}

Write-Host "7/7 summary"
$size = (Get-ChildItem $dist -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB
Write-Host ("   dist: {0:N0} MB" -f $size)
Get-ChildItem $dist | Select-Object Name | Format-Table -AutoSize
