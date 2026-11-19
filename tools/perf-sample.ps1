<#
.SYNOPSIS
  Duckie CPU / bellek / GPU örnekleyici (Windows PowerShell 5.1 uyumlu).
.DESCRIPTION
  duckie.exe ve Duckie'ye ait msedgewebview2.exe süreçlerini her saniye örnekler (varsayılan 60 sn):
    - CPU %       : \Process(*)\% Processor Time / mantıksal çekirdek sayısı (Görev Yöneticisi ile aynı ölçek)
    - Özel bellek : \Process(*)\Private Bytes (MB)
    - GPU %       : \GPU Engine(*)\Utilization Percentage, pid'e göre eşlenir; motor türü başına toplanıp
                    en yüksek motor türü alınır (Görev Yöneticisi'nin GPU sütunu gibi)
  Sayaç adları Türkçe vb. Windows'ta yerelleştirilmiş olduğundan İngilizce adlar Perflib kaydından çevrilir.
  Çıktı: süreç türüne göre özet tablo + saniye başına ayrıntılı CSV.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\perf-sample.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\perf-sample.ps1 -Seconds 10 -RootName explorer.exe -Csv .\ornek.csv
#>
[CmdletBinding()]
param(
  [int]$Seconds = 60,
  # Kök süreç adı; test için başka bir süreç verilebilir
  [string]$RootName = 'duckie.exe',
  [string]$Csv = (Join-Path (Get-Location) ('duckie-perf-{0:yyyyMMdd-HHmmss}.csv' -f (Get-Date))),
  # Duckie'ye ait olmayanlar dahil tüm msedgewebview2 süreçlerini say
  [switch]$AllWebView2
)

$ErrorActionPreference = 'Stop'
$cores = [Environment]::ProcessorCount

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

# Duckie'ye ait süreçler: kökün torunları + Duckie user-data-dir'ini kullanan WebView2 süreçleri
function Get-TargetPids {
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
  return $targets
}

$targets = Get-TargetPids
if ($targets.Count -eq 0) {
  Write-Output "$RootName çalışmıyor ve Duckie'ye ait WebView2 süreci yok; örneklenecek bir şey yok."
  exit 0
}
Write-Output ('{0} süreç izleniyor ({1}), {2} sn, {3} mantıksal çekirdek...' -f $targets.Count, (($targets.Values | Sort-Object -Unique) -join ', '), $Seconds, $cores)

$gpuAvailable = $true
try { [void](Get-Counter -Counter $pathGpu -MaxSamples 1 -ErrorAction Stop) } catch { $gpuAvailable = $false; Write-Output 'GPU Engine sayaçları yok (sürücü/VM); GPU sütunu boş kalacak.' }

$rows = New-Object System.Collections.ArrayList
for ($second = 1; $second -le $Seconds; $second++) {
  # Yeni doğan alt süreçler (ör. yeni görüntü süreci) için 10 sn'de bir hedefler tazelenir
  if ($second % 10 -eq 0) { $targets = Get-TargetPids }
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
      $set = $Matches[1]; $instance = $Matches[2]; $counter = $Matches[3]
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
  $cpuName = (Get-LocalCounterName '% Processor Time').ToLowerInvariant()
  $pidName = (Get-LocalCounterName 'ID Process').ToLowerInvariant()
  $privateName = (Get-LocalCounterName 'Private Bytes').ToLowerInvariant()
  foreach ($instance in $byInstance.Keys) {
    $data = @{}
    foreach ($key in $byInstance[$instance].Keys) { $data[$key.ToLowerInvariant()] = $byInstance[$instance][$key] }
    if (-not $data.ContainsKey($pidName)) { continue }
    $processId = [int]$data[$pidName]
    if (-not $targets.ContainsKey($processId)) { continue }
    $gpu = ''
    if ($gpuAvailable) {
      $gpu = 0.0
      if ($gpuByPid.ContainsKey($processId)) { $gpu = ($gpuByPid[$processId].Values | Measure-Object -Maximum).Maximum }
      $gpu = [math]::Round([double]$gpu, 2)
    }
    [void]$rows.Add([pscustomobject]@{
      Zaman = $stamp.ToString('yyyy-MM-dd HH:mm:ss')
      Pid = $processId
      Surec = $targets[$processId]
      CpuYuzde = [math]::Round([double]$data[$cpuName] / $cores, 2)
      OzelMB = [math]::Round([double]$data[$privateName] / 1MB, 1)
      GpuYuzde = $gpu
    })
  }
  Write-Progress -Activity 'Duckie örnekleniyor' -Status "$second / $Seconds sn" -PercentComplete ($second * 100 / $Seconds)
}
Write-Progress -Activity 'Duckie örnekleniyor' -Completed

if ($rows.Count -eq 0) {
  Write-Output 'Örnek toplanamadı (süreçler örnekleme sırasında kapanmış olabilir).'
  exit 0
}
$rows | Export-Csv -Path $Csv -NoTypeInformation -Encoding UTF8

# Süreç adına göre: her saniyedeki toplam (aynı addaki tüm süreçler), sonra ortalama/en yüksek
$summary = foreach ($group in ($rows | Group-Object Surec)) {
  $perSecond = $group.Group | Group-Object Zaman | ForEach-Object {
    [pscustomobject]@{
      Cpu = ($_.Group | Measure-Object CpuYuzde -Sum).Sum
      Mem = ($_.Group | Measure-Object OzelMB -Sum).Sum
      Gpu = $(if ($gpuAvailable) { ($_.Group | Measure-Object GpuYuzde -Sum).Sum } else { 0 })
      Count = $_.Count
    }
  }
  [pscustomobject]@{
    Surec = $group.Name
    SurecSayisi = ($perSecond | Measure-Object Count -Maximum).Maximum
    'CPU% ort' = [math]::Round(($perSecond | Measure-Object Cpu -Average).Average, 2)
    'CPU% max' = [math]::Round(($perSecond | Measure-Object Cpu -Maximum).Maximum, 2)
    'OzelMB ort' = [math]::Round(($perSecond | Measure-Object Mem -Average).Average, 1)
    'OzelMB max' = [math]::Round(($perSecond | Measure-Object Mem -Maximum).Maximum, 1)
    'GPU% ort' = $(if ($gpuAvailable) { [math]::Round(($perSecond | Measure-Object Gpu -Average).Average, 2) } else { '-' })
    'GPU% max' = $(if ($gpuAvailable) { [math]::Round(($perSecond | Measure-Object Gpu -Maximum).Maximum, 2) } else { '-' })
  }
}
$summary | Format-Table -AutoSize | Out-String -Width 200 | Write-Output
Write-Output "Ayrıntılı CSV: $Csv"
