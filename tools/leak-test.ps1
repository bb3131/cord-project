# Duckie yayın sesi sızıntı testi (gerçek Windows PC). Yayıncının bilgisayarında çalıştırılır.
# Ayrı bir uygulama (PowerShell) sesinden 440 Hz kesik bir ton çalar. Yayın sesinde bu ton DUYULMALI,
# sesli sohbetteki arkadaşın sesi ise yayından GERİ GELMEMELİ.
#
# Kullanım:  powershell -NoProfile -ExecutionPolicy Bypass -File tools\leak-test.ps1 [-Seconds 120] [-Frequency 440]
# Adımlar:   tools\LEAK-TEST.md
param(
    [int]$Seconds = 120,
    [int]$Frequency = 440
)
$ErrorActionPreference = 'Stop'

# 2 sn'lik döngü: 0,25 sn ton / 0,25 sn sessizlik (zarf değişsin, sabit uğultu olmasın), 48 kHz mono 16 bit
$rate = 48000
$samples = $rate * 2
$path = Join-Path $env:TEMP "duckie-leak-test-$Frequency.wav"
$stream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($stream)
$dataBytes = $samples * 2
$writer.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $writer.Write([int](36 + $dataBytes))
$writer.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt ')); $writer.Write([int]16)
$writer.Write([int16]1); $writer.Write([int16]1); $writer.Write([int]$rate); $writer.Write([int]($rate * 2))
$writer.Write([int16]2); $writer.Write([int16]16)
$writer.Write([Text.Encoding]::ASCII.GetBytes('data')); $writer.Write([int]$dataBytes)
$pulse = [int]($rate / 4)
for ($i = 0; $i -lt $samples; $i++) {
    $on = ([math]::Floor($i / $pulse) % 2) -eq 0
    $value = if ($on) { [math]::Sin(2 * [math]::PI * $Frequency * $i / $rate) * 0.4 } else { 0 }
    $writer.Write([int16]([math]::Round($value * 32767)))
}
$writer.Flush()
[IO.File]::WriteAllBytes($path, $stream.ToArray())
$writer.Dispose()

$build = [Environment]::OSVersion.Version.Build
Write-Host "Windows yapı numarası: $build (masaüstü uygulamasında yayın sesi için 19041+ gerekli; tarayıcıda ayrım yalnızca Windows 11'de çalışır)"
Write-Host "Ton dosyası: $path"
Write-Host "$Frequency Hz kesik ton $Seconds sn çalıyor. Şimdi Duckie'de TÜM EKRANI paylaş, 'Sistem sesini de paylaş' açık olsun."
Write-Host "(Tek pencere testi için bu dosyayı bir oynatıcıda açıp o pencereyi paylaş; konsol penceresinin sesi PowerShell'den gelmez.)"
$player = New-Object System.Media.SoundPlayer($path)
$player.PlayLooping()
try { Start-Sleep -Seconds $Seconds } finally { $player.Stop(); $player.Dispose() }
Write-Host 'Bitti.'
