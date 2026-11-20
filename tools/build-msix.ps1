<#
.SYNOPSIS
  Builds the Microsoft Store (MSIX) package of Duckie. Windows PowerShell 5.1.

.DESCRIPTION
  1. npm run desktop:build:store (tauri build --no-bundle --features store, vite --mode store)
  2. Lays out the package folder: duckie.exe + Assets\*.png (generated from icons\icon.ico) + AppxManifest.xml
  3. makepri (resources.pri, so scale/targetsize logo variants resolve) and makeappx pack
  4. -TestSign: extra copy signed with a self-signed certificate for local install tests
  5. -Upload: extra .msixupload for Partner Center

  The Store submission uses the UNSIGNED .msix (or .msixupload); the Store signs it.
  The website EXE/NSIS build (npm run desktop:build) is not affected.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-msix.ps1 `
    -IdentityName "12345Duckie.Duckie" -Publisher "CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" `
    -PublisherDisplayName "Duckie" -Upload -TestSign
#>
[CmdletBinding()]
param(
  # Partner Center > Product management > Product identity > Package/Identity/Name
  [Parameter(Mandatory = $true)][string]$IdentityName,
  # Package/Identity/Publisher, e.g. CN=1A2B3C4D-...
  [Parameter(Mandatory = $true)][string]$Publisher,
  # Package/Properties/PublisherDisplayName
  [Parameter(Mandatory = $true)][string]$PublisherDisplayName,
  # Use an existing duckie.exe instead of building (CI, or a dry manifest test)
  [string]$ExePath,
  [string]$OutDir,
  [switch]$TestSign,
  [switch]$Upload
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$repo = Split-Path -Parent $PSScriptRoot
$client = Join-Path $repo 'client'
$tauriDir = Join-Path $client 'src-tauri'
if (-not $OutDir) { $OutDir = Join-Path $repo 'tools\msix\out' }

# ---- Identity values: catch the common copy/paste mistakes before makeappx does ----
if ($IdentityName -notmatch '^[A-Za-z0-9.\-]{3,50}$') { throw "IdentityName '$IdentityName' is not a valid package name (3-50 chars: letters, digits, '.', '-')." }
if ($Publisher -notmatch '^CN=') { throw "Publisher must be the full subject from Partner Center, starting with 'CN=' (got '$Publisher')." }
if ([string]::IsNullOrWhiteSpace($PublisherDisplayName)) { throw 'PublisherDisplayName is empty.' }

# ---- Version: tauri.conf.json x.y.z -> x.y.z.0 (the Store requires the 4th part to be 0) ----
$conf = Get-Content (Join-Path $tauriDir 'tauri.conf.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($conf.version -notmatch '^(\d+)\.(\d+)\.(\d+)$') { throw "tauri.conf.json version '$($conf.version)' is not Major.Minor.Patch." }
$version = "$($Matches[1]).$($Matches[2]).$($Matches[3]).0"
Write-Host "Duckie MSIX $version"

# ---- Windows SDK tools ----
function Find-SdkTool([string]$name) {
  $roots = @("${env:ProgramFiles(x86)}\Windows Kits\10\bin", "$env:ProgramFiles\Windows Kits\10\bin")
  $hit = foreach ($root in $roots) {
    if (Test-Path $root) {
      Get-ChildItem $root -Directory | Where-Object { $_.Name -match '^10\.' } |
        Sort-Object { [version]$_.Name } -Descending |
        ForEach-Object { Join-Path $_.FullName "x64\$name" } | Where-Object { Test-Path $_ }
    }
  }
  $hit = @($hit) | Select-Object -First 1
  if (-not $hit) {
    throw "$name not found. Install the Windows 10/11 SDK (https://developer.microsoft.com/windows/downloads/windows-sdk/) or: winget install Microsoft.WindowsSDK.10.0.26100"
  }
  return $hit
}
$makeappx = Find-SdkTool 'makeappx.exe'
$makepri = Find-SdkTool 'makepri.exe'

# ---- 1. Build ----
if (-not $ExePath) {
  Push-Location $client
  try {
    npm run desktop:build:store
    if ($LASTEXITCODE -ne 0) { throw "npm run desktop:build:store failed ($LASTEXITCODE)" }
  } finally { Pop-Location }
  $targetDir = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $tauriDir 'target' }
  $ExePath = Join-Path $targetDir 'release\duckie.exe'
}
if (-not (Test-Path $ExePath)) { throw "duckie.exe not found: $ExePath" }

# ---- 2. Layout ----
$layout = Join-Path $OutDir 'layout'
if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
$assets = Join-Path $layout 'Assets'
New-Item -ItemType Directory -Force $assets | Out-Null
# Tauri 2 embeds the frontend and statically links WebView2Loader: the exe is the whole app
Copy-Item $ExePath (Join-Path $layout 'duckie.exe')

Add-Type -AssemblyName System.Drawing
$iconPath = Join-Path $tauriDir 'icons\icon.ico'
# icon.ico holds a PNG-compressed 256 frame, which Icon.ToBitmap() cannot decode: read the largest frame directly
$bytes = [System.IO.File]::ReadAllBytes($iconPath)
$best = $null
for ($i = 0; $i -lt [BitConverter]::ToUInt16($bytes, 4); $i++) {
  $entry = 6 + 16 * $i
  $width = if ($bytes[$entry] -eq 0) { 256 } else { $bytes[$entry] }
  if (-not $best -or $width -gt $best.Width) {
    $best = @{ Width = $width; Size = [BitConverter]::ToInt32($bytes, $entry + 8); Offset = [BitConverter]::ToInt32($bytes, $entry + 12) }
  }
}
if ($bytes[$best.Offset] -eq 0x89 -and $bytes[$best.Offset + 1] -eq 0x50) {
  $source = New-Object System.Drawing.Bitmap((New-Object System.IO.MemoryStream($bytes, $best.Offset, $best.Size)))
} else {
  $icon = New-Object System.Drawing.Icon($iconPath, $best.Width, $best.Width)
  $source = $icon.ToBitmap()
  $icon.Dispose()
}
if ($source.Width -lt 256) { Write-Warning "icon.ico largest frame is $($source.Width)px; scale-400 logos will be upscaled." }

# width x height canvas, icon drawn centered at $fill of the shorter side, transparent background
function Save-Logo([string]$name, [int]$width, [int]$height, [double]$fill) {
  $bitmap = New-Object System.Drawing.Bitmap($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $side = [int][math]::Round([math]::Min($width, $height) * $fill)
  $graphics.DrawImage($source, [int](($width - $side) / 2), [int](($height - $side) / 2), $side, $side)
  $graphics.Dispose()
  $bitmap.Save((Join-Path $assets $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
}

$scales = 100, 125, 150, 200, 400
foreach ($scale in $scales) {
  $f = $scale / 100.0
  Save-Logo "Square44x44Logo.scale-$scale.png" ([math]::Round(44 * $f)) ([math]::Round(44 * $f)) 1.0
  Save-Logo "Square150x150Logo.scale-$scale.png" ([math]::Round(150 * $f)) ([math]::Round(150 * $f)) 0.66
  Save-Logo "Wide310x150Logo.scale-$scale.png" ([math]::Round(310 * $f)) ([math]::Round(150 * $f)) 0.66
  Save-Logo "StoreLogo.scale-$scale.png" ([math]::Round(50 * $f)) ([math]::Round(50 * $f)) 1.0
}
# Taskbar / Start list / Explorer icons; the icon is already transparent so plated and unplated are the same art
foreach ($size in 16, 24, 32, 48, 256) {
  Save-Logo "Square44x44Logo.targetsize-$size.png" $size $size 1.0
  Save-Logo "Square44x44Logo.targetsize-${size}_altform-unplated.png" $size $size 1.0
}
$source.Dispose()

$template = Get-Content (Join-Path $PSScriptRoot 'msix\AppxManifest.template.xml') -Raw -Encoding UTF8
$escape = { param($value) [System.Security.SecurityElement]::Escape($value) }
$manifest = $template.Replace('{{IDENTITY_NAME}}', (& $escape $IdentityName))
$manifest = $manifest.Replace('{{PUBLISHER}}', (& $escape $Publisher))
$manifest = $manifest.Replace('{{PUBLISHER_DISPLAY_NAME}}', (& $escape $PublisherDisplayName))
$manifest = $manifest.Replace('{{VERSION}}', $version)
if ($manifest -match '\{\{[A-Z_]+\}\}') { throw "Unfilled placeholder in manifest: $($Matches[0])" }
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $layout 'AppxManifest.xml'), $manifest, $utf8)

# ---- 3. resources.pri + pack ----
$priConfig = Join-Path $OutDir 'priconfig.xml'
& $makepri createconfig /cf $priConfig /dq tr-TR /pv 10.0.0 /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri createconfig failed ($LASTEXITCODE)" }
# Single x64 package, no resource packs: drop <packaging> so every scale stays in one resources.pri
[xml]$pri = Get-Content $priConfig -Raw
$packaging = $pri.SelectSingleNode('//packaging')
if ($packaging) { [void]$packaging.ParentNode.RemoveChild($packaging) }
$pri.Save($priConfig)
& $makepri new /pr $layout /cf $priConfig /mn (Join-Path $layout 'AppxManifest.xml') /of (Join-Path $layout 'resources.pri') /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri new failed ($LASTEXITCODE)" }

$baseName = "Duckie_${version}_x64"
$msix = Join-Path $OutDir "$baseName.msix"
# makeappx validates AppxManifest.xml against the schema here
& $makeappx pack /d $layout /p $msix /o
if ($LASTEXITCODE -ne 0) { throw "makeappx pack failed ($LASTEXITCODE)" }
Write-Host "Store package (unsigned): $msix"

# ---- 4. Optional .msixupload (zip holding the .msix; Partner Center also accepts the .msix itself) ----
if ($Upload) {
  $uploadFile = Join-Path $OutDir "$baseName.msixupload"
  $zip = "$uploadFile.zip"
  Remove-Item $uploadFile, $zip -ErrorAction SilentlyContinue
  Compress-Archive -Path $msix -DestinationPath $zip
  Move-Item $zip $uploadFile
  Write-Host "Store upload: $uploadFile"
}

# ---- 5. Optional local test signing (NOT for the Store) ----
if ($TestSign) {
  $signtool = Find-SdkTool 'signtool.exe'
  # Subject must equal the manifest Publisher or signing/installation fails
  $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $Publisher -and $_.FriendlyName -eq 'Duckie MSIX test' } | Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject $Publisher -FriendlyName 'Duckie MSIX test' `
      -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My `
      -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
  }
  $cer = Join-Path $OutDir 'Duckie-test.cer'
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  $signed = Join-Path $OutDir "$baseName.test-signed.msix"
  Copy-Item $msix $signed -Force
  & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $signed
  if ($LASTEXITCODE -ne 0) { throw "signtool failed ($LASTEXITCODE)" }
  Write-Host "Test package: $signed"
  Write-Host "Install (admin PowerShell, once): Import-Certificate -FilePath '$cer' -CertStoreLocation Cert:\LocalMachine\TrustedPeople"
  Write-Host "Then: Add-AppxPackage '$signed'"
}
