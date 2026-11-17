param([string]$Path)
$ErrorActionPreference = "Stop"
try {
  if (-not (Test-Path -LiteralPath $Path)) { exit 2 }
  $p = New-Object System.Media.SoundPlayer $Path
  $p.Load()
  $p.PlaySync()
  $p.Dispose()
  exit 0
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
