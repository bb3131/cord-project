$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$assetDirectory = Join-Path $PSScriptRoot '..\client\src-tauri\icons'
New-Item -ItemType Directory -Force -Path $assetDirectory | Out-Null

function New-DuckieInstallerHeader {
  $bitmap = [System.Drawing.Bitmap]::new(150, 57)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::FromArgb(13, 18, 32))
  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.Rectangle]::new(0, 0, 150, 57),
    [System.Drawing.Color]::FromArgb(23, 32, 58),
    [System.Drawing.Color]::FromArgb(46, 44, 99),
    0
  )
  $graphics.FillRectangle($brush, 0, 0, 150, 57)
  $accent = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(120, 106, 255))
  $graphics.FillEllipse($accent, 12, 11, 34, 34)
  $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $font = [System.Drawing.Font]::new('Segoe UI', 17, [System.Drawing.FontStyle]::Bold)
  $small = [System.Drawing.Font]::new('Segoe UI', 7, [System.Drawing.FontStyle]::Bold)
  $graphics.DrawString('D', $font, $white, 19, 12)
  $graphics.DrawString('DUCKIE', $font, $white, 53, 10)
  $mint = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(112, 236, 202))
  $graphics.DrawString('SESLİ SOHBET', $small, $mint, 55, 34)
  $bitmap.Save((Join-Path $assetDirectory 'installer-header.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $graphics.Dispose(); $brush.Dispose(); $accent.Dispose(); $white.Dispose(); $mint.Dispose(); $font.Dispose(); $small.Dispose(); $bitmap.Dispose()
}

function New-DuckieInstallerSidebar {
  $bitmap = [System.Drawing.Bitmap]::new(164, 314)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.Rectangle]::new(0, 0, 164, 314),
    [System.Drawing.Color]::FromArgb(16, 24, 48),
    [System.Drawing.Color]::FromArgb(63, 50, 138),
    45
  )
  $graphics.FillRectangle($brush, 0, 0, 164, 314)
  $ring = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(70, 141, 128, 255), 1)
  $graphics.DrawEllipse($ring, 20, 47, 124, 124)
  $graphics.DrawEllipse($ring, 34, 61, 96, 96)
  $accent = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(120, 106, 255))
  $graphics.FillEllipse($accent, 54, 81, 56, 56)
  $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $logoFont = [System.Drawing.Font]::new('Segoe UI', 34, [System.Drawing.FontStyle]::Bold)
  $titleFont = [System.Drawing.Font]::new('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
  $bodyFont = [System.Drawing.Font]::new('Segoe UI', 8, [System.Drawing.FontStyle]::Regular)
  $mint = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(112, 236, 202))
  $graphics.DrawString('D', $logoFont, $white, 65, 78)
  $graphics.DrawString('DUCKIE', $titleFont, $white, 49, 191)
  $graphics.DrawString('Arkadaşlarınla daha yakın.', $bodyFont, $mint, 15, 215)
  $graphics.DrawString('Güvenli kurulum · Ücretsiz', $bodyFont, $white, 22, 233)
  $divider = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(90, 255, 255, 255), 1)
  $graphics.DrawLine($divider, 22, 267, 142, 267)
  $graphics.DrawString('duckie.com.tr', $bodyFont, $white, 48, 278)
  $bitmap.Save((Join-Path $assetDirectory 'installer-sidebar.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $graphics.Dispose(); $brush.Dispose(); $ring.Dispose(); $accent.Dispose(); $white.Dispose(); $mint.Dispose(); $divider.Dispose(); $logoFont.Dispose(); $titleFont.Dispose(); $bodyFont.Dispose(); $bitmap.Dispose()
}

New-DuckieInstallerHeader
New-DuckieInstallerSidebar
Write-Host "Duckie NSIS artwork created in $assetDirectory"
