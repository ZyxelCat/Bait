param(
  [string]$TextFile,
  [string]$VoiceName = "",
  [int]$Rate = 0
)
$ErrorActionPreference = "Stop"
try {
  Add-Type -AssemblyName System.Speech
  $text = [System.IO.File]::ReadAllText($TextFile, [System.Text.Encoding]::UTF8)
  if (-not $text.Trim()) { exit 0 }
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  if ($VoiceName) {
    try { $s.SelectVoice($VoiceName) } catch {}
  }
  if ($Rate -lt -10) { $Rate = -10 }
  if ($Rate -gt 10) { $Rate = 10 }
  $s.Rate = $Rate
  $s.Volume = 100
  $s.Speak($text)
  $s.Dispose()
  exit 0
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
