<#
.SYNOPSIS
  Duckie CPU / bellek / GPU örnekleyici (Windows PowerShell 5.1 uyumlu).
.DESCRIPTION
  duckie.exe ve Duckie'ye ait msedgewebview2.exe süreçlerini her saniye örnekler (varsayılan 60 sn):
    - CPU %       : \Process(*)\% Processor Time / mantıksal çekirdek sayısı (Görev Yöneticisi ile aynı ölçek)
    - Özel bellek : \Process(*)\Private Bytes (MB)
    - GPU %       : \GPU Engine(*)\Utilization Percentage, örnek adındaki pid_<n> ile sürece eşlenir.
                    Motor türü başına ayrı sütun: 3D, VideoEncode, VideoDecode, Copy (engtype_<tür>).
                    "GPU% max" Görev Yöneticisi'nin GPU sütunu gibi en yüksek motor türüdür.
  Sayaç adları Türkçe vb. Windows'ta yerelleştirilmiş olduğundan İngilizce adlar Perflib kaydından çevrilir.
  Çıktı: süreç türüne göre özet tablo + saniye başına ayrıntılı CSV.

  -Guided: tek oturumda sırayla idle / voice / streaming-desktop / streaming-game / streaming-video senaryolarını
  ölçer. Her senaryodan önce ne yapılacağını yazar ve Enter bekler (S = senaryoyu atla). Sonunda senaryo başına
  tablo basılır. Oyun senaryosunda oyunun süreci de (-Include veya soruya verilen ad) tabloya eklenir.

  Oyun FPS'i (isteğe bağlı): PresentMon kuruluysa (PATH'te PresentMon*.exe) oyun senaryosunda oyunun FPS'i de ölçülür.
  PresentMon Duckie ile gelmez; resmî indirme adresi: https://github.com/GameTechDev/PresentMon/releases
  (Intel, MIT lisansı). Yönetici olarak veya "Performance Log Users" grubunda çalıştırılmalıdır.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\perf-sample.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\perf-sample.ps1 -Guided -Seconds 45
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\perf-sample.ps1 -Seconds 10 -RootName explorer.exe -Csv .\ornek.csv
#>
[CmdletBinding()]
param(
  [int]$Seconds = 60,
  # Kök süreç adı; test için başka bir süreç verilebilir
  [string]$RootName = 'duckie.exe',
  [string]$Csv = (Join-Path (Get-Location) ('duckie-perf-{0:yyyyMMdd-HHmmss}.csv' -f (Get-Date))),
  # Duckie'ye ait olmayanlar dahil tüm msedgewebview2 süreçlerini say
  [switch]$AllWebView2,
  # Rehberli çok senaryolu oturum
  [switch]$Guided,
  # Tabloya ayrıca eklenecek süreç adları (ör. oyun: cs2.exe)
  [string[]]$Include = @()
)

$ErrorActionPreference = 'Stop'
$cores = [Environment]::ProcessorCount
$engines = [ordered]@{ '3D' = 'Gpu3D'; 'VideoEncode' = 'GpuEncode'; 'VideoDecode' = 'GpuDecode'; 'Copy' = 'GpuCopy' }

# İngilizce sayaç adını sistem diline çevir: İngilizce dizin "Counter 009"dan, yerel ad PDH'den.
# (Perflib\CurrentLanguage kayıt yolu sanaldır, PowerShell sağlayıcısından okunamaz.)
# GPU Engine gibi v2 sağlayıcı sayaçları listede yoktur ve İngilizce adla çalışır.
$script:perfIndex = $null
function Get-LocalCounterName([string]$english) {
  if ($null -eq $script:perfIndex) {
    $script:perfIndex = @{}
    try {
      $list = [Microsoft.Win32.Registry]::PerformanceData.GetValue('Counter 009')
      for ($i = 0; $i + 1 -lt $list.Count; $i += 2) {
        if (-not $script:perfIndex.ContainsKey($list[$i + 1])) { $script:perfIndex[$list[$i + 1]] = [uint32]$list[$i] }
      }
      if (-not ('DuckiePerf.Pdh' -as [type])) {
        Add-Type -Namespace DuckiePerf -Name Pdh -MemberDefinition '[DllImport("pdh.dll", CharSet=CharSet.Unicode)] public static extern uint PdhLookupPerfNameByIndex(string machine, uint index, System.Text.StringBuilder buffer, ref uint size);'
      }
    } catch { }
  }
  if (-not $script:perfIndex.ContainsKey($english)) { return $english }
  $buffer = New-Object System.Text.StringBuilder 1024
  $size = [uint32]1024
  try {
    if ([DuckiePerf.Pdh]::PdhLookupPerfNameByIndex([NullString]::Value, $script:perfIndex[$english], $buffer, [ref]$size) -eq 0) { return $buffer.ToString() }
  } catch { }
  return $english
}
function Get-CounterPath([string]$set, [string]$counter) {
  return '\{0}(*)\{1}' -f (Get-LocalCounterName $set), (Get-LocalCounterName $counter)
}

$pathCpu = Get-CounterPath 'Process' '% Processor Time'
$pathPid = Get-CounterPath 'Process' 'ID Process'
$pathPrivate = Get-CounterPath 'Process' 'Private Bytes'
# v2 sağlayıcı: adları yerelleştirilmez; çeviri başka bir nesnenin aynı adlı sayacına denk gelebilir
$pathGpu = '\GPU Engine(*)\Utilization Percentage'
$cpuName = (Get-LocalCounterName '% Processor Time').ToLowerInvariant()
$pidName = (Get-LocalCounterName 'ID Process').ToLowerInvariant()
$privateName = (Get-LocalCounterName 'Private Bytes').ToLowerInvariant()

# Duckie'ye ait süreçler: kökün torunları + Duckie user-data-dir'ini kullanan WebView2 süreçleri (+ -Include)
function Get-TargetPids([string[]]$extra) {
  $all = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine)
  $targets = @{}
  foreach ($root in @($all | Where-Object { $_.Name -ieq $RootName })) { $targets[[int]$root.ProcessId] = $root.Name }
  $grew = $true
  while ($grew) {
    $grew = $false
    foreach ($process in $all) {
      if (-not $targets.ContainsKey([int]$process.ProcessId) -and $targets.ContainsKey([int]$process.ParentProcessId)) { $targets[[int]$process.ProcessId] = $process.Name; $grew = $true }
    }
  }
  foreach ($process in @($all | Where-Object { $_.Name -ieq 'msedgewebview2.exe' })) {
    if ($AllWebView2 -or ([string]$process.CommandLine -match '(?i)com\.duckie\.desktop')) { $targets[[int]$process.ProcessId] = $process.Name }
  }
  foreach ($name in @($extra | Where-Object { $_ })) {
    $wanted = if ($name -match '\.exe$') { $name } else { "$name.exe" }
    foreach ($process in @($all | Where-Object { $_.Name -ieq $wanted })) { $targets[[int]$process.ProcessId] = $process.Name }
  }
  return $targets
}

$gpuAvailable = $true
try { [void](Get-Counter -Counter $pathGpu -MaxSamples 1 -ErrorAction Stop) } catch { $gpuAvailable = $false; Write-Output 'GPU Engine sayaçları yok (sürücü/VM); GPU sütunları boş kalacak.' }

# Saniye başına bir satır / süreç. Motor türleri ayrı sütun; GpuYuzde = en yüksek motor türü.
function Invoke-Sample([int]$duration, [string]$scenario, [string[]]$extra) {
  $targets = Get-TargetPids $extra
  if ($targets.Count -eq 0) {
    Write-Host "$RootName çalışmıyor ve Duckie'ye ait WebView2 süreci yok; örneklenecek bir şey yok."
    return @()
  }
  Write-Host ('{0} süreç izleniyor ({1}), {2} sn, {3} mantıksal çekirdek...' -f $targets.Count, (($targets.Values | Sort-Object -Unique) -join ', '), $duration, $cores)
  $rows = New-Object System.Collections.ArrayList
  for ($second = 1; $second -le $duration; $second++) {
    # Yeni doğan alt süreçler (ör. yeni görüntü süreci) için 10 sn'de bir hedefler tazelenir
    if ($second % 10 -eq 0) { $targets = Get-TargetPids $extra }
    $paths = @($pathCpu, $pathPid, $pathPrivate)
    if ($gpuAvailable) { $paths += $pathGpu }
    # Get-Counter iki okuma arasındaki farkı ölçer; SampleInterval 1 => tam 1 sn'lik CPU
    try { $sample = Get-Counter -Counter $paths -SampleInterval 1 -MaxSamples 1 -ErrorAction SilentlyContinue }
    catch { continue }
    if (-not $sample) { continue }
    $stamp = $sample.Timestamp
    $byInstance = @{}
    $gpuByPid = @{}
    foreach ($value in $sample.CounterSamples) {
      if ($value.Path -match '\\([^\\]+)\(([^)]*)\)\\([^\\]+)$') {
        $instance = $Matches[2]; $counter = $Matches[3]
        # GPU Engine örnekleri: pid_<pid>_luid_..._engtype_<tür>
        if ($instance -match '^pid_(\d+)_.*_engtype_(.*)$') {
          $gpuPid = [int]$Matches[1]; $engine = $Matches[2]
          if (-not $gpuByPid.ContainsKey($gpuPid)) { $gpuByPid[$gpuPid] = @{} }
          $gpuByPid[$gpuPid][$engine] = [double]$gpuByPid[$gpuPid][$engine] + $value.CookedValue
          continue
        }
        if (-not $byInstance.ContainsKey($instance)) { $byInstance[$instance] = @{} }
        $byInstance[$instance][$counter] = $value.CookedValue
      }
    }
    foreach ($instance in $byInstance.Keys) {
      $data = @{}
      foreach ($key in $byInstance[$instance].Keys) { $data[$key.ToLowerInvariant()] = $byInstance[$instance][$key] }
      if (-not $data.ContainsKey($pidName)) { continue }
      $processId = [int]$data[$pidName]
      if (-not $targets.ContainsKey($processId)) { continue }
      $row = [ordered]@{
        Senaryo = $scenario
        Zaman = $stamp.ToString('yyyy-MM-dd HH:mm:ss')
        Pid = $processId
        Surec = $targets[$processId]
        CpuYuzde = [math]::Round([double]$data[$cpuName] / $cores, 2)
        OzelMB = [math]::Round([double]$data[$privateName] / 1MB, 1)
        GpuYuzde = ''
      }
      foreach ($column in $engines.Values) { $row[$column] = '' }
      if ($gpuAvailable) {
        $usage = if ($gpuByPid.ContainsKey($processId)) { $gpuByPid[$processId] } else { @{} }
        $row.GpuYuzde = [math]::Round([double](@($usage.Values) + 0 | Measure-Object -Maximum).Maximum, 2)
        foreach ($engine in $engines.Keys) { $row[$engines[$engine]] = [math]::Round([double]$usage[$engine], 2) }
      }
      [void]$rows.Add([pscustomobject]$row)
    }
    Write-Progress -Activity "Duckie örnekleniyor: $scenario" -Status "$second / $duration sn" -PercentComplete ($second * 100 / $duration)
  }
  Write-Progress -Activity "Duckie örnekleniyor: $scenario" -Completed
  return $rows
}

# Süreç adına göre: her saniyedeki toplam (aynı addaki tüm süreçler), sonra ortalama/en yüksek
function Show-Summary($rows, [string]$title) {
  if (@($rows).Count -eq 0) { Write-Output "[$title] örnek yok."; return }
  $avg = { param($list, $name) [math]::Round(($list | Measure-Object $name -Average).Average, 2) }
  $summary = foreach ($group in ($rows | Group-Object Surec)) {
    $perSecond = $group.Group | Group-Object Zaman | ForEach-Object {
      $second = $_.Group
      $item = [ordered]@{
        Cpu = ($second | Measure-Object CpuYuzde -Sum).Sum
        Mem = ($second | Measure-Object OzelMB -Sum).Sum
        Count = $second.Count
      }
      foreach ($column in @('GpuYuzde') + @($engines.Values)) { $item[$column] = $(if ($gpuAvailable) { ($second | Measure-Object $column -Sum).Sum } else { 0 }) }
      [pscustomobject]$item
    }
    $line = [ordered]@{
      Surec = $group.Name
      Adet = ($perSecond | Measure-Object Count -Maximum).Maximum
      'CPU% ort' = & $avg $perSecond 'Cpu'
      'CPU% max' = [math]::Round(($perSecond | Measure-Object Cpu -Maximum).Maximum, 2)
      'RAM MB ort' = [math]::Round(($perSecond | Measure-Object Mem -Average).Average, 1)
    }
    foreach ($engine in $engines.Keys) { $line["$engine%"] = $(if ($gpuAvailable) { & $avg $perSecond $engines[$engine] } else { '-' }) }
    $line['GPU% max'] = $(if ($gpuAvailable) { [math]::Round(($perSecond | Measure-Object GpuYuzde -Maximum).Maximum, 2) } else { '-' })
    [pscustomobject]$line
  }
  Write-Output "=== $title (GPU motor sütunları: saniye ortalaması) ==="
  $summary | Format-Table -AutoSize | Out-String -Width 220 | Write-Output
}

# PresentMon (isteğe bağlı): oyunun FPS'i. Yoksa yalnızca indirme adresi yazılır.
function Find-PresentMon {
  $command = Get-Command 'PresentMon*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
  return $null
}
function Start-PresentMon([string]$exe, [string]$game, [int]$duration) {
  $out = Join-Path $env:TEMP ('duckie-presentmon-{0:yyyyMMdd-HHmmss}.csv' -f (Get-Date))
  $process = Start-Process -FilePath $exe -ArgumentList @('--process_name', $game, '--output_file', $out, '--timed', $duration, '--terminate_after_timed', '--no_console_stats') -PassThru -WindowStyle Hidden
  return @{ Process = $process; Csv = $out }
}
function Read-PresentMonFps($run) {
  if (-not $run) { return $null }
  try { $run.Process.WaitForExit(15000) | Out-Null } catch { }
  if (-not (Test-Path $run.Csv)) { return $null }
  $frames = @(Import-Csv $run.Csv)
  if ($frames.Count -lt 2) { return $null }
  # PresentMon 1.x: MsBetweenPresents; 2.x: FrameTime (ikisi de ms)
  $column = @('MsBetweenPresents', 'FrameTime') | Where-Object { $frames[0].PSObject.Properties.Name -contains $_ } | Select-Object -First 1
  if (-not $column) { return $null }
  $times = @($frames | ForEach-Object { [double]$_.$column } | Where-Object { $_ -gt 0 })
  if ($times.Count -eq 0) { return $null }
  $sorted = $times | Sort-Object -Descending
  $worst = $sorted[[math]::Min($sorted.Count - 1, [math]::Floor($sorted.Count * 0.01))]
  return [pscustomobject]@{ 'FPS ort' = [math]::Round(1000 / ($times | Measure-Object -Average).Average, 1); '1% düşük FPS' = [math]::Round(1000 / $worst, 1); Kare = $times.Count }
}

if (-not $Guided) {
  $rows = @(Invoke-Sample $Seconds 'tek' $Include)
  if ($rows.Count -eq 0) { Write-Output 'Örnek toplanamadı (süreçler örnekleme sırasında kapanmış olabilir).'; exit 0 }
  $rows | Export-Csv -Path $Csv -NoTypeInformation -Encoding UTF8
  Show-Summary $rows 'Özet'
  Write-Output "Ayrıntılı CSV: $Csv"
  exit 0
}

$scenarios = @(
  @{ Name = 'idle'; Text = 'Duckie açık, ses kanalında DEĞİL, yayın yok. Başka ağır program kapalı.' },
  @{ Name = 'voice'; Text = 'Bir ses kanalına katıl (mikrofon açık), yayın yapma.' },
  @{ Name = 'streaming-desktop'; Text = 'Ekranını yayınla (seçtiğin kalitede), en az bir kişi izlesin. Masaüstünde normal gezin.' },
  @{ Name = 'streaming-game'; Text = 'Yayın sürerken GPU''yu yoran bir oyunu aç ve oyna (tam ekran ya da pencereli).'; Game = $true },
  @{ Name = 'streaming-video'; Text = 'Yayın sürerken tarayıcıda / oynatıcıda bir dizi veya film oynat (tam ekran).' }
)
$presentMon = Find-PresentMon
$all = New-Object System.Collections.ArrayList
$fpsResults = @{}
Write-Output "Rehberli ölçüm: her senaryo $Seconds sn. Duckie ($RootName) açık olmalı."
if (-not $presentMon) { Write-Output 'Oyun FPS ölçümü için PresentMon kurulu değil (isteğe bağlı): https://github.com/GameTechDev/PresentMon/releases' }
foreach ($scenario in $scenarios) {
  Write-Output ''
  Write-Output "--- Senaryo: $($scenario.Name) ---"
  Write-Output $scenario.Text
  $answer = Read-Host 'Hazır olunca Enter (atlamak için S)'
  if ($answer -match '^(?i)s') { continue }
  $extra = @($Include)
  $pm = $null
  if ($scenario.Game) {
    $game = Read-Host 'Oyunun exe adı (ör. cs2.exe; boş bırakılabilir)'
    if ($game) {
      $extra += $game
      if ($presentMon) { $pm = Start-PresentMon $presentMon $(if ($game -match '\.exe$') { $game } else { "$game.exe" }) $Seconds }
    }
  }
  $rows = @(Invoke-Sample $Seconds $scenario.Name $extra)
  foreach ($row in $rows) { [void]$all.Add($row) }
  if ($pm) { $fpsResults[$scenario.Name] = Read-PresentMonFps $pm }
}
if ($all.Count -eq 0) { Write-Output 'Örnek toplanamadı.'; exit 0 }
$all | Export-Csv -Path $Csv -NoTypeInformation -Encoding UTF8
foreach ($group in ($all | Group-Object Senaryo)) { Show-Summary $group.Group "Senaryo: $($group.Name)" }
foreach ($name in $fpsResults.Keys) {
  if ($fpsResults[$name]) { Write-Output "=== Oyun FPS ($name, PresentMon) ==="; $fpsResults[$name] | Format-Table -AutoSize | Out-String | Write-Output }
  else { Write-Output "Oyun FPS ($name): PresentMon sonucu okunamadı (yönetici olarak çalıştırmayı dene)." }
}
Write-Output "Ayrıntılı CSV: $Csv"
