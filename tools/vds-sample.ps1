# Duckie VDS resource sampler: samples node.exe CPU/RAM and network bytes/s for N seconds, then prints a summary.
# Usage (on the VDS, during the live e2e run):
#   powershell -NoProfile -ExecutionPolicy Bypass -File vds-sample.ps1 -Seconds 600 -Interval 2 [-Csv C:\temp\vds.csv]
# Read-only: changes no settings, processes or files (with -Csv it writes only that file).
# ASCII only on purpose: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param(
  [int]$Seconds = 300,
  [int]$Interval = 2,
  [string]$ProcessName = 'node',
  [string]$Csv = ''
)
$ErrorActionPreference = 'Stop'
$cores = [Environment]::ProcessorCount

function Get-NodeTotals {
  $procs = @(Get-Process -Name $ProcessName -ErrorAction SilentlyContinue)
  $ticks = 0; $ws = 0
  foreach ($p in $procs) { try { $ticks += $p.TotalProcessorTime.Ticks; $ws += $p.WorkingSet64 } catch {} }
  [pscustomobject]@{ CpuTicks = $ticks; Ws = $ws; Count = $procs.Count }
}
function Get-NetTotals {
  $rx = 0.0; $tx = 0.0
  foreach ($s in @(Get-NetAdapterStatistics -ErrorAction SilentlyContinue)) { $rx += $s.ReceivedBytes; $tx += $s.SentBytes }
  [pscustomobject]@{ Rx = $rx; Tx = $tx }
}

$rows = New-Object System.Collections.Generic.List[object]
$prevP = Get-NodeTotals; $prevN = Get-NetTotals; $prevT = Get-Date
if ($prevP.Count -eq 0) { Write-Warning "No '$ProcessName' process found; sampling network only." }
$end = (Get-Date).AddSeconds($Seconds)
while ((Get-Date) -lt $end) {
  Start-Sleep -Seconds $Interval
  $p = Get-NodeTotals; $n = Get-NetTotals; $t = Get-Date
  $wall = ($t - $prevT).TotalSeconds
  # Process restarts make the tick delta negative; clamp to 0 for that sample.
  $cpuSec = [math]::Max([double]0, ($p.CpuTicks - $prevP.CpuTicks) / 1e7)
  $row = [pscustomobject]@{
    Time       = $t.ToString('HH:mm:ss')
    CpuCorePct = [math]::Round($cpuSec / $wall * 100, 1)
    CpuTotPct  = [math]::Round($cpuSec / $wall * 100 / $cores, 1)
    RamMB      = [math]::Round($p.Ws / 1MB, 0)
    Procs      = $p.Count
    RxKBps     = [math]::Round(($n.Rx - $prevN.Rx) / $wall / 1KB, 1)
    TxKBps     = [math]::Round(($n.Tx - $prevN.Tx) / $wall / 1KB, 1)
  }
  $rows.Add($row)
  Write-Host ("{0}  CPU {1,6}% (1 core) {2,5}% (machine)  RAM {3,6} MB  procs {4}  net rx {5,8} KB/s tx {6,8} KB/s" -f $row.Time, $row.CpuCorePct, $row.CpuTotPct, $row.RamMB, $row.Procs, $row.RxKBps, $row.TxKBps)
  $prevP = $p; $prevN = $n; $prevT = $t
}
if ($Csv) { $rows | Export-Csv -NoTypeInformation -Encoding UTF8 -Path $Csv }

function Get-Stat($name, $unit) {
  $v = @($rows | ForEach-Object { [double]$_.$name } | Sort-Object)
  if ($v.Count -eq 0) { return }
  [pscustomobject]@{
    Metric = $name; Unit = $unit
    Avg = [math]::Round(($v | Measure-Object -Average).Average, 1)
    P50 = $v[[int][math]::Floor($v.Count / 2)]
    P95 = $v[[int][math]::Min($v.Count - 1, [math]::Ceiling(0.95 * $v.Count) - 1)]
    Max = $v[-1]
  }
}
Write-Host ''
Write-Host ("Summary: {0} samples, {1} s interval, {2} logical cores, process '{3}'" -f $rows.Count, $Interval, $cores, $ProcessName)
@(
  (Get-Stat 'CpuCorePct' '% of one core'),
  (Get-Stat 'CpuTotPct' '% of machine'),
  (Get-Stat 'RamMB' 'MB'),
  (Get-Stat 'RxKBps' 'KB/s received'),
  (Get-Stat 'TxKBps' 'KB/s sent')
) | Format-Table -AutoSize | Out-String -Width 160 | Write-Host
