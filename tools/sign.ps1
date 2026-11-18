# sign.ps1 - sign Bait.exe and installers with a self-signed code signing certificate.
#   powershell -File tools\sign.ps1                 # create cert if needed, sign everything
#   powershell -File tools\sign.ps1 -NewCert        # recreate certificate
#
# NOTE: a self-signed certificate removes "unknown publisher" only on machines that
# trust this certificate. Real SmartScreen reputation needs a paid OV/EV certificate.
param(
  [switch]$NewCert
)
$ErrorActionPreference = "Stop"
$subject = "CN=zyxcat, O=Bait Dev, C=RU"
$cerOut = "C:\BaitDev\dist\bait-dev-cert.cer"

$cert = $null
if (-not $NewCert) {
  $cert = Get-ChildItem Cert:\CurrentUser\My |
    Where-Object { $_.Subject -eq $subject -and $_.HasPrivateKey } |
    Sort-Object NotAfter -Descending |
    Select-Object -First 1
}

if (-not $cert) {
  Write-Host "== creating code signing certificate =="
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $subject `
    -KeyUsage DigitalSignature `
    -FriendlyName "Bait Dev Code Signing" `
    -CertStoreLocation Cert:\CurrentUser\My `
    -NotAfter (Get-Date).AddYears(3)
}

Write-Host ("cert: " + $cert.Thumbprint + "  until " + $cert.NotAfter.ToString("yyyy-MM-dd"))

$cerDir = Split-Path $cerOut
if (-not (Test-Path $cerDir)) { New-Item -ItemType Directory $cerDir -Force | Out-Null }
Export-Certificate -Cert $cert -FilePath $cerOut -Force | Out-Null
Write-Host "public cert: $cerOut"

$targets = @()
$targets += "C:\BaitDev\dist\Bait\Bait.exe"
$targets += (Get-ChildItem "C:\BaitDev\dist" -Filter "*Setup*.exe" -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
$targets += "C:\BaitDev\dist\BaitPortable\Bait.exe"

foreach ($f in $targets) {
  if (-not (Test-Path $f)) {
    Write-Host ("skip (missing): " + $f)
    continue
  }
  try {
    $sig = Set-AuthenticodeSignature -FilePath $f -Certificate $cert -HashAlgorithm SHA256
    Write-Host ("signed: " + (Split-Path $f -Leaf) + " -> " + $sig.Status)
  } catch {
    Write-Host ("FAILED: " + (Split-Path $f -Leaf) + " : " + $_.Exception.Message)
  }
}

Write-Host ""
Write-Host "Signature status (UnknownError = signed, but the root is not trusted here):"
$check = @()
$check += "C:\BaitDev\dist\Bait\Bait.exe"
$check += (Get-ChildItem "C:\BaitDev\dist" -Filter "*Setup*.exe" -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
foreach ($f in $check) {
  if (Test-Path $f) {
    $st = (Get-AuthenticodeSignature $f).Status
    Write-Host ("  " + (Split-Path $f -Leaf) + " -> " + $st)
  }
}

Write-Host ""
Write-Host "To trust on another PC (test only), either run as administrator:"
Write-Host ("  Import-Certificate -FilePath " + $cerOut + " -CertStoreLocation Cert:\LocalMachine\Root")
Write-Host "or double-click the .cer file and choose 'Trusted Root Certification Authorities'."
