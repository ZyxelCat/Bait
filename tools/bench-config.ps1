param([string]$Ctx = "8192", [string]$Extra = "")
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$out = "C:\BaitDev\logs\bench-$Ctx-$($Extra -replace '[^a-z0-9]','').out"
$err = $out -replace '\.out$', '.err'
$args = @('-m', 'C:\BaitDev\models\qwen3-1.7b-q4km.gguf', '--host', '127.0.0.1', '--port', '11450', '-c', $Ctx, '-ngl', '99', '--jinja', '--parallel', '1', '--no-webui', '--alias', 'qwen3-1.7b', '-t', '6')
if ($Extra) { $args += $Extra.Split(" ") }
$t0 = Get-Date
$p = Start-Process -FilePath 'C:\BaitDev\engine\llama-server.exe' -ArgumentList $args -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
$ok = $false
for ($i = 1; $i -le 24; $i++) {
  Start-Sleep -Seconds 5
  $h = (curl.exe -s -m 3 http://127.0.0.1:11450/health)
  if ($h -match '"ok"') { $ok = $true; break }
  if ($p.HasExited) { break }
}
$loadSec = [math]::Round(((Get-Date) - $t0).TotalSeconds)
Write-Output "config ctx=$Ctx extra='$Extra' loaded=$ok in ${loadSec}s"
if ($ok) {
  $null = node C:\BaitDev\tools\a1-test-2.mjs http://127.0.0.1:11450 2>&1
  Write-Output "--- speeds ---"
  Select-String -Path $err -Pattern "prompt eval time|eval time =" | ForEach-Object { $_.Line.Trim() } | Select-Object -Last 8
} else {
  Write-Output "--- last log ---"
  Get-Content $err -Tail 15 -ErrorAction SilentlyContinue
}
Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
