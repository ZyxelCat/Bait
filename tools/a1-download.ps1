$ErrorActionPreference = "Continue"
$root = "C:\BaitDev"
$dl = Join-Path $root "dl"
$log = Join-Path $root "logs\a1-download.log"
New-Item -ItemType Directory -Force -Path $dl, (Join-Path $root "engine"), (Join-Path $root "models"), (Join-Path $root "logs") | Out-Null
function W($m) { $t = (Get-Date).ToString("HH:mm:ss"); Add-Content -Path $log -Value "$t $m" -Encoding UTF8; Write-Output "$t $m" }

$tag = "b12376"
$items = @(
  @{ url = "https://github.com/ggml-org/llama.cpp/releases/download/$tag/llama-$tag-bin-win-cuda-12.4-x64.zip"; out = "$dl\llama-cuda.zip" },
  @{ url = "https://github.com/ggml-org/llama.cpp/releases/download/$tag/cudart-llama-bin-win-cuda-12.4-x64.zip"; out = "$dl\cudart.zip" },
  @{ url = "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf"; out = "$root\models\qwen3-1.7b-q4km.gguf" }
)

foreach ($i in $items) {
  W "GET $($i.url)"
  & curl.exe -L -C - --retry 5 --retry-delay 3 --retry-all-errors -sS -o $i.out $i.url 2>$null
  $code = $LASTEXITCODE
  if ($code -ne 0) { W "FAIL exit=$code $($i.out)" }
  if (Test-Path $i.out) { W ("SIZE {0} {1:N1} MB" -f (Split-Path $i.out -Leaf), ((Get-Item $i.out).Length/1MB)) }
}

W "UNZIP engine"
try {
  Expand-Archive -Path "$dl\llama-cuda.zip" -DestinationPath "$root\engine" -Force -ErrorAction Stop
  Expand-Archive -Path "$dl\cudart.zip"    -DestinationPath "$root\engine" -Force -ErrorAction Stop
  W "unzip OK"
} catch { W "unzip FAIL: $($_.Exception.Message)" }

W "ENGINE FILES:"
Get-ChildItem "$root\engine" -Recurse -File | ForEach-Object { W ("  " + $_.FullName.Replace("$root\", "") + "  " + [math]::Round($_.Length/1MB,1) + " MB") }
W "DONE"
