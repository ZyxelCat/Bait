param()
$ErrorActionPreference = "Stop"
try {
  Add-Type -AssemblyName System.Speech
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $ru = @()
  $all = @()
  foreach ($v in $s.GetInstalledVoices()) {
    if (-not $v.Enabled) { continue }
    $name = $v.VoiceInfo.Name
    $cult = ""
    try { $cult = $v.VoiceInfo.Culture.Name } catch { $cult = "" }
    $all += $name
    # в русской версии Байта английские голоса не нужны: русский текст они не читают
    if ($cult -like "ru*") { $ru += $name }
  }
  $s.Dispose()
  $names = $ru
  if ($names.Count -eq 0) { $names = $all }
  if ($names.Count -eq 0) { "[]" } else { $names | ConvertTo-Json -Compress }
  exit 0
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
