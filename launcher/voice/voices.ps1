param()
$ErrorActionPreference = "Stop"
try {
  Add-Type -AssemblyName System.Speech
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $names = @()
  foreach ($v in $s.GetInstalledVoices()) {
    if ($v.Enabled) { $names += $v.VoiceInfo.Name }
  }
  $s.Dispose()
  if ($names.Count -eq 0) { "[]" } else { $names | ConvertTo-Json -Compress }
  exit 0
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
